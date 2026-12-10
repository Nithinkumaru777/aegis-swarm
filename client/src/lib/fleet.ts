import type { MapNode, Vehicle } from '../types';

/** Transit-style line code for a unit: T1 (truck), A1 (amphibious), D2 (drone). */
export function lineCode(v: Pick<Vehicle, 'type' | 'callsign'>): string {
  const letter = v.type === 'drone' ? 'D' : v.type === 'amphibious' ? 'A' : 'T';
  const num = Number(/(\d+)\s*$/.exec(v.callsign)?.[1] ?? 0);
  return `${letter}${num || ''}`;
}

/** Fractional progress (0–1) of a unit along its whole route, by stop count. */
export function routeProgress(v: Vehicle): number {
  if (v.route.length < 2) return 0;
  const seg = Math.min(v.routeSegmentIndex, v.route.length - 1);
  return Math.min(1, (seg + (seg < v.route.length - 1 ? v.segmentProgress : 0)) / (v.route.length - 1));
}

/** Heading (degrees, 0 = east) of the segment the unit is on; undefined while parked. */
export function headingOf(v: Vehicle, nodeMap: Map<string, MapNode>): number | undefined {
  if (v.status === 'idle' || v.route.length < 2) return undefined;
  const i = Math.min(v.routeSegmentIndex, v.route.length - 2);
  const a = nodeMap.get(v.route[i]);
  const b = nodeMap.get(v.route[i + 1]);
  if (!a || !b || (a.x === b.x && a.y === b.y)) return undefined;
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
}
