import crypto from 'node:crypto';
import type {
  AgentMessage,
  AgentRole,
  HazardType,
  HazardZone,
  MapNode,
  OrderPriority,
  OrderStatus,
  ReliefOrder,
  RoadEdge,
  Severity,
  SupplierDepot,
  SupplyType,
  SwarmMetrics,
  SwarmSnapshot,
  TheaterId,
  Vehicle,
  WeatherTelemetry,
} from '../types.js';
import {
  createInitialDepots,
  createInitialEdges,
  createInitialNodes,
  createInitialVehicles,
} from '../data/bengaluruGrid.js';
import {
  createIndiaDepots,
  createIndiaEdges,
  createIndiaNodes,
  createIndiaVehicles,
} from '../data/indiaGrid.js';
import { SwarmRequestError } from '../schemas.js';
import { WeatherAgent, type WeatherPreset } from './weatherAgent.js';
import { InventoryAgent } from './inventoryAgent.js';
import { combineLegs, RoutingAgent, type RouteResult } from './routingAgent.js';
import { FleetAgent } from './fleetAgent.js';
import { GeminiService } from './geminiService.js';

export interface CreateOrderInput {
  title: string;
  targetNodeId: string;
  priority: OrderPriority;
  requestedSupplies: Partial<Record<SupplyType, number>>;
}

export interface CreateHazardInput {
  name: string;
  type: HazardType;
  severity: Severity;
  x: number;
  y: number;
  radius?: number;
}

type Listener = (snapshot: SwarmSnapshot) => void;

const TICK_MS = 900;
const MAX_ACTIVE_ORDERS = 40;
const MAX_STORED_ORDERS = 60;
const MAX_ACTIVE_HAZARDS = 12;
const MAX_MESSAGES = 120;
const LIVE_WEATHER_POLL_TICKS = 300; // ~4.5 min: Open-Meteo refreshes "current" every 15 min
const ACTIVE_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set(['pending', 'assigned', 'in_transit', 'rerouted']);
const SHORTAGE_REASON = 'Awaiting regional depot replenishment for requested manifest.';
const NO_VEHICLE_REASON =
  'All compatible vehicles currently deployed or corridors blocked; queued for next available unit.';

const sumUnits = (supplies: Partial<Record<SupplyType, number>>) =>
  Object.values(supplies).reduce<number>((sum, v) => sum + (v ?? 0), 0);

/**
 * SwarmOrchestrator & Multi-Agent Simulation Engine
 * Coordinates WeatherSentinel, InventoryScout, SafeRoutePathfinder, and FleetDispatcher
 * over an autonomous pub/sub decision loop.
 */
export class SwarmEngine {
  readonly weatherAgent = new WeatherAgent();
  readonly inventoryAgent = new InventoryAgent();
  readonly routingAgent = new RoutingAgent();
  readonly fleetAgent = new FleetAgent(this.routingAgent);
  readonly geminiService = new GeminiService();

  private nodes: MapNode[] = [];
  private edges: RoadEdge[] = [];
  private hazards: HazardZone[] = [];
  private depots: SupplierDepot[] = [];
  private vehicles: Vehicle[] = [];
  private orders: ReliefOrder[] = [];
  private messages: AgentMessage[] = [];
  private readonly listeners = new Set<Listener>();

  private theater: TheaterId = 'bengaluru';
  private tick = 0;
  private running = true;
  private speedMultiplier = 1;
  private autonomousReroutes = 0;
  private messageSeq = 0;
  private weatherMode: WeatherPreset = 'monsoon';
  private weatherSeq = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(autoStart = false, initialTheater: TheaterId = 'bengaluru') {
    this.theater = initialTheater;
    this.resetSimulation(false);
    if (autoStart) this.startLoop();
  }

  setTheater(theater: TheaterId): SwarmSnapshot {
    this.theater = theater;
    return this.resetSimulation(true);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  startLoop(): void {
    if (this.timer) return;
    this.running = true;
    this.timer = setInterval(() => {
      if (this.running) this.stepTick();
    }, TICK_MS);
  }

  stopLoop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
  }

  setRunning(running: boolean): SwarmSnapshot {
    this.running = running;
    this.broadcast();
    return this.getSnapshot();
  }

  setSpeed(multiplier: number): SwarmSnapshot {
    this.speedMultiplier = Math.max(0.5, Math.min(4, multiplier));
    this.broadcast();
    return this.getSnapshot();
  }

  resetSimulation(emit = true): SwarmSnapshot {
    this.tick = 0;
    this.autonomousReroutes = 0;
    const isIndia = this.theater === 'india';
    this.nodes = isIndia ? createIndiaNodes() : createInitialNodes();
    this.edges = isIndia ? createIndiaEdges() : createInitialEdges();
    this.depots = isIndia ? createIndiaDepots() : createInitialDepots();
    this.vehicles = isIndia ? createIndiaVehicles(this.nodes) : createInitialVehicles(this.nodes);
    this.hazards = [];
    this.orders = [];
    this.messages = [];
    this.weatherMode = 'monsoon';
    this.weatherSeq += 1; // invalidate any in-flight live weather fetch
    this.weatherAgent.applyWeatherPreset('monsoon', this.theater);

    if (isIndia) {
      // Seed cyclone/flood corridor near Odisha / East Coast on the Pan-India grid
      const bhub = this.nodes.find((n) => n.id === 'bhubaneswar');
      this.injectHazard(
        {
          name: 'Bay of Bengal Cyclone Surge',
          type: 'flood',
          severity: 'high',
          x: bhub ? bhub.x - 15 : 610,
          y: bhub ? bhub.y + 10 : 350,
          radius: 68,
        },
        false
      );

      this.logMessage(
        'SwarmOrchestrator',
        'ALL',
        'SWARM_ONLINE',
        'info',
        `AEGIS National 5-Agent Swarm initialized across ${this.nodes.length} Indian cities, ${this.depots.length} NDRF depots, and ${this.vehicles.length} autonomous vehicles.`,
        99
      );

      this.createReliefOrder(
        {
          title: 'Bhubaneswar Cyclone Camp — Urgent Medical & Water',
          targetNodeId: 'bhubaneswar',
          priority: 'critical',
          requestedSupplies: { medical: 55, water: 110, rescue: 30 },
        },
        false
      );
      this.createReliefOrder(
        {
          title: 'Mumbai Coastal Shelter — Food & Power Backup',
          targetNodeId: 'mumbai',
          priority: 'high',
          requestedSupplies: { food: 90, water: 70, power: 35 },
        },
        false
      );
    } else {
      // Seed one active hazard near Silk Board / Bellandur so judges see live hazard avoidance immediately
      this.injectHazard(
        { name: 'Silk Board Flash Flood', type: 'flood', severity: 'high', x: 615, y: 470, radius: 64 },
        false
      );

      this.logMessage(
        'SwarmOrchestrator',
        'ALL',
        'SWARM_ONLINE',
        'info',
        `AEGIS 5-Agent Swarm initialized across ${this.nodes.length} Bengaluru sectors, ${this.depots.length} regional depots, and ${this.vehicles.length} autonomous vehicles.`,
        99
      );

      this.createReliefOrder(
        {
          title: 'Bellandur Flood Shelter — Urgent Medical & Water',
          targetNodeId: 'bellandur',
          priority: 'critical',
          requestedSupplies: { medical: 45, water: 90, rescue: 20 },
        },
        false
      );
      this.createReliefOrder(
        {
          title: 'Kengeri / SVYASA Shelter — Food & Power Backup',
          targetNodeId: 'kengeri',
          priority: 'high',
          requestedSupplies: { food: 80, water: 60, power: 25 },
        },
        false
      );
    }

    if (emit) this.broadcast();
    return this.getSnapshot();
  }

  async setWeatherMode(preset: WeatherPreset): Promise<SwarmSnapshot> {
    const seq = ++this.weatherSeq;
    this.weatherMode = preset;

    let weather: WeatherTelemetry;
    if (preset === 'live') {
      const live = await this.weatherAgent.fetchLiveWeather(this.theater);
      if (seq !== this.weatherSeq) return this.getSnapshot(); // superseded by a newer weather command
      if (!live) {
        this.logMessage(
          'WeatherSentinel',
          'SwarmOrchestrator',
          'LIVE_FEED_UNAVAILABLE',
          'warning',
          'Live weather feed unreachable — retaining last known telemetry and retrying on the next poll.',
          80
        );
      }
      weather = live ? this.weatherAgent.setWeather(live) : this.weatherAgent.getWeather();
    } else {
      weather = this.weatherAgent.applyWeatherPreset(preset, this.theater);
    }

    this.weatherAgent.applyHazardsToNetwork(this.nodes, this.edges, this.hazards);
    this.logMessage(
      'WeatherSentinel',
      'SwarmOrchestrator',
      'WEATHER_TELEMETRY_UPDATED',
      weather.floodRiskIndex >= 75 ? 'warning' : 'info',
      `Weather synced (${weather.source}): ${weather.condition}, ${weather.precipitationMm} mm/h rain, wind ${weather.windSpeedKmh} km/h, flood risk ${weather.floodRiskIndex}/100.`,
      95,
      { floodRiskIndex: weather.floodRiskIndex, source: weather.source }
    );

    if (weather.floodRiskIndex >= 85) {
      this.inventoryAgent.restockAllDepots(this.depots);
      this.logMessage(
        'WeatherSentinel',
        'InventoryScout',
        'PREDICTIVE_RESTAGE',
        'warning',
        `Severe flood risk (${weather.floodRiskIndex}/100) detected — proactively pre-staging regional depot reserves ahead of surge demand.`,
        94,
        { floodRiskIndex: weather.floodRiskIndex }
      );
    }

    this.evaluateActiveFleetReroutes();
    this.broadcast();
    return this.getSnapshot();
  }

  injectHazard(input: CreateHazardInput, emit = true): HazardZone {
    if (this.hazards.length >= MAX_ACTIVE_HAZARDS) {
      throw new SwarmRequestError(
        `Hazard limit reached (${MAX_ACTIVE_HAZARDS} active). Clear a hazard before injecting another.`,
        409
      );
    }

    const hazard: HazardZone = {
      id: `haz-${crypto.randomUUID().slice(0, 8)}`,
      name: input.name,
      type: input.type,
      severity: input.severity,
      x: Math.max(20, Math.min(980, input.x)),
      y: Math.max(20, Math.min(620, input.y)),
      radius: Math.max(32, Math.min(130, input.radius ?? 62)),
      affectedEdgeIds: [],
      createdAt: new Date().toISOString(),
      active: true,
    };

    this.hazards.push(hazard);
    this.weatherAgent.applyHazardsToNetwork(this.nodes, this.edges, this.hazards);

    this.logMessage(
      'WeatherSentinel',
      'SafeRoutePathfinder',
      'HAZARD_DETECTED',
      input.severity === 'critical' || input.severity === 'high' ? 'critical' : 'warning',
      `${hazard.name} (${hazard.type.toUpperCase()} / ${hazard.severity}) detected — ${hazard.affectedEdgeIds.length} road corridor(s) marked unsafe.`,
      96,
      { hazardId: hazard.id, affectedEdges: hazard.affectedEdgeIds.length }
    );

    this.evaluateActiveFleetReroutes();
    if (emit) this.broadcast();
    return hazard;
  }

  clearHazard(hazardId: string): boolean {
    const index = this.hazards.findIndex((h) => h.id === hazardId);
    if (index === -1) return false;
    const [target] = this.hazards.splice(index, 1);
    target.active = false;
    this.weatherAgent.applyHazardsToNetwork(this.nodes, this.edges, this.hazards);

    this.logMessage(
      'WeatherSentinel',
      'ALL',
      'HAZARD_CLEARED',
      'success',
      `Hazard "${target.name}" cleared — corridors reopened for standard dispatch.`,
      97
    );
    this.evaluateActiveFleetReroutes(); // releases vehicles held at a cut-off corridor
    this.broadcast();
    return true;
  }

  createReliefOrder(input: CreateOrderInput, emit = true): ReliefOrder {
    const targetNode = this.nodes.find((n) => n.id === input.targetNodeId);
    if (!targetNode) {
      throw new SwarmRequestError(`Unknown target node: ${input.targetNodeId}`, 400);
    }
    if (this.orders.filter((o) => ACTIVE_ORDER_STATUSES.has(o.status)).length >= MAX_ACTIVE_ORDERS) {
      throw new SwarmRequestError(
        `Swarm at capacity (${MAX_ACTIVE_ORDERS} active missions). Retry once deliveries complete.`,
        409
      );
    }

    const requestedTotal = sumUnits(input.requestedSupplies);
    const activeCount = this.orders.filter((o) => ACTIVE_ORDER_STATUSES.has(o.status)).length;
    const maxFleetCapacity = Math.max(...this.vehicles.map((v) => v.capacityUnits));

    // Autonomous Split-Convoy: if a massive SOS exceeds any single vehicle's capacity,
    // split it into two coordinated convoy legs across the swarm.
    if (requestedTotal > maxFleetCapacity && activeCount + 2 <= MAX_ACTIVE_ORDERS) {
      const [legA, legB] = this.splitManifestForConvoy(input.requestedSupplies, maxFleetCapacity);
      if (sumUnits(legA) > 0 && sumUnits(legB) > 0) {
        this.logMessage(
          'SwarmOrchestrator',
          'InventoryScout',
          'CONVOY_SPLIT_DISPATCH',
          'warning',
          `Manifest (${requestedTotal}u) exceeds max single-unit capacity (${maxFleetCapacity}u) — splitting "${input.title}" into 2 coordinated swarm convoy legs.`,
          97,
          { totalUnits: requestedTotal, legAUnits: sumUnits(legA), legBUnits: sumUnits(legB) }
        );
        const primary = this.createReliefOrder(
          {
            title: `${input.title} [Convoy 1/2]`,
            targetNodeId: input.targetNodeId,
            priority: input.priority,
            requestedSupplies: legA,
          },
          false
        );
        this.createReliefOrder(
          {
            title: `${input.title} [Convoy 2/2]`,
            targetNodeId: input.targetNodeId,
            priority: input.priority,
            requestedSupplies: legB,
          },
          false
        );
        if (emit) this.broadcast();
        return primary;
      }
    }

    const now = new Date().toISOString();
    const order: ReliefOrder = {
      id: `ord-${crypto.randomUUID().slice(0, 8)}`,
      title: input.title,
      targetNodeId: targetNode.id,
      targetName: targetNode.name,
      priority: input.priority,
      requestedSupplies: input.requestedSupplies,
      allocatedSupplies: {},
      totalUnits: sumUnits(input.requestedSupplies),
      status: 'pending',
      assignedDepotId: null,
      assignedDepotName: null,
      assignedVehicleId: null,
      assignedVehicleCallsign: null,
      routeNodeIds: [],
      routeDistanceKm: 0,
      etaMinutes: 0,
      riskScore: 0,
      rerouteCount: 0,
      createdAt: now,
      updatedAt: now,
      reasoning: 'Queued for autonomous swarm negotiation.',
    };

    this.orders.unshift(order);
    if (this.orders.length > MAX_STORED_ORDERS) {
      // Keep every active mission; drop the oldest finished ones so memory stays bounded.
      this.orders = this.orders.filter((o, i) => i < MAX_STORED_ORDERS || ACTIVE_ORDER_STATUSES.has(o.status));
    }

    this.logMessage(
      'SwarmOrchestrator',
      'InventoryScout',
      'SOS_ORDER_RECEIVED',
      input.priority === 'critical' ? 'critical' : 'warning',
      `New ${input.priority.toUpperCase()} relief request "${order.title}" (${order.totalUnits} units) → negotiating regional suppliers.`,
      98,
      { orderId: order.id, target: targetNode.name }
    );

    this.attemptDispatchOrder(order);
    if (emit) this.broadcast();
    return order;
  }

  async createOrderFromNaturalLanguage(prompt: string): Promise<{
    order: ReliefOrder;
    parserSource: 'gemini-ai' | 'deterministic-nlp';
  }> {
    const parsed = await this.geminiService.parseNaturalLanguageMission(prompt, this.nodes);
    this.logMessage(
      'SwarmOrchestrator',
      'InventoryScout',
      'NL_COMMAND_PARSED',
      'info',
      `Parsed command via ${parsed.source}: "${parsed.title}" (${parsed.priority.toUpperCase()}).`,
      parsed.source === 'gemini-ai' ? 96 : 91
    );
    const order = this.createReliefOrder({
      title: parsed.title,
      targetNodeId: parsed.targetNodeId,
      priority: parsed.priority,
      requestedSupplies: parsed.requestedSupplies,
    });
    return { order, parserSource: parsed.source };
  }

  /**
   * Scans live regional weather across all cities, uses Gemini AI to identify active flood risk,
   * alerts the highest-risk area, maps the flood zone, and autonomously deploys relief from the nearest help center.
   */
  async runAiFloodScanAndDeploy() {
    const reports = await this.weatherAgent.scanRegionalWeather(this.nodes);
    const decision = await this.geminiService.analyzeFloodAndDispatch(reports, this.nodes, this.depots);
    const targetNode = this.nodes.find((n) => n.id === decision.targetNodeId);

    this.logMessage(
      'WeatherSentinel',
      'SwarmOrchestrator',
      'AI_FLOOD_SCAN',
      'warning',
      `Live ${decision.weatherProvider} scan across ${reports.length} sectors complete. Highest flood risk: ${decision.targetName} (${decision.floodRiskIndex}/100).`,
      96,
      { topRiskCities: decision.topRiskCities }
    );

    this.logMessage(
      'SwarmOrchestrator',
      'ALL',
      'AI_AREA_ALERT',
      'critical',
      decision.alertMessage,
      decision.analysisSource === 'gemini-ai' ? 97 : 93,
      { targetNodeId: decision.targetNodeId, nearestDepot: decision.nearestDepotName }
    );

    // Inject a live flood hazard near the detected flood city if one is not already active nearby
    if (targetNode) {
      const hasNearby = this.hazards.some(
        (h) => Math.hypot(h.x - targetNode.x, h.y - targetNode.y) < 55
      );
      if (!hasNearby && this.hazards.length < MAX_ACTIVE_HAZARDS) {
        this.injectHazard(
          {
            name: `${targetNode.name.split(/\s+/)[0]} Live Flood Alert`,
            type: 'flood',
            severity: decision.severity,
            x: targetNode.x,
            y: targetNode.y,
            radius: 56,
          },
          false
        );
      }
    }

    const order = this.createReliefOrder(
      {
        title: `AI Flood Auto-Deploy → ${decision.targetName}`,
        targetNodeId: decision.targetNodeId,
        priority: decision.severity === 'critical' ? 'critical' : 'high',
        requestedSupplies: decision.recommendedSupplies,
      },
      true
    );

    return { decision, order, state: this.getSnapshot() };
  }

  stepTick(): SwarmSnapshot {
    this.tick += 1;

    // 1. Continuous weather tracking while in live mode
    if (this.weatherMode === 'live' && this.tick % LIVE_WEATHER_POLL_TICKS === 0) {
      this.setWeatherMode('live').catch((err: unknown) => console.error('[AEGIS-SWARM] Live weather poll failed', err));
    }

    // 2. Retry vehicles holding at a cut-off corridor, then dispatch pending orders
    if (this.vehicles.some((v) => v.status === 'rerouting')) this.evaluateActiveFleetReroutes();
    for (const order of this.orders) {
      if (order.status === 'pending') this.attemptDispatchOrder(order);
    }

    // 3. Advance moving vehicles in O(1) per unit using pre-indexed Maps; recharge idle ones
    const nodeIndex = new Map(this.nodes.map((n) => [n.id, n]));
    const edgeIndex = new Map(
      this.edges.map((e) => [e.from < e.to ? `${e.from}|${e.to}` : `${e.to}|${e.from}`, e])
    );
    for (const vehicle of this.vehicles) {
      if (vehicle.status === 'idle') {
        vehicle.batteryOrFuelPct = Math.min(100, Number((vehicle.batteryOrFuelPct + 1.5).toFixed(1)));
        continue;
      }
      if (!this.fleetAgent.advanceVehicle(vehicle, this.nodes, this.edges, this.speedMultiplier, nodeIndex, edgeIndex)) continue;

      if (vehicle.status === 'en_route' && vehicle.activeMissionId) {
        this.completeOrderDelivery(vehicle);
      } else if (vehicle.status === 'returning') {
        this.parkVehicle(vehicle);
      }
    }

    // 4. Periodic regional restock
    if (this.tick % 25 === 0) this.inventoryAgent.restockAllDepots(this.depots);

    this.broadcast();
    return this.getSnapshot();
  }

  getSnapshot(): SwarmSnapshot {
    return {
      theater: this.theater,
      tick: this.tick,
      running: this.running,
      speedMultiplier: this.speedMultiplier,
      weather: this.weatherAgent.getWeather(),
      nodes: this.nodes,
      edges: this.edges,
      hazards: this.hazards,
      depots: this.depots,
      vehicles: this.vehicles,
      orders: this.orders.slice(0, 24),
      messages: this.messages.slice(0, 60),
      metrics: this.computeMetrics(),
      geminiEnabled: this.geminiService.isEnabled(),
    };
  }

  /** Records why an order is waiting; announces only on change so the agent bus is not flooded every tick. */
  private holdOrder(order: ReliefOrder, reason: string, announce?: () => void): void {
    if (order.reasoning === reason) return;
    order.reasoning = reason;
    order.updatedAt = new Date().toISOString();
    announce?.();
  }

  private attemptDispatchOrder(order: ReliefOrder): void {
    const targetNode = this.nodes.find((n) => n.id === order.targetNodeId);
    if (!targetNode) return;

    const depotPick = this.inventoryAgent.selectBestDepot(order.requestedSupplies, targetNode, this.depots, this.nodes);
    if (!depotPick) {
      this.holdOrder(order, SHORTAGE_REASON, () =>
        this.logMessage(
          'InventoryScout',
          'SwarmOrchestrator',
          'STOCK_SHORTAGE',
          'warning',
          `No single depot has >=50% stock for "${order.title}". Triggering emergency restock.`,
          90
        )
      );
      this.inventoryAgent.restockAllDepots(this.depots);
      return;
    }

    // Pick the vehicle before reserving so a fleet-saturated order never churns reservations.
    const assignment = this.fleetAgent.selectBestVehicle(
      depotPick.depot.nodeId,
      targetNode.id,
      order.totalUnits,
      order.priority,
      this.vehicles,
      this.nodes,
      this.edges
    );
    if (!assignment) {
      this.holdOrder(order, NO_VEHICLE_REASON);
      return;
    }

    const allocated = this.inventoryAgent.reserveSupplies(depotPick.depot, order.requestedSupplies);
    this.logMessage(
      'InventoryScout',
      'SafeRoutePathfinder',
      'SUPPLIES_RESERVED',
      'info',
      depotPick.reasoning,
      95,
      { depotId: depotPick.depot.id, allocated }
    );

    const { vehicle, routeToTarget, fullRoute } = assignment;
    vehicle.status = 'en_route';
    vehicle.activeMissionId = order.id;
    vehicle.route = fullRoute;
    vehicle.routeSegmentIndex = 0;
    vehicle.segmentProgress = 0;

    Object.assign(order, {
      status: 'in_transit',
      allocatedSupplies: allocated,
      assignedDepotId: depotPick.depot.id,
      assignedDepotName: depotPick.depot.name,
      assignedVehicleId: vehicle.id,
      assignedVehicleCallsign: vehicle.callsign,
      routeNodeIds: fullRoute,
      routeDistanceKm: routeToTarget.distanceKm,
      etaMinutes: routeToTarget.etaMinutes,
      riskScore: routeToTarget.riskScore,
      updatedAt: new Date().toISOString(),
      reasoning: `${depotPick.reasoning} ${routeToTarget.reasoning}`,
    } satisfies Partial<ReliefOrder>);

    this.logMessage(
      'SafeRoutePathfinder',
      'FleetDispatcher',
      'SAFE_ROUTE_LOCKED',
      'info',
      routeToTarget.reasoning,
      97,
      { path: fullRoute, riskScore: routeToTarget.riskScore }
    );
    this.logMessage('FleetDispatcher', 'SwarmOrchestrator', 'VEHICLE_DISPATCHED', 'success', assignment.reasoning, 98, {
      vehicleId: vehicle.id,
      orderId: order.id,
    });

    // Vehicle already parked at a depot that is also the destination: hand over immediately.
    if (fullRoute.length < 2) this.completeOrderDelivery(vehicle);
  }

  /**
   * Route for a vehicle on a mission from where it stands now. If it has not yet reached
   * the supplier depot, the new route must still pass through the depot to pick up the cargo.
   */
  private planMissionRoute(vehicle: Vehicle, order: ReliefOrder): RouteResult {
    const depotNodeId = this.depots.find((d) => d.id === order.assignedDepotId)?.nodeId;
    const findRoute = (from: string, to: string) =>
      this.routingAgent.findSafeRoute(from, to, this.nodes, this.edges, vehicle);

    if (depotNodeId !== undefined && vehicle.route.indexOf(depotNodeId) > vehicle.routeSegmentIndex) {
      return combineLegs(findRoute(vehicle.currentNodeId, depotNodeId), findRoute(depotNodeId, order.targetNodeId));
    }
    return findRoute(vehicle.currentNodeId, order.targetNodeId);
  }

  private evaluateActiveFleetReroutes(): void {
    for (const vehicle of this.vehicles) {
      const held = vehicle.status === 'rerouting';
      if (!held && !this.fleetAgent.needsReroute(vehicle, this.edges)) continue;

      const order = vehicle.activeMissionId
        ? this.orders.find((o) => o.id === vehicle.activeMissionId)
        : undefined;
      const newRoute = order
        ? this.planMissionRoute(vehicle, order)
        : this.routingAgent.findSafeRoute(vehicle.currentNodeId, vehicle.homeNodeId, this.nodes, this.edges, vehicle);

      const node = this.nodes.find((n) => n.id === vehicle.currentNodeId);
      if (node) vehicle.position = { x: node.x, y: node.y }; // fall back to the last junction passed
      vehicle.segmentProgress = 0;

      if (!newRoute.found) {
        // Attempt autonomous swarm handoff to an idle aerial/flood-capable unit when a ground vehicle is cut off
        if (order && !vehicle.canBypassRoadblock && this.tryAutonomousCutoffHandoff(vehicle, order)) {
          continue;
        }
        if (held) continue; // still cut off; already announced
        vehicle.status = 'rerouting'; // hold position instead of driving into the hazard
        if (order) this.holdOrder(order, `CORRIDOR CUT OFF: ${vehicle.callsign} holding at ${vehicle.currentNodeId} until a safe path reopens.`);
        this.logMessage(
          'FleetDispatcher',
          'SwarmOrchestrator',
          'CORRIDOR_CUTOFF',
          'critical',
          `${vehicle.callsign} corridor cut off by hazard! Holding position & requesting drone/amphibious handoff.`,
          92,
          { vehicleId: vehicle.id }
        );
        continue;
      }

      vehicle.status = order ? 'en_route' : 'returning';
      vehicle.route = newRoute.path;
      vehicle.routeSegmentIndex = 0;
      this.autonomousReroutes += 1;

      if (order) {
        Object.assign(order, {
          status: 'rerouted',
          routeNodeIds: newRoute.path,
          routeDistanceKm: newRoute.distanceKm,
          etaMinutes: newRoute.etaMinutes,
          riskScore: newRoute.riskScore,
          rerouteCount: order.rerouteCount + 1,
          updatedAt: new Date().toISOString(),
          reasoning: `AUTONOMOUS REROUTE #${order.rerouteCount + 1}: ${newRoute.reasoning}`,
        } satisfies Partial<ReliefOrder>);
      }

      this.logMessage(
        'SafeRoutePathfinder',
        'FleetDispatcher',
        'AUTONOMOUS_REROUTE',
        'warning',
        `${vehicle.callsign} ${held ? 'resumed on a reopened corridor' : 'rerouted mid-transit around new hazard'}! ${newRoute.reasoning}`,
        96,
        { vehicleId: vehicle.id, newPath: newRoute.path }
      );

      if (newRoute.path.length < 2) {
        if (order) this.completeOrderDelivery(vehicle);
        else this.parkVehicle(vehicle);
      }
    }
  }

  private completeOrderDelivery(vehicle: Vehicle): void {
    const order = this.orders.find((o) => o.id === vehicle.activeMissionId);
    if (order) {
      const depot = this.depots.find((d) => d.id === order.assignedDepotId);
      if (depot) this.inventoryAgent.commitDelivery(depot, order.allocatedSupplies);
      order.status = 'delivered';
      order.deliveredAt = new Date().toISOString();
      order.updatedAt = order.deliveredAt;

      this.logMessage(
        'SwarmOrchestrator',
        'ALL',
        'DELIVERY_CONFIRMED',
        'success',
        `${vehicle.callsign} delivered ${sumUnits(order.allocatedSupplies)} relief units to ${order.targetName} (risk ${order.riskScore}/100, reroutes: ${order.rerouteCount}).`,
        99,
        { orderId: order.id, vehicleId: vehicle.id }
      );
    }

    vehicle.activeMissionId = null;
    const returnRoute = this.routingAgent.findSafeRoute(
      vehicle.currentNodeId,
      vehicle.homeNodeId,
      this.nodes,
      this.edges,
      vehicle
    );
    if (returnRoute.found && returnRoute.path.length > 1) {
      vehicle.status = 'returning';
      vehicle.route = returnRoute.path;
      vehicle.routeSegmentIndex = 0;
      vehicle.segmentProgress = 0;
    } else {
      this.parkVehicle(vehicle); // already home, or home unreachable: stay available where it is
    }
  }

  private parkVehicle(vehicle: Vehicle): void {
    vehicle.status = 'idle';
    vehicle.route = [];
    vehicle.routeSegmentIndex = 0;
    vehicle.segmentProgress = 0;
  }

  private logMessage(
    from: AgentRole,
    to: AgentRole | 'ALL',
    eventType: string,
    severity: AgentMessage['severity'],
    summary: string,
    confidence: number,
    details?: Record<string, unknown>
  ): void {
    this.messages.unshift({
      id: `msg-${(this.messageSeq += 1)}`, // monotonic: stable, collision-free React keys
      timestamp: new Date().toISOString(),
      from,
      to,
      eventType,
      severity,
      summary,
      details,
      confidence,
    });
    if (this.messages.length > MAX_MESSAGES) this.messages.length = MAX_MESSAGES;
  }

  private computeMetrics(): SwarmMetrics {
    const activeOrders = this.orders.filter((o) => ACTIVE_ORDER_STATUSES.has(o.status));
    const deliveredOrders = this.orders.filter((o) => o.status === 'delivered');
    const busyVehicles = this.vehicles.filter((v) => v.status !== 'idle').length;
    const avgRisk =
      activeOrders.length > 0 ? activeOrders.reduce((sum, o) => sum + o.riskScore, 0) / activeOrders.length : 8;

    return {
      activeOrders: activeOrders.length,
      deliveredOrders: deliveredOrders.length,
      totalUnitsDelivered: deliveredOrders.reduce((sum, o) => sum + sumUnits(o.allocatedSupplies), 0),
      autonomousReroutes: this.autonomousReroutes,
      activeHazards: this.hazards.length,
      fleetUtilizationPct: Math.round((busyVehicles / Math.max(1, this.vehicles.length)) * 100),
      avgEtaMinutes:
        activeOrders.length > 0
          ? Math.round(activeOrders.reduce((sum, o) => sum + o.etaMinutes, 0) / activeOrders.length)
          : 0,
      swarmEfficiencyScore: Math.max(
        55,
        Math.min(100, Math.round(98 - avgRisk * 0.35 + Math.min(8, deliveredOrders.length * 2)))
      ),
    };
  }

  /** Generates a structured After-Action Incident Report in Markdown for emergency ops export. */
  generateAfterActionReport(): { generatedAt: string; markdown: string; metrics: SwarmMetrics } {
    const snap = this.getSnapshot();
    const generatedAt = new Date().toISOString();
    const lines = [
      `# AEGIS Swarm — After-Action Emergency Logistics Report`,
      ``,
      `- **Generated:** ${generatedAt}`,
      `- **Simulation Tick:** T${snap.tick} (${snap.running ? 'RUNNING' : 'PAUSED'}, ${snap.speedMultiplier}x)`,
      `- **Weather Posture:** ${snap.weather.condition} (${snap.weather.precipitationMm} mm/h rain, ${snap.weather.windSpeedKmh} km/h wind, Flood Risk ${snap.weather.floodRiskIndex}/100, Source: ${snap.weather.source})`,
      ``,
      `## Operational KPIs`,
      `| Metric | Value |`,
      `|---|---|`,
      `| Active Missions | ${snap.metrics.activeOrders} |`,
      `| Deliveries Completed | ${snap.metrics.deliveredOrders} |`,
      `| Total Supply Units Delivered | ${snap.metrics.totalUnitsDelivered} |`,
      `| Autonomous Reroutes & Handoffs | ${snap.metrics.autonomousReroutes} |`,
      `| Active Hazard Zones | ${snap.metrics.activeHazards} |`,
      `| Fleet Utilization | ${snap.metrics.fleetUtilizationPct}% |`,
      `| Swarm Efficiency Score | ${snap.metrics.swarmEfficiencyScore}/100 |`,
      ``,
      `## Relief Missions (${snap.orders.length})`,
      ...snap.orders.map(
        (o) =>
          `- **[${o.status.toUpperCase()}]** ${o.title} (${o.totalUnits}u, priority: ${o.priority}) — Unit: ${o.assignedVehicleCallsign ?? 'Pending'}, Depot: ${o.assignedDepotName ?? 'Pending'}, Risk: ${o.riskScore}/100, Reroutes: ${o.rerouteCount}`
      ),
      ``,
      `## Active Hazard Zones (${snap.hazards.length})`,
      ...(snap.hazards.length > 0
        ? snap.hazards.map(
            (h) => `- **${h.name}** (${h.type.toUpperCase()} / ${h.severity}) — ${h.affectedEdgeIds.length} road corridors affected`
          )
        : [`- None currently active.`]),
      ``,
      `## Recent Multi-Agent Radio Transmissions (Last 10)`,
      ...snap.messages
        .slice(0, 10)
        .map((m) => `- \`${m.timestamp}\` **${m.from} → ${m.to}** [${m.eventType}] ${m.summary} (${m.confidence}%)`),
      ``,
    ];

    return { generatedAt, markdown: lines.join('\n'), metrics: snap.metrics };
  }

  private splitManifestForConvoy(
    manifest: Partial<Record<SupplyType, number>>,
    maxPerLeg: number
  ): [Partial<Record<SupplyType, number>>, Partial<Record<SupplyType, number>>] {
    const legA: Partial<Record<SupplyType, number>> = {};
    const legB: Partial<Record<SupplyType, number>> = {};
    let legATotal = 0;
    const priorityOrder: SupplyType[] = ['medical', 'rescue', 'water', 'food', 'power'];
    const targetHalf = Math.min(maxPerLeg, Math.ceil(sumUnits(manifest) / 2));

    for (const key of priorityOrder) {
      const qty = manifest[key] ?? 0;
      if (qty <= 0) continue;
      const room = Math.max(0, targetHalf - legATotal);
      const takeA = Math.min(qty, room);
      const takeB = qty - takeA;
      if (takeA > 0) {
        legA[key] = takeA;
        legATotal += takeA;
      }
      if (takeB > 0) {
        legB[key] = takeB;
      }
    }
    return [legA, legB];
  }

  private tryAutonomousCutoffHandoff(cutOffVehicle: Vehicle, order: ReliefOrder): boolean {
    const depotNodeId = this.depots.find((d) => d.id === order.assignedDepotId)?.nodeId;
    if (!depotNodeId) return false;

    const candidates = this.vehicles.filter(
      (v) =>
        v.id !== cutOffVehicle.id &&
        v.status === 'idle' &&
        v.batteryOrFuelPct >= 20 &&
        v.capacityUnits >= order.totalUnits &&
        (v.canBypassRoadblock || v.canTraverseFlood)
    );

    for (const rescue of candidates) {
      const toDepot = this.routingAgent.findSafeRoute(rescue.currentNodeId, depotNodeId, this.nodes, this.edges, rescue);
      const toTarget = this.routingAgent.findSafeRoute(depotNodeId, order.targetNodeId, this.nodes, this.edges, rescue);
      const combined = combineLegs(toDepot, toTarget);
      if (!combined.found) continue;

      // Release cut-off ground vehicle safely
      cutOffVehicle.activeMissionId = null;
      const retHome = this.routingAgent.findSafeRoute(
        cutOffVehicle.currentNodeId,
        cutOffVehicle.homeNodeId,
        this.nodes,
        this.edges,
        cutOffVehicle
      );
      if (retHome.found && retHome.path.length > 1) {
        cutOffVehicle.status = 'returning';
        cutOffVehicle.route = retHome.path;
        cutOffVehicle.routeSegmentIndex = 0;
      } else {
        this.parkVehicle(cutOffVehicle);
      }

      // Transfer mission to aerial/amphibious rescue unit
      rescue.status = 'en_route';
      rescue.activeMissionId = order.id;
      rescue.route = combined.path;
      rescue.routeSegmentIndex = 0;
      rescue.segmentProgress = 0;
      this.autonomousReroutes += 1;

      Object.assign(order, {
        status: 'rerouted',
        assignedVehicleId: rescue.id,
        assignedVehicleCallsign: rescue.callsign,
        routeNodeIds: combined.path,
        routeDistanceKm: combined.distanceKm,
        etaMinutes: combined.etaMinutes,
        riskScore: combined.riskScore,
        rerouteCount: order.rerouteCount + 1,
        updatedAt: new Date().toISOString(),
        reasoning: `AUTONOMOUS HANDOFF (${cutOffVehicle.callsign} → ${rescue.callsign}): ${combined.reasoning}`,
      } satisfies Partial<ReliefOrder>);

      this.logMessage(
        'SwarmOrchestrator',
        'FleetDispatcher',
        'SWARM_HANDOFF',
        'warning',
        `${cutOffVehicle.callsign} cut off — autonomously handed off "${order.title}" to ${rescue.callsign} (${rescue.type}) via safe corridor.`,
        97,
        { fromVehicle: cutOffVehicle.callsign, toVehicle: rescue.callsign, orderId: order.id }
      );
      return true;
    }

    return false;
  }

  private broadcast(): void {
    if (this.listeners.size === 0) return;
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // A broken client stream must never stall the simulation loop
      }
    }
  }
}
