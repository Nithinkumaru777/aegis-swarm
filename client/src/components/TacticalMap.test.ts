import { describe, expect, it } from 'vitest';
import { hazardLabelY } from './TacticalMap';
import type { MapNode } from '../types';

const node = (id: string, x: number, y: number): MapNode => ({
  id,
  name: id,
  type: 'shelter',
  x,
  y,
  lat: 0,
  lng: 0,
  zone: 'test',
});

// Real grid coordinates around the seeded "Silk Board Flash Flood" hazard (615, 470, r=64).
const nodes = [node('koramangala', 610, 405), node('silkboard', 575, 500), node('ecity', 675, 585)];
const silkBoardFlood = { x: 615, y: 470, radius: 64 };

describe('hazardLabelY', () => {
  it('moves the Silk Board flood label below the circle so it clears the Koramangala node', () => {
    const y = hazardLabelY(silkBoardFlood, '⚠ Silk Board Flash Flood', nodes);
    expect(y).toBeGreaterThan(silkBoardFlood.y + silkBoardFlood.radius);
    for (const n of nodes) {
      expect(Math.abs(n.y - y)).toBeGreaterThanOrEqual(16); // marker
      expect(Math.abs(n.y + 21 - y)).toBeGreaterThanOrEqual(13); // node name
    }
  });

  it('keeps the default above-circle placement when nothing collides', () => {
    expect(hazardLabelY({ x: 100, y: 300, radius: 50 }, '⚠ Open Field', nodes)).toBe(244);
  });

  it('never places a label outside the map', () => {
    const y = hazardLabelY({ x: 615, y: 20, radius: 130 }, '⚠ Edge Storm', nodes);
    expect(y).toBeGreaterThanOrEqual(12);
    expect(y).toBeLessThanOrEqual(634);
  });
});
