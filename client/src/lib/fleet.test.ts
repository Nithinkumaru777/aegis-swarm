import { describe, it, expect } from 'vitest';
import { headingOf, lineCode, routeProgress } from './fleet';
import type { MapNode, Vehicle } from '../types';

describe('Client fleet telemetry helpers', () => {
  it('formats transit line codes for trucks, amphibious units, and drones', () => {
    expect(lineCode({ type: 'truck', callsign: 'IND-TRK-04' })).toBe('T4');
    expect(lineCode({ type: 'amphibious', callsign: 'NDRF-AMP-01' })).toBe('A1');
    expect(lineCode({ type: 'drone', callsign: 'GARUDA-DRN-02' })).toBe('D2');
  });

  it('computes fractional route progress accurately along multi-hop paths', () => {
    const base = {
      route: ['delhi', 'jaipur', 'ahmedabad'],
      routeSegmentIndex: 0,
      segmentProgress: 0.5,
    } as Vehicle;

    expect(routeProgress(base)).toBeCloseTo(0.25, 2);
    expect(routeProgress({ ...base, routeSegmentIndex: 1, segmentProgress: 0.5 })).toBeCloseTo(0.75, 2);
    expect(routeProgress({ ...base, route: ['delhi'] })).toBe(0);
  });

  it('computes segment heading in degrees for active vehicles and undefined while idle', () => {
    const nodes = new Map<string, MapNode>([
      ['a', { id: 'a', name: 'A', type: 'depot', x: 100, y: 100, lat: 12, lng: 77, zone: 'S' }],
      ['b', { id: 'b', name: 'B', type: 'shelter', x: 200, y: 100, lat: 12, lng: 78, zone: 'S' }],
    ]);

    expect(
      headingOf({ status: 'en_route', route: ['a', 'b'], routeSegmentIndex: 0 } as Vehicle, nodes)
    ).toBeCloseTo(0, 1);

    expect(
      headingOf({ status: 'idle', route: ['a', 'b'], routeSegmentIndex: 0 } as Vehicle, nodes)
    ).toBeUndefined();
  });
});
