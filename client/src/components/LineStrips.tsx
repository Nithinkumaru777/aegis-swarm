import React from 'react';
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import type { MapNode, Vehicle } from '../types';
import { Bullet, Label } from '../ui/Panel';
import { cx } from '../ui/controls';
import { SPRING, SPRING_SOFT, TICK_S } from '../ui/motion';
import { lineCode, routeProgress } from '../lib/fleet';

const STATUS_TEXT: Record<Vehicle['status'], string> = {
  idle: 'Parked',
  en_route: 'En route',
  delivering: 'Delivering',
  returning: 'Returning',
  rerouting: 'Holding · cut off',
};

/**
 * Transit line diagrams: one strip per tasked unit, stops evenly spaced like a platform sign,
 * the travelled section filled in signal blue and the unit's bullet riding the line.
 */
export function LineStrips({ vehicles, nodeMap }: { vehicles: Vehicle[]; nodeMap: Map<string, MapNode> }) {
  const active = vehicles.filter((v) => v.status !== 'idle' && v.route.length >= 2);
  return (
    <div className="border-t-[1.5px] border-ink bg-panel">
      <div className="flex items-center justify-between px-3 pb-1 pt-2.5">
        <Label>Open lines · stop diagram</Label>
        <span className="font-mono text-[10.5px] font-semibold text-ink-2 tnum">{active.length} running</span>
      </div>
      {active.length === 0 ? (
        <p className="px-3 pb-3 pt-1 text-[13px] font-semibold text-ink-2">All units parked. Dispatch an SOS to open a line.</p>
      ) : (
        <ul aria-label="Open lines" className="pb-1">
          <AnimatePresence initial={false}>
            {active.map((v) => (
              <m.li
                key={v.id}
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={SPRING}
                className="overflow-hidden"
              >
                <Strip v={v} nodeMap={nodeMap} />
              </m.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </div>
  );
}

function Strip({ v, nodeMap }: { v: Vehicle; nodeMap: Map<string, MapNode> }) {
  const reduce = useReducedMotion();
  const stops = v.route.map((id) => nodeMap.get(id)?.name ?? id);
  const n = stops.length;
  const p = routeProgress(v);
  const passed = Math.min(v.routeSegmentIndex, n - 1);
  const cut = v.status === 'rerouting';
  const returning = v.status === 'returning';
  const at = (i: number) => (n === 1 ? 0 : (i / (n - 1)) * 100);

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 border-t border-rule px-3 py-2.5 sm:grid-cols-[150px_minmax(0,1fr)]">
      <div className="flex items-center gap-2.5">
        <Bullet code={lineCode(v)} tone={cut ? 'red' : returning ? 'paper' : 'ink'} />
        <div className="min-w-0 leading-tight">
          <div className="truncate font-mono text-[11px] font-bold tnum">{v.callsign}</div>
          <div className={cx('font-mono text-[10px] font-semibold uppercase', cut ? 'text-red' : 'text-ink-2')}>{STATUS_TEXT[v.status]}</div>
        </div>
      </div>

      <div className="relative mx-3 h-12" aria-label={`${v.callsign}: ${stops.join(' → ')}`} role="img">
        {/* track */}
        <div className="absolute inset-x-0 top-[18px] h-[6px] bg-ink" />
        <m.div
          className={cx('absolute left-0 top-[18px] h-[6px] w-full origin-left', cut ? 'bg-red' : 'bg-blue')}
          initial={false}
          animate={{ scaleX: p }}
          transition={reduce ? { duration: 0 } : SPRING_SOFT}
        />
        {/* stops */}
        {stops.map((name, i) => {
          const done = i <= passed;
          const terminal = i === 0 || i === n - 1;
          return (
            <span
              key={`${i}-${name}`}
              className={cx(
                'absolute top-[21px] -translate-x-1/2 -translate-y-1/2 border-[2.5px] border-ink',
                terminal ? 'size-[14px]' : 'size-3 rounded-full',
                done ? (cut ? 'bg-red' : 'bg-blue') : 'bg-panel'
              )}
              style={{ left: `${at(i)}%` }}
              title={name}
            />
          );
        })}
        {/* terminus labels */}
        <span className="absolute left-0 top-[31px] max-w-[45%] -translate-x-1 truncate text-[10.5px] font-bold text-ink-2">{stops[0]}</span>
        <span className="absolute right-0 top-[31px] max-w-[45%] translate-x-1 truncate text-right text-[10.5px] font-extrabold text-ink">{stops[n - 1]}</span>
        {/* riding bullet */}
        <m.span
          className="absolute top-0 -translate-x-1/2"
          initial={false}
          animate={{ left: `${p * 100}%` }}
          transition={reduce ? { duration: 0 } : { duration: TICK_S, ease: 'linear' }}
        >
          <span className={cx('block border-[1.5px] border-ink px-1 font-mono text-[9px] font-bold leading-[13px]', cut ? 'bg-red text-panel' : 'bg-yellow text-ink')}>
            {lineCode(v)}
          </span>
          <span aria-hidden="true" className="mx-auto block h-[5px] w-[1.5px] bg-ink" />
        </m.span>
      </div>
    </div>
  );
}
