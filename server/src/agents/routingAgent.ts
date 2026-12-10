import type { MapNode, RoadEdge, Vehicle } from '../types.js';

export interface RouteResult {
  found: boolean;
  path: string[];
  distanceKm: number;
  etaMinutes: number;
  riskScore: number; // 0 (safest) to 100 (highest risk)
  avoidedHazards: string[];
  reasoning: string;
}

export type RoutingProfile = Pick<
  Vehicle,
  'type' | 'speedMultiplier' | 'canTraverseFlood' | 'canBypassRoadblock'
>;

/** Binary min-heap of (nodeId, priority). Stale duplicates are skipped by the caller's closed set. */
class MinHeap {
  private readonly items: Array<{ id: string; priority: number }> = [];

  get size(): number {
    return this.items.length;
  }

  push(id: string, priority: number): void {
    const items = this.items;
    items.push({ id, priority });
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent].priority <= items[i].priority) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }

  pop(): string | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length > 0 && last) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < items.length && items[l].priority < items[smallest].priority) smallest = l;
        if (r < items.length && items[r].priority < items[smallest].priority) smallest = r;
        if (smallest === i) break;
        [items[smallest], items[i]] = [items[i], items[smallest]];
        i = smallest;
      }
    }
    return top?.id;
  }
}

/** Concatenates two route legs that share a junction node (leg A ends where leg B starts). */
export function combineLegs(a: RouteResult, b: RouteResult): RouteResult {
  if (!a.found || !b.found) {
    return { ...(a.found ? b : a), found: false, path: [] };
  }
  return {
    found: true,
    path: a.path.length > 1 ? [...a.path, ...b.path.slice(1)] : [...b.path],
    distanceKm: Number((a.distanceKm + b.distanceKm).toFixed(1)),
    etaMinutes: Math.max(1, a.etaMinutes + b.etaMinutes),
    riskScore: Math.max(a.riskScore, b.riskScore),
    avoidedHazards: Array.from(new Set([...a.avoidedHazards, ...b.avoidedHazards])),
    reasoning: b.reasoning,
  };
}

/**
 * SafeRoutePathfinder Agent
 * Computes optimal hazard-aware routes using heap-based A* search (O(E log V))
 * over the regional road network. The heuristic assumes 60 km/h on the straight-line
 * distance, which never overestimates (max road speed is 55 km/h), so A* stays optimal.
 */
export class RoutingAgent {
  findSafeRoute(
    startId: string,
    goalId: string,
    nodes: MapNode[],
    edges: RoadEdge[],
    vehicle: RoutingProfile
  ): RouteResult {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const startNode = nodeMap.get(startId);
    const goalNode = nodeMap.get(goalId);

    if (!startNode || !goalNode) {
      return {
        found: false,
        path: [],
        distanceKm: 0,
        etaMinutes: 0,
        riskScore: 100,
        avoidedHazards: [],
        reasoning: `Invalid origin (${startId}) or destination (${goalId}).`,
      };
    }

    if (startId === goalId) {
      return {
        found: true,
        path: [startId],
        distanceKm: 0,
        etaMinutes: 0,
        riskScore: 0,
        avoidedHazards: [],
        reasoning: 'Vehicle is already positioned at target destination.',
      };
    }

    const adjacency = new Map<string, Array<{ neighbor: string; edge: RoadEdge }>>();
    for (const node of nodes) adjacency.set(node.id, []);
    for (const edge of edges) {
      adjacency.get(edge.from)?.push({ neighbor: edge.to, edge });
      adjacency.get(edge.to)?.push({ neighbor: edge.from, edge });
    }

    const avoidedHazards = new Set<string>();
    const gScore = new Map<string, number>([[startId, 0]]);
    const cameFrom = new Map<string, { prev: string; edge: RoadEdge }>();
    const closedSet = new Set<string>();
    const open = new MinHeap();
    open.push(startId, this.heuristic(startNode, goalNode, vehicle.speedMultiplier));

    while (open.size > 0) {
      const current = open.pop()!;
      if (closedSet.has(current)) continue; // stale heap entry
      if (current === goalId) {
        return this.reconstructResult(startId, goalId, cameFrom, vehicle, Array.from(avoidedHazards));
      }
      closedSet.add(current);

      for (const { neighbor, edge } of adjacency.get(current) ?? []) {
        if (closedSet.has(neighbor)) continue;

        const edgeCost = this.computeEdgeCost(edge, vehicle);
        if (!Number.isFinite(edgeCost)) {
          avoidedHazards.add(`${edge.from}↔${edge.to} (${edge.status})`);
          continue;
        }

        const tentativeG = gScore.get(current)! + edgeCost;
        if (tentativeG < (gScore.get(neighbor) ?? Infinity)) {
          cameFrom.set(neighbor, { prev: current, edge });
          gScore.set(neighbor, tentativeG);
          open.push(
            neighbor,
            tentativeG + this.heuristic(nodeMap.get(neighbor)!, goalNode, vehicle.speedMultiplier)
          );
        }
      }
    }

    return {
      found: false,
      path: [],
      distanceKm: 0,
      etaMinutes: 0,
      riskScore: 100,
      avoidedHazards: Array.from(avoidedHazards),
      reasoning: `No safe passable corridor found from ${startNode.name} to ${goalNode.name} for ${vehicle.type}.`,
    };
  }

  private heuristic(a: MapNode, b: MapNode, speedMultiplier: number): number {
    const approxKm = Math.hypot(a.x - b.x, a.y - b.y) * 0.04;
    return (approxKm / (60 * speedMultiplier)) * 60; // estimated minutes
  }

  private computeEdgeCost(edge: RoadEdge, vehicle: RoutingProfile): number {
    const baseMinutes = (edge.distanceKm / (edge.baseSpeedKmh * vehicle.speedMultiplier)) * 60;

    if (edge.status === 'blocked') {
      return vehicle.canBypassRoadblock ? baseMinutes * 1.15 : Infinity;
    }
    if (edge.status === 'flooded') {
      if (vehicle.canBypassRoadblock) return baseMinutes * 1.1; // Drone flies over flood
      if (vehicle.canTraverseFlood) return baseMinutes * 1.35; // Amphibious traverses slowly
      return Infinity; // Standard truck must avoid flooded road
    }
    if (edge.status === 'congested') {
      return vehicle.canBypassRoadblock ? baseMinutes * 1.05 : baseMinutes * 1.85;
    }
    return baseMinutes * (1 + edge.hazardSeverity * 0.4);
  }

  private reconstructResult(
    startId: string,
    goalId: string,
    cameFrom: Map<string, { prev: string; edge: RoadEdge }>,
    vehicle: RoutingProfile,
    avoidedHazards: string[]
  ): RouteResult {
    const path: string[] = [goalId];
    let distanceKm = 0;
    let etaMinutes = 0;
    let riskAccumulator = 0;
    let edgeCount = 0;

    let cursor = goalId;
    while (cursor !== startId) {
      const step = cameFrom.get(cursor);
      if (!step) break;
      path.unshift(step.prev);
      distanceKm += step.edge.distanceKm;
      etaMinutes += this.computeEdgeCost(step.edge, vehicle);
      riskAccumulator += this.edgeRisk(step.edge, vehicle);
      edgeCount += 1;
      cursor = step.prev;
    }

    const avgRisk = edgeCount > 0 ? Math.round(riskAccumulator / edgeCount) : 0;
    const eta = Math.max(1, Math.round(etaMinutes));
    const detourNote =
      avoidedHazards.length > 0
        ? `Bypassed ${avoidedHazards.length} hazardous segment(s): ${avoidedHazards.slice(0, 2).join(', ')}.`
        : 'All corridor segments verified clear.';

    return {
      found: true,
      path,
      distanceKm: Number(distanceKm.toFixed(1)),
      etaMinutes: eta,
      riskScore: avgRisk,
      avoidedHazards,
      reasoning: `A* safe path (${path.length - 1} hops, ${distanceKm.toFixed(1)} km, ETA ${eta}m, risk ${avgRisk}/100). ${detourNote}`,
    };
  }

  private edgeRisk(edge: RoadEdge, vehicle: RoutingProfile): number {
    if (edge.status === 'blocked') return vehicle.canBypassRoadblock ? 18 : 100;
    if (edge.status === 'flooded') {
      if (vehicle.canBypassRoadblock) return 15;
      if (vehicle.canTraverseFlood) return 32;
      return 100;
    }
    if (edge.status === 'congested') return 28;
    return Math.round(edge.hazardSeverity * 25);
  }
}
