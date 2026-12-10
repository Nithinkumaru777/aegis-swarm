import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import type { ReliefOrder, SupplierDepot, SupplyType, Vehicle } from '../types';
import { Bullet, Label, Panel } from '../ui/Panel';
import { Bar, cx } from '../ui/controls';
import { IconDepot, IconDrone, IconManifest } from '../ui/icons';
import { CONTROL_STATES, SPRING } from '../ui/motion';
import { lineCode } from '../lib/fleet';

interface InventoryFleetDrawerProps {
  orders: ReliefOrder[];
  depots: SupplierDepot[];
  vehicles: Vehicle[];
}

type TabId = 'orders' | 'depots' | 'fleet';

const SUPPLY_LABELS: Record<SupplyType, string> = {
  medical: 'Medical',
  water: 'Water',
  food: 'Food',
  rescue: 'Rescue',
  power: 'Power',
};

/** Depot capacity used to scale stock bars (matches the seeded maximum). */
const DEPOT_SCALE = 650;

const STATUS_PLATE: Record<ReliefOrder['status'], string> = {
  delivered: 'bg-green text-panel',
  in_transit: 'bg-blue text-panel',
  rerouted: 'bg-yellow text-ink',
  failed: 'bg-red text-panel',
  assigned: 'bg-ink text-yellow',
  pending: 'bg-panel text-ink',
};

const PRIORITY_PLATE: Record<ReliefOrder['priority'], string> = {
  critical: 'bg-red text-panel',
  high: 'bg-yellow text-ink',
  medium: 'bg-panel text-ink',
};

/** 05 Ledger: WAI-ARIA tabs for relief orders, regional depot stock and live fleet telemetry. */
export const InventoryFleetDrawer: React.FC<InventoryFleetDrawerProps> = ({ orders, depots, vehicles }) => {
  const [tab, setTab] = useState<TabId>('orders');
  const tabRefs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});

  const tabs: Array<{ id: TabId; label: string; count: number; icon: React.ReactNode }> = [
    { id: 'orders', label: 'Relief Orders', count: orders.length, icon: <IconManifest /> },
    { id: 'depots', label: 'Regional Depots', count: depots.length, icon: <IconDepot /> },
    { id: 'fleet', label: 'Autonomous Fleet', count: vehicles.length, icon: <IconDrone /> },
  ];

  // WAI-ARIA tabs pattern: arrows/Home/End move focus and selection between tabs.
  const handleTabKey = (e: React.KeyboardEvent, index: number) => {
    const last = tabs.length - 1;
    const next =
      e.key === 'ArrowRight' ? (index + 1) % tabs.length
      : e.key === 'ArrowLeft' ? (index - 1 + tabs.length) % tabs.length
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    setTab(tabs[next].id);
    tabRefs.current[tabs[next].id]?.focus();
  };

  return (
    <Panel label="Relief Orders, Regional Depots, and Fleet Telemetry" plate="05" title="Ledger" meta="Orders · stock · units">
      <div role="tablist" aria-label="Logistics views" className="flex flex-wrap items-end gap-1 border-b-[1.5px] border-ink bg-concrete px-3 pt-3">
        {tabs.map((t, i) => {
          const selected = tab === t.id;
          return (
            <m.button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el;
              }}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setTab(t.id)}
              onKeyDown={(e) => handleTabKey(e, i)}
              {...CONTROL_STATES}
              variants={{ rest: { y: selected ? 0 : 3 }, hover: { y: selected ? 0 : 0 }, tap: { y: 1 } }}
              transition={SPRING}
              className={cx(
                'relative -mb-[1.5px] inline-flex h-11 cursor-pointer items-center gap-2 border-[1.5px] border-b-0 border-ink px-3.5 text-[12px] font-extrabold uppercase',
                selected ? 'bg-panel text-ink' : 'bg-concrete text-ink-2 hover:text-ink'
              )}
            >
              {selected && <m.span layoutId="ledger-tab" aria-hidden="true" className="absolute inset-x-0 -top-[1.5px] h-[4px] bg-yellow" transition={SPRING} />}
              <span className={selected ? 'text-blue' : undefined}>{t.icon}</span>
              {t.label}
              <span className={cx('px-1 font-mono text-[10.5px] font-bold tnum', selected ? 'bg-ink text-yellow' : 'bg-ink/10 text-ink')}>{String(t.count).padStart(2, '0')}</span>
            </m.button>
          );
        })}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <m.div
          key={tab}
          id={`panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`tab-${tab}`}
          tabIndex={0}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8, transition: { duration: 0.12 } }}
          transition={SPRING}
        >
          {tab === 'orders' && <Orders orders={orders} vehicles={vehicles} />}
          {tab === 'depots' && <Depots depots={depots} />}
          {tab === 'fleet' && <Fleet vehicles={vehicles} />}
        </m.div>
      </AnimatePresence>
    </Panel>
  );
};

/* ---------- Shared ---------- */

const head = 'font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-ink-2';

function Row({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <m.div
      layout="position"
      initial={{ opacity: 0, x: -14 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0 }}
      transition={SPRING}
      className={cx('relative grid items-center gap-x-5 gap-y-2.5 border-b border-rule px-4 py-3.5 transition-colors hover:bg-yellow/10', className)}
    >
      {children}
    </m.div>
  );
}

function Plate({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1.5 border-[1.5px] border-ink px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase leading-[14px]', className)}>{children}</span>;
}

/* ---------- Orders ---------- */

const ORDER_COLS = 'grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.6fr)_130px_64px_120px_112px]';

function Orders({ orders, vehicles }: { orders: ReliefOrder[]; vehicles: Vehicle[] }) {
  const byId = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);
  if (orders.length === 0) {
    return <p className="px-4 py-10 text-center text-[14px] font-extrabold uppercase text-ink-2">No relief orders yet · dispatch an SOS above</p>;
  }
  return (
    <div>
      <div aria-hidden="true" className={cx('hidden border-b-[1.5px] border-ink px-4 py-2 lg:grid lg:gap-x-5', ORDER_COLS)}>
        <span className={head}>Mission</span>
        <span className={head}>Manifest</span>
        <span className={head}>Unit</span>
        <span className={head}>ETA</span>
        <span className={head}>Risk · reroutes</span>
        <span className={cx(head, 'text-right')}>Status</span>
      </div>
      <AnimatePresence initial={false}>
        {orders.map((order) => {
          const unit = order.assignedVehicleId ? byId.get(order.assignedVehicleId) : undefined;
          return (
            <Row key={order.id} className={ORDER_COLS}>
              <article className="min-w-0">
                <div className="flex items-center gap-2">
                  <Plate className={PRIORITY_PLATE[order.priority]}>{order.priority}</Plate>
                  <h3 className="truncate text-[14px] font-extrabold">{order.title}</h3>
                </div>
                <p className="mt-1 line-clamp-1 text-[12px] font-semibold text-ink-2" title={order.reasoning}>
                  {order.reasoning}
                </p>
                {order.assignedDepotName && (
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(`${order.assignedDepotName}, India`)}&destination=${encodeURIComponent(`${order.targetName}, India`)}&travelmode=driving`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open turn-by-turn Google Maps route from ${order.assignedDepotName} to ${order.targetName} (opens in new tab)`}
                    className="mt-1 inline-block font-mono text-[10px] font-bold uppercase tracking-wider text-blue underline hover:text-ink focus-visible:outline focus-visible:outline-[2px] focus-visible:outline-offset-2 focus-visible:outline-blue"
                  >
                    Google Maps Turn-by-Turn ↗
                  </a>
                )}
              </article>

              <ul className="flex flex-wrap gap-1 font-mono text-[10.5px] font-bold tnum sm:col-span-2 lg:col-span-1" aria-label="Requested supplies">
                {Object.entries(order.requestedSupplies).map(([k, v]) => {
                  if (!v) return null;
                  const allocated = order.allocatedSupplies[k as SupplyType];
                  const partial = order.assignedDepotId !== null && (allocated ?? 0) < v;
                  return (
                    <li key={k} className={cx('border-[1.5px] px-1.5 py-0.5', partial ? 'border-ink bg-yellow' : 'border-ink/25')}>
                      {k}: {partial ? `${allocated ?? 0}/${v}` : v}
                    </li>
                  );
                })}
              </ul>

              <span className="flex items-center gap-2 font-mono text-[11px] font-bold">
                {unit && <Bullet code={lineCode(unit)} tone="ink" className="size-6 text-[9.5px]" />}
                <span className="truncate">
                  <span className="text-ink-2 lg:hidden">Unit: </span>
                  {order.assignedVehicleCallsign ?? <span className="text-ink-2">Pending</span>}
                </span>
              </span>
              <span className="font-mono text-[12px] font-bold tnum">
                <span className="text-ink-2 lg:hidden">ETA: </span>
                {order.status === 'delivered' ? 'Arrived' : `${order.etaMinutes}m`}
              </span>
              <div className="space-y-1.5 font-mono text-[10.5px] font-bold tnum">
                <div className="flex justify-between">
                  <span>
                    <span className="text-ink-2">Risk </span>
                    {order.riskScore}/100
                  </span>
                  <span className={order.rerouteCount ? 'bg-yellow px-1' : 'text-ink-2'}>↻ {order.rerouteCount}</span>
                </div>
                <Bar pct={order.riskScore} tone={order.riskScore >= 70 ? 'red' : order.riskScore >= 40 ? 'yellow' : 'green'} />
              </div>
              <span className="flex lg:justify-end">
                <Plate className={STATUS_PLATE[order.status]}>
                  {(order.status === 'in_transit' || order.status === 'rerouted' || order.status === 'assigned') && (
                    <span aria-hidden="true" className="anim-blink size-1.5 bg-current" />
                  )}
                  {order.status.replace('_', ' ')}
                </Plate>
              </span>
            </Row>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

/* ---------- Depots ---------- */

const DEPOT_COLS = 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-[minmax(190px,1.3fr)_repeat(5,minmax(0,1fr))]';

function Depots({ depots }: { depots: SupplierDepot[] }) {
  return (
    <div>
      {depots.map((depot) => (
        <Row key={depot.id} className={DEPOT_COLS}>
          <div className="col-span-2 flex items-center gap-3 sm:col-span-3 lg:col-span-1">
            <svg viewBox="0 0 20 20" aria-hidden="true" className="size-6 shrink-0">
              <rect x="1" y="1" width="18" height="18" className="fill-panel stroke-ink" strokeWidth={2} />
              <rect x="6" y="6" width="8" height="8" className="fill-blue" />
            </svg>
            <div>
              <h3 className="text-[14px] font-extrabold">{depot.name}</h3>
              <p className="font-mono text-[10.5px] font-bold uppercase text-ink-2 tnum">
                Reliability <span className="text-green">{depot.reliabilityScore}%</span>
              </p>
            </div>
          </div>
          {(Object.keys(SUPPLY_LABELS) as SupplyType[]).map((key) => {
            const reserved = depot.reserved[key];
            const available = Math.max(0, depot.supplies[key] - reserved);
            const pct = Math.min(100, Math.round((available / DEPOT_SCALE) * 100));
            return (
              <div key={key} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <Label>{SUPPLY_LABELS[key]}</Label>
                  <span className="font-mono text-[12px] font-bold tnum">
                    {available}
                    <span className="sr-only"> available</span>
                    {reserved > 0 && (
                      <span className="ml-1 bg-yellow px-0.5 text-[10px]">
                        +{reserved}
                        <span className="sr-only"> reserved</span>
                      </span>
                    )}
                  </span>
                </div>
                <Bar pct={pct} tone={pct < 15 ? 'red' : pct < 35 ? 'yellow' : 'ink'} />
              </div>
            );
          })}
        </Row>
      ))}
    </div>
  );
}

/* ---------- Fleet ---------- */

const FLEET_COLS = 'grid-cols-2 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.4fr)_170px_130px_minmax(0,1.3fr)_minmax(0,1.4fr)]';

function Fleet({ vehicles }: { vehicles: Vehicle[] }) {
  return (
    <div>
      {vehicles.map((v) => {
        const holding = v.status === 'rerouting';
        const active = v.status !== 'idle';
        return (
          <Row key={v.id} className={FLEET_COLS}>
            <div className="col-span-2 flex items-center gap-3 sm:col-span-1">
              <Bullet code={lineCode(v)} tone={holding ? 'red' : active ? 'yellow' : 'paper'} className="size-9 text-[12px]" />
              <div className="min-w-0">
                <h3 className="font-mono text-[13px] font-bold">{v.callsign}</h3>
                <p className="font-mono text-[10.5px] font-semibold uppercase text-ink-2">{v.type}</p>
              </div>
            </div>
            <span>
              <Plate className={holding ? 'bg-red text-panel' : active ? 'bg-blue text-panel' : 'bg-panel text-ink'}>
                {active && <span aria-hidden="true" className="anim-blink size-1.5 bg-current" />}
                {holding ? 'holding (cut off)' : v.status.replace('_', ' ')}
              </Plate>
            </span>
            <div className="font-mono text-[11px] font-semibold text-ink-2 tnum">
              <div>
                Sector <span className="font-bold text-ink">{v.currentNodeId}</span>
              </div>
              <div>
                Cap <span className="font-bold text-ink">{v.capacityUnits}u</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {v.canTraverseFlood && <Plate className="bg-panel text-ink">Flood-Capable</Plate>}
              {v.canBypassRoadblock && <Plate className="bg-panel text-ink">Aerial Bypass</Plate>}
              {!v.canTraverseFlood && !v.canBypassRoadblock && <span className="font-mono text-[10.5px] font-semibold uppercase text-ink-2">Road-bound</span>}
            </div>
            <div className="col-span-2 space-y-1.5 sm:col-span-3 lg:col-span-1">
              <div className="flex justify-between">
                <Label>Energy / Fuel</Label>
                <span className={cx('font-mono text-[12px] font-bold tnum', v.batteryOrFuelPct <= 40 && 'bg-yellow px-1')}>{v.batteryOrFuelPct}%</span>
              </div>
              <Bar pct={v.batteryOrFuelPct} tone={v.batteryOrFuelPct > 40 ? 'green' : v.batteryOrFuelPct > 15 ? 'yellow' : 'red'} />
            </div>
          </Row>
        );
      })}
    </div>
  );
}
