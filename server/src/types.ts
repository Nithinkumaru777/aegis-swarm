export type SupplyType = 'medical' | 'water' | 'food' | 'rescue' | 'power';

export type NodeType = 'depot' | 'shelter' | 'hospital' | 'hub';

export type RoadStatus = 'clear' | 'congested' | 'flooded' | 'blocked';

export type HazardType = 'flood' | 'storm' | 'landslide' | 'roadblock';

export type Severity = 'low' | 'medium' | 'high' | 'critical';

export type VehicleType = 'truck' | 'drone' | 'amphibious';

export type VehicleStatus = 'idle' | 'en_route' | 'delivering' | 'returning' | 'rerouting';

export type OrderPriority = 'critical' | 'high' | 'medium';

export type OrderStatus =
  | 'pending'
  | 'assigned'
  | 'in_transit'
  | 'rerouted'
  | 'delivered'
  | 'failed';

export type AgentRole =
  | 'WeatherSentinel'
  | 'InventoryScout'
  | 'SafeRoutePathfinder'
  | 'FleetDispatcher'
  | 'SwarmOrchestrator';

export interface MapNode {
  id: string;
  name: string;
  type: NodeType;
  x: number;
  y: number;
  lat: number;
  lng: number;
  zone: string;
  populationAffected?: number;
}

export interface RoadEdge {
  id: string;
  from: string;
  to: string;
  distanceKm: number;
  baseSpeedKmh: number;
  status: RoadStatus;
  hazardSeverity: number; // 0 to 1
}

export interface HazardZone {
  id: string;
  name: string;
  type: HazardType;
  severity: Severity;
  x: number;
  y: number;
  radius: number;
  affectedEdgeIds: string[];
  createdAt: string;
  active: boolean;
}

export interface SupplierDepot {
  id: string;
  nodeId: string;
  name: string;
  supplies: Record<SupplyType, number>;
  reserved: Record<SupplyType, number>;
  reliabilityScore: number; // 0 to 100
}

export interface Vehicle {
  id: string;
  callsign: string;
  type: VehicleType;
  status: VehicleStatus;
  homeNodeId: string;
  currentNodeId: string;
  position: { x: number; y: number };
  batteryOrFuelPct: number;
  capacityUnits: number;
  speedMultiplier: number;
  canTraverseFlood: boolean;
  canBypassRoadblock: boolean;
  activeMissionId: string | null;
  route: string[];
  routeSegmentIndex: number;
  segmentProgress: number; // 0 to 1
}

export interface ReliefOrder {
  id: string;
  title: string;
  targetNodeId: string;
  targetName: string;
  priority: OrderPriority;
  requestedSupplies: Partial<Record<SupplyType, number>>;
  /** What the depot actually reserved (may be less than requested on partial coverage). */
  allocatedSupplies: Partial<Record<SupplyType, number>>;
  totalUnits: number;
  status: OrderStatus;
  assignedDepotId: string | null;
  assignedDepotName: string | null;
  assignedVehicleId: string | null;
  assignedVehicleCallsign: string | null;
  routeNodeIds: string[];
  routeDistanceKm: number;
  etaMinutes: number;
  riskScore: number; // 0 to 100
  rerouteCount: number;
  createdAt: string;
  updatedAt: string;
  deliveredAt?: string;
  reasoning: string;
}

export interface AgentMessage {
  id: string;
  timestamp: string;
  from: AgentRole;
  to: AgentRole | 'ALL';
  eventType: string;
  severity: 'info' | 'warning' | 'critical' | 'success';
  summary: string;
  details?: Record<string, unknown>;
  confidence: number; // 0 to 100
}

export interface WeatherTelemetry {
  source: 'google-weather-live' | 'open-meteo-live' | 'simulation-override';
  city: string;
  condition: string;
  temperatureC: number;
  precipitationMm: number;
  windSpeedKmh: number;
  floodRiskIndex: number; // 0 to 100
  forecast24h?: {
    rainMm: number;
    rainChancePct: number;
    maxTempC: number;
    minTempC: number;
    summary: string;
  };
  updatedAt: string;
}

export interface SwarmMetrics {
  activeOrders: number;
  deliveredOrders: number;
  totalUnitsDelivered: number;
  autonomousReroutes: number;
  activeHazards: number;
  fleetUtilizationPct: number;
  avgEtaMinutes: number;
  swarmEfficiencyScore: number;
}

export type TheaterId = 'india' | 'bengaluru';

export interface SwarmSnapshot {
  theater: TheaterId;
  tick: number;
  running: boolean;
  speedMultiplier: number;
  weather: WeatherTelemetry;
  nodes: MapNode[];
  edges: RoadEdge[];
  hazards: HazardZone[];
  depots: SupplierDepot[];
  vehicles: Vehicle[];
  orders: ReliefOrder[];
  messages: AgentMessage[];
  metrics: SwarmMetrics;
  geminiEnabled: boolean;
}
