import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useMotionValueEvent, useReducedMotion, useSpring } from 'framer-motion';
import { cx } from './controls';

/* ====================================================================== */
/*  RollingDigits — odometer columns (after Motion Index #016)            */
/* ====================================================================== */

const DIGITS = '0123456789';

interface RollingDigitsProps {
  value: number;
  /** Minimum number of digits (zero-padded). */
  pad?: number;
  className?: string;
  /** Group thousands the Indian way (1,23,456). */
  group?: boolean;
}

/**
 * Each digit is a 0–9 column that slides to its value on an expo curve, the rightmost column
 * first. Columns are keyed from the right, so units keep their element as the number grows.
 */
export function RollingDigits({ value, pad = 1, className, group = true }: RollingDigitsProps) {
  const n = Math.max(0, Math.round(value));
  const raw = String(n).padStart(pad, '0');
  const str = group && n >= 1000 ? n.toLocaleString('en-IN') : raw;
  const chars = [...str];
  return (
    <span className={cx('relative inline-flex tnum', className)}>
      <span aria-hidden="true" className="inline-flex h-[1em] select-none items-start overflow-hidden leading-none">
        {chars.map((c, i) => {
          const fromRight = chars.length - i;
          if (!/\d/.test(c)) {
            return (
              <span key={`s${fromRight}`} className="block h-[1em] opacity-50">
                {c}
              </span>
            );
          }
          return (
            <span
              key={`d${fromRight}`}
              className="flex flex-col transition-transform duration-[900ms] ease-[var(--ease-expo)]"
              style={{ transform: `translateY(-${Number(c) * 10}%)`, transitionDelay: `${fromRight * 55}ms` }}
            >
              {[...DIGITS].map((d) => (
                <span key={d} className="block h-[1em] leading-none">
                  {d}
                </span>
              ))}
            </span>
          );
        })}
      </span>
      <span className="sr-only">{str}</span>
    </span>
  );
}

/* ====================================================================== */
/*  SplitFlap — station departure board (after Motion Index #028)         */
/* ====================================================================== */

const FLAP_CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.:-/%·';

function FlapCell({ target, delay, className }: { target: string; delay: number; className?: string }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(target);
  const [tick, setTick] = useState(0);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    if (reduce || !FLAP_CHARS.includes(target)) {
      setShown(target);
      return;
    }
    let current = shown;
    const step = () => {
      if (current === target) return;
      const idx = FLAP_CHARS.indexOf(current);
      current = idx < 0 ? target : FLAP_CHARS[(idx + 1) % FLAP_CHARS.length];
      setShown(current);
      setTick((t) => t + 1);
      timers.current.push(window.setTimeout(step, 38));
    };
    timers.current.push(window.setTimeout(step, delay));
    return () => timers.current.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new target restarts the flaps
  }, [target, reduce, delay]);

  return (
    <span className={cx('relative inline-grid place-items-center overflow-hidden bg-[color-mix(in_oklab,var(--color-panel)_13%,var(--color-ink))] text-panel shadow-[inset_0_-1px_0_0_var(--color-ink)] [perspective:300px]', className)}>
      <span key={tick} className={cx('flap-leaf block whitespace-pre', tick > 0 && 'is-flipping')} style={{ transformOrigin: '50% 0' }}>
        {shown}
      </span>
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-panel/25" />
    </span>
  );
}

interface SplitFlapProps {
  text: string;
  length: number;
  className?: string;
  cellClassName?: string;
}

/** Fixed-width departure-board readout. Each cell steps through the character drum to its target. */
export function SplitFlap({ text, length, className, cellClassName }: SplitFlapProps) {
  const chars = text.toUpperCase().slice(0, length).padEnd(length, ' ');
  return (
    <span className={cx('inline-flex gap-[2px]', className)}>
      <span aria-hidden="true" className="inline-flex gap-[2px]">
        {[...chars].map((c, i) => (
          <FlapCell key={i} target={c} delay={i * 32} className={cellClassName} />
        ))}
      </span>
      <span className="sr-only">{text}</span>
    </span>
  );
}

/* ====================================================================== */
/*  useScramble — decode effect (after Motion Index #013)                 */
/* ====================================================================== */

const NOISE = '01#/<>[]{}=+*';

/** Returns `text` revealed left to right through random glyphs when `active` first turns true. */
export function useScramble(text: string, active: boolean, durationMs = 750): string {
  const reduce = useReducedMotion();
  const [out, setOut] = useState(active && !reduce ? '' : text);

  useEffect(() => {
    if (!active || reduce) {
      setOut(text);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const revealed = Math.floor(p * text.length);
      let s = text.slice(0, revealed);
      for (let i = revealed; i < Math.min(text.length, revealed + 14); i += 1) {
        s += text[i] === ' ' ? ' ' : NOISE[(Math.random() * NOISE.length) | 0];
      }
      setOut(s);
      if (p < 1) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [text, active, reduce, durationMs]);

  return out;
}

/* ====================================================================== */
/*  useSpringAttr — drive an SVG transform attribute from a spring        */
/* ====================================================================== */

/** Springs a number and writes it through `render` straight to an element attribute (no re-render). */
export function useSpringAttr<E extends SVGElement>(target: number, render: (v: number) => string, opts = { stiffness: 140, damping: 18 }) {
  const ref = useRef<E>(null);
  const reduce = useReducedMotion();
  const spring = useSpring(target, opts);

  useLayoutEffect(() => {
    ref.current?.setAttribute('transform', render(spring.get()));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initial paint only
  }, []);

  useEffect(() => {
    if (reduce) spring.jump(target);
    else spring.set(target);
  }, [target, reduce, spring]);

  useMotionValueEvent(spring, 'change', (v) => ref.current?.setAttribute('transform', render(v)));
  return ref;
}

/* ====================================================================== */
/*  Gauge — analogue flood-risk meter                                     */
/* ====================================================================== */

const polar = (cx0: number, cy0: number, r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx0 + r * Math.cos(a), cy0 + r * Math.sin(a)] as const;
};
const arc = (r: number, from: number, to: number) => {
  const [x0, y0] = polar(60, 60, r, from);
  const [x1, y1] = polar(60, 60, r, to);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

/** Semicircular 0–100 meter: green / yellow / red bands, sprung needle. Decorative; pair with text. */
export function Gauge({ value, className }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(100, value));
  const needle = useSpringAttr<SVGGElement>(-90 + v * 1.8, (deg) => `rotate(${deg.toFixed(2)} 60 60)`, { stiffness: 90, damping: 9 });
  return (
    <svg viewBox="0 0 120 70" aria-hidden="true" className={className}>
      <path d={arc(50, -90, -18)} className="fill-none stroke-green" strokeWidth={7} />
      <path d={arc(50, -18, 36)} className="fill-none stroke-yellow" strokeWidth={7} />
      <path d={arc(50, 36, 90)} className="fill-none stroke-red" strokeWidth={7} />
      {Array.from({ length: 11 }, (_, i) => {
        const deg = -90 + i * 18;
        const [x0, y0] = polar(60, 60, 41, deg);
        const [x1, y1] = polar(60, 60, i % 5 === 0 ? 34 : 37, deg);
        return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} className="stroke-ink" strokeWidth={i % 5 === 0 ? 1.6 : 1} />;
      })}
      <g ref={needle}>
        <path d="M60 14 62.4 60H57.6Z" className="fill-ink" />
      </g>
      <circle cx="60" cy="60" r="5" className="fill-ink" />
      <circle cx="60" cy="60" r="1.8" className="fill-yellow" />
    </svg>
  );
}

/* ====================================================================== */
/*  Clock — Bengaluru local time                                          */
/* ====================================================================== */

const istParts = () => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { h: get('hour') % 24, m: get('minute'), s: get('second') };
};

/** Live Indian Standard Time clock (updates every second). */
export function IstClock({ className }: { className?: string }) {
  const [t, setT] = useState(istParts);
  useEffect(() => {
    const id = window.setInterval(() => setT(istParts()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className={cx('inline-flex items-baseline', className)}>
      <RollingDigits value={t.h} pad={2} group={false} />
      <span aria-hidden="true" className="anim-blink px-[1px]">
        :
      </span>
      <RollingDigits value={t.m} pad={2} group={false} />
      <span aria-hidden="true" className="px-[1px] opacity-60">
        :
      </span>
      <RollingDigits value={t.s} pad={2} group={false} />
    </span>
  );
}

/* Re-export for convenience in components that only need a span with tabular numerals. */
export const Mono = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <span className={cx('font-mono tnum', className)}>{children}</span>
);
