import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { HazardType, HazardZone, MapNode, ReliefOrder, RoadEdge, TheaterId, Vehicle } from '../types';
import { lineCode } from '../lib/fleet';
import { BOUNDS_BY_THEATER, escapeHtml, gridToLatLng, interpolateAlongWaypoints, latLngToGrid } from '../lib/geo';

interface RealMapViewProps {
  theater: TheaterId;
  nodes: MapNode[];
  edges: RoadEdge[];
  hazards: HazardZone[];
  vehicles: Vehicle[];
  orders: ReliefOrder[];
  dropHazardMode: HazardType | null;
  selectedNodeId: string | null;
  pinnedLocation?: { displayName: string; lat: number; lng: number } | null;
  onSelectNode: (nodeId: string) => void;
  onMapDropHazard: (x: number, y: number, type: HazardType) => void;
  onClearHazard: (hazardId: string) => void;
}

type TileLayerKey = 'google-road' | 'google-hybrid' | 'google-terrain';

const TILE_LAYERS: Record<TileLayerKey, { label: string; url: string; attribution: string }> = {
  'google-road': {
    label: 'Google Maps',
    url: 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
    attribution: 'Map data © Google',
  },
  'google-hybrid': {
    label: 'Google Satellite',
    url: 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
    attribution: 'Imagery © Google',
  },
  'google-terrain': {
    label: 'Google Terrain',
    url: 'https://mt1.google.com/vt/lyrs=p&x={x}&y={y}&z={z}',
    attribution: 'Terrain © Google',
  },
};

function segmentKey(aId: string, bId: string): string {
  return `${aId}__${bId}`;
}

function vehicleLatLng(
  v: Vehicle,
  nodeMap: Map<string, MapNode>,
  theater: TheaterId,
  roadCache: Map<string, Array<[number, number]>>
): [number, number] {
  if ((v.status === 'en_route' || v.status === 'returning') && v.route.length >= 2) {
    const aId = v.route[v.routeSegmentIndex];
    const bId = v.route[v.routeSegmentIndex + 1];
    const a = nodeMap.get(aId);
    const b = nodeMap.get(bId);
    if (a && b) {
      const t = Math.max(0, Math.min(1, v.segmentProgress));
      // Ground vehicles follow real highway road waypoints; drones fly direct air corridors
      if (v.type !== 'drone') {
        const cached = roadCache.get(segmentKey(aId, bId));
        if (cached && cached.length >= 2) {
          return interpolateAlongWaypoints(cached, t);
        }
      }
      return [a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t];
    }
  }
  const cur = nodeMap.get(v.currentNodeId);
  if (cur) return [cur.lat, cur.lng];
  return gridToLatLng(v.position.x, v.position.y, theater);
}

/** Live Google Maps (Leaflet) view: depots, vehicles on real highway waypoints, hazards, and click-to-drop hazards. */
export const RealMapView: React.FC<RealMapViewProps> = React.memo(({
  theater,
  nodes,
  edges,
  hazards,
  vehicles,
  orders,
  dropHazardMode,
  selectedNodeId,
  pinnedLocation,
  onSelectNode,
  onMapDropHazard,
  onClearHazard,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const overlayRef = useRef<L.LayerGroup | null>(null);
  const roadCacheRef = useRef<Map<string, Array<[number, number]>>>(new Map());
  const inFlightRef = useRef<Set<string>>(new Set());
  const [roadVersion, setRoadVersion] = useState(0);
  const [tileKey, setTileKey] = useState<TileLayerKey>('google-road');

  const dropModeRef = useRef(dropHazardMode);
  dropModeRef.current = dropHazardMode;
  const theaterRef = useRef(theater);
  theaterRef.current = theater;
  const onDropRef = useRef(onMapDropHazard);
  onDropRef.current = onMapDropHazard;

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const cfg = BOUNDS_BY_THEATER[theaterRef.current];
    const map = L.map(containerRef.current, {
      minZoom: 4,
      maxZoom: 16,
      maxBounds: cfg.maxBounds,
      maxBoundsViscosity: 0.85,
      zoomControl: true,
    });
    // Fit first, with no initial center/zoom: tiles are only requested once the final zoom is known.
    // The tile layer itself is added by the tileKey effect below, which runs right after this one.
    map.fitBounds(cfg.fit, { padding: [16, 16], animate: false });

    const overlay = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      const mode = dropModeRef.current;
      if (!mode) return;
      const { x, y } = latLngToGrid(e.latlng.lat, e.latlng.lng, theaterRef.current);
      onDropRef.current(x, y, mode);
    });

    mapRef.current = map;
    overlayRef.current = overlay;

    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      overlayRef.current = null;
    };
  }, []);

  // Switch tile layer cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    tileRef.current?.remove();
    tileRef.current = L.tileLayer(TILE_LAYERS[tileKey].url, {
      attribution: TILE_LAYERS[tileKey].attribution,
      maxZoom: 18,
    }).addTo(map);
  }, [tileKey]);

  // Re-center and lock bounds cleanly when theater changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const cfg = BOUNDS_BY_THEATER[theater];
    map.setMaxBounds(cfg.maxBounds);
    map.fitBounds(cfg.fit, { padding: [16, 16], animate: true });
  }, [theater]);

  // Pan smoothly to a newly located Indian city/town
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pinnedLocation) return;
    map.setView([pinnedLocation.lat, pinnedLocation.lng], Math.max(map.getZoom(), 7), { animate: true });
  }, [pinnedLocation]);

  // Pre-fetch real curved highway road waypoints for all network corridors so no road cuts across water
  useEffect(() => {
    const needed: Array<{ key: string; a: MapNode; b: MapNode }> = [];
    for (const edge of edges) {
      const k = segmentKey(edge.from, edge.to);
      if (roadCacheRef.current.has(k) || inFlightRef.current.has(k)) continue;
      const a = nodeMap.get(edge.from);
      const b = nodeMap.get(edge.to);
      if (a && b) {
        inFlightRef.current.add(k);
        needed.push({ key: k, a, b });
      }
    }
    if (needed.length === 0) return;

    let cancelled = false;
    // Fetch in small batches of 5 to keep startup snappy and avoid rate limiting
    (async () => {
      for (let i = 0; i < needed.length && !cancelled; i += 5) {
        const batch = needed.slice(i, i + 5);
        await Promise.all(
          batch.map(async ({ key, a, b }) => {
            try {
              const url = `/api/routes/geometry?fromLat=${a.lat}&fromLng=${a.lng}&toLat=${b.lat}&toLng=${b.lng}`;
              const res = await fetch(url);
              if (!res.ok) return;
              const data = (await res.json()) as { waypoints?: Array<[number, number]> };
              if (data.waypoints && data.waypoints.length >= 2) {
                roadCacheRef.current.set(key, data.waypoints);
                roadCacheRef.current.set(segmentKey(b.id, a.id), [...data.waypoints].reverse());
              }
            } catch {
              // Ignore transient errors
            } finally {
              inFlightRef.current.delete(key);
            }
          })
        );
        if (!cancelled) setRoadVersion((n) => n + 1);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [edges, nodeMap]);

  // Fetch real highway road waypoints for active ground vehicle segments (cached once per segment)
  useEffect(() => {
    const needed: Array<{ key: string; a: MapNode; b: MapNode }> = [];
    for (const v of vehicles) {
      if (v.type === 'drone' || v.status === 'idle' || v.route.length < 2) continue;
      for (let i = 0; i < v.route.length - 1; i += 1) {
        const aId = v.route[i];
        const bId = v.route[i + 1];
        const k = segmentKey(aId, bId);
        if (roadCacheRef.current.has(k) || inFlightRef.current.has(k)) continue;
        const a = nodeMap.get(aId);
        const b = nodeMap.get(bId);
        if (a && b) {
          inFlightRef.current.add(k);
          needed.push({ key: k, a, b });
        }
      }
    }
    if (needed.length === 0) return;

    let cancelled = false;
    Promise.all(
      needed.map(async ({ key, a, b }) => {
        try {
          const url = `/api/routes/geometry?fromLat=${a.lat}&fromLng=${a.lng}&toLat=${b.lat}&toLng=${b.lng}`;
          const res = await fetch(url);
          if (!res.ok) return;
          const data = (await res.json()) as { waypoints?: Array<[number, number]> };
          if (data.waypoints && data.waypoints.length >= 2) {
            roadCacheRef.current.set(key, data.waypoints);
            roadCacheRef.current.set(segmentKey(b.id, a.id), [...data.waypoints].reverse());
          }
        } catch {
          // Ignore transient routing errors; fallback straight segment renders cleanly
        } finally {
          inFlightRef.current.delete(key);
        }
      })
    ).then(() => {
      if (!cancelled) setRoadVersion((n) => n + 1);
    });

    return () => {
      cancelled = true;
    };
  }, [vehicles, nodeMap]);

  // Render live corridors, hazards, nodes, and moving vehicles
  useEffect(() => {
    const group = overlayRef.current;
    if (!group) return;
    group.clearLayers();

    const activeTargets = new Set(
      orders.filter((o) => o.status !== 'delivered' && o.status !== 'failed').map((o) => o.targetNodeId)
    );

    // 1. Road corridors (use cached real highway geometry whenever available)
    for (const edge of edges) {
      const a = nodeMap.get(edge.from);
      const b = nodeMap.get(edge.to);
      if (!a || !b) continue;
      const color =
        edge.status === 'blocked'
          ? '#dc2626'
          : edge.status === 'flooded'
            ? '#0284c7'
            : edge.status === 'congested'
              ? '#d97706'
              : '#1e3a8a';
      const coords =
        roadCacheRef.current.get(segmentKey(edge.from, edge.to)) ?? [
          [a.lat, a.lng],
          [b.lat, b.lng],
        ];
      L.polyline(coords, {
        color,
        weight: edge.status === 'clear' ? 2 : 3.5,
        opacity: edge.status === 'clear' ? 0.45 : 0.9,
        dashArray: edge.status === 'blocked' || edge.status === 'flooded' ? '6 6' : undefined,
      }).addTo(group);
    }

    // 2. Active vehicle routes (real curved highway waypoints for ground units; direct dashed air corridor for drones)
    for (const v of vehicles) {
      if (v.status === 'idle' || v.route.length < 2) continue;
      const coords: Array<[number, number]> = [];
      for (let i = 0; i < v.route.length - 1; i += 1) {
        const aId = v.route[i];
        const bId = v.route[i + 1];
        const a = nodeMap.get(aId);
        const b = nodeMap.get(bId);
        if (!a || !b) continue;
        const seg =
          v.type !== 'drone'
            ? roadCacheRef.current.get(segmentKey(aId, bId)) ?? [
                [a.lat, a.lng],
                [b.lat, b.lng],
              ]
            : [
                [a.lat, a.lng] as [number, number],
                [b.lat, b.lng] as [number, number],
              ];
        coords.push(...(i === 0 ? seg : seg.slice(1)));
      }
      if (coords.length < 2) continue;
      L.polyline(coords, {
        color: v.status === 'returning' ? '#64748b' : v.type === 'drone' ? '#7c3aed' : '#f59e0b',
        weight: v.status === 'returning' ? 3 : 4.5,
        opacity: 0.95,
        dashArray: v.status === 'returning' || v.type === 'drone' ? '6 6' : undefined,
      }).addTo(group);
    }

    // 3. Hazard zones (click to clear)
    const metersScale = BOUNDS_BY_THEATER[theater].hazardMetersPerUnit;
    for (const hz of hazards) {
      const center = gridToLatLng(hz.x, hz.y, theater);
      const circle = L.circle(center, {
        radius: hz.radius * metersScale,
        color: '#dc2626',
        weight: 2,
        dashArray: '6 4',
        fillColor: hz.type === 'flood' ? '#ef4444' : '#b91c1c',
        fillOpacity: 0.28,
      }).addTo(group);

      circle.bindTooltip(`⚠ ${escapeHtml(hz.name)} (${escapeHtml(hz.type.toUpperCase())}) — Click to clear`, {
        direction: 'top',
        sticky: true,
      });
      circle.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onClearHazard(hz.id);
      });
    }

    // 4. City / Depot / Shelter / Hospital nodes
    for (const node of nodes) {
      const isSelected = selectedNodeId === node.id;
      const hasSos = activeTargets.has(node.id);
      const bg =
        node.type === 'depot'
          ? '#0f172a'
          : node.type === 'hospital'
            ? '#dc2626'
            : node.type === 'shelter'
              ? '#15803d'
              : '#334155';
      const border = isSelected ? '#facc15' : hasSos ? '#ef4444' : '#ffffff';

      const shortLabel = escapeHtml(node.name.split(/\s+/)[0]);
      const safeName = escapeHtml(node.name);
      const safeZone = escapeHtml(node.zone);
      const icon = L.divIcon({
        className: 'aegis-map-node',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">
          <div style="width:${node.type === 'hub' ? 11 : 14}px;height:${node.type === 'hub' ? 11 : 14}px;background:${bg};border:2px solid ${border};border-radius:${node.type === 'depot' ? '2px' : '9999px'};box-shadow:0 2px 5px rgba(0,0,0,.55);"></div>
          <span style="margin-top:2px;padding:1px 4px;background:rgba(15,23,42,.88);color:#f8fafc;font:700 9.5px/1.15 'IBM Plex Mono',monospace;white-space:nowrap;border:1px solid ${isSelected ? '#facc15' : 'rgba(255,255,255,.22)'};">${shortLabel}${hasSos ? ' · SOS' : ''}</span>
        </div>`,
        iconSize: [0, 0],
      });

      const marker = L.marker([node.lat, node.lng], { icon }).addTo(group);
      marker.bindTooltip(`${safeName} (${escapeHtml(node.type.toUpperCase())})`, { direction: 'top', offset: [0, -8] });
      marker.on('click', (e) => {
        if (dropModeRef.current) return;
        L.DomEvent.stopPropagation(e);
        onSelectNode(node.id);
      });
      marker.bindPopup(
        `<div style="font-family:'IBM Plex Mono',monospace;font-size:11px;min-width:170px;">
          <strong>${safeName}</strong><br/>
          Type: ${escapeHtml(node.type.toUpperCase())} · Zone: ${safeZone}<br/>
          Coords: ${node.lat.toFixed(4)}°N, ${node.lng.toFixed(4)}°E<br/>
          <a href="https://www.google.com/maps?q=${encodeURIComponent(`${node.lat},${node.lng}`)}" target="_blank" rel="noopener noreferrer" style="color:#1d4ed8;font-weight:700;text-decoration:underline;">Open in Google Maps ↗</a>
        </div>`
      );
    }

    // 5. Live Autonomous Vehicles
    for (const v of vehicles) {
      const pos = vehicleLatLng(v, nodeMap, theater, roadCacheRef.current);
      const badge = escapeHtml(lineCode(v));
      const safeCallsign = escapeHtml(v.callsign);
      const active = v.status !== 'idle';
      const icon = L.divIcon({
        className: 'aegis-map-vehicle',
        html: active
          ? `<div style="display:flex;align-items:center;gap:4px;transform:translate(-50%,-50%);padding:2px 6px;background:#facc15;color:#0f172a;border:1.5px solid #0f172a;font:800 10px/1 'IBM Plex Mono',monospace;box-shadow:0 2px 6px rgba(0,0,0,.45);white-space:nowrap;">
              <span>${badge}</span>
              <span>${safeCallsign}</span>
            </div>`
          : `<div style="display:flex;align-items:center;justify-content:center;transform:translate(8px,-24px);width:20px;height:16px;background:#0f172a;color:#facc15;border:1.5px solid #facc15;font:800 8.5px/1 'IBM Plex Mono',monospace;box-shadow:0 1px 4px rgba(0,0,0,.45);">${badge}</div>`,
        iconSize: [0, 0],
      });

      const m = L.marker(pos, { icon, zIndexOffset: active ? 600 : 300 }).addTo(group);
      m.bindTooltip(`${safeCallsign} (${escapeHtml(v.type)}) · ${escapeHtml(v.status.toUpperCase())} · Fuel ${v.batteryOrFuelPct}%`, {
        direction: 'top',
      });
    }

    // 6. Pinned Geocoded Indian City / Town Marker
    if (pinnedLocation) {
      const safePinLabel = escapeHtml(pinnedLocation.displayName.split(',')[0]);
      const pinIcon = L.divIcon({
        className: 'aegis-map-pin',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
          <div style="padding:2px 6px;background:#dc2626;color:#fff;border:1.5px solid #0f172a;font:800 10px/1.2 'IBM Plex Mono',monospace;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,.5);">📍 ${safePinLabel}</div>
          <div style="width:2px;height:10px;background:#dc2626;"></div>
        </div>`,
        iconSize: [0, 0],
      });
      L.marker([pinnedLocation.lat, pinnedLocation.lng], { icon: pinIcon, zIndexOffset: 900 }).addTo(group);
    }
  }, [nodes, edges, hazards, vehicles, orders, selectedNodeId, theater, nodeMap, onSelectNode, onClearHazard, roadVersion, pinnedLocation]);

  return (
    <div className="relative isolate z-0">
      {/* Tile selector bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] border-ink bg-concrete px-3 py-1.5 font-mono text-[11px]">
        <span className="font-bold uppercase tracking-wider text-ink">
          {theater === 'india' ? 'PAN-INDIA LIVE GOOGLE MAP · 16 CITIES' : 'BENGALURU METRO LIVE GOOGLE MAP'}
        </span>
        <div className="flex items-center gap-1" role="group" aria-label="Map tile layer">
          {(Object.keys(TILE_LAYERS) as TileLayerKey[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={tileKey === key}
              onClick={() => setTileKey(key)}
              className={`border-[1.5px] border-ink px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider cursor-pointer focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-blue ${
                tileKey === key ? 'bg-ink text-yellow' : 'bg-panel text-ink hover:bg-yellow/40'
              }`}
            >
              {TILE_LAYERS[key].label}
            </button>
          ))}
        </div>
      </div>

      {dropHazardMode && (
        <div
          role="status"
          className="border-b-[1.5px] border-ink bg-yellow px-4 py-1.5 font-mono text-[11px] font-extrabold uppercase text-ink"
        >
          HAZARD INJECTION ACTIVE: Click anywhere on the map to drop a {dropHazardMode} zone (press Esc to cancel).
        </div>
      )}

      <p id="real-map-a11y-hint" className="sr-only">
        Interactive map of relief depots, shelters, hazards, and vehicles. Keyboard users can also switch to Blueprint Grid or use the 04 Mission Console controls below.
      </p>

      <div
        ref={containerRef}
        role="region"
        aria-describedby="real-map-a11y-hint"
        aria-label={theater === 'india' ? 'Interactive Google Map of India Emergency Relief Network' : 'Interactive Google Map of Bengaluru Emergency Relief Network'}
        className={`h-[480px] w-full sm:h-[540px] ${dropHazardMode ? 'cursor-crosshair' : ''}`}
      />
    </div>
  );
});
