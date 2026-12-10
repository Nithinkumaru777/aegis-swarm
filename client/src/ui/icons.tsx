import React from 'react';
import { m, useReducedMotion, type Variants } from 'framer-motion';
import type { AgentRole } from '../types';
import { SPRING } from './motion';

/**
 * Animated, hand-drawn 16×16 icon set. Each icon declares `rest` / `hover` / `tap` variants, so
 * placed inside a TacButton (or any motion parent broadcasting those labels) it reacts to the
 * pointer without extra wiring. Continuous loops are skipped under prefers-reduced-motion.
 */

interface IconProps {
  className?: string;
}

const SVG = {
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.9,
  strokeLinecap: 'butt',
  strokeLinejoin: 'miter',
  'aria-hidden': true,
  focusable: false,
} as const;

const DEFAULT_SIZE = 'size-3.5 shrink-0';
const loop = (duration: number, ease: 'linear' | 'easeInOut' = 'linear') => ({ duration, repeat: Infinity, ease });

/** Reset: radar-refresh arc that winds back on hover and whips round on press; spins while busy. */
export function IconRadarReset({ className = DEFAULT_SIZE, spinning = false }: IconProps & { spinning?: boolean }) {
  const reduce = useReducedMotion();
  return (
    <m.svg
      {...SVG}
      className={className}
      variants={{ rest: { rotate: 0 }, hover: { rotate: -110 }, tap: { rotate: -320 } }}
      animate={spinning && !reduce ? { rotate: -360 } : undefined}
      transition={spinning && !reduce ? loop(0.8) : SPRING}
    >
      <path d="M13.4 8.6A5.5 5.5 0 1 1 11.6 3.9" />
      <path d="M12.2 1.4v3.1H9.1" />
      <circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none" />
    </m.svg>
  );
}

/** SOS bolt: steady charge pulse while armed, kicks up on hover. */
export function IconBolt({ className = DEFAULT_SIZE, live = true }: IconProps & { live?: boolean }) {
  const reduce = useReducedMotion();
  return (
    <m.svg
      {...SVG}
      className={className}
      variants={{ rest: { scale: 1, rotate: 0 }, hover: { scale: 1.2, rotate: -10 }, tap: { scale: 0.85, rotate: 0 } }}
      transition={SPRING}
    >
      <m.path
        d="M9.2 1.2 3.4 9.1h4.1l-1.1 5.7 6.2-8.1H8.4z"
        fill="currentColor"
        stroke="none"
        animate={live && !reduce ? { opacity: [1, 0.35, 1] } : undefined}
        transition={loop(1.25, 'easeInOut')}
      />
    </m.svg>
  );
}

const PLAY_L = 'M4 2.5 L8.5 5.25 L8.5 10.75 L4 13.5 Z';
const PLAY_R = 'M8.5 5.25 L13 8 L13 8 L8.5 10.75 Z';
const PAUSE_L = 'M3.5 2.5 L6.6 2.5 L6.6 13.5 L3.5 13.5 Z';
const PAUSE_R = 'M9.4 2.5 L12.5 2.5 L12.5 13.5 L9.4 13.5 Z';

/** Play ⇄ pause: the two halves of the triangle morph into the two pause bars. */
export function IconPlayPause({ className = DEFAULT_SIZE, playing }: IconProps & { playing: boolean }) {
  const morph = { duration: 0.32, ease: [0.2, 0.8, 0.2, 1] as const };
  return (
    <m.svg
      {...SVG}
      className={className}
      variants={{ rest: { scale: 1 }, hover: { scale: 1.12 }, tap: { scale: 0.82 } }}
      transition={SPRING}
    >
      <m.path fill="currentColor" stroke="none" initial={false} animate={{ d: playing ? PAUSE_L : PLAY_L }} transition={morph} />
      <m.path fill="currentColor" stroke="none" initial={false} animate={{ d: playing ? PAUSE_R : PLAY_R }} transition={morph} />
    </m.svg>
  );
}

/** Dispatch arrow: slides forward with speed lines on hover, launches on press. */
export function IconArrow({ className = DEFAULT_SIZE }: IconProps) {
  return (
    <m.svg
      {...SVG}
      className={className}
      variants={{ rest: { x: 0, opacity: 1 }, hover: { x: 3 }, tap: { x: 7, opacity: 0.3 } }}
      transition={SPRING}
    >
      <m.path
        d="M-1 5h3M-1 11h3"
        strokeWidth={1}
        variants={{ rest: { opacity: 0, x: 3 }, hover: { opacity: 0.7, x: 0 }, tap: { opacity: 1, x: -2 } }}
        transition={SPRING}
      />
      <path d="M3 8h9M8.6 4.2 12.4 8l-3.8 3.8" />
    </m.svg>
  );
}

const WAVE = (y: number) => `M-4 ${y} q1 -1.9 2 0 t2 0 t2 0 t2 0 t2 0 t2 0 t2 0 t2 0 t2 0 t2 0 t2 0 t2 0`;

/** Flood: double wave that rolls continuously while the drop mode is armed. */
export function IconWave({ className = DEFAULT_SIZE, active = false }: IconProps & { active?: boolean }) {
  const reduce = useReducedMotion();
  return (
    <m.svg {...SVG} className={className} variants={{ rest: { y: 0 }, hover: { y: -1 }, tap: { y: 1 } }} transition={SPRING}>
      <m.g
        variants={{ rest: { x: 0 }, hover: { x: -2 } }}
        animate={active && !reduce ? { x: [0, -4] } : undefined}
        transition={active ? loop(0.7) : SPRING}
      >
        <path d={WAVE(6)} />
        <path d={WAVE(11)} />
      </m.g>
    </m.svg>
  );
}

/** Roadblock: octagon that shakes on hover; its bar blinks while armed. */
export function IconBlock({ className = DEFAULT_SIZE, active = false }: IconProps & { active?: boolean }) {
  const reduce = useReducedMotion();
  return (
    <m.svg
      {...SVG}
      className={className}
      variants={{
        rest: { rotate: 0, scale: 1 },
        hover: { rotate: [0, -14, 11, -7, 4, 0], transition: { duration: 0.45 } },
        tap: { scale: 0.82 },
      }}
      transition={SPRING}
    >
      <path d="M5.3 1.5h5.4l3.8 3.8v5.4l-3.8 3.8H5.3l-3.8-3.8V5.3z" />
      <m.path
        d="M4.6 8h6.8"
        animate={active && !reduce ? { opacity: [1, 0.2, 1] } : undefined}
        transition={loop(0.6)}
      />
    </m.svg>
  );
}

/** Targeting reticle: contracts and rotates onto target on hover. */
export function IconTarget({ className = DEFAULT_SIZE }: IconProps) {
  return (
    <m.svg
      {...SVG}
      className={className}
      variants={{ rest: { scale: 1, rotate: 0 }, hover: { scale: 0.84, rotate: 45 }, tap: { scale: 0.66, rotate: 90 } }}
      transition={SPRING}
    >
      <circle cx="8" cy="8" r="4.4" />
      <path d="M8 1v2.6M8 12.4V15M1 8h2.6M12.4 8H15" />
      <circle cx="8" cy="8" r="1" fill="currentColor" stroke="none" />
    </m.svg>
  );
}

/** AI briefing: four-point spark that turns on hover and spins while the model is thinking. */
export function IconSpark({ className = DEFAULT_SIZE, busy = false }: IconProps & { busy?: boolean }) {
  const reduce = useReducedMotion();
  return (
    <m.svg
      {...SVG}
      className={className}
      variants={{ rest: { rotate: 0, scale: 1 }, hover: { rotate: 90, scale: 1.12 }, tap: { rotate: 135, scale: 0.8 } }}
      animate={busy && !reduce ? { rotate: 360 } : undefined}
      transition={busy && !reduce ? loop(1.1) : SPRING}
    >
      <path d="M8 1.3 9.5 6.5 14.7 8 9.5 9.5 8 14.7 6.5 9.5 1.3 8 6.5 6.5z" fill="currentColor" stroke="none" />
    </m.svg>
  );
}

/** Disclosure chevron that rotates when open. */
export function IconChevron({ className = DEFAULT_SIZE, open }: IconProps & { open: boolean }) {
  return (
    <m.svg {...SVG} className={className} initial={false} animate={{ rotate: open ? 180 : 0 }} transition={SPRING}>
      <path d="M3.5 6 8 10.5 12.5 6" />
    </m.svg>
  );
}

/** Close / dismiss cross. */
export function IconClose({ className = DEFAULT_SIZE }: IconProps) {
  return (
    <m.svg {...SVG} className={className} variants={{ rest: { rotate: 0 }, hover: { rotate: 90 }, tap: { scale: 0.8 } }} transition={SPRING}>
      <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
    </m.svg>
  );
}

/* ---------- Weather presets ---------- */

export function IconSatellite({ className = DEFAULT_SIZE }: IconProps) {
  const arc = (delay: number): Variants => ({
    rest: { opacity: 0.35 },
    hover: { opacity: [0.35, 1, 0.35], transition: { duration: 0.9, delay, repeat: Infinity } },
  });
  return (
    <m.svg {...SVG} className={className}>
      <path d="M3 13l3.5-3.5M2.5 7.5l6 6a6 6 0 0 0-6-6z" />
      <m.path d="M9 4.5a3 3 0 0 1 2.5 2.5" variants={arc(0)} />
      <m.path d="M9.5 1.6a6 6 0 0 1 4.9 4.9" variants={arc(0.2)} />
    </m.svg>
  );
}

/** Clear-weather preset icon. */
export function IconSun({ className = DEFAULT_SIZE }: IconProps) {
  return (
    <m.svg {...SVG} className={className}>
      <circle cx="8" cy="8" r="2.8" />
      <m.path
        d="M8 1v1.8M8 13.2V15M1 8h1.8M13.2 8H15M3 3l1.3 1.3M11.7 11.7 13 13M3 13l1.3-1.3M11.7 4.3 13 3"
        variants={{ rest: { rotate: 0 }, hover: { rotate: 45 }, tap: { rotate: 90, scale: 0.85 } }}
        transition={SPRING}
      />
    </m.svg>
  );
}

/** Monsoon preset icon. */
export function IconRain({ className = DEFAULT_SIZE }: IconProps) {
  return (
    <m.svg {...SVG} className={className}>
      <path d="M4.5 9.5H4a2.5 2.5 0 0 1-.3-5A3.5 3.5 0 0 1 10.4 3 2.8 2.8 0 0 1 12 9.5h-.5" />
      <m.path
        d="M6 10.5 5.2 13M9 10.5 8.2 13M12 10.5l-.8 2.5"
        variants={{ rest: { y: 0, opacity: 1 }, hover: { y: [0, 2.5], opacity: [1, 0], transition: { duration: 0.55, repeat: Infinity } } }}
      />
    </m.svg>
  );
}

/** Cyclone preset icon. */
export function IconCyclone({ className = DEFAULT_SIZE }: IconProps) {
  return (
    <m.svg
      {...SVG}
      className={className}
      variants={{ rest: { rotate: 0 }, hover: { rotate: -200 }, tap: { rotate: -360, scale: 0.85 } }}
      transition={{ type: 'spring', stiffness: 180, damping: 18 }}
    >
      <path d="M14 6.5A6 6 0 0 0 3 5M2 9.5A6 6 0 0 0 13 11" />
      <circle cx="8" cy="8" r="2" />
    </m.svg>
  );
}

/* ---------- Drawer tabs ---------- */

export function IconManifest({ className = DEFAULT_SIZE }: IconProps) {
  const line = (d: number): Variants => ({ rest: { x: 0 }, hover: { x: [0, 2, 0], transition: { duration: 0.45, delay: d } } });
  return (
    <m.svg {...SVG} className={className}>
      <m.path d="M2 4h2M6 4h8" variants={line(0)} />
      <m.path d="M2 8h2M6 8h8" variants={line(0.06)} />
      <m.path d="M2 12h2M6 12h5" variants={line(0.12)} />
    </m.svg>
  );
}

/** Regional depot tab icon. */
export function IconDepot({ className = DEFAULT_SIZE }: IconProps) {
  return (
    <m.svg {...SVG} className={className}>
      <path d="M2.5 7v6.5h11V7" />
      <m.path d="M1.5 4.5h13V7h-13z" variants={{ rest: { y: 0, rotate: 0 }, hover: { y: -1.6, rotate: -4 } }} transition={SPRING} />
      <path d="M6.5 10h3" />
    </m.svg>
  );
}

/** Autonomous fleet tab icon. */
export function IconDrone({ className = DEFAULT_SIZE }: IconProps) {
  const rotor: Variants = {
    rest: { rotate: 0 },
    hover: { rotate: 360, transition: { duration: 0.35, repeat: Infinity, ease: 'linear' } },
  };
  const pos: Array<[number, number]> = [
    [3.5, 3.5],
    [12.5, 3.5],
    [3.5, 12.5],
    [12.5, 12.5],
  ];
  return (
    <m.svg {...SVG} className={className}>
      <path d="M5 5l6 6M11 5l-6 6" strokeWidth={1.2} />
      <rect x="6.5" y="6.5" width="3" height="3" fill="currentColor" stroke="none" />
      {pos.map(([x, y]) => (
        <m.path key={`${x}${y}`} d={`M${x - 2.2} ${y}h4.4`} strokeWidth={1.1} variants={rotor} />
      ))}
    </m.svg>
  );
}

/* ---------- Agent role glyphs ---------- */

const PIVOT: React.CSSProperties = { transformBox: 'view-box', transformOrigin: '8px 8px' };

/**
 * One distinct glyph per swarm agent. `live` turns on the agent's signature loop (CSS keyframes,
 * so they cost nothing per frame in JS and stop under reduced motion).
 */
export function AgentGlyph({ role, live = false, className = DEFAULT_SIZE }: IconProps & { role: AgentRole; live?: boolean }) {
  switch (role) {
    case 'WeatherSentinel':
      return (
        <svg {...SVG} strokeWidth={1.2} className={className}>
          <circle cx="8" cy="8" r="6.2" />
          <circle cx="8" cy="8" r="3" strokeOpacity={0.5} />
          <g className={live ? 'anim-spin' : undefined} style={PIVOT}>
            <path d="M8 8V1.8A6.2 6.2 0 0 1 12.4 3.6Z" fill="currentColor" fillOpacity={0.3} stroke="none" />
            <path d="M8 8V1.8" />
          </g>
        </svg>
      );
    case 'SafeRoutePathfinder':
      return (
        <svg {...SVG} strokeWidth={1.2} className={className}>
          <circle cx="8" cy="8" r="6.2" className={live ? 'anim-breathe' : undefined} />
          <g className={live ? 'anim-needle' : undefined} style={PIVOT}>
            <path d="M8 2.6 9.6 8H6.4z" fill="currentColor" stroke="none" />
            <path d="M8 13.4 9.6 8H6.4z" fill="currentColor" fillOpacity={0.35} stroke="none" />
          </g>
        </svg>
      );
    case 'SwarmOrchestrator':
      return (
        <svg {...SVG} strokeWidth={1.1} className={className}>
          <path d="M8 8.5 8 3M8 8.5 3.2 12.2M8 8.5l4.8 3.7" strokeDasharray={live ? '2 1.5' : undefined} className={live ? 'anim-route-dash' : undefined} />
          <rect x="6.6" y="1.6" width="2.8" height="2.8" fill="currentColor" stroke="none" />
          <rect x="1.8" y="10.8" width="2.8" height="2.8" fill="currentColor" stroke="none" />
          <rect x="11.4" y="10.8" width="2.8" height="2.8" fill="currentColor" stroke="none" />
          <circle cx="8" cy="8.5" r="1.9" className={live ? 'anim-breathe' : undefined} />
        </svg>
      );
    case 'InventoryScout':
      return (
        <svg {...SVG} strokeWidth={1.2} className={className}>
          <rect x="2.5" y="3" width="11" height="10.5" />
          <path d="M2.5 6.5h11" strokeOpacity={0.5} />
          <path d="M3.5 4.5h9" className={live ? 'anim-scan' : undefined} strokeWidth={1} />
        </svg>
      );
    case 'FleetDispatcher':
      return (
        <svg {...SVG} strokeWidth={1.4} className={className}>
          <path d="M2.5 4 6.5 8l-4 4" strokeOpacity={0.5} />
          <path d="M8 4l4 4-4 4" className={live ? 'anim-slide' : undefined} />
        </svg>
      );
  }
}
