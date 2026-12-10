import { describe, it, expect } from 'vitest';
import { RoutingAgent } from '../src/agents/routingAgent.js';
import { InventoryAgent } from '../src/agents/inventoryAgent.js';
import { SwarmEngine } from '../src/agents/orchestratorAgent.js';
import {
  createInitialDepots,
  createInitialEdges,
  createInitialNodes,
} from '../src/data/bengaluruGrid.js';

describe('SafeRoutePathfinder (RoutingAgent)', () => {
  const routing = new RoutingAgent();

  it('finds an optimal clear route between depots and shelters', () => {
    const nodes = createInitialNodes();
    const edges = createInitialEdges();
    const res = routing.findSafeRoute('peenya', 'kengeri', nodes, edges, {
      type: 'truck',
      speedMultiplier: 1.0,
      canTraverseFlood: false,
      canBypassRoadblock: false,
    });

    expect(res.found).toBe(true);
    expect(res.path[0]).toBe('peenya');
    expect(res.path[res.path.length - 1]).toBe('kengeri');
    expect(res.distanceKm).toBeGreaterThan(0);
    expect(res.riskScore).toBeLessThan(30);
  });

  it('reroutes standard trucks around flooded corridors while drones can fly over', () => {
    const nodes = createInitialNodes();
    const edges = createInitialEdges();

    // Flood direct peenya <-> kengeri edge
    const direct = edges.find((e) => e.id === 'peenya__kengeri')!;
    direct.status = 'flooded';
    direct.hazardSeverity = 0.9;

    const truckRoute = routing.findSafeRoute('peenya', 'kengeri', nodes, edges, {
      type: 'truck',
      speedMultiplier: 1.0,
      canTraverseFlood: false,
      canBypassRoadblock: false,
    });

    expect(truckRoute.found).toBe(true);
    expect(truckRoute.path.length).toBeGreaterThan(2); // Must detour via rrnagar
    expect(truckRoute.avoidedHazards.length).toBeGreaterThan(0);

    const droneRoute = routing.findSafeRoute('peenya', 'kengeri', nodes, edges, {
      type: 'drone',
      speedMultiplier: 1.85,
      canTraverseFlood: true,
      canBypassRoadblock: true,
    });

    expect(droneRoute.found).toBe(true);
    expect(droneRoute.path).toEqual(['peenya', 'kengeri']);
  });

  it('allows amphibious vehicles to traverse flooded edges but not blocked roadblocks', () => {
    const nodes = createInitialNodes();
    const edges = createInitialEdges();

    // Flood every corridor entering kengeri
    for (const edge of edges) {
      if (edge.from === 'kengeri' || edge.to === 'kengeri') {
        edge.status = 'flooded';
      }
    }

    const truckCutOff = routing.findSafeRoute('peenya', 'kengeri', nodes, edges, {
      type: 'truck',
      speedMultiplier: 1.0,
      canTraverseFlood: false,
      canBypassRoadblock: false,
    });
    expect(truckCutOff.found).toBe(false);

    const ampFlood = routing.findSafeRoute('peenya', 'kengeri', nodes, edges, {
      type: 'amphibious',
      speedMultiplier: 0.9,
      canTraverseFlood: true,
      canBypassRoadblock: false,
    });
    expect(ampFlood.found).toBe(true);
    expect(ampFlood.path).toEqual(['peenya', 'kengeri']);

    // Blocking direct peenya__kengeri forces amphibious vehicle to detour
    const direct = edges.find((e) => e.id === 'peenya__kengeri')!;
    direct.status = 'blocked';
    const ampBlocked = routing.findSafeRoute('peenya', 'kengeri', nodes, edges, {
      type: 'amphibious',
      speedMultiplier: 0.9,
      canTraverseFlood: true,
      canBypassRoadblock: false,
    });
    expect(ampBlocked.found).toBe(true);
    expect(ampBlocked.path.length).toBeGreaterThan(2);
  });
});

describe('InventoryScout (InventoryAgent)', () => {
  const inventory = new InventoryAgent();

  it('selects the optimal regional depot and handles atomic reserve/commit lifecycle', () => {
    const nodes = createInitialNodes();
    const depots = createInitialDepots();
    const bellandur = nodes.find((n) => n.id === 'bellandur')!;

    const pick = inventory.selectBestDepot(
      { medical: 50, water: 100 },
      bellandur,
      depots,
      nodes
    );

    expect(pick).not.toBeNull();
    const depot = pick!.depot;
    const beforeMed = depot.supplies.medical;

    const allocated = inventory.reserveSupplies(depot, { medical: 50, water: 100 });
    expect(allocated.medical).toBe(50);
    expect(depot.reserved.medical).toBe(50);

    inventory.commitDelivery(depot, allocated);
    expect(depot.reserved.medical).toBe(0);
    expect(depot.supplies.medical).toBe(beforeMed - 50);
  });
});

describe('SwarmOrchestrator (Multi-Agent Simulation Engine)', () => {
  it('completes relief deliveries across simulation ticks', () => {
    const engine = new SwarmEngine(false);
    const initial = engine.getSnapshot();
    expect(initial.orders.length).toBeGreaterThanOrEqual(2);
    expect(initial.hazards.length).toBe(1);

    for (let i = 0; i < 45; i += 1) {
      engine.stepTick();
    }

    const after = engine.getSnapshot();
    expect(after.metrics.deliveredOrders).toBeGreaterThanOrEqual(1);
    expect(after.metrics.totalUnitsDelivered).toBeGreaterThan(0);
  });

  it('autonomously reroutes active vehicles when a new hazard blocks their corridor', () => {
    const engine = new SwarmEngine(false);
    const snap = engine.getSnapshot();
    const activeTruck = snap.vehicles.find(
      (v) => v.type === 'truck' && v.status === 'en_route' && v.route.length >= 2
    );
    expect(activeTruck).toBeDefined();

    const fromNode = snap.nodes.find((n) => n.id === activeTruck!.route[0])!;
    const toNode = snap.nodes.find((n) => n.id === activeTruck!.route[1])!;
    const midX = Math.round((fromNode.x + toNode.x) / 2);
    const midY = Math.round((fromNode.y + toNode.y) / 2);

    engine.injectHazard({
      name: 'Sudden Bridge Collapse',
      type: 'roadblock',
      severity: 'critical',
      x: midX,
      y: midY,
      radius: 50,
    });

    const updated = engine.getSnapshot();
    expect(updated.metrics.autonomousReroutes).toBeGreaterThanOrEqual(1);
    expect(updated.messages.some((m) => m.eventType === 'AUTONOMOUS_REROUTE')).toBe(true);
  });

  it('parses natural-language emergency commands into structured dispatched orders', async () => {
    const engine = new SwarmEngine(false);
    const { order, parserSource } = await engine.createOrderFromNaturalLanguage(
      'Urgent SOS: deliver 40 medical kits and 80 water packs to Whitefield Relief Camp'
    );

    expect(parserSource).toBe('deterministic-nlp');
    expect(order.targetNodeId).toBe('whitefield');
    expect(order.priority).toBe('critical');
    expect(order.requestedSupplies.medical).toBe(40);
    expect(order.requestedSupplies.water).toBe(80);
  });
});
