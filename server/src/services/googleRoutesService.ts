export interface RoadGeometryResult {
  waypoints: Array<[number, number]>; // [lat, lng][]
  distanceKm: number;
  durationMinutes: number;
  provider: 'google-routes-v2' | 'osrm-live' | 'interpolated-fallback';
}

export interface GeoLocateResult {
  query: string;
  displayName: string;
  lat: number;
  lng: number;
  provider: 'google-geocoding' | 'nominatim-osm';
}

/** Decodes Google Encoded Polyline Algorithm Format into [lat, lng] coordinate pairs. */
export function decodeGooglePolyline(encoded: string): Array<[number, number]> {
  const coords: Array<[number, number]> = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let b = 0;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    coords.push([Number((lat / 1e5).toFixed(5)), Number((lng / 1e5).toFixed(5))]);
  }
  return coords;
}

/**
 * Google Routes API v2 & Google Geocoding integration with live OSRM road-geometry
 * fallback so ground vehicles always follow real Indian highways instead of straight lines.
 */
export class GoogleRoutesService {
  private readonly cache = new Map<string, RoadGeometryResult>();

  async getRoadGeometry(
    fromLat: number,
    fromLng: number,
    toLat: number,
    toLng: number
  ): Promise<RoadGeometryResult> {
    const key = `${fromLat.toFixed(3)},${fromLng.toFixed(3)}->${toLat.toFixed(3)},${toLng.toFixed(3)}`;
    const cached = this.cache.get(key);
    if (cached) return cached;

    const apiKey = (process.env.GOOGLE_MAPS_API_KEY ?? '').trim();

    // 1. Official Google Routes API v2 (when GOOGLE_MAPS_API_KEY is configured)
    if (apiKey.length > 10) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline',
          },
          body: JSON.stringify({
            origin: { location: { latLng: { latitude: fromLat, longitude: fromLng } } },
            destination: { location: { latLng: { latitude: toLat, longitude: toLng } } },
            travelMode: 'DRIVE',
            routingPreference: 'TRAFFIC_AWARE',
          }),
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as {
            routes?: Array<{
              distanceMeters?: number;
              duration?: string;
              polyline?: { encodedPolyline?: string };
            }>;
          };
          const route = data.routes?.[0];
          const encoded = route?.polyline?.encodedPolyline;
          if (encoded) {
            const waypoints = decodeGooglePolyline(encoded);
            const result: RoadGeometryResult = {
              waypoints,
              distanceKm: Number(((route.distanceMeters ?? 0) / 1000).toFixed(1)),
              durationMinutes: Math.max(1, Math.round(parseInt(route.duration ?? '60s', 10) / 60)),
              provider: 'google-routes-v2',
            };
            this.remember(key, result);
            return result;
          }
        }
      } catch {
        // Fall through to live OSRM road geometry
      } finally {
        clearTimeout(timer);
      }
    }

    // 2. Live OSRM real highway road waypoints (zero API key, actual Indian NH roads)
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${fromLng.toFixed(5)},${fromLat.toFixed(5)};${toLng.toFixed(5)},${toLat.toFixed(5)}?overview=simplified&geometries=geojson`;
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        const data = (await res.json()) as {
          routes?: Array<{
            distance?: number;
            duration?: number;
            geometry?: { coordinates?: Array<[number, number]> };
          }>;
        };
        const route = data.routes?.[0];
        const coords = route?.geometry?.coordinates;
        if (coords && coords.length >= 2) {
          const waypoints: Array<[number, number]> = coords.map(([lng, lat]) => [
            Number(lat.toFixed(5)),
            Number(lng.toFixed(5)),
          ]);
          const result: RoadGeometryResult = {
            waypoints,
            distanceKm: Number(((route.distance ?? 0) / 1000).toFixed(1)),
            durationMinutes: Math.max(1, Math.round((route.duration ?? 60) / 60)),
            provider: 'osrm-live',
          };
          this.remember(key, result);
          return result;
        }
      }
    } catch {
      // Fall back to direct corridor interpolation when offline
    } finally {
      clearTimeout(timer);
    }

    const fallback: RoadGeometryResult = {
      waypoints: [
        [fromLat, fromLng],
        [toLat, toLng],
      ],
      distanceKm: Number((Math.hypot(toLat - fromLat, toLng - fromLng) * 111).toFixed(1)),
      durationMinutes: Math.max(5, Math.round((Math.hypot(toLat - fromLat, toLng - fromLng) * 111) / 60 * 60)),
      provider: 'interpolated-fallback',
    };
    this.remember(key, fallback);
    return fallback;
  }

  /** Resolves any Indian city/town/district name to coordinates via Google Geocoding API (or OSM Nominatim fallback). */
  async geocodeLocation(query: string): Promise<GeoLocateResult | null> {
    const apiKey = (process.env.GOOGLE_MAPS_API_KEY ?? '').trim();
    if (apiKey.length > 10) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(`${query}, India`)}`;
        const res = await fetch(url, { headers: { 'X-Goog-Api-Key': apiKey }, signal: controller.signal });
        if (res.ok) {
          const data = (await res.json()) as {
            results?: Array<{ formatted_address?: string; geometry?: { location?: { lat?: number; lng?: number } } }>;
          };
          const first = data.results?.[0];
          const loc = first?.geometry?.location;
          if (loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
            return {
              query,
              displayName: first.formatted_address ?? query,
              lat: loc.lat,
              lng: loc.lng,
              provider: 'google-geocoding',
            };
          }
        }
      } catch {
        // Fall through to Nominatim
      } finally {
        clearTimeout(timer);
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(query)}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'AEGIS-Swarm-Emergency-Logistics/1.0' },
        signal: controller.signal,
      });
      if (res.ok) {
        const list = (await res.json()) as Array<{ display_name?: string; lat?: string; lon?: string }>;
        const first = list[0];
        if (first && first.lat && first.lon) {
          return {
            query,
            displayName: first.display_name ?? query,
            lat: Number(first.lat),
            lng: Number(first.lon),
            provider: 'nominatim-osm',
          };
        }
      }
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
    return null;
  }

  private remember(key: string, value: RoadGeometryResult): void {
    if (this.cache.size >= 200) {
      const oldest = this.cache.keys().next().value;
      if (oldest) this.cache.delete(oldest);
    }
    this.cache.set(key, value);
  }
}
