import React, { memo, useState } from 'react';
import { AnimatePresence, m, useReducedMotion, type Variants } from 'framer-motion';
import type { AgentMessage, AgentRole } from '../types';
import { Bullet, Panel } from '../ui/Panel';
import { KeyGroup, cx } from '../ui/controls';
import { AgentGlyph } from '../ui/icons';
import { useScramble } from '../ui/readouts';
import { SPRING } from '../ui/motion';

interface AgentFeedProps {
  messages: AgentMessage[];
}

type Channel = AgentRole | 'ALL';

/** Teenage-Engineering-style colour coding: one channel colour per agent. */
const CHANNEL: Record<AgentRole, { code: string; short: string; tone: 'blue' | 'green' | 'yellow' | 'ink' | 'red' }> = {
  WeatherSentinel: { code: 'WX', short: 'Weather', tone: 'blue' },
  InventoryScout: { code: 'IN', short: 'Stock', tone: 'green' },
  SafeRoutePathfinder: { code: 'RT', short: 'Route', tone: 'yellow' },
  FleetDispatcher: { code: 'FL', short: 'Fleet', tone: 'ink' },
  SwarmOrchestrator: { code: 'OR', short: 'Orch', tone: 'red' },
};

const FILTERS: Channel[] = ['ALL', 'SwarmOrchestrator', 'WeatherSentinel', 'InventoryScout', 'SafeRoutePathfinder', 'FleetDispatcher'];

const entry: Variants = {
  hidden: { opacity: 0, x: -22 },
  visible: (i: number) => ({ opacity: 1, x: 0, transition: { ...SPRING, delay: Math.min(i, 6) * 0.05 } }),
  exit: { opacity: 0, transition: { duration: 0.12 } },
};
const flash: Variants = {
  hidden: { opacity: 0.65 },
  visible: (i: number) => ({ opacity: 0, transition: { duration: 1.3, delay: Math.min(i, 6) * 0.05 + 0.1, ease: 'easeOut' } }),
};

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

function AgentFeedView({ messages }: AgentFeedProps) {
  const [filter, setFilter] = useState<Channel>('ALL');
  const filtered = filter === 'ALL' ? messages : messages.filter((msg) => msg.from === filter || msg.to === filter);
  const latest = messages[0];

  return (
    <Panel
      label="Live Multi-Agent Communication Bus"
      plate="03"
      variant="ink"
      title="Radio log"
      meta={<span className="tnum">{filtered.length} transmissions</span>}
      className="h-[640px] lg:h-[calc(100vh-150px)] lg:max-h-[900px] lg:min-h-[600px]"
      bodyClassName="flex min-h-0 flex-col"
    >
      {/* Relay strip: the latest hop between agents */}
      {latest && <Relay msg={latest} />}

      <div className="border-b-[1.5px] border-ink px-3 pb-2.5 pt-1.5">
        <KeyGroup
          label="Filter events by AI agent"
          layoutId="channel-lamp"
          value={filter}
          onChange={setFilter}
          options={FILTERS.map((role) =>
            role === 'ALL'
              ? { value: role, label: 'All', ariaLabel: 'All agents' }
              : {
                  value: role,
                  label: CHANNEL[role].short,
                  ariaLabel: `${CHANNEL[role].short} — ${role}`,
                  title: role,
                  icon: <AgentGlyph role={role} live={filter === role} className="size-3" />,
                }
          )}
        />
      </div>

      <m.div layoutScroll role="log" tabIndex={0} aria-label="Agent event log" aria-live="polite" className="min-h-0 flex-1 overflow-y-auto">
        <div key={filter}>
          <AnimatePresence initial={false}>
            {filtered.map((msg, i) => (
              <m.article
                key={msg.id}
                layout="position"
                custom={i}
                variants={entry}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="relative grid grid-cols-[28px_minmax(0,1fr)] gap-x-3 border-b border-rule px-3 py-3"
              >
                <m.span aria-hidden="true" custom={i} variants={flash} className="pointer-events-none absolute inset-0 bg-yellow" />
                <Bullet code={CHANNEL[msg.from].code} tone={CHANNEL[msg.from].tone} title={msg.from} className="relative" />
                <div className="relative min-w-0">
                  <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] font-bold">
                    <span className="min-w-0 truncate">
                      {msg.from}
                      <span className="px-1 text-ink-2" aria-hidden="true">
                        ▸
                      </span>
                      <span className="sr-only"> to </span>
                      <span className="text-ink-2">{msg.to}</span>
                    </span>
                    <time dateTime={msg.timestamp} className="shrink-0 text-ink-2 tnum">
                      {clock(msg.timestamp)}
                    </time>
                  </div>
                  <Summary text={msg.summary} decode={i === 0} />
                  <div className="mt-2 flex items-center justify-between gap-3 font-mono text-[10px] font-semibold uppercase">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <SeverityMark severity={msg.severity} />
                      <span className="truncate text-ink-2">{msg.eventType}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 text-ink-2">
                      <Ticks value={msg.confidence} />
                      <span className="tnum">Confidence {msg.confidence}%</span>
                    </span>
                  </div>
                </div>
              </m.article>
            ))}
          </AnimatePresence>
        </div>
      </m.div>
    </Panel>
  );
}

/** Newest transmission decodes in through noise glyphs; screen readers get the plain text. */
function Summary({ text, decode }: { text: string; decode: boolean }) {
  const shown = useScramble(text, decode);
  return (
    <p className="mt-1 text-[13px] leading-[1.45] font-semibold text-ink">
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{text}</span>
    </p>
  );
}

function Relay({ msg }: { msg: AgentMessage }) {
  const reduce = useReducedMotion();
  const toAll = msg.to === 'ALL';
  return (
    <div aria-hidden="true" className="flex items-center gap-2 border-b-[1.5px] border-ink bg-panel px-3 py-2.5">
      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-2">Relay</span>
      <Bullet code={CHANNEL[msg.from].code} tone={CHANNEL[msg.from].tone} />
      <div className="relative h-[6px] flex-1 bg-ink/15">
        {!reduce && (
          <m.span
            key={msg.id}
            className="absolute top-1/2 size-3 -translate-y-1/2 border-[1.5px] border-ink bg-yellow"
            initial={{ left: '0%' }}
            animate={{ left: ['0%', 'calc(100% - 12px)'] }}
            transition={{ duration: 1.1, ease: [0.65, 0, 0.35, 1] }}
          />
        )}
        <div className="absolute inset-y-0 right-0 w-2 bg-ink" />
      </div>
      {toAll ? (
        <span className="grid h-7 place-items-center border-[1.5px] border-ink bg-ink px-2 font-mono text-[10px] font-bold text-yellow">ALL</span>
      ) : (
        <Bullet code={CHANNEL[msg.to as AgentRole].code} tone={CHANNEL[msg.to as AgentRole].tone} />
      )}
      <span className="max-w-[38%] truncate font-mono text-[10px] font-bold uppercase text-ink">{msg.eventType}</span>
    </div>
  );
}

/** ISO 3864 sign shapes: prohibition circle, warning triangle, safe square, information disc. */
function SeverityMark({ severity }: { severity: AgentMessage['severity'] }) {
  return (
    <svg viewBox="0 0 12 12" className="size-3 shrink-0" role="img" aria-label={severity}>
      {severity === 'critical' && (
        <>
          <circle cx="6" cy="6" r="5" className="fill-panel stroke-red" strokeWidth={2} />
          <path d="M2.6 9.4 9.4 2.6" className="stroke-red" strokeWidth={2} />
        </>
      )}
      {severity === 'warning' && <path d="M6 0.8 11.4 11H0.6Z" className="fill-yellow stroke-ink" strokeWidth={1.2} strokeLinejoin="round" />}
      {severity === 'success' && <rect x="1" y="1" width="10" height="10" className="fill-green" />}
      {severity === 'info' && <circle cx="6" cy="6" r="5" className="fill-blue" />}
    </svg>
  );
}

function Ticks({ value }: { value: number }) {
  const lit = Math.round(value / 10);
  return (
    <span aria-hidden="true" className="flex gap-[2px]">
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className={cx('h-2.5 w-[3px]', i < lit ? 'bg-ink' : 'bg-ink/15')} />
      ))}
    </span>
  );
}

// Log entries are immutable once emitted, so the newest id + count fully identifies the feed contents.
export const AgentFeed = memo(
  AgentFeedView,
  (prev, next) => prev.messages.length === next.messages.length && prev.messages[0]?.id === next.messages[0]?.id
);
