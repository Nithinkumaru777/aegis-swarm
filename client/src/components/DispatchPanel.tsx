import React, { useId, useState } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import type { HazardType, MapNode, OrderPriority, SupplyType, TheaterId } from '../types';
import { Label, Panel } from '../ui/Panel';
import { Bar, Key, KeyGroup, cx } from '../ui/controls';
import { RollingDigits } from '../ui/readouts';
import { IconArrow, IconBlock, IconBolt, IconChevron, IconCyclone, IconRain, IconSatellite, IconSun, IconTarget, IconWave } from '../ui/icons';
import { CONTROL_STATES, SPRING } from '../ui/motion';

interface DispatchPanelProps {
  theater?: TheaterId;
  nodes: MapNode[];
  selectedNodeId: string | null;
  dropHazardMode: HazardType | null;
  geminiEnabled: boolean;
  onToggleDropHazard: (type: HazardType | null) => void;
  onNaturalLanguageOrder: (prompt: string) => Promise<boolean>;
  onStructuredOrder: (payload: {
    title: string;
    targetNodeId: string;
    priority: OrderPriority;
    requestedSupplies: Partial<Record<SupplyType, number>>;
  }) => Promise<boolean>;
  onQuickHazard: (preset: {
    name: string;
    type: HazardType;
    severity: 'high' | 'critical';
    x: number;
    y: number;
    radius: number;
  }) => Promise<boolean>;
  onWeatherPreset: (preset: 'live' | 'clear' | 'monsoon' | 'cyclone') => Promise<boolean>;
  onLocateIndianTown?: (query: string) => Promise<boolean>;
}

function Section({ code, title, children, className, aside }: { code: string; title: string; children: React.ReactNode; className?: string; aside?: React.ReactNode }) {
  return (
    <div className={cx('p-4', className)}>
      <div className="mb-3 flex items-center gap-2.5">
        <span className="border-[1.5px] border-ink px-1.5 font-mono text-[10.5px] font-bold leading-[18px] tnum">{code}</span>
        <h3 className="text-[12.5px] font-black tracking-[0.02em] uppercase">{title}</h3>
        {aside && <div className="ml-auto">{aside}</div>}
      </div>
      {children}
    </div>
  );
}

const MIN_CHARS = 5;

/** Ring that fills as the operator types toward the 5-character minimum, then locks green. */
function CounterRing({ count }: { count: number }) {
  const p = Math.min(1, count / MIN_CHARS);
  const ok = count >= MIN_CHARS;
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-6 shrink-0">
      <circle cx="12" cy="12" r="9" className="fill-none stroke-ink/15" strokeWidth={3} />
      <m.circle
        cx="12"
        cy="12"
        r="9"
        className={cx('fill-none', ok ? 'stroke-green' : 'stroke-ink')}
        strokeWidth={3}
        pathLength={1}
        strokeDasharray="1 1"
        initial={false}
        animate={{ strokeDashoffset: 1 - p }}
        transition={SPRING}
        transform="rotate(-90 12 12)"
      />
      <AnimatePresence initial={false}>
        {ok && (
          <m.path
            key="tick"
            d="M7.5 12.2 10.7 15.2 16.5 8.8"
            className="fill-none stroke-green"
            strokeWidth={2.4}
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            exit={{ pathLength: 0 }}
            transition={{ duration: 0.25 }}
          />
        )}
      </AnimatePresence>
    </svg>
  );
}

/** 04 Mission Console: natural-language dispatch, one-tap SOS, custom orders, hazard injection and weather presets. */
export const DispatchPanel: React.FC<DispatchPanelProps> = ({
  theater = 'bengaluru',
  nodes,
  selectedNodeId,
  dropHazardMode,
  geminiEnabled,
  onToggleDropHazard,
  onNaturalLanguageOrder,
  onStructuredOrder,
  onQuickHazard,
  onWeatherPreset,
  onLocateIndianTown,
}) => {
  const [nlPrompt, setNlPrompt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [locateQuery, setLocateQuery] = useState('');
  const [locating, setLocating] = useState(false);

  const destinationNodes = nodes.filter((n) => n.type !== 'depot');
  const targetId =
    selectedNodeId && destinationNodes.some((n) => n.id === selectedNodeId)
      ? selectedNodeId
      : destinationNodes[0]?.id ?? 'bellandur';
  const targetName = nodes.find((n) => n.id === targetId)?.name ?? targetId;

  const handleNlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (nlPrompt.trim().length < MIN_CHARS || submitting) return;
    setSubmitting(true);
    // Keep the prompt on failure so the operator can correct it instead of retyping.
    if (await onNaturalLanguageOrder(nlPrompt.trim())) setNlPrompt('');
    setSubmitting(false);
  };

  const count = nlPrompt.trim().length;

  return (
    <Panel
      label="Swarm Command and Disaster Simulation Controls"
      plate="04"
      title="Mission console"
      meta={
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={cx('size-2 border border-ink', geminiEnabled ? 'bg-green' : 'bg-yellow')} />
          {geminiEnabled ? 'Gemini AI + Swarm NLP' : 'Built-In Swarm NLP Engine'}
        </span>
      }
      bodyClassName="divide-y-[1.5px] divide-ink"
    >
      <Section code="4.1" title="AI autonomous mission command">
        <form onSubmit={handleNlSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label htmlFor="nl-command-input" className="sr-only">
            Enter emergency supply command
          </label>
          <div className="flex h-12 flex-1 items-center gap-2 border-[1.5px] border-ink bg-panel pl-3 pr-2 shadow-[inset_0_2px_0_0_var(--color-rule)] focus-within:outline focus-within:outline-[3px] focus-within:outline-offset-2 focus-within:outline-blue">
            <span aria-hidden="true" className="font-mono text-[13px] font-bold text-blue">
              TX▸
            </span>
            <input
              id="nl-command-input"
              aria-label="Enter emergency supply command"
              type="text"
              value={nlPrompt}
              onChange={(e) => setNlPrompt(e.target.value)}
              placeholder={
                theater === 'india'
                  ? 'e.g. "Urgent: send 60 medical kits and 120 water packs to Guwahati Assam Flood Camp"'
                  : 'e.g. "Urgent: send 50 medical kits and 90 water packs to Marathahalli Flood Camp"'
              }
              className="h-full min-w-0 flex-1 bg-transparent font-mono text-[13px] font-semibold text-ink placeholder:text-ink-2 focus:outline-none"
            />
            <CounterRing count={count} />
          </div>
          <Key type="submit" tone="yellow" size="lg" trace disabled={submitting || count < MIN_CHARS} icon={<IconArrow className="size-4" />} capClassName="flex-row-reverse">
            {submitting ? 'Dispatching…' : 'Dispatch Swarm'}
          </Key>
        </form>

        {onLocateIndianTown && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (locateQuery.trim().length < 2 || locating) return;
              setLocating(true);
              try {
                const ok = await onLocateIndianTown(locateQuery.trim());
                if (ok) setLocateQuery('');
              } finally {
                setLocating(false);
              }
            }}
            className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center"
          >
            <label htmlFor="india-locate-input" className="sr-only">
              Locate any Indian city, town, or district via Google Geocoding and deploy help
            </label>
            <div className="flex h-10 flex-1 items-center gap-2 border-[1.5px] border-ink bg-panel px-3 focus-within:outline focus-within:outline-[2px] focus-within:outline-blue">
              <span aria-hidden="true" className="font-mono text-[11px] font-extrabold uppercase text-blue">
                GEO ▸
              </span>
              <input
                id="india-locate-input"
                aria-label="Locate any Indian city, town, or district and deploy help"
                type="text"
                value={locateQuery}
                onChange={(e) => setLocateQuery(e.target.value)}
                placeholder='Locate ANY Indian town/district & deploy help (e.g. "Wayanad", "Surat", "Shimla", "Cuttack")'
                className="h-full min-w-0 flex-1 bg-transparent font-mono text-[12px] font-semibold text-ink placeholder:text-ink-2 focus:outline-none"
              />
            </div>
            <Key type="submit" tone="blue" size="sm" disabled={locating || locateQuery.trim().length < 2}>
              {locating ? 'Locating…' : 'Locate & Deploy SOS'}
            </Key>
          </form>
        )}

        <div className="mt-4 flex flex-wrap items-end gap-2.5">
          <Label className="mb-2.5 mr-1">One-tap SOS</Label>
          <Key
            tone="red"
            size="sm"
            icon={<IconBolt className="size-3.5" />}
            onClick={() =>
              onStructuredOrder(
                theater === 'india'
                  ? {
                      title: 'Guwahati Assam Flood Camp — Critical Medical Drone',
                      targetNodeId: 'guwahati',
                      priority: 'critical',
                      requestedSupplies: { medical: 45, water: 45 },
                    }
                  : {
                      title: 'Marathahalli Flood Camp — Critical Medical Drone',
                      targetNodeId: 'marathahalli',
                      priority: 'critical',
                      requestedSupplies: { medical: 40, water: 40 },
                    }
              )
            }
          >
            {theater === 'india' ? 'SOS: Guwahati Flood' : 'SOS: Marathahalli Medical'}
          </Key>
          <Key
            tone="yellow"
            size="sm"
            icon={<IconBolt className="size-3.5" />}
            onClick={() =>
              onStructuredOrder(
                theater === 'india'
                  ? {
                      title: 'Chennai Cyclone Relief — Bulk Water & Food Convoy',
                      targetNodeId: 'chennai',
                      priority: 'high',
                      requestedSupplies: { water: 120, food: 100, power: 30 },
                    }
                  : {
                      title: 'Whitefield Camp — Bulk Water & Food Convoy',
                      targetNodeId: 'whitefield',
                      priority: 'high',
                      requestedSupplies: { water: 120, food: 100, power: 30 },
                    }
              )
            }
          >
            {theater === 'india' ? 'SOS: Chennai Cyclone' : 'SOS: Whitefield Bulk Relief'}
          </Key>
          <Key
            tone="ink"
            size="sm"
            icon={<IconBolt className="size-3.5 text-yellow" />}
            onClick={() =>
              onStructuredOrder(
                theater === 'india'
                  ? {
                      title: 'Patna Flood Relief — Mega Split Multi-Vehicle Convoy',
                      targetNodeId: 'patna',
                      priority: 'critical',
                      requestedSupplies: { medical: 80, water: 160, food: 120, power: 60 },
                    }
                  : {
                      title: 'Bellandur Mega Relief — Split Multi-Vehicle Convoy',
                      targetNodeId: 'bellandur',
                      priority: 'critical',
                      requestedSupplies: { medical: 80, water: 160, food: 120, power: 60 },
                    }
              )
            }
          >
            SOS: Mega Convoy (420u)
          </Key>
          <Key
            tone="paper"
            size="sm"
            title={`Targets ${targetName}`}
            icon={<IconBolt className="size-3.5 text-red" />}
            onClick={() =>
              onStructuredOrder({
                title: `Selected Sector SOS → ${targetName}`,
                targetNodeId: targetId,
                priority: 'critical',
                requestedSupplies: { medical: 35, water: 60, rescue: 25 },
              })
            }
          >
            SOS to Selected Node
          </Key>
          <span className="mb-1.5 inline-flex items-center gap-1.5 border-[1.5px] border-ink bg-ink px-2 py-1 font-mono text-[10.5px] font-bold uppercase text-yellow">
            ▸ {targetName}
          </span>
        </div>
      </Section>

      <CustomOrderBuilder destinations={destinationNodes} defaultTargetId={targetId} onSubmit={onStructuredOrder} />

      <div className="grid grid-cols-1 divide-y-[1.5px] divide-ink md:grid-cols-2 md:divide-x-[1.5px] md:divide-y-0">
        <Section code="4.3" title="Inject live hazard" aside={<span className="hazard-tape block h-3 w-12 border border-ink [--tape-size:4px]" aria-hidden="true" />}>
          <p className="-mt-1.5 mb-3 font-mono text-[10.5px] font-semibold uppercase text-ink-2">Triggers autonomous reroute</p>
          <div className="flex flex-wrap gap-2.5">
            <Key
              tone={dropHazardMode === 'flood' ? 'yellow' : 'paper'}
              size="sm"
              latched={dropHazardMode === 'flood'}
              led="yellow"
              aria-pressed={dropHazardMode === 'flood'}
              aria-keyshortcuts={dropHazardMode === 'flood' ? 'Escape' : undefined}
              onClick={() => onToggleDropHazard(dropHazardMode === 'flood' ? null : 'flood')}
              icon={<IconWave active={dropHazardMode === 'flood'} />}
            >
              Drop Flood
            </Key>
            <Key
              tone={dropHazardMode === 'roadblock' ? 'yellow' : 'paper'}
              size="sm"
              latched={dropHazardMode === 'roadblock'}
              led="yellow"
              aria-pressed={dropHazardMode === 'roadblock'}
              aria-keyshortcuts={dropHazardMode === 'roadblock' ? 'Escape' : undefined}
              onClick={() => onToggleDropHazard(dropHazardMode === 'roadblock' ? null : 'roadblock')}
              icon={<IconBlock active={dropHazardMode === 'roadblock'} />}
            >
              Drop Roadblock
            </Key>
            <Key
              tone="paper"
              size="sm"
              icon={<IconTarget className="size-3.5 text-red" />}
              onClick={() => {
                const mumbai = nodes.find((n) => n.id === 'mumbai');
                onQuickHazard(
                  theater === 'india'
                    ? {
                        name: 'Mumbai Konkan Coastal Flood',
                        type: 'flood',
                        severity: 'critical',
                        x: mumbai?.x ?? 207,
                        y: mumbai?.y ?? 368,
                        radius: 64,
                      }
                    : {
                        name: 'Koramangala Flash Flood',
                        type: 'flood',
                        severity: 'critical',
                        x: 615,
                        y: 395,
                        radius: 68,
                      }
                );
              }}
            >
              {theater === 'india' ? 'Flood Mumbai / Konkan' : 'Flood Koramangala'}
            </Key>
          </div>
        </Section>

        <Section code="4.4" title="Weather telemetry feed">
          <p className="-mt-1.5 mb-3 font-mono text-[10.5px] font-semibold uppercase text-ink-2">Override or return to live</p>
          <div className="flex flex-wrap gap-2.5">
            {(
              [
                ['live', 'Live Google Weather', <IconSatellite key="i" />],
                ['clear', 'Clear', <IconSun key="i" />],
                ['monsoon', 'Monsoon', <IconRain key="i" />],
                ['cyclone', 'Cyclone', <IconCyclone key="i" />],
              ] as const
            ).map(([preset, label, icon]) => (
              <Key key={preset} tone={preset === 'live' ? 'blue' : 'paper'} size="sm" onClick={() => onWeatherPreset(preset)} icon={icon}>
                {label}
              </Key>
            ))}
          </div>
        </Section>
      </div>
    </Panel>
  );
};

const SUPPLY_FIELDS: SupplyType[] = ['medical', 'water', 'food', 'rescue', 'power'];
const EMPTY_MANIFEST: Record<SupplyType, number> = { medical: 0, water: 0, food: 0, rescue: 0, power: 0 };
const PRIORITIES: Array<{ value: OrderPriority; label: string }> = [
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
];
const clampQty = (n: number) => (Number.isFinite(n) ? Math.min(500, Math.max(0, Math.trunc(n))) : 0);

/** Collapsible structured order form: exact target, priority, and per-supply quantities (0–500). */
function CustomOrderBuilder({
  destinations,
  defaultTargetId,
  onSubmit,
}: {
  destinations: MapNode[];
  defaultTargetId: string;
  onSubmit: DispatchPanelProps['onStructuredOrder'];
}) {
  const [open, setOpen] = useState(false);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [priority, setPriority] = useState<OrderPriority>('high');
  const [manifest, setManifest] = useState(EMPTY_MANIFEST);
  const [busy, setBusy] = useState(false);
  const panelId = useId();

  // Follow the map selection until the operator picks a target explicitly.
  const effectiveTarget = targetId ?? defaultTargetId;
  const totalUnits = SUPPLY_FIELDS.reduce((sum, k) => sum + manifest[k], 0);
  const setQty = (key: SupplyType, n: number) => setManifest((prev) => ({ ...prev, [key]: clampQty(n) }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (totalUnits === 0 || busy) return;
    const target = destinations.find((n) => n.id === effectiveTarget);
    const requestedSupplies = Object.fromEntries(SUPPLY_FIELDS.filter((k) => manifest[k] > 0).map((k) => [k, manifest[k]]));
    setBusy(true);
    const ok = await onSubmit({
      title: `Custom ${priority.toUpperCase()} Relief → ${target?.name ?? effectiveTarget}`,
      targetNodeId: effectiveTarget,
      priority,
      requestedSupplies,
    });
    if (ok) setManifest(EMPTY_MANIFEST);
    setBusy(false);
  };

  const field = 'h-10 w-full border-[1.5px] border-ink bg-panel px-2.5 font-mono text-[13px] font-bold text-ink';

  return (
    <div>
      <m.button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        {...CONTROL_STATES}
        className={cx('group flex w-full cursor-pointer items-center gap-2.5 px-4 py-3 text-left transition-colors', open ? 'bg-ink text-panel' : 'hover:bg-ink/[0.04]')}
      >
        <span className={cx('border-[1.5px] px-1.5 font-mono text-[10.5px] font-bold leading-[18px] tnum', open ? 'border-panel' : 'border-ink')}>4.2</span>
        <span className="text-[12.5px] font-black tracking-[0.02em] uppercase">Custom Order Builder</span>
        <span className={cx('ml-2 hidden font-mono text-[10.5px] font-semibold uppercase sm:inline', open ? 'text-panel/70' : 'text-ink-2')}>
          Exact destination · priority · manifest
        </span>
        <span className="ml-auto">
          <IconChevron open={open} className="size-4" />
        </span>
      </m.button>

      <AnimatePresence initial={false}>
        {open && (
          <m.div key="builder" id={panelId} initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} transition={SPRING} className="overflow-hidden">
            <form onSubmit={handleSubmit} className="grid grid-cols-2 gap-x-4 gap-y-4 border-t-[1.5px] border-ink px-4 pb-4 pt-4 sm:grid-cols-6 lg:grid-cols-10">
              <label className="col-span-2 space-y-1.5 sm:col-span-3 lg:col-span-4">
                <Label>Destination</Label>
                <span className="relative block">
                  <select value={effectiveTarget} onChange={(e) => setTargetId(e.target.value)} className={cx(field, 'cursor-pointer appearance-none pr-9 font-sans')}>
                    {destinations.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name}
                      </option>
                    ))}
                  </select>
                  <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 grid w-8 place-items-center border-l-[1.5px] border-ink bg-ink text-yellow">
                    <IconChevron open={false} className="size-3.5" />
                  </span>
                </span>
              </label>

              <div className="col-span-2 space-y-1 sm:col-span-3 lg:col-span-6">
                <Label>Priority</Label>
                <KeyGroup label="Priority" layoutId="priority-lamp" value={priority} onChange={setPriority} options={PRIORITIES} keyClassName="min-w-[84px]" />
              </div>

              {SUPPLY_FIELDS.map((key) => (
                <div key={key} className="space-y-1.5 sm:col-span-2">
                  <label htmlFor={`${panelId}-${key}`}>
                    <Label>{key}</Label>
                  </label>
                  <div className="flex">
                    <button
                      type="button"
                      aria-label={`Decrease ${key} by 10`}
                      onClick={() => setQty(key, manifest[key] - 10)}
                      className="grid w-8 shrink-0 cursor-pointer place-items-center border-[1.5px] border-r-0 border-ink bg-ink font-mono text-[15px] font-bold text-panel transition-transform active:translate-y-px"
                    >
                      −
                    </button>
                    <input
                      id={`${panelId}-${key}`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={500}
                      step={1}
                      value={manifest[key]}
                      onChange={(e) => setQty(key, Number(e.target.value))}
                      className={cx(field, 'min-w-0 text-center tnum')}
                    />
                    <button
                      type="button"
                      aria-label={`Increase ${key} by 10`}
                      onClick={() => setQty(key, manifest[key] + 10)}
                      className="grid w-8 shrink-0 cursor-pointer place-items-center border-[1.5px] border-l-0 border-ink bg-ink font-mono text-[15px] font-bold text-yellow transition-transform active:translate-y-px"
                    >
                      +
                    </button>
                  </div>
                  <Bar pct={(manifest[key] / 500) * 100} tone="blue" />
                </div>
              ))}

              <div className="col-span-2 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-3 sm:col-span-6 lg:col-span-10">
                <p id="custom-order-hint" className="font-mono text-[11px] font-semibold uppercase text-ink-2">
                  {totalUnits === 0 ? (
                    'Enter at least one supply quantity.'
                  ) : (
                    <>
                      <RollingDigits value={totalUnits} className="text-[15px] font-bold text-ink" /> units total
                    </>
                  )}
                </p>
                <Key type="submit" tone="yellow" trace disabled={totalUnits === 0 || busy} aria-describedby="custom-order-hint" icon={<IconArrow />} capClassName="flex-row-reverse">
                  {busy ? 'Dispatching…' : 'Dispatch Order'}
                </Key>
              </div>
            </form>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
