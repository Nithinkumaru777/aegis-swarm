import React, { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import type { HazardType, HazardZone, MapNode, ReliefOrder, RoadEdge, TheaterId, Vehicle } from '../types';
import { Panel } from '../ui/Panel';
import { cx } from '../ui/controls';
import { useSpringAttr } from '../ui/readouts';
import { SPRING, TICK_S } from '../ui/motion';
import { headingOf, lineCode } from '../lib/fleet';
import { LineStrips } from './LineStrips';

interface TacticalMapProps {
  theater?: TheaterId;
  nodes: MapNode[];
  edges: RoadEdge[];
  hazards: HazardZone[];
  vehicles: Vehicle[];
  /** Live orders; destinations of open orders emit SOS sonar. */
  orders?: ReliefOrder[];
  dropHazardMode: HazardType | null;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onMapDropHazard: (x: number, y: number, type: HazardType) => void;
  onClearHazard: (hazardId: string) => void;
}

const VIEW_W = 1000;
const VIEW_H = 640;

/**
 * Places a hazard label above its circle unless that spot collides with a node marker or node
 * name (e.g. the seeded Silk Board flood sits right under Koramangala); then it goes below.
 */
export function hazardLabelY(hz: Pick<HazardZone, 'x' | 'y' | 'radius'>, label: string, nodes: MapNode[]): number {
  const halfWidth = label.length * 3.1; // ~6.2px per glyph at 10px monospace
  const collides = (y: number) =>
    nodes.some(
      (n) => Math.abs(n.x - hz.x) < halfWidth + 10 && (Math.abs(n.y - y) < 16 || Math.abs(n.y + 21 - y) < 13)
    );
  const above = hz.y - hz.radius - 6;
  const below = hz.y + hz.radius + 14;
  if (above >= 12 && !collides(above)) return above;
  if (below <= VIEW_H - 6 && !collides(below)) return below;
  return Math.max(12, above);
}

/* SVG paint goes through style so the CSS custom properties resolve. */
const C = {
  ink: 'var(--color-ink)',
  panel: 'var(--color-panel)',
  onBlue: 'var(--color-on-blue)',
  blue: 'var(--color-blue)',
  blueDeep: 'var(--color-blue-deep)',
  yellow: 'var(--color-yellow)',
  red: 'var(--color-red)',
  green: 'var(--color-green)',
} as const;

const OPEN = new Set<ReliefOrder['status']>(['pending', 'assigned', 'in_transit', 'rerouted']);
const COLS = 'ABCDEFGHIJ';
const gridRef = (x: number, y: number) => `${COLS[Math.min(9, Math.max(0, Math.floor(x / 100)))]}${Math.min(7, Math.max(1, Math.floor(y / 100) + 1))}`;
const HAZARD_CODE: Record<HazardType, string> = { flood: 'FLD', storm: 'STM', landslide: 'LSD', roadblock: 'RBK' };
const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '_');
const pad = (n: number, w = 3) => String(n).padStart(w, '0');

/** 01 Relief network SVG blueprint: keyboard-operable stations and hazards, live vehicles and routes. */
export const TacticalMap: React.FC<TacticalMapProps> = ({
  theater = 'bengaluru',
  nodes,
  edges,
  hazards,
  vehicles,
  orders = [],
  dropHazardMode,
  selectedNodeId,
  onSelectNode,
  onMapDropHazard,
  onClearHazard,
}) => {
  const reduce = useReducedMotion() ?? false;
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const sos = useMemo(() => new Set(orders.filter((o) => OPEN.has(o.status)).map((o) => o.targetNodeId)), [orders]);

  const crossRef = useRef<SVGGElement>(null);
  const crossH = useRef<SVGLineElement>(null);
  const crossV = useRef<SVGLineElement>(null);
  const reticle = useRef<SVGGElement>(null);
  const crossText = useRef<SVGTextElement>(null);
  const readout = useRef<HTMLSpanElement>(null);

  const toView = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.round(((e.clientX - r.left) / r.width) * VIEW_W), y: Math.round(((e.clientY - r.top) / r.height) * VIEW_H) };
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!dropHazardMode) return;
    const { x, y } = toView(e);
    onMapDropHazard(x, y, dropHazardMode);
  };

  // Crosshair writes straight to the DOM so pointer movement never re-renders the board.
  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const { x, y } = toView(e);
    crossRef.current?.setAttribute('visibility', 'visible');
    crossH.current?.setAttribute('transform', `translate(0 ${y})`);
    crossV.current?.setAttribute('transform', `translate(${x} 0)`);
    reticle.current?.setAttribute('transform', `translate(${x} ${y})`);
    const flip = x > VIEW_W - 140;
    const t = crossText.current;
    if (t) {
      t.setAttribute('x', String(flip ? x - 16 : x + 16));
      t.setAttribute('y', String(y < 28 ? y + 26 : y - 14));
      t.setAttribute('text-anchor', flip ? 'end' : 'start');
      t.textContent = `${gridRef(x, y)} · ${pad(x)} ${pad(y)}`;
    }
    if (readout.current) readout.current.textContent = `${gridRef(x, y)}  X${pad(x, 4)}  Y${pad(y, 4)}`;
  };
  const handleLeave = () => {
    crossRef.current?.setAttribute('visibility', 'hidden');
    if (readout.current) readout.current.textContent = 'Cursor off board';
  };

  // In drop mode a node click/Enter drops the hazard on that node: the keyboard path for hazard injection.
  const activateNode = (node: MapNode) => {
    if (dropHazardMode) onMapDropHazard(node.x, node.y, dropHazardMode);
    else onSelectNode(node.id);
  };

  const live = vehicles.filter((v) => v.status !== 'idle').length;

  return (
    <Panel
      label={theater === 'india' ? 'All-India National Emergency Logistics Grid' : 'Bengaluru Emergency Logistics Grid'}
      plate="01"
      title="Relief network"
      meta={theater === 'india' ? 'All India · 21.8°N 79.2°E' : 'Bengaluru · 12.97°N 77.59°E'}
      actions={<Legend />}
      variant={dropHazardMode ? 'hazard' : 'paper'}
    >
      <AnimatePresence initial={false}>
        {dropHazardMode && (
          <m.div
            key="armed"
            role="status"
            initial={{ height: 0 }}
            animate={{ height: 'auto' }}
            exit={{ height: 0 }}
            transition={SPRING}
            className="overflow-hidden border-b-[1.5px] border-ink bg-yellow"
          >
            <p className="flex items-center gap-3 px-3 py-2 text-[12.5px] font-extrabold text-ink uppercase">
              <span className="hazard-tape is-live h-5 w-10 shrink-0 border-[1.5px] border-ink [--tape-size:5px]" aria-hidden="true" />
              <span>
                Hazard injection active: click anywhere on the map to drop a <span className="underline decoration-2 underline-offset-2">{dropHazardMode}</span> zone and
                watch vehicles reroute autonomously.
              </span>
            </p>
          </m.div>
        )}
      </AnimatePresence>

      <div className="on-dark relative aspect-[1000/640] w-full overflow-hidden bg-blue">
        <TopoContours reduce={reduce} />
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="group"
          aria-label="Interactive Bengaluru Emergency Response Tactical Map showing depots, shelters, hospitals, hazard zones, road statuses, and live autonomous relief vehicles"
          onClick={handleSvgClick}
          onMouseMove={handleMove}
          onMouseLeave={handleLeave}
          className={cx('absolute inset-0 block h-full w-full select-none', dropHazardMode ? 'cursor-none' : 'cursor-crosshair')}
        >
          <Defs hazards={hazards} />
          <rect width={VIEW_W} height={VIEW_H} fill="url(#board-grid)" />
          <Graticule />
          <Compass />
          <ScaleBar />

          {/* Roads */}
          <g pointerEvents="none" strokeLinecap="round">
            {edges.map((edge) => {
              const a = nodeMap.get(edge.from);
              const b = nodeMap.get(edge.to);
              return a && b ? <Road key={edge.id} edge={edge} a={a} b={b} /> : null;
            })}
          </g>

          {/* Hazards (click / Enter clears) */}
          <AnimatePresence>
            {hazards.map((hz) => (
              <Hazard key={hz.id} hz={hz} onClear={onClearHazard} />
            ))}
          </AnimatePresence>

          {/* Live lines */}
          <g pointerEvents="none">
            {vehicles.map((v) => (
              <Line key={`line-${v.id}`} v={v} nodeMap={nodeMap} reduce={reduce} />
            ))}
          </g>

          {/* Stations */}
          {nodes.map((node) => {
            const isSelected = selectedNodeId === node.id;
            return (
              <g
                key={node.id}
                tabIndex={0}
                role="button"
                aria-pressed={dropHazardMode ? undefined : isSelected}
                aria-label={
                  dropHazardMode
                    ? `Drop ${dropHazardMode} hazard at ${node.name}`
                    : `${node.name}, ${node.type}, zone ${node.zone}${node.populationAffected ? `, ${node.populationAffected} people affected` : ''}`
                }
                onClick={(e) => {
                  e.stopPropagation();
                  activateNode(node);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    activateNode(node);
                  }
                }}
                className="map-focusable cursor-pointer"
              >
                <circle className="focus-ring" cx={node.x} cy={node.y} r={21} fill="none" strokeWidth={2.5} />
                <circle cx={node.x} cy={node.y} r={15} fill="transparent" />
                {sos.has(node.id) && <Sonar node={node} />}
                <Station node={node} />
                <AnimatePresence>{isSelected && !dropHazardMode && <Brackets key="sel" x={node.x} y={node.y} />}</AnimatePresence>
                <text
                  x={node.x}
                  y={node.y + 21}
                  textAnchor="middle"
                  className="pointer-events-none text-[10.5px] font-extrabold"
                  style={{ fill: isSelected ? C.yellow : C.panel, stroke: C.blue, paintOrder: 'stroke' }}
                  strokeWidth={4}
                  strokeLinejoin="round"
                >
                  {node.name}
                </text>
              </g>
            );
          })}

          {/* Units */}
          <g pointerEvents="none">
            {vehicles.map((v) => (
              <Unit key={v.id} v={v} heading={headingOf(v, nodeMap)} reduce={reduce} />
            ))}
          </g>

          {/* Top layer: hazard plates */}
          <g pointerEvents="none">
            <AnimatePresence>
              {hazards.map((hz) => (
                <HazardPlate key={`plate-${hz.id}`} hz={hz} nodes={nodes} />
              ))}
            </AnimatePresence>
          </g>

          {/* Crosshair */}
          <g ref={crossRef} visibility="hidden" pointerEvents="none">
            <line ref={crossH} x1={0} x2={VIEW_W} y1={0} y2={0} style={{ stroke: dropHazardMode ? C.red : C.yellow }} strokeOpacity={0.6} strokeWidth={1} strokeDasharray="2 5" />
            <line ref={crossV} x1={0} x2={0} y1={0} y2={VIEW_H} style={{ stroke: dropHazardMode ? C.red : C.yellow }} strokeOpacity={0.6} strokeWidth={1} strokeDasharray="2 5" />
            <g ref={reticle}>
              {dropHazardMode ? (
                <>
                  <circle r={66} fill="url(#hatch-prohibit)" fillOpacity={0.55} />
                  <circle r={66} fill="none" style={{ stroke: C.red }} strokeWidth={2.5} />
                  <WarningGlyph />
                </>
              ) : (
                <>
                  <rect x={-8} y={-8} width={16} height={16} fill="none" style={{ stroke: C.yellow }} strokeWidth={1.5} />
                  <path d="M-16 0h-6M16 0h6M0 -16v-6M0 16v6" style={{ stroke: C.yellow }} strokeWidth={1.5} />
                </>
              )}
            </g>
            <text
              ref={crossText}
              className="font-mono text-[10px] font-bold tnum"
              style={{ fill: C.yellow, stroke: C.blueDeep, paintOrder: 'stroke' }}
              strokeWidth={4}
              strokeLinejoin="round"
            />
          </g>
        </svg>
      </div>

      {/* Status rail */}
      <div className="on-dark flex flex-wrap items-center gap-x-6 gap-y-1 border-t-[1.5px] border-ink bg-ink px-3 py-2 font-mono text-[11px] font-semibold uppercase text-panel">
        <span ref={readout} aria-hidden="true" className="min-w-[170px] whitespace-pre text-yellow tnum">
          Cursor off board
        </span>
        <span className="tnum">
          Lines open <span className="text-yellow">{live}</span>/{vehicles.length}
        </span>
        <span className="tnum">
          Hazards <span className={hazards.length ? 'text-yellow' : undefined}>{hazards.length}</span>
        </span>
        <span className="tnum">SOS {sos.size}</span>
        <span className="basis-full normal-case text-yellow sm:ml-auto sm:basis-auto">
          {dropHazardMode ? `Click the map to drop a ${dropHazardMode} zone` : 'Click a station to set the SOS target · click a red zone to clear it'}
        </span>
      </div>

      <LineStrips vehicles={vehicles} nodeMap={nodeMap} />
    </Panel>
  );
};

/* ====================================================================== */
/*  Board furniture                                                       */
/* ====================================================================== */

const Defs = React.memo(function Defs({ hazards }: { hazards: HazardZone[] }) {
  return (
    <defs>
      <pattern id="board-grid" width="100" height="100" patternUnits="userSpaceOnUse">
        <path d="M100 0H0V100" fill="none" style={{ stroke: C.onBlue }} strokeOpacity={0.12} strokeWidth={1} />
        <path d="M50 0V100M0 50H100" fill="none" style={{ stroke: C.onBlue }} strokeOpacity={0.05} strokeWidth={1} />
      </pattern>
      {/* ISO red/white prohibition hatch */}
      <pattern id="hatch-prohibit" width="12" height="12" patternUnits="userSpaceOnUse">
        <rect width="12" height="12" style={{ fill: C.red }} />
        <path d="M-3 3l6-6M0 12 12 0M9 15l6-6" style={{ stroke: C.panel }} strokeWidth={3} />
      </pattern>
      <linearGradient id="beam" x1="10" y1="0" x2="46" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0" style={{ stopColor: C.yellow }} stopOpacity={0.55} />
        <stop offset="1" style={{ stopColor: C.yellow }} stopOpacity={0} />
      </linearGradient>
      <linearGradient id="comet" x1="0" y1="0" x2="-20" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0" style={{ stopColor: C.panel }} stopOpacity={1} />
        <stop offset="1" style={{ stopColor: C.panel }} stopOpacity={0} />
      </linearGradient>
      {hazards.map((hz) => (
        <clipPath key={hz.id} id={`clip-${safeId(hz.id)}`}>
          <circle cx={hz.x} cy={hz.y} r={hz.radius} />
        </clipPath>
      ))}
    </defs>
  );
});

const Graticule = React.memo(function Graticule() {
  return (
    <g className="font-mono text-[9px] font-bold" style={{ fill: C.onBlue }} fillOpacity={0.55} pointerEvents="none">
      {[...COLS].map((c, i) => (
        <text key={c} x={i * 100 + 50} y={13} textAnchor="middle">
          {c}
        </text>
      ))}
      {Array.from({ length: 6 }, (_, i) => (
        <text key={i} x={7} y={i * 100 + 54}>
          {i + 1}
        </text>
      ))}
    </g>
  );
});

const Compass = React.memo(function Compass() {
  return (
    <g transform="translate(948 58)" pointerEvents="none">
      <circle r={24} fill="none" style={{ stroke: C.onBlue }} strokeOpacity={0.45} strokeWidth={1} />
      <g className="anim-spin-slow">
        {Array.from({ length: 24 }, (_, i) => (
          <line key={i} x1={0} y1={-24} x2={0} y2={i % 6 === 0 ? -19 : -21.5} transform={`rotate(${i * 15})`} style={{ stroke: C.onBlue }} strokeOpacity={0.5} strokeWidth={1} />
        ))}
      </g>
      <path d="M0 -17 5 0H-5Z" style={{ fill: C.yellow }} />
      <path d="M0 17 5 0H-5Z" style={{ fill: C.onBlue }} fillOpacity={0.5} />
      <text y={-29} textAnchor="middle" className="text-[10px] font-black" style={{ fill: C.yellow }}>
        N
      </text>
    </g>
  );
});

const ScaleBar = React.memo(function ScaleBar() {
  return (
    <g transform="translate(830 612)" pointerEvents="none" className="font-mono text-[8.5px] font-bold">
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={i * 32} y={0} width={32} height={5} style={{ fill: i % 2 ? C.blue : C.onBlue, stroke: C.onBlue }} strokeWidth={1} />
      ))}
      {[0, 1, 2, 3, 4].map((i) => (
        <text key={i} x={i * 32} y={16} textAnchor="middle" style={{ fill: C.onBlue }} fillOpacity={0.75}>
          {i * 2}
        </text>
      ))}
      <text x={136} y={6} style={{ fill: C.onBlue }} fillOpacity={0.75}>
        KM
      </text>
    </g>
  );
});

/**
 * Live topographic contours under the board (Motion Index #148): value noise sampled on a coarse
 * grid, marching squares per level, redrawn at ~30fps. Reduced motion draws one still frame.
 */
function TopoContours({ reduce }: { reduce: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext('2d');
    if (!g) return;
    const css = getComputedStyle(cv);
    const line = css.getPropertyValue('--color-on-blue').trim() || 'white';
    const accent = css.getPropertyValue('--color-yellow').trim() || 'yellow';

    const hash = (x: number, y: number) => {
      const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
      return s - Math.floor(s);
    };
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const noise = (x: number, y: number) => {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const xf = x - xi;
      const yf = y - yi;
      const u = xf * xf * (3 - 2 * xf);
      const v = yf * yf * (3 - 2 * yf);
      return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
    };

    const CELL = 12;
    const LEVELS = [0.3, 0.38, 0.46, 0.54, 0.62, 0.7];
    let w = 0;
    let h = 0;
    let cols = 0;
    let rows = 0;
    let t = 0;
    let field = new Float32Array(0);
    let raf = 0;
    let frame = 0;

    const draw = () => {
      for (let y = 0; y <= rows; y++)
        for (let x = 0; x <= cols; x++) field[y * (cols + 1) + x] = noise(x * 0.07 + t, y * 0.07) * 0.7 + noise(x * 0.18 - t, y * 0.18 + t * 0.6) * 0.3;
      g.clearRect(0, 0, w, h);
      g.lineWidth = 1;
      LEVELS.forEach((level, n) => {
        g.strokeStyle = n === 3 ? accent : line;
        g.globalAlpha = n === 3 ? 0.22 : 0.1;
        g.beginPath();
        for (let y = 0; y < rows; y++)
          for (let x = 0; x < cols; x++) {
            const a = field[y * (cols + 1) + x];
            const b = field[y * (cols + 1) + x + 1];
            const c = field[(y + 1) * (cols + 1) + x + 1];
            const d = field[(y + 1) * (cols + 1) + x];
            const cut: number[] = [];
            const edge = (v0: number, v1: number, x0: number, y0: number, x1: number, y1: number) => {
              if (v0 < level === v1 < level) return;
              const k = (level - v0) / (v1 - v0);
              cut.push((x + lerp(x0, x1, k)) * CELL, (y + lerp(y0, y1, k)) * CELL);
            };
            edge(a, b, 0, 0, 1, 0);
            edge(b, c, 1, 0, 1, 1);
            edge(c, d, 1, 1, 0, 1);
            edge(d, a, 0, 1, 0, 0);
            for (let i = 0; i + 3 < cut.length; i += 4) {
              g.moveTo(cut[i], cut[i + 1]);
              g.lineTo(cut[i + 2], cut[i + 3]);
            }
          }
        g.stroke();
      });
      g.globalAlpha = 1;
    };

    const loop = () => {
      raf = requestAnimationFrame(loop);
      frame += 1;
      if (frame % 2) return; // ~30fps is plenty for drifting terrain
      t += 0.0016;
      draw();
    };

    const ro = new ResizeObserver(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = cv.clientWidth;
      h = cv.clientHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(w / CELL);
      rows = Math.ceil(h / CELL);
      field = new Float32Array((cols + 1) * (rows + 1));
      draw();
    });
    ro.observe(cv);
    if (!reduce) loop();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [reduce]);

  return <canvas ref={ref} aria-hidden="true" className="absolute inset-0 h-full w-full" />;
}

/* ====================================================================== */
/*  Network                                                               */
/* ====================================================================== */

function Road({ edge, a, b }: { edge: RoadEdge; a: MapNode; b: MapNode }) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const base = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  switch (edge.status) {
    case 'blocked':
      return (
        <g>
          <line {...base} style={{ stroke: C.red }} strokeWidth={3.4} />
          <rect x={mx - 6} y={my - 6} width={12} height={12} style={{ fill: C.red, stroke: C.panel }} strokeWidth={1.5} />
          <path d={`M${mx - 3} ${my - 3}l6 6M${mx + 3} ${my - 3}l-6 6`} style={{ stroke: C.panel }} strokeWidth={1.8} />
        </g>
      );
    case 'flooded':
      return (
        <g>
          <line {...base} style={{ stroke: C.red }} strokeOpacity={0.35} strokeWidth={7} />
          <line {...base} style={{ stroke: C.panel }} strokeWidth={2.6} strokeDasharray="0.1 6" />
        </g>
      );
    case 'congested':
      return <line {...base} style={{ stroke: C.panel }} strokeOpacity={0.85} strokeWidth={2.4} strokeDasharray="7 4" strokeLinecap="butt" />;
    default:
      return <line {...base} style={{ stroke: C.onBlue }} strokeOpacity={0.4} strokeWidth={2.4} />;
  }
}

/** ISO warning triangle: yellow, ink border, ink exclamation. Centred on 0,0. */
function WarningGlyph({ size = 1 }: { size?: number }) {
  return (
    <g transform={`scale(${size})`}>
      <path d="M0 -11 11 8H-11Z" style={{ fill: C.yellow, stroke: C.ink }} strokeWidth={2} strokeLinejoin="round" />
      <path d="M0 -4V2.5" style={{ stroke: C.ink }} strokeWidth={2.4} />
      <circle cy={5.4} r={1.4} style={{ fill: C.ink }} />
    </g>
  );
}

function Hazard({ hz, onClear }: { hz: HazardZone; onClear: (id: string) => void }) {
  return (
    <m.g
      role="button"
      tabIndex={0}
      aria-label={`Clear hazard: ${hz.name}, ${hz.type}, ${hz.severity} severity, ${hz.affectedEdgeIds.length} roads affected`}
      onClick={(e) => {
        e.stopPropagation();
        onClear(hz.id);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClear(hz.id);
        }
      }}
      className="map-focusable cursor-pointer"
      initial={{ opacity: 0, scale: 0.2 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.4 }}
      transition={SPRING}
    >
      <title>{`${hz.name} (${hz.type}, ${hz.severity}) — Click to clear hazard`}</title>
      <circle className="focus-ring" cx={hz.x} cy={hz.y} r={hz.radius + 6} fill="none" strokeWidth={3} />
      {[0, 0.8, 1.6].map((d) => (
        <circle key={d} cx={hz.x} cy={hz.y} r={hz.radius + 10} fill="none" style={{ stroke: C.red, animationDelay: `${d}s` }} strokeWidth={2} className="anim-sonar" />
      ))}
      <g clipPath={`url(#clip-${safeId(hz.id)})`} opacity={hz.severity === 'critical' || hz.severity === 'high' ? 0.5 : 0.32}>
        <rect x={hz.x - hz.radius - 14} y={hz.y - hz.radius} width={hz.radius * 2 + 14} height={hz.radius * 2} fill="url(#hatch-prohibit)" className="anim-hatch" />
      </g>
      <circle cx={hz.x} cy={hz.y} r={hz.radius} fill="none" style={{ stroke: C.red }} strokeWidth={3} />
      <circle cx={hz.x} cy={hz.y} r={hz.radius - 4} fill="none" style={{ stroke: C.panel }} strokeOpacity={0.8} strokeWidth={1} />
      <g transform={`translate(${hz.x} ${hz.y})`}>
        <WarningGlyph />
      </g>
    </m.g>
  );
}

function HazardPlate({ hz, nodes }: { hz: HazardZone; nodes: MapNode[] }) {
  const label = `⚠ ${hz.name}`;
  const baseline = hazardLabelY(hz, label, nodes);
  const code = HAZARD_CODE[hz.type];
  const w = (hz.name.length + code.length + 1) * 6.2 + 34;
  const cx0 = Math.min(VIEW_W - w / 2 - 4, Math.max(w / 2 + 4, hz.x));
  const x0 = cx0 - w / 2;
  return (
    <m.g initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={SPRING}>
      <rect x={x0 + 2} y={baseline - 11} width={w} height={17} style={{ fill: C.ink }} />
      <rect x={x0} y={baseline - 13} width={w} height={17} style={{ fill: C.red, stroke: C.ink }} strokeWidth={1.5} />
      <g transform={`translate(${x0 + 11} ${baseline - 4.5}) scale(0.55)`}>
        <WarningGlyph />
      </g>
      <text x={x0 + 22} y={baseline} className="font-mono text-[10px] font-bold" style={{ fill: C.yellow }}>
        {code}
      </text>
      <text x={x0 + 22 + (code.length + 1) * 6.2} y={baseline} className="font-mono text-[10px] font-bold" style={{ fill: C.panel }}>
        {hz.name}
      </text>
    </m.g>
  );
}

function Line({ v, nodeMap, reduce }: { v: Vehicle; nodeMap: Map<string, MapNode>; reduce: boolean }) {
  if (v.status === 'idle' || v.route.length < 2) return null;
  const pts = v.route.map((id) => nodeMap.get(id)).filter((n): n is MapNode => Boolean(n));
  if (pts.length < 2) return null;
  const returning = v.status === 'returning';
  const cut = v.status === 'rerouting';
  const full = pts.map((n) => `${n.x},${n.y}`).join(' ');
  const ahead = [`${v.position.x},${v.position.y}`, ...pts.slice(Math.min(v.routeSegmentIndex + 1, pts.length - 1)).map((n) => `${n.x},${n.y}`)].join(' ');
  const d = `M${pts.map((n) => `${n.x} ${n.y}`).join(' L')}`;
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  const dur = Math.max(2.2, len / 100);
  const end = pts[pts.length - 1];
  const tone = cut ? C.red : C.yellow;

  if (returning) {
    return <polyline points={ahead} fill="none" style={{ stroke: C.panel }} strokeOpacity={0.7} strokeWidth={2} strokeDasharray="3 5" strokeLinecap="round" strokeLinejoin="round" />;
  }

  return (
    <g strokeLinecap="round" strokeLinejoin="round">
      <polyline points={full} fill="none" style={{ stroke: tone }} strokeOpacity={0.28} strokeWidth={4} />
      <polyline points={ahead} fill="none" style={{ stroke: C.ink }} strokeOpacity={0.55} strokeWidth={8.5} />
      <polyline points={ahead} fill="none" style={{ stroke: tone }} strokeWidth={5} />
      <polyline points={ahead} fill="none" style={{ stroke: C.ink }} strokeOpacity={0.5} strokeWidth={1.4} strokeDasharray="1 11" className="anim-march" />
      {/* terminus marker */}
      <rect x={end.x - 5} y={end.y - 5} width={10} height={10} style={{ fill: C.ink, stroke: tone }} strokeWidth={2} transform={`rotate(45 ${end.x} ${end.y})`} />
      {!reduce && !cut && (
        <g key={v.route.join('>')}>
          {[0, 0.5].map((o) => (
            <g key={o}>
              <path d="M3 0-20-2v4z" fill="url(#comet)" />
              <circle r={3} style={{ fill: C.panel, stroke: C.ink }} strokeWidth={1} />
              <animateMotion dur={`${dur}s`} begin={`-${(dur * o).toFixed(2)}s`} repeatCount="indefinite" rotate="auto" path={d} />
            </g>
          ))}
        </g>
      )}
    </g>
  );
}

function Station({ node }: { node: MapNode }) {
  const { x, y } = node;
  switch (node.type) {
    case 'depot':
      return (
        <g>
          <g className="anim-spin-slow" style={{ transformBox: 'view-box', transformOrigin: `${x}px ${y}px` }}>
            <path
              d={`M${x - 14} ${y - 8}v-6h6M${x + 8} ${y - 14}h6v6M${x + 14} ${y + 8}v6h-6M${x - 8} ${y + 14}h-6v-6`}
              fill="none"
              style={{ stroke: C.yellow }}
              strokeWidth={2}
            />
          </g>
          <rect x={x - 8} y={y - 8} width={16} height={16} style={{ fill: C.panel, stroke: C.ink }} strokeWidth={2} />
          <rect x={x - 3.5} y={y - 3.5} width={7} height={7} style={{ fill: C.blue }} />
        </g>
      );
    case 'hospital':
      return (
        <g>
          <rect x={x - 9} y={y - 9} width={18} height={18} style={{ fill: C.red, stroke: C.panel }} strokeWidth={1.8} />
          <path d={`M${x} ${y - 5.5}v11M${x - 5.5} ${y}h11`} style={{ stroke: C.panel }} strokeWidth={3} />
        </g>
      );
    case 'shelter':
      return (
        <g>
          <rect x={x - 9} y={y - 9} width={18} height={18} style={{ fill: C.green, stroke: C.panel }} strokeWidth={1.8} />
          <path d={`M${x - 5.5} ${y + 5}V${y - 0.5}L${x} ${y - 5.5}L${x + 5.5} ${y - 0.5}V${y + 5}Z`} style={{ fill: C.panel }} />
          <rect x={x - 1.5} y={y + 1} width={3} height={4} style={{ fill: C.green }} />
        </g>
      );
    default:
      return <circle cx={x} cy={y} r={6} style={{ fill: C.panel, stroke: C.ink }} strokeWidth={2.5} />;
  }
}

function Sonar({ node }: { node: MapNode }) {
  return (
    <g pointerEvents="none">
      {[0, 0.8, 1.6].map((d) => (
        <circle key={d} cx={node.x} cy={node.y} r={38} fill="none" style={{ stroke: C.yellow, animationDelay: `${d}s` }} strokeWidth={2} className="anim-sonar" />
      ))}
      <g transform={`translate(${node.x + 13} ${node.y - 22})`}>
        <rect width={26} height={12} style={{ fill: C.ink, stroke: C.yellow }} strokeWidth={1} />
        <text x={13} y={9} textAnchor="middle" className="font-mono text-[8.5px] font-bold" style={{ fill: C.yellow }}>
          SOS
        </text>
      </g>
    </g>
  );
}

function Brackets({ x, y }: { x: number; y: number }) {
  const r = 17;
  const k = 7;
  return (
    <m.g initial={{ opacity: 0, scale: 1.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} transition={SPRING} pointerEvents="none">
      <path
        d={`M${x - r} ${y - r + k}V${y - r}H${x - r + k}M${x + r - k} ${y - r}H${x + r}V${y - r + k}M${x + r} ${y + r - k}V${y + r}H${x + r - k}M${x - r + k} ${y + r}H${x - r}V${y + r - k}`}
        fill="none"
        style={{ stroke: C.yellow }}
        strokeWidth={2.5}
      />
    </m.g>
  );
}

/* ====================================================================== */
/*  Units                                                                 */
/* ====================================================================== */

function Unit({ v, heading, reduce }: { v: Vehicle; heading: number | undefined; reduce: boolean }) {
  const idle = v.status === 'idle';
  const cut = v.status === 'rerouting';
  const moving = !idle && !cut;
  const body = cut ? C.red : idle ? C.panel : v.status === 'returning' ? C.panel : C.yellow;
  const code = lineCode(v);
  const plateW = v.callsign.length * 5.6 + 24;

  return (
    <m.g initial={false} animate={{ x: v.position.x, y: v.position.y }} transition={reduce ? { duration: 0 } : { duration: TICK_S, ease: 'linear' }}>
      <title>{`${v.callsign} (${v.type}) | Status: ${v.status} | Fuel/Bat: ${v.batteryOrFuelPct}%`}</title>
      <Heading angle={heading}>
        {v.type === 'drone' ? <Drone body={body} active={!idle} /> : v.type === 'amphibious' ? <Amphib body={body} moving={moving} /> : <Truck body={body} moving={moving} />}
      </Heading>
      {cut && <circle r={18} fill="none" style={{ stroke: C.red }} strokeWidth={2} strokeDasharray="4 3" className="anim-blink" />}
      {/* Destination plate (never rotates) */}
      <g transform={`translate(${-plateW / 2} -31)`}>
        <rect width={plateW} height={13} style={{ fill: C.ink }} />
        <rect width={14} height={13} style={{ fill: idle ? C.panel : C.yellow }} />
        <text x={7} y={9.5} textAnchor="middle" className="font-mono text-[8.5px] font-bold" style={{ fill: C.ink }}>
          {code}
        </text>
        <text x={18} y={9.5} className="font-mono text-[8.5px] font-bold tnum" style={{ fill: idle ? C.panel : C.yellow }}>
          {v.callsign}
        </text>
      </g>
    </m.g>
  );
}

/** Rotates children to `angle`, springing the short way round; undefined holds the last heading. */
function Heading({ angle, children }: { angle: number | undefined; children: React.ReactNode }) {
  const last = useRef(angle ?? 0);
  if (angle !== undefined) {
    const delta = ((((angle - last.current) % 360) + 540) % 360) - 180;
    last.current += delta;
  }
  const ref = useSpringAttr<SVGGElement>(last.current, (d) => `rotate(${d.toFixed(2)})`, { stiffness: 150, damping: 22 });
  return <g ref={ref}>{children}</g>;
}

function Truck({ body, moving }: { body: string; moving: boolean }) {
  return (
    <g>
      {moving && <path d="M12 0 46 -13 46 13Z" fill="url(#beam)" className="anim-beam" />}
      <rect x={-12} y={-6.5} width={14} height={13} style={{ fill: body, stroke: C.ink }} strokeWidth={2} />
      <path d="M2 -6.5h6l4.5 3.5v6L8 6.5H2Z" style={{ fill: C.ink }} />
      <path d="M5 -3.5h3l2 1.5" style={{ stroke: body }} strokeWidth={1.5} fill="none" />
    </g>
  );
}

function Drone({ body, active }: { body: string; active: boolean }) {
  const rotors: Array<[number, number]> = [
    [7.5, -7.5],
    [7.5, 7.5],
    [-7.5, 7.5],
    [-7.5, -7.5],
  ];
  return (
    <g>
      {active && <circle r={17} fill="none" style={{ stroke: C.yellow }} strokeOpacity={0.7} strokeWidth={1.2} strokeDasharray="2 3" className="anim-breathe" />}
      <path d="M-7.5 -7.5 7.5 7.5M7.5 -7.5-7.5 7.5" style={{ stroke: C.ink }} strokeWidth={3} />
      {rotors.map(([rx, ry]) => (
        <g key={`${rx}${ry}`} transform={`translate(${rx} ${ry})`}>
          <circle r={4.8} style={{ fill: body, stroke: C.ink }} strokeWidth={1.5} />
          <g className={active ? 'anim-rotor' : undefined}>
            <path d="M-4 0h8" style={{ stroke: C.ink }} strokeWidth={1.6} />
          </g>
        </g>
      ))}
      <path d="M6 0-4 -5v10Z" style={{ fill: body, stroke: C.ink }} strokeWidth={1.5} strokeLinejoin="round" />
    </g>
  );
}

function Amphib({ body, moving }: { body: string; moving: boolean }) {
  return (
    <g>
      {moving &&
        [0, 0.45, 0.9].map((d) => (
          <ellipse key={d} cx={-17} cy={0} rx={9} ry={7.5} fill="none" style={{ stroke: C.panel, animationDelay: `${d}s` }} strokeWidth={1.3} className="anim-wake" />
        ))}
      <path d="M14 0 8 -8H-9L-12 -5V5L-9 8H8Z" style={{ fill: body, stroke: C.ink }} strokeWidth={2} strokeLinejoin="round" />
      <rect x={-4} y={-3} width={8} height={6} style={{ fill: C.ink }} />
      <path d="M4 0h7" style={{ stroke: C.ink }} strokeWidth={2.2} />
    </g>
  );
}

/* ====================================================================== */
/*  Legend                                                                */
/* ====================================================================== */

function Legend() {
  const li = 'inline-flex items-center gap-1.5';
  return (
    <ul aria-label="Map legend" className="hidden flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10.5px] font-semibold uppercase text-ink-2 lg:flex">
      <li className={li}>
        <svg viewBox="0 0 14 14" className="size-3.5" aria-hidden="true">
          <rect x="1" y="1" width="12" height="12" className="fill-panel stroke-ink" strokeWidth={1.8} />
          <rect x="4.5" y="4.5" width="5" height="5" className="fill-blue" />
        </svg>
        Depot
      </li>
      <li className={li}>
        <svg viewBox="0 0 14 14" className="size-3.5" aria-hidden="true">
          <rect width="14" height="14" className="fill-green" />
          <path d="M3 11V6.5L7 3l4 3.5V11Z" className="fill-panel" />
        </svg>
        Shelter
      </li>
      <li className={li}>
        <svg viewBox="0 0 14 14" className="size-3.5" aria-hidden="true">
          <rect width="14" height="14" className="fill-red" />
          <path d="M7 3v8M3 7h8" className="stroke-panel" strokeWidth={2.4} />
        </svg>
        Hospital
      </li>
      <li className={li}>
        <svg viewBox="0 0 22 8" className="h-2 w-[22px]" aria-hidden="true">
          <path d="M1 4h20" className="stroke-ink" strokeWidth={6} strokeLinecap="round" />
          <path d="M1 4h20" className="stroke-yellow" strokeWidth={3.5} strokeLinecap="round" />
        </svg>
        Line
      </li>
      <li className={li}>
        <svg viewBox="0 0 16 14" className="h-3.5 w-4" aria-hidden="true">
          <path d="M8 1 15 13H1Z" className="fill-yellow stroke-ink" strokeWidth={1.6} strokeLinejoin="round" />
        </svg>
        Hazard
      </li>
    </ul>
  );
}
