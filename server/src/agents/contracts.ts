import type {
  HazardZone,
  MapNode,
  OrderPriority,
  RoadEdge,
  SupplierDepot,
  SupplyType,
  SwarmSnapshot,
  TheaterId,
  Vehicle,
  WeatherTelemetry,
} from '../types.js';
import type { CityWeatherReport, WeatherPreset } from './weatherAgent.js';
import type { DepotSelection } from './inventoryAgent.js';
import type { RouteResult, RoutingProfile } from './routingAgent.js';
import type { VehicleAssignment } from './fleetAgent.js';
import type { FloodAnalysisDecision, ParsedMissionCommand } from './geminiService.js';

/** Contract for the WeatherSentinel agent (Dependency Inversion). */
export interface IWeatherAgent {
  getWeather(): WeatherTelemetry;
  setWeather(weather: WeatherTelemetry): WeatherTelemetry;
  fetchLiveWeather(theater?: TheaterId): Promise<WeatherTelemetry | null>;
  applyWeatherPreset(preset: Exclude<WeatherPreset, 'live'>, theater?: TheaterId): WeatherTelemetry;
  applyHazardsToNetwork(nodes: MapNode[], edges: RoadEdge[], hazards: HazardZone[]): RoadEdge[];
  scanRegionalWeather(nodes: MapNode[]): Promise<CityWeatherReport[]>;
}

/** Contract for the InventoryScout agent (Dependency Inversion). */
export interface IInventoryAgent {
  selectBestDepot(
    requested: Partial<Record<SupplyType, number>>,
    targetNode: MapNode,
    depots: SupplierDepot[],
    nodes: MapNode[]
  ): DepotSelection | null;
  reserveSupplies(
    depot: SupplierDepot,
    requested: Partial<Record<SupplyType, number>>
  ): Partial<Record<SupplyType, number>>;
  commitDelivery(depot: SupplierDepot, allocated: Partial<Record<SupplyType, number>>): void;
  releaseReservation(depot: SupplierDepot, allocated: Partial<Record<SupplyType, number>>): void;
  restockAllDepots(depots: SupplierDepot[]): void;
}

/** Contract for the SafeRoutePathfinder agent (Dependency Inversion). */
export interface IRoutingAgent {
  findSafeRoute(
    startId: string,
    goalId: string,
    nodes: MapNode[],
    edges: RoadEdge[],
    vehicle: RoutingProfile
  ): RouteResult;
}

/** Contract for the FleetDispatcher agent (Dependency Inversion). */
export interface IFleetAgent {
  selectBestVehicle(
    depotNodeId: string,
    targetNodeId: string,
    totalUnits: number,
    priority: OrderPriority,
    vehicles: Vehicle[],
    nodes: MapNode[],
    edges: RoadEdge[]
  ): VehicleAssignment | null;
  needsReroute(vehicle: Vehicle, edges: RoadEdge[]): boolean;
  advanceVehicle(
    vehicle: Vehicle,
    nodes: MapNode[],
    edges: RoadEdge[],
    speedFactor: number,
    nodeIndex?: ReadonlyMap<string, MapNode>,
    edgeIndex?: ReadonlyMap<string, RoadEdge>
  ): boolean;
}

/** Contract for the Gemini AI reasoning & NLP service (Dependency Inversion). */
export interface IGeminiService {
  isEnabled(): boolean;
  parseNaturalLanguageMission(prompt: string, nodes: MapNode[]): Promise<ParsedMissionCommand>;
  generateSituationBriefing(snapshot: SwarmSnapshot): Promise<{
    briefing: string;
    source: 'gemini-ai' | 'swarm-analyst';
  }>;
  analyzeFloodAndDispatch(
    reports: CityWeatherReport[],
    nodes: MapNode[],
    depots: SupplierDepot[]
  ): Promise<FloodAnalysisDecision>;
}

/** Injectable dependency bundle for SwarmEngine following SOLID Dependency Inversion. */
export interface SwarmAgentDeps {
  weatherAgent: IWeatherAgent;
  inventoryAgent: IInventoryAgent;
  routingAgent: IRoutingAgent;
  fleetAgent: IFleetAgent;
  geminiService: IGeminiService;
}
