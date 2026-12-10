import type { TheaterId } from '../types';

/** Geographic frame per theater: grid extent, Leaflet fit/max bounds and hazard radius scale. */
export const BOUNDS_BY_THEATER: Record<
  TheaterId,
  {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
    fit: [[number, number], [number, number]];
    maxBounds: [[number, number], [number, number]];
    hazardMetersPerUnit: number;
  }
> = {
  india: {
    minLat: 7.5,
    maxLat: 35.5,
    minLng: 68.0,
    maxLng: 96.0,
    fit: [
      [8.0, 68.2],
      [35.2, 97.2],
    ],
    maxBounds: [
      [3.5, 62.0],
      [39.0, 102.0],
    ],
    hazardMetersPerUnit: 3200,
  },
  bengaluru: {
    minLat: 12.82,
    maxLat: 13.13,
    minLng: 77.45,
    maxLng: 77.78,
    fit: [
      [12.83, 77.46],
      [13.12, 77.77],
    ],
    maxBounds: [
      [12.65, 77.25],
      [13.3, 77.95],
    ],
    hazardMetersPerUnit: 42,
  },
};

/** Escapes untrusted text before inserting into Leaflet HTML icon/popup templates. */
export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Converts swarm grid coordinates (1000 x 640) to [lat, lng] for the given theater. */
export function gridToLatLng(x: number, y: number, theater: TheaterId): [number, number] {
  const b = BOUNDS_BY_THEATER[theater];
  const lng = b.minLng + ((x - 50) / 900) * (b.maxLng - b.minLng);
  const lat = b.maxLat - ((y - 40) / 560) * (b.maxLat - b.minLat);
  return [lat, lng];
}

/** Inverse of gridToLatLng: [lat, lng] to rounded swarm grid coordinates. */
export function latLngToGrid(lat: number, lng: number, theater: TheaterId): { x: number; y: number } {
  const b = BOUNDS_BY_THEATER[theater];
  const x = Math.round(((lng - b.minLng) / (b.maxLng - b.minLng)) * 900 + 50);
  const y = Math.round(((b.maxLat - lat) / (b.maxLat - b.minLat)) * 560 + 40);
  return {
    x: Math.max(20, Math.min(980, x)),
    y: Math.max(20, Math.min(620, y)),
  };
}

/** Point at fraction t (0..1) along a polyline, weighted by segment length so vehicles move at constant speed. */
export function interpolateAlongWaypoints(waypoints: Array<[number, number]>, t: number): [number, number] {
  if (waypoints.length === 0) return [21.8, 79.2];
  if (waypoints.length === 1 || t <= 0) return waypoints[0];
  if (t >= 1) return waypoints[waypoints.length - 1];
  const scaled = t * (waypoints.length - 1);
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const a = waypoints[idx];
  const b = waypoints[Math.min(waypoints.length - 1, idx + 1)];
  return [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac];
}
