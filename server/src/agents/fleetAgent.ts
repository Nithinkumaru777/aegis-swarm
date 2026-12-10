import type { MapNode, OrderPriority, RoadEdge, Vehicle } from '../types.js';
import type { IRoutingAgent } from './contracts.js';
import { combineLegs, type RouteResult } from './routingAgent.js';

export interface VehicleAssignment {
  vehicle: Vehicle;
  routeToTarget: RouteResult;
  fullRoute: string[];
  reasoning: string;
}

const edgeKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * FleetDispatcher Agent
 * Matches optimal autonomous vehicles (truck / amphibious / drone) to relief missions,
 * advances live telemetry positions, and detects mid-transit hazards requiring rerouting.
 */
export class FleetAgent {
  constructor(private readonly routingAgent: IRoutingAgent) {}

  selectBestVehicle(
    depotNodeId: string,
    targetNodeId: string,
    totalUnits: number,
    priority: OrderPriority,
    vehicles: Vehicle[],
    nodes: MapNode[],
    edges: RoadEdge[]
  ): VehicleAssignment | null {
    let best: { assignment: VehicleAssignment; score: number } | null = null;

    for (const vehicle of vehicles) {
      if (vehicle.status !== 'idle' || vehicle.batteryOrFuelPct < 20) continue;

      const legToDepot = this.routingAgent.findSafeRoute(vehicle.currentNodeId, depotNodeId, nodes, edges, vehicle);
      if (!legToDepot.found) continue;
      const legToTarget = this.routingAgent.findSafeRoute(depotNodeId, targetNodeId, nodes, edges, vehicle);
      if (!legToTarget.found) continue;

      const route = combineLegs(legToDepot, legToTarget);
      const capacityFit = vehicle.capacityUnits >= totalUnits ? 35 : (vehicle.capacityUnits / totalUnits) * 20;
      const speedBonus =
        priority === 'critical' && vehicle.type === 'drone' && totalUnits <= vehicle.capacityUnits ? 22 : 0;
      const floodSafetyBonus = legToTarget.riskScore <= 25 ? 18 : 0;
      // Scale-invariant ETA score works accurately across both metro (10m) and Pan-India (900m) corridors
      const etaScore = 100 / (1 + route.etaMinutes / 45);
      const localDepotBonus = legToDepot.distanceKm === 0 ? 25 : 0;
      const score = capacityFit + speedBonus + floodSafetyBonus + etaScore + localDepotBonus + vehicle.batteryOrFuelPct * 0.08;

      if (!best || score > best.score) {
        best = {
          score,
          assignment: {
            vehicle,
            routeToTarget: route,
            fullRoute: route.path,
            reasoning: `Dispatched ${vehicle.callsign} (${vehicle.type}, cap ${vehicle.capacityUnits}u, fuel ${Math.round(vehicle.batteryOrFuelPct)}%) — total ETA ${route.etaMinutes}m, risk ${route.riskScore}/100.`,
          },
        };
      }
    }

    return best?.assignment ?? null;
  }

  /**
   * Checks whether a moving vehicle's remaining path crosses a road it can no longer traverse.
   */
  needsReroute(vehicle: Vehicle, edges: RoadEdge[]): boolean {
    if (vehicle.status !== 'en_route' && vehicle.status !== 'returning') return false;
    if (vehicle.route.length < 2) return false;

    const byKey = new Map(edges.map((e) => [edgeKey(e.from, e.to), e]));
    for (let i = vehicle.routeSegmentIndex; i < vehicle.route.length - 1; i += 1) {
      const edge = byKey.get(edgeKey(vehicle.route[i], vehicle.route[i + 1]));
      if (!edge) continue;
      if (edge.status === 'blocked' && !vehicle.canBypassRoadblock) return true;
      if (edge.status === 'flooded' && !vehicle.canTraverseFlood && !vehicle.canBypassRoadblock) return true;
    }
    return false;
  }

  /**
   * Advances vehicle position smoothly along its assigned route in O(1) using indexed lookups.
   * Returns true if the vehicle reached the end of its route on this tick.
   */
  advanceVehicle(
    vehicle: Vehicle,
    nodes: MapNode[],
    edges: RoadEdge[],
    speedFactor: number,
    nodeIndex?: ReadonlyMap<string, MapNode>,
    edgeIndex?: ReadonlyMap<string, RoadEdge>
  ): boolean {
    if ((vehicle.status !== 'en_route' && vehicle.status !== 'returning') || vehicle.route.length < 2) {
      return false;
    }

    const fromId = vehicle.route[vehicle.routeSegmentIndex];
    const toId = vehicle.route[vehicle.routeSegmentIndex + 1];
    const fromNode = nodeIndex ? nodeIndex.get(fromId) : nodes.find((n) => n.id === fromId);
    const toNode = nodeIndex ? nodeIndex.get(toId) : nodes.find((n) => n.id === toId);
    if (!fromNode || !toNode) return false;

    const key = edgeKey(fromId, toId);
    const edge = edgeIndex ? edgeIndex.get(key) : edges.find((e) => edgeKey(e.from, e.to) === key);
    const congestionFactor = edge?.status === 'congested' ? 0.6 : 1.0;
    vehicle.segmentProgress += 0.14 * vehicle.speedMultiplier * congestionFactor * speedFactor;
    vehicle.batteryOrFuelPct = Math.max(10, Number((vehicle.batteryOrFuelPct - 0.18 * speedFactor).toFixed(1)));

    if (vehicle.segmentProgress >= 1) {
      vehicle.segmentProgress = 0;
      vehicle.routeSegmentIndex += 1;
      vehicle.currentNodeId = toId;
      vehicle.position = { x: toNode.x, y: toNode.y };
      return vehicle.routeSegmentIndex >= vehicle.route.length - 1;
    }

    vehicle.position = {
      x: Number((fromNode.x + (toNode.x - fromNode.x) * vehicle.segmentProgress).toFixed(1)),
      y: Number((fromNode.y + (toNode.y - fromNode.y) * vehicle.segmentProgress).toFixed(1)),
    };
    return false;
  }
}
