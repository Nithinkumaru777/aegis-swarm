import { describe, it, expect } from 'vitest';
import { escapeHtml, gridToLatLng, interpolateAlongWaypoints, latLngToGrid } from '../lib/geo';

describe('RealMapView security & geo-math helpers', () => {
  it('escapes HTML special characters to prevent DOM XSS in map popups and pins', () => {
    const dirty = `<img src=x onerror="alert('xss')">&"`;
    const safe = escapeHtml(dirty);
    expect(safe).not.toContain('<');
    expect(safe).not.toContain('>');
    expect(safe).toBe('&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;&quot;');
  });

  it('round-trips grid coordinates and lat/lng accurately across India and Bengaluru theaters', () => {
    const [lat, lng] = gridToLatLng(500, 320, 'india');
    const back = latLngToGrid(lat, lng, 'india');
    expect(Math.abs(back.x - 500)).toBeLessThanOrEqual(1);
    expect(Math.abs(back.y - 320)).toBeLessThanOrEqual(1);

    const [bLat, bLng] = gridToLatLng(430, 300, 'bengaluru');
    const bBack = latLngToGrid(bLat, bLng, 'bengaluru');
    expect(Math.abs(bBack.x - 430)).toBeLessThanOrEqual(1);
    expect(Math.abs(bBack.y - 300)).toBeLessThanOrEqual(1);
  });

  it('interpolates vehicle positions smoothly along multi-point highway waypoints', () => {
    const pts: Array<[number, number]> = [
      [10, 70],
      [20, 80],
      [30, 90],
    ];
    expect(interpolateAlongWaypoints(pts, 0)).toEqual([10, 70]);
    expect(interpolateAlongWaypoints(pts, 0.5)).toEqual([20, 80]);
    expect(interpolateAlongWaypoints(pts, 0.25)).toEqual([15, 75]);
    expect(interpolateAlongWaypoints(pts, 1)).toEqual([30, 90]);
  });
});
