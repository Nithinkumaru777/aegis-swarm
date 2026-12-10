import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { WeatherAgent } from '../src/agents/weatherAgent.js';
import { GeminiService } from '../src/agents/geminiService.js';
import { GoogleRoutesService } from '../src/services/googleRoutesService.js';
import { SwarmEngine } from '../src/agents/orchestratorAgent.js';
import { createApp } from '../src/app.js';
import { createIndiaNodes, createIndiaDepots } from '../src/data/indiaGrid.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Google Cloud & Maps Platform API Integrations (Security + Contract)', () => {
  it('WeatherAgent authenticates to Google Weather API via X-Goog-Api-Key header (never URL query)', async () => {
    vi.stubEnv('GOOGLE_WEATHER_API_KEY', 'test-google-weather-key-12345');
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, headers: (init?.headers as Record<string, string>) ?? {} });
        if (url.includes('currentConditions')) {
          return new Response(
            JSON.stringify({
              weatherCondition: { description: { text: 'Heavy Monsoon Rain' } },
              temperature: { degrees: 24.2 },
              precipitation: { qpf: { quantity: 18.5 }, probability: { percent: 85 } },
              wind: { speed: { value: 32 } },
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            forecastDays: [
              {
                maxTemperature: { degrees: 28 },
                minTemperature: { degrees: 21 },
                daytimeForecast: {
                  weatherCondition: { description: { text: 'Thunderstorms' } },
                  precipitation: { qpf: { quantity: 42 }, probability: { percent: 90 } },
                },
              },
            ],
          }),
          { status: 200 }
        );
      })
    );

    const agent = new WeatherAgent();
    const live = await agent.fetchLiveWeather('india');

    expect(live).not.toBeNull();
    expect(live!.source).toBe('google-weather-live');
    expect(live!.city).toBe('All India (National Grid)');
    expect(live!.forecast24h?.rainMm).toBe(42);
    expect(live!.forecast24h?.rainChancePct).toBe(90);
    expect(calls.length).toBe(2);
    for (const c of calls) {
      expect(c.url).not.toContain('key=');
      expect(c.headers['X-Goog-Api-Key']).toBe('test-google-weather-key-12345');
    }
  });

  it('GoogleRoutesService uses Google Routes API v2 with X-Goog-Api-Key header and decodes polyline', async () => {
    vi.stubEnv('GOOGLE_MAPS_API_KEY', 'test-google-maps-key-12345');
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          routes: [
            {
              distanceMeters: 348200,
              duration: '21600s',
              polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' },
            },
          ],
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const svc = new GoogleRoutesService();
    const res = await svc.getRoadGeometry(12.9716, 77.5946, 13.0827, 80.2707);

    expect(res.provider).toBe('google-routes-v2');
    expect(res.distanceKm).toBe(348.2);
    expect(res.durationMinutes).toBe(360);
    expect(res.waypoints).toHaveLength(3);

    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(String(calledUrl)).toContain('routes.googleapis.com');
    expect(String(calledUrl)).not.toContain('key=');
    expect((calledInit?.headers as Record<string, string>)['X-Goog-Api-Key']).toBe('test-google-maps-key-12345');
  });

  it('GoogleRoutesService geocodes via Google Geocoding API using X-Goog-Api-Key header', async () => {
    vi.stubEnv('GOOGLE_MAPS_API_KEY', 'test-google-maps-key-12345');
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          results: [
            {
              formatted_address: 'Wayanad, Kerala, India',
              geometry: { location: { lat: 11.6854, lng: 76.132 } },
            },
          ],
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const svc = new GoogleRoutesService();
    const located = await svc.geocodeLocation('Wayanad');

    expect(located?.provider).toBe('google-geocoding');
    expect(located?.displayName).toContain('Wayanad');
    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(String(calledUrl)).not.toContain('key=');
    expect((calledInit?.headers as Record<string, string>)['X-Goog-Api-Key']).toBe('test-google-maps-key-12345');
  });

  it('GeminiService sends thinkingConfig & responseMimeType JSON mode on flood analysis', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key-123456789');
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      targetNodeId: 'guwahati',
                      alertMessage: 'FLOOD ALERT — Guwahati Assam Flood Camp: Heavy rain incoming, deploying NDRF.',
                      severity: 'critical',
                      recommendedSupplies: { medical: 60, water: 120, rescue: 40 },
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const gemini = new GeminiService();
    const nodes = createIndiaNodes();
    const depots = createIndiaDepots();
    const decision = await gemini.analyzeFloodAndDispatch(
      [
        {
          nodeId: 'guwahati',
          cityName: 'Guwahati Assam Flood Camp',
          lat: 26.1445,
          lng: 91.7362,
          precipitationMm: 45,
          forecast24hMm: 120,
          windSpeedKmh: 50,
          temperatureC: 23,
          floodRiskIndex: 92,
          provider: 'google-weather',
        },
      ],
      nodes,
      depots
    );

    expect(decision.analysisSource).toBe('gemini-ai');
    expect(decision.targetNodeId).toBe('guwahati');
    expect(decision.nearestDepotId).toBe('depot-kolkata');

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(String(init?.body)) as { generationConfig: Record<string, unknown> };
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
  });

  it('Pan-India swarm dispatches locally from regional depots (Kolkata -> Bhubaneswar, Ahmedabad -> Mumbai)', () => {
    const engine = new SwarmEngine(false, 'india');
    const snap = engine.getSnapshot();

    const bhub = snap.orders.find((o) => o.targetNodeId === 'bhubaneswar');
    const mumbai = snap.orders.find((o) => o.targetNodeId === 'mumbai');
    expect(bhub?.assignedDepotId).toBe('depot-kolkata');
    expect(mumbai?.assignedDepotId).toBe('depot-ahmedabad');
  });

  it('sets Permissions-Policy & Referrer-Policy headers and validates DELETE /api/hazards/:id strictly', async () => {
    const { app } = createApp(new SwarmEngine(false, 'india'));
    const health = await request(app).get('/api/health');

    expect(health.status).toBe(200);
    expect(health.headers['permissions-policy']).toContain('geolocation=()');
    expect(health.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');

    const invalidId = await request(app).delete('/api/hazards/<script>alert(1)</script>');
    expect(invalidId.status).toBe(404);
  });
});
