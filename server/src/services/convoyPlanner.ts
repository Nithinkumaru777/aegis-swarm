import type { MapNode, ReliefOrder, RoadEdge, SupplyType, Vehicle } from '../types.js';
import type { IRoutingAgent } from '../agents/contracts.js';
import { combineLegs, type RouteResult } from '../agents/routingAgent.js';

/** Result of finding an idle flood/aerial-capable rescue vehicle for a cut-off mission. */
export interface CutoffHandoffCandidate {
  rescue: Vehicle;
  combined: RouteResult;
}

const PRIORITY_SPLIT_ORDER: readonly SupplyType[] = ['medical', 'rescue', 'water', 'food', 'power'];

/** Sums all positive supply unit quantities in a manifest. */
export function sumSupplyUnits(supplies: Partial<Record<SupplyType, number>>): number {
  return Object.values(supplies).reduce<number>((sum, v) => sum + (v ?? 0), 0);
}

/**
 * Splits an oversized supply manifest into two balanced convoy legs, placing urgent medical
 * and rescue supplies on the lead leg (Convoy 1/2).
 */
export function splitManifestForConvoy(
  manifest: Partial<Record<SupplyType, number>>,
  maxPerLeg: number
): [Partial<Record<SupplyType, number>>, Partial<Record<SupplyType, number>>] {
  const legA: Partial<Record<SupplyType, number>> = {};
  const legB: Partial<Record<SupplyType, number>> = {};
  let legATotal = 0;
  const targetHalf = Math.min(maxPerLeg, Math.ceil(sumSupplyUnits(manifest) / 2));

  for (const key of PRIORITY_SPLIT_ORDER) {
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

/**
 * Finds the best idle aerial or flood-capable vehicle that can rescue a cut-off ground order.
 */
export function findCutoffRescueCandidate(
  cutOffVehicle: Vehicle,
  order: ReliefOrder,
  depotNodeId: string,
  vehicles: Vehicle[],
  nodes: MapNode[],
  edges: RoadEdge[],
  routingAgent: IRoutingAgent
): CutoffHandoffCandidate | null {
  const candidates = vehicles.filter(
    (v) =>
      v.id !== cutOffVehicle.id &&
      v.status === 'idle' &&
      v.batteryOrFuelPct >= 20 &&
      v.capacityUnits >= order.totalUnits &&
      (v.canBypassRoadblock || v.canTraverseFlood)
  );

  for (const rescue of candidates) {
    const toDepot = routingAgent.findSafeRoute(rescue.currentNodeId, depotNodeId, nodes, edges, rescue);
    const toTarget = routingAgent.findSafeRoute(depotNodeId, order.targetNodeId, nodes, edges, rescue);
    const combined = combineLegs(toDepot, toTarget);
    if (combined.found) {
      return { rescue, combined };
    }
  }
  return null;
}
