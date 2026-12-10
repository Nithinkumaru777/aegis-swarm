import type {
  HazardType,
  HazardZone,
  MapNode,
  RoadEdge,
  RoadStatus,
  Severity,
  WeatherTelemetry,
} from '../types.js';

export type WeatherPreset = 'live' | 'clear' | 'monsoon' | 'cyclone';

export interface CityWeatherReport {
  nodeId: string;
  cityName: string;
  lat: number;
  lng: number;
  precipitationMm: number;
  forecast24hMm: number;
  windSpeedKmh: number;
  temperatureC: number;
  floodRiskIndex: number; // 0 to 100
  provider: 'google-weather' | 'open-meteo-live' | 'monsoon-model';
}

const BENGALURU_LAT = 12.9716;
const BENGALURU_LNG = 77.5946;
const INDIA_CENTER_LAT = 21.1458; // Nagpur Zero-Mile National Weather Reference
const INDIA_CENTER_LNG = 79.0882;

/**
 * WeatherSentinel Agent
 * Monitors real-time Open-Meteo telemetry (with disaster simulation overrides)
 * and maps active hazard zones onto road network edges.
 */
export class WeatherAgent {
  private weather: WeatherTelemetry = {
    source: 'simulation-override',
    city: 'Bengaluru, IN',
    condition: 'Heavy Monsoon Squall',
    temperatureC: 24.5,
    precipitationMm: 38.4,
    windSpeedKmh: 46,
    floodRiskIndex: 74,
    updatedAt: new Date().toISOString(),
  };

  getWeather(): WeatherTelemetry {
    return { ...this.weather };
  }

  /**
   * Fetches live conditions + 24h forecast via Google Weather API (when GOOGLE_WEATHER_API_KEY
   * or GOOGLE_MAPS_API_KEY is configured), falling back to live Open-Meteo forecast.
   */
  async fetchLiveWeather(theater: 'india' | 'bengaluru' = 'bengaluru'): Promise<WeatherTelemetry | null> {
    const lat = theater === 'india' ? INDIA_CENTER_LAT : BENGALURU_LAT;
    const lng = theater === 'india' ? INDIA_CENTER_LNG : BENGALURU_LNG;
    const cityLabel = theater === 'india' ? 'All India (National Grid)' : 'Bengaluru, IN';
    const googleKey = (process.env.GOOGLE_WEATHER_API_KEY ?? process.env.GOOGLE_MAPS_API_KEY ?? '').trim();

    if (googleKey.length > 10) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      try {
        const curUrl = `https://weather.googleapis.com/v1/currentConditions:lookup?location.latitude=${lat}&location.longitude=${lng}`;
        const fcUrl = `https://weather.googleapis.com/v1/forecast/days:lookup?location.latitude=${lat}&location.longitude=${lng}&days=1`;
        const headers = { 'X-Goog-Api-Key': googleKey };
        const [curRes, fcRes] = await Promise.all([
          fetch(curUrl, { headers, signal: controller.signal }),
          fetch(fcUrl, { headers, signal: controller.signal }).catch(() => null),
        ]);
        if (curRes.ok) {
          const cur = (await curRes.json()) as {
            weatherCondition?: { description?: { text?: string } };
            temperature?: { degrees?: number };
            precipitation?: { qpf?: { quantity?: number }; probability?: { percent?: number } };
            wind?: { speed?: { value?: number } };
          };
          const fc = fcRes?.ok
            ? ((await fcRes.json()) as {
                forecastDays?: Array<{
                  maxTemperature?: { degrees?: number };
                  minTemperature?: { degrees?: number };
                  daytimeForecast?: {
                    weatherCondition?: { description?: { text?: string } };
                    precipitation?: { qpf?: { quantity?: number }; probability?: { percent?: number } };
                  };
                }>;
              })
            : null;
          const day0 = fc?.forecastDays?.[0];
          const precip = Number(cur.precipitation?.qpf?.quantity ?? 0);
          const wind = Number(cur.wind?.speed?.value ?? 12);
          const temp = Number(cur.temperature?.degrees ?? 27);
          const rain24h = Number(day0?.daytimeForecast?.precipitation?.qpf?.quantity ?? precip * 3);
          const rainPct = Number(day0?.daytimeForecast?.precipitation?.probability?.percent ?? cur.precipitation?.probability?.percent ?? 35);
          return {
            source: 'google-weather-live',
            city: cityLabel,
            condition: cur.weatherCondition?.description?.text ?? 'Google Weather Live',
            temperatureC: Number(temp.toFixed(1)),
            precipitationMm: Number(precip.toFixed(1)),
            windSpeedKmh: Number(wind.toFixed(1)),
            floodRiskIndex: Math.max(0, Math.min(100, Math.round(precip * 2.2 + rain24h * 0.7 + Math.max(0, wind - 20) * 0.9))),
            forecast24h: {
              rainMm: Number(rain24h.toFixed(1)),
              rainChancePct: Math.max(0, Math.min(100, Math.round(rainPct))),
              maxTempC: Number((day0?.maxTemperature?.degrees ?? temp + 3).toFixed(1)),
              minTempC: Number((day0?.minTemperature?.degrees ?? temp - 4).toFixed(1)),
              summary: day0?.daytimeForecast?.weatherCondition?.description?.text ?? 'Live Google Weather 24h forecast',
            },
            updatedAt: new Date().toISOString(),
          };
        }
      } catch {
        // Fall through to live Open-Meteo forecast
      } finally {
        clearTimeout(timeout);
      }
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation,rain,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&forecast_days=1&timezone=Asia%2FKolkata`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        current?: {
          temperature_2m?: number;
          precipitation?: number;
          wind_speed_10m?: number;
          weather_code?: number;
        };
        daily?: {
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
          precipitation_sum?: number[];
          precipitation_probability_max?: number[];
        };
      };

      const cur = data.current;
      if (!cur) return null;
      const precip = Number(cur.precipitation ?? 0);
      const wind = Number(cur.wind_speed_10m ?? 12);
      const temp = Number(cur.temperature_2m ?? 27);
      if (![precip, wind, temp].every(Number.isFinite)) return null;

      const rain24h = Number(data.daily?.precipitation_sum?.[0] ?? precip * 3);
      const rainPct = Number(data.daily?.precipitation_probability_max?.[0] ?? (precip > 0 ? 75 : 20));
      const maxT = Number(data.daily?.temperature_2m_max?.[0] ?? temp + 3);
      const minT = Number(data.daily?.temperature_2m_min?.[0] ?? temp - 4);
      const cond = this.decodeWmoCode(cur.weather_code ?? 0);

      return {
        source: 'open-meteo-live',
        city: cityLabel,
        condition: cond,
        temperatureC: Number(temp.toFixed(1)),
        precipitationMm: Number(precip.toFixed(1)),
        windSpeedKmh: Number(wind.toFixed(1)),
        floodRiskIndex: Math.max(0, Math.min(100, Math.round(precip * 2.2 + Math.max(0, wind - 20) * 0.9))),
        forecast24h: {
          rainMm: Number(rain24h.toFixed(1)),
          rainChancePct: Math.max(0, Math.min(100, Math.round(rainPct))),
          maxTempC: Number(maxT.toFixed(1)),
          minTempC: Number(minT.toFixed(1)),
          summary: `${cond} · 24h rain ${rain24h.toFixed(1)}mm (${Math.round(rainPct)}% chance)`,
        },
        updatedAt: new Date().toISOString(),
      };
    } catch {
      return null; // Offline / timeout: caller retains last known telemetry
    } finally {
      clearTimeout(timeout);
    }
  }

  setWeather(weather: WeatherTelemetry): WeatherTelemetry {
    this.weather = { ...weather };
    return this.getWeather();
  }

  /**
   * Scans live weather & 24h precipitation forecast across all target cities/shelters.
   * Uses Google Weather API when GOOGLE_WEATHER_API_KEY is set, otherwise Open-Meteo batch live forecast.
   */
  async scanRegionalWeather(nodes: MapNode[]): Promise<CityWeatherReport[]> {
    const targets = nodes.filter((n) => n.type !== 'depot');
    const googleWeatherKey = (process.env.GOOGLE_WEATHER_API_KEY ?? process.env.GOOGLE_MAPS_API_KEY ?? '').trim();

    if (googleWeatherKey.length > 10) {
      const results = await Promise.all(
        targets.slice(0, 8).map(async (node): Promise<CityWeatherReport | null> => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3500);
          try {
            const url = `https://weather.googleapis.com/v1/currentConditions:lookup?location.latitude=${node.lat}&location.longitude=${node.lng}`;
            const res = await fetch(url, { headers: { 'X-Goog-Api-Key': googleWeatherKey }, signal: controller.signal });
            if (!res.ok) return null;
            const d = (await res.json()) as {
              temperature?: { degrees?: number };
              precipitation?: { qpf?: { quantity?: number } };
              wind?: { speed?: { value?: number } };
            };
            const precip = Number(d.precipitation?.qpf?.quantity ?? 0);
            const wind = Number(d.wind?.speed?.value ?? 15);
            const temp = Number(d.temperature?.degrees ?? 26);
            const risk = Math.max(8, Math.min(100, Math.round(precip * 2.5 + Math.max(0, wind - 18) * 1.1)));
            return {
              nodeId: node.id,
              cityName: node.name,
              lat: node.lat,
              lng: node.lng,
              precipitationMm: Number(precip.toFixed(1)),
              forecast24hMm: Number((precip * 4).toFixed(1)),
              windSpeedKmh: Number(wind.toFixed(1)),
              temperatureC: Number(temp.toFixed(1)),
              floodRiskIndex: risk,
              provider: 'google-weather',
            };
          } catch {
            return null;
          } finally {
            clearTimeout(timer);
          }
        })
      );
      const valid = results.filter((r): r is CityWeatherReport => r !== null);
      if (valid.length > 0) return valid.sort((a, b) => b.floodRiskIndex - a.floodRiskIndex);
    }

    // Batch live Open-Meteo forecast for all target cities in one HTTP request
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const lats = targets.map((n) => n.lat.toFixed(4)).join(',');
      const lngs = targets.map((n) => n.lng.toFixed(4)).join(',');
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lngs}&current=temperature_2m,precipitation,wind_speed_10m&daily=precipitation_sum&forecast_days=1&timezone=Asia%2FKolkata`;
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        const raw = (await res.json()) as unknown;
        const list = Array.isArray(raw) ? raw : [raw];
        const reports: CityWeatherReport[] = targets.map((node, i) => {
          const entry = (list[i] ?? {}) as {
            current?: { temperature_2m?: number; precipitation?: number; wind_speed_10m?: number };
            daily?: { precipitation_sum?: number[] };
          };
          const precip = Number(entry.current?.precipitation ?? 0);
          const forecast24h = Number(entry.daily?.precipitation_sum?.[0] ?? precip * 3);
          const wind = Number(entry.current?.wind_speed_10m ?? 14);
          const temp = Number(entry.current?.temperature_2m ?? 26);
          const popBonus = Math.min(20, Math.round((node.populationAffected ?? 0) / 250));
          const risk = Math.max(
            12,
            Math.min(100, Math.round(precip * 2.4 + forecast24h * 0.8 + Math.max(0, wind - 15) * 0.9 + popBonus))
          );
          return {
            nodeId: node.id,
            cityName: node.name,
            lat: node.lat,
            lng: node.lng,
            precipitationMm: Number(precip.toFixed(1)),
            forecast24hMm: Number(forecast24h.toFixed(1)),
            windSpeedKmh: Number(wind.toFixed(1)),
            temperatureC: Number(temp.toFixed(1)),
            floodRiskIndex: risk,
            provider: 'open-meteo-live',
          };
        });
        return reports.sort((a, b) => b.floodRiskIndex - a.floodRiskIndex);
      }
    } catch {
      // Fall back to deterministic monsoon flood model below
    } finally {
      clearTimeout(timer);
    }

    return targets
      .map((node) => {
        const popRisk = Math.min(35, Math.round((node.populationAffected ?? 800) / 100));
        const risk = Math.min(98, Math.round(this.weather.floodRiskIndex * 0.65 + popRisk));
        return {
          nodeId: node.id,
          cityName: node.name,
          lat: node.lat,
          lng: node.lng,
          precipitationMm: this.weather.precipitationMm,
          forecast24hMm: Number((this.weather.precipitationMm * 3.2).toFixed(1)),
          windSpeedKmh: this.weather.windSpeedKmh,
          temperatureC: this.weather.temperatureC,
          floodRiskIndex: risk,
          provider: 'monsoon-model' as const,
        };
      })
      .sort((a, b) => b.floodRiskIndex - a.floodRiskIndex);
  }

  applyWeatherPreset(preset: Exclude<WeatherPreset, 'live'>, theater: 'india' | 'bengaluru' = 'bengaluru'): WeatherTelemetry {
    const cityLabel = theater === 'india' ? 'All India (National Grid)' : 'Bengaluru, IN';
    const presets: Record<Exclude<WeatherPreset, 'live'>, Omit<WeatherTelemetry, 'updatedAt'>> = {
      clear: {
        source: 'simulation-override',
        city: cityLabel,
        condition: 'Partly Cloudy (Clear Corridors)',
        temperatureC: 27.2,
        precipitationMm: 0.4,
        windSpeedKmh: 11,
        floodRiskIndex: 12,
      },
      monsoon: {
        source: 'simulation-override',
        city: cityLabel,
        condition: 'Severe Monsoon Flood Watch',
        temperatureC: 23.8,
        precipitationMm: 44.5,
        windSpeedKmh: 48,
        floodRiskIndex: 82,
      },
      cyclone: {
        source: 'simulation-override',
        city: cityLabel,
        condition: 'Cyclonic Storm Red Alert',
        temperatureC: 21.4,
        precipitationMm: 78.2,
        windSpeedKmh: 84,
        floodRiskIndex: 96,
      },
    };

    this.weather = {
      ...presets[preset],
      updatedAt: new Date().toISOString(),
    };
    return this.getWeather();
  }

  /**
   * Computes which road edges intersect a circular hazard zone and updates edge statuses.
   */
  applyHazardsToNetwork(nodes: MapNode[], edges: RoadEdge[], hazards: HazardZone[]): RoadEdge[] {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const baseWeatherRisk = Math.min(0.4, this.weather.floodRiskIndex / 250);

    // Reset edges to baseline weather condition
    for (const edge of edges) {
      edge.status = this.weather.floodRiskIndex >= 88 ? 'congested' : 'clear';
      edge.hazardSeverity = Number(baseWeatherRisk.toFixed(2));
    }

    for (const hazard of hazards) {
      if (!hazard.active) continue;
      const impacted: string[] = [];

      for (const edge of edges) {
        const a = nodeMap.get(edge.from);
        const b = nodeMap.get(edge.to);
        if (!a || !b) continue;

        const dist = this.pointToSegmentDistance(hazard.x, hazard.y, a.x, a.y, b.x, b.y);
        if (dist <= hazard.radius) {
          impacted.push(edge.id);
          const status = this.hazardTypeToRoadStatus(hazard.type, hazard.severity);
          edge.status = this.maxSeverityStatus(edge.status, status);
          edge.hazardSeverity = Math.max(edge.hazardSeverity, this.severityToScore(hazard.severity));
        }
      }

      hazard.affectedEdgeIds = impacted;
    }

    return edges;
  }

  private hazardTypeToRoadStatus(type: HazardType, severity: Severity): RoadStatus {
    if (type === 'roadblock' || type === 'landslide') return 'blocked';
    if (type === 'flood') return severity === 'low' ? 'congested' : 'flooded';
    return severity === 'critical' ? 'blocked' : 'congested';
  }

  private maxSeverityStatus(a: RoadStatus, b: RoadStatus): RoadStatus {
    const rank: Record<RoadStatus, number> = {
      clear: 0,
      congested: 1,
      flooded: 2,
      blocked: 3,
    };
    return rank[b] > rank[a] ? b : a;
  }

  private severityToScore(severity: Severity): number {
    const map: Record<Severity, number> = { low: 0.35, medium: 0.6, high: 0.85, critical: 1.0 };
    return map[severity];
  }

  private pointToSegmentDistance(
    px: number,
    py: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): number {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  private decodeWmoCode(code: number): string {
    if (code === 0) return 'Clear Sky';
    if (code <= 3) return 'Partly Cloudy';
    if (code <= 48) return 'Fog / Low Visibility';
    if (code <= 57) return 'Light Drizzle';
    if (code <= 67) return 'Heavy Rain';
    if (code <= 82) return 'Intense Rain Showers';
    if (code >= 95) return 'Severe Thunderstorm';
    return 'Overcast Conditions';
  }
}
