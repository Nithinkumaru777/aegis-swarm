import type { MapNode, SupplierDepot, SupplyType } from '../types.js';

export interface DepotSelection {
  depot: SupplierDepot;
  score: number;
  coverageRatio: number;
  reasoning: string;
}

const SUPPLY_KEYS: SupplyType[] = ['medical', 'water', 'food', 'rescue', 'power'];

/**
 * InventoryScout Agent
 * Evaluates regional supplier depots for stock coverage, proximity, and reliability,
 * and performs atomic inventory reservations & fulfillment.
 */
export class InventoryAgent {
  selectBestDepot(
    requested: Partial<Record<SupplyType, number>>,
    targetNode: MapNode,
    depots: SupplierDepot[],
    nodes: MapNode[]
  ): DepotSelection | null {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    let best: DepotSelection | null = null;

    for (const depot of depots) {
      const depotNode = nodeMap.get(depot.nodeId);
      if (!depotNode) continue;

      let requestedTotal = 0;
      let fulfillableTotal = 0;

      for (const key of SUPPLY_KEYS) {
        const qty = requested[key] ?? 0;
        if (qty <= 0) continue;
        requestedTotal += qty;
        const available = Math.max(0, depot.supplies[key] - depot.reserved[key]);
        fulfillableTotal += Math.min(qty, available);
      }

      if (requestedTotal === 0 || fulfillableTotal === 0) continue;

      const coverageRatio = fulfillableTotal / requestedTotal;
      if (coverageRatio < 0.5) continue; // Require at least 50% fulfillment capability

      const pixelDist = Math.hypot(depotNode.x - targetNode.x, depotNode.y - targetNode.y);
      const proximityScore = Math.max(0, 100 - pixelDist * 0.14);
      const score =
        coverageRatio * 45 + proximityScore * 0.45 + depot.reliabilityScore * 0.1;

      if (!best || score > best.score) {
        best = {
          depot,
          score: Number(score.toFixed(1)),
          coverageRatio: Number((coverageRatio * 100).toFixed(0)),
          reasoning: `Selected ${depot.name} (score ${score.toFixed(1)}, ${Math.round(coverageRatio * 100)}% stock coverage, reliability ${depot.reliabilityScore}%).`,
        };
      }
    }

    return best;
  }

  reserveSupplies(
    depot: SupplierDepot,
    requested: Partial<Record<SupplyType, number>>
  ): Partial<Record<SupplyType, number>> {
    const allocated: Partial<Record<SupplyType, number>> = {};
    for (const key of SUPPLY_KEYS) {
      const qty = requested[key] ?? 0;
      if (qty <= 0) continue;
      const available = Math.max(0, depot.supplies[key] - depot.reserved[key]);
      const toReserve = Math.min(qty, available);
      if (toReserve > 0) {
        depot.reserved[key] += toReserve;
        allocated[key] = toReserve;
      }
    }
    return allocated;
  }

  commitDelivery(
    depot: SupplierDepot,
    allocated: Partial<Record<SupplyType, number>>
  ): void {
    for (const key of SUPPLY_KEYS) {
      const qty = allocated[key] ?? 0;
      if (qty <= 0) continue;
      depot.reserved[key] = Math.max(0, depot.reserved[key] - qty);
      depot.supplies[key] = Math.max(0, depot.supplies[key] - qty);
    }
  }

  releaseReservation(
    depot: SupplierDepot,
    allocated: Partial<Record<SupplyType, number>>
  ): void {
    for (const key of SUPPLY_KEYS) {
      const qty = allocated[key] ?? 0;
      if (qty <= 0) continue;
      depot.reserved[key] = Math.max(0, depot.reserved[key] - qty);
    }
  }

  /** Replenishes any supply line whose unreserved stock has fallen below the safety threshold. */
  restockAllDepots(depots: SupplierDepot[]): void {
    for (const depot of depots) {
      for (const key of SUPPLY_KEYS) {
        if (depot.supplies[key] - depot.reserved[key] < 120) {
          depot.supplies[key] += 200;
        }
      }
    }
  }
}
