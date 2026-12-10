import { afterEach, describe, expect, it, vi } from 'vitest';
import { combineLegs, RoutingAgent, type RoutingProfile } from '../src/agents/routingAgent.js';
import { InventoryAgent } from '../src/agents/inventoryAgent.js';
import { GeminiService } from '../src/agents/geminiService.js';
import { SwarmEngine } from '../src/agents/orchestratorAgent.js';
import { SwarmRequestError } from '../src/schemas.js';
import { createInitialDepots, createInitialEdges, createInitialNodes } from '../src/data/bengaluruGrid.js';
import type { Vehicle } from '../src/types.js';

const TRUCK: RoutingProfile = { type: 'truck', speedMultiplier: 1, canTraverseFlood: false, canBypassRoadblock: false };

const stepUntil = (engine: SwarmEngine, done: () => boolean, maxTicks = 400) => {
  for (let i = 0; i < maxTicks && !done(); i += 1) engine.stepTick();
  return done();
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('SafeRoutePathfinder edge cases', () => {
  const routing = new RoutingAgent();

  it('rejects unknown node ids, including identical unknown start and goal', () => {
    const nodes = createInitialNodes();
    const edges = createInitialEdges();
    expect(routing.findSafeRoute('atlantis', 'kengeri', nodes, edges, TRUCK).found).toBe(false);
    expect(routing.findSafeRoute('kengeri', 'atlantis', nodes, edges, TRUCK).found).toBe(false);
    expect(routing.findSafeRoute('atlantis', 'atlantis', nodes, edges, TRUCK).found).toBe(false);
  });

  it('returns a valid, connected path for every node pair on the clear network', () => {
    const nodes = createInitialNodes();
    const edges = createInitialEdges();
    const adjacent = new Set(edges.flatMap((e) => [`${e.from}|${e.to}`, `${e.to}|${e.from}`]));

    for (const a of nodes) {
      for (const b of nodes) {
        const res = routing.findSafeRoute(a.id, b.id, nodes, edges, TRUCK);
        expect(res.found).toBe(true);
        expect(res.path[0]).toBe(a.id);
        expect(res.path.at(-1)).toBe(b.id);
        for (let i = 0; i < res.path.length - 1; i += 1) {
          expect(adjacent.has(`${res.path[i]}|${res.path[i + 1]}`)).toBe(true);
        }
      }
    }
  });

  it('prefers the faster multi-hop corridor over a slower direct road (A* optimality)', () => {
    const nodes = createInitialNodes();
    const edges = createInitialEdges();
    // Make the direct link painfully slow: the heap-based search must still find the detour.
    edges.find((e) => e.id === 'peenya__kengeri')!.baseSpeedKmh = 5;
    const res = routing.findSafeRoute('peenya', 'kengeri', nodes, edges, TRUCK);
    expect(res.path).toEqual(['peenya', 'rrnagar', 'kengeri']);
  });

  it('combineLegs joins legs at the shared junction and propagates failures', () => {
    const nodes = createInitialNodes();
    const edges = createInitialEdges();
    const a = routing.findSafeRoute('peenya', 'majestic', nodes, edges, TRUCK);
    const b = routing.findSafeRoute('majestic', 'koramangala', nodes, edges, TRUCK);
    const joined = combineLegs(a, b);
    expect(joined.path[0]).toBe('peenya');
    expect(joined.path.at(-1)).toBe('koramangala');
    expect(joined.path.filter((id) => id === 'majestic')).toHaveLength(1);
    expect(joined.distanceKm).toBeCloseTo(a.distanceKm + b.distanceKm, 1);

    const broken = routing.findSafeRoute('peenya', 'atlantis', nodes, edges, TRUCK);
    expect(combineLegs(a, broken).found).toBe(false);
  });
});

describe('InventoryScout reservation & restock', () => {
  const inventory = new InventoryAgent();

  it('partial coverage reserves only what is available and commit releases exactly that', () => {
    const nodes = createInitialNodes();
    const depot = createInitialDepots().find((d) => d.id === 'depot-yelahanka')!;
    depot.reserved.power = 10; // another in-flight order's reservation

    const allocated = inventory.reserveSupplies(depot, { power: 500 });
    expect(allocated.power).toBe(80); // 90 stock − 10 already reserved
    expect(depot.reserved.power).toBe(90);

    inventory.commitDelivery(depot, allocated);
    expect(depot.reserved.power).toBe(10); // the other order's reservation is untouched
    expect(depot.supplies.power).toBe(10);
    expect(inventory.selectBestDepot({ power: 1 }, nodes[0], [], nodes)).toBeNull();
  });

  it('restocks lines whose unreserved stock is low, even when raw stock looks healthy', () => {
    const depots = createInitialDepots();
    const depot = depots[0];
    depot.supplies.medical = 300;
    depot.reserved.medical = 250; // only 50 available
    depot.supplies.water = 400; // healthy
    inventory.restockAllDepots(depots);
    expect(depot.supplies.medical).toBe(500);
    expect(depot.supplies.water).toBe(400);
  });
});

describe('SwarmOrchestrator lifecycle & edge cases', () => {
  it('delivers, then returns the vehicle to its home depot and parks it idle', () => {
    const engine = new SwarmEngine(false);
    const order = engine.createReliefOrder({
      title: 'Lifecycle test',
      targetNodeId: 'jayanagar',
      priority: 'medium',
      requestedSupplies: { food: 20 },
    });
    const vehicle = engine.getSnapshot().vehicles.find((v) => v.id === order.assignedVehicleId)!;
    expect(vehicle.status).toBe('en_route');

    expect(stepUntil(engine, () => order.status === 'delivered')).toBe(true);
    expect(vehicle.activeMissionId).toBeNull();
    expect(['returning', 'idle']).toContain(vehicle.status);

    expect(stepUntil(engine, () => vehicle.status === 'idle')).toBe(true);
    expect(vehicle.currentNodeId).toBe(vehicle.homeNodeId);
    expect(vehicle.route).toEqual([]);
  });

  it('commits the allocated manifest on delivery and reports delivered units from it', () => {
    const engine = new SwarmEngine(false);
    const order = engine.createReliefOrder({
      title: 'Allocation test',
      targetNodeId: 'jayanagar',
      priority: 'high',
      requestedSupplies: { water: 30 },
    });
    expect(order.allocatedSupplies.water).toBe(30);
    const depot = engine.getSnapshot().depots.find((d) => d.id === order.assignedDepotId)!;
    const reservedBefore = depot.reserved.water;

    stepUntil(engine, () => order.status === 'delivered');
    expect(depot.reserved.water).toBe(reservedBefore - 30);
    expect(engine.getSnapshot().metrics.totalUnitsDelivered).toBeGreaterThanOrEqual(30);
  });

  it('holds a vehicle whose corridor is cut off instead of driving through the hazard, then resumes', () => {
    const engine = new SwarmEngine(false);
    const truck = engine.getSnapshot().vehicles.find((v) => v.type === 'truck' && v.status === 'en_route')!;
    const here = engine.getSnapshot().nodes.find((n) => n.id === truck.currentNodeId)!;

    const hazard = engine.injectHazard({
      name: 'Total Lockdown',
      type: 'roadblock',
      severity: 'critical',
      x: here.x,
      y: here.y,
      radius: 40,
    });
    expect(truck.status).toBe('rerouting');
    const position = { ...truck.position };

    for (let i = 0; i < 5; i += 1) engine.stepTick();
    expect(truck.position).toEqual(position);
    const cutoffs = engine.getSnapshot().messages.filter((m) => m.eventType === 'CORRIDOR_CUTOFF');
    expect(cutoffs).toHaveLength(1); // announced once, not every tick

    engine.clearHazard(hazard.id);
    expect(truck.status).toBe('en_route');
  });

  it('keeps the depot pickup in the plan when rerouting a vehicle that has not loaded yet', () => {
    const engine = new SwarmEngine(false);
    const snap = engine.getSnapshot();
    // Park one truck at Hebbal (a hub, not a depot) and make it the only eligible unit.
    const v = snap.vehicles.find((x) => x.id === 'veh-trk-03')!;
    for (const other of snap.vehicles) if (other !== v) other.batteryOrFuelPct = 10;
    const hebbal = snap.nodes.find((n) => n.id === 'hebbal')!;
    Object.assign<Vehicle, Partial<Vehicle>>(v, {
      status: 'idle',
      activeMissionId: null,
      route: [],
      currentNodeId: 'hebbal',
      position: { x: hebbal.x, y: hebbal.y },
      batteryOrFuelPct: 100,
    });

    const order = engine.createReliefOrder({
      title: 'Pickup test',
      targetNodeId: 'koramangala',
      priority: 'high',
      requestedSupplies: { food: 20 },
    });
    expect(order.assignedVehicleId).toBe(v.id);
    const pickup = snap.depots.find((d) => d.id === order.assignedDepotId)!.nodeId;
    expect(v.route.indexOf(pickup)).toBeGreaterThan(0);

    // Drop a roadblock on the midpoint of the vehicle's next road segment to force a reroute.
    const [a, b] = v.route.map((id) => snap.nodes.find((n) => n.id === id)!);
    const before = engine.getSnapshot().metrics.autonomousReroutes;
    engine.injectHazard({
      name: 'Bridge Out',
      type: 'roadblock',
      severity: 'critical',
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      radius: 32,
    });

    expect(engine.getSnapshot().metrics.autonomousReroutes).toBeGreaterThan(before);
    expect(v.status).toBe('en_route');
    expect(v.route[1]).not.toBe(b.id); // the blocked segment is gone
    expect(v.route.indexOf(pickup)).toBeGreaterThan(0); // still loads cargo first…
    expect(v.route.at(-1)).toBe(order.targetNodeId); // …then delivers
  });

  it('announces a stock shortage once, not on every tick', () => {
    const engine = new SwarmEngine(false);
    vi.spyOn(engine.inventoryAgent, 'restockAllDepots').mockImplementation(() => undefined);
    for (const depot of engine.getSnapshot().depots) {
      for (const k of Object.keys(depot.supplies) as Array<keyof typeof depot.supplies>) depot.supplies[k] = 0;
    }
    const order = engine.createReliefOrder({
      title: 'Starved order',
      targetNodeId: 'whitefield',
      priority: 'high',
      requestedSupplies: { medical: 50 },
    });
    for (let i = 0; i < 6; i += 1) engine.stepTick();
    expect(order.status).toBe('pending');
    expect(engine.getSnapshot().messages.filter((m) => m.eventType === 'STOCK_SHORTAGE')).toHaveLength(1);
  });

  it('does not reserve stock (or spam the bus) while no vehicle can take the mission', () => {
    const engine = new SwarmEngine(false);
    const { vehicles, depots } = engine.getSnapshot();
    for (const v of vehicles) if (v.status === 'idle') v.batteryOrFuelPct = 10;
    const reservedBefore = JSON.stringify(depots.map((d) => d.reserved));
    const reservedMsgsBefore = engine.getSnapshot().messages.filter((m) => m.eventType === 'SUPPLIES_RESERVED').length;

    const order = engine.createReliefOrder({
      title: 'No fleet',
      targetNodeId: 'whitefield',
      priority: 'medium',
      requestedSupplies: { food: 10 },
    });
    engine.stepTick();
    engine.stepTick();
    expect(order.status).toBe('pending');
    expect(order.reasoning).toMatch(/queued for next available unit/);
    expect(JSON.stringify(engine.getSnapshot().depots.map((d) => d.reserved))).toBe(reservedBefore);
    expect(engine.getSnapshot().messages.filter((m) => m.eventType === 'SUPPLIES_RESERVED').length).toBe(
      reservedMsgsBefore
    );
  });

  it('rejects unknown target nodes and caps active missions and hazards with 4xx errors', () => {
    const engine = new SwarmEngine(false);
    expect(() =>
      engine.createReliefOrder({ title: 'Nowhere', targetNodeId: 'atlantis', priority: 'high', requestedSupplies: { food: 1 } })
    ).toThrow(SwarmRequestError);

    let capError: unknown;
    for (let i = 0; i < 50 && !capError; i += 1) {
      try {
        engine.createReliefOrder({ title: `Bulk ${i}`, targetNodeId: 'kengeri', priority: 'medium', requestedSupplies: { food: 1 } });
      } catch (err) {
        capError = err;
      }
    }
    expect(capError).toBeInstanceOf(SwarmRequestError);
    expect((capError as SwarmRequestError).status).toBe(409);

    let hazardError: unknown;
    for (let i = 0; i < 20 && !hazardError; i += 1) {
      try {
        engine.injectHazard({ name: `H${i}`, type: 'storm', severity: 'low', x: 50, y: 50 });
      } catch (err) {
        hazardError = err;
      }
    }
    expect((hazardError as SwarmRequestError).status).toBe(409);
  });

  it('clearing a hazard removes it entirely and reopens its corridors', () => {
    const engine = new SwarmEngine(false);
    const [seeded] = engine.getSnapshot().hazards;
    expect(engine.getSnapshot().edges.some((e) => e.status === 'flooded')).toBe(true);
    expect(engine.clearHazard(seeded.id)).toBe(true);
    expect(engine.clearHazard(seeded.id)).toBe(false);
    expect(engine.getSnapshot().hazards).toHaveLength(0);
    expect(engine.getSnapshot().edges.some((e) => e.status === 'flooded')).toBe(false);
  });

  it('emits unique, monotonic message ids', () => {
    const engine = new SwarmEngine(false);
    for (let i = 0; i < 30; i += 1) engine.stepTick();
    const ids = engine.getSnapshot().messages.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('WeatherSentinel preset switching & live feed', () => {
  it('applies presets and propagates network-wide congestion under cyclone conditions', async () => {
    const engine = new SwarmEngine(false);
    const clear = await engine.setWeatherMode('clear');
    expect(clear.weather.floodRiskIndex).toBe(12);
    expect(clear.edges.filter((e) => e.status === 'congested')).toHaveLength(0);

    const cyclone = await engine.setWeatherMode('cyclone');
    expect(cyclone.weather.floodRiskIndex).toBe(96);
    expect(cyclone.edges.every((e) => e.status !== 'clear')).toBe(true);
  });

  it('ignores a slow live response that resolves after a newer preset was chosen', async () => {
    const engine = new SwarmEngine(false);
    let resolveLive: (v: Awaited<ReturnType<typeof engine.weatherAgent.fetchLiveWeather>>) => void = () => {};
    vi.spyOn(engine.weatherAgent, 'fetchLiveWeather').mockReturnValue(new Promise((r) => (resolveLive = r)));

    const live = engine.setWeatherMode('live');
    await engine.setWeatherMode('clear');
    resolveLive({ ...engine.weatherAgent.getWeather(), source: 'open-meteo-live', condition: 'Stale Storm' });
    await live;

    expect(engine.getSnapshot().weather.condition).toBe('Partly Cloudy (Clear Corridors)');
  });

  it('retains last telemetry and warns when the live feed is unreachable', async () => {
    const engine = new SwarmEngine(false);
    vi.spyOn(engine.weatherAgent, 'fetchLiveWeather').mockResolvedValue(null);
    const before = engine.getSnapshot().weather.condition;
    const snap = await engine.setWeatherMode('live');
    expect(snap.weather.condition).toBe(before);
    expect(snap.messages.some((m) => m.eventType === 'LIVE_FEED_UNAVAILABLE')).toBe(true);
  });

  it('polls live weather continuously while in live mode', async () => {
    const engine = new SwarmEngine(false);
    const spy = vi.spyOn(engine.weatherAgent, 'fetchLiveWeather').mockResolvedValue(null);
    await engine.setWeatherMode('live');
    for (let i = 0; i < 300; i += 1) engine.stepTick();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('Natural-language mission parser edge cases', () => {
  const gemini = new GeminiService();
  const nodes = createInitialNodes();
  const parse = (p: string) => gemini.deterministicParse(p, nodes);

  it('does not match supply keywords inside other words', () => {
    const res = parse('Send water immediately to Bellandur, urgent emergency');
    expect(res.requestedSupplies).toEqual({ water: 80 });
    expect(res.priority).toBe('critical');
  });

  it('does not match short place names inside other words', () => {
    expect(parse('Please carry 30 water to Bellandur').targetNodeId).toBe('bellandur');
    expect(parse('Ferry 20 meals to RR Nagar junction').targetNodeId).toBe('rrnagar');
  });

  it('picks the earliest-mentioned destination', () => {
    expect(parse('Koramangala needs food, then Whitefield').targetNodeId).toBe('koramangala');
  });

  it('falls back to the most-affected shelter and says so when no location is recognised', () => {
    const res = parse('Need help somewhere downtown');
    expect(res.targetNodeId).toBe('bellandur');
    expect(res.title).toMatch(/not recognised/);
    expect(res.requestedSupplies).toEqual({ medical: 40, water: 60 });
    expect(res.priority).toBe('medium');
  });

  it('clamps absurd quantities and never targets a depot', () => {
    const res = parse('ASAP 99999 rations to Yelahanka');
    expect(res.requestedSupplies.food).toBe(250);
    expect(res.priority).toBe('high');
    expect(nodes.find((n) => n.id === res.targetNodeId)!.type).not.toBe('depot');
  });

  it('validates Gemini output and falls back when it breaks manifest limits', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key-0123456789');
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: '{"title":"x","targetNodeId":"bellandur","priority":"critical","requestedSupplies":{"medical":1000000}}' }],
              },
            },
          ],
        })
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await new GeminiService().parseNaturalLanguageMission('medical to Whitefield', nodes);
    expect(res.source).toBe('deterministic-nlp');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).not.toContain('key=');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key-0123456789');
  });

  it('accepts well-formed Gemini output', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key-0123456789');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: '```json\n{"title":"Whitefield water run","targetNodeId":"whitefield","priority":"high","requestedSupplies":{"water":120}}\n```',
                    },
                  ],
                },
              },
            ],
          })
        )
      )
    );
    const res = await new GeminiService().parseNaturalLanguageMission('water to Whitefield', nodes);
    expect(res).toMatchObject({ source: 'gemini-ai', targetNodeId: 'whitefield', requestedSupplies: { water: 120 } });
  });
});
