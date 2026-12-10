import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import type { HazardType, OrderPriority, ReliefOrder, SupplyType, SwarmSnapshot, TheaterId } from './types';
import { TacticalMap } from './components/TacticalMap';
import { RealMapView } from './components/RealMapView';
import { LineStrips } from './components/LineStrips';
import { AgentFeed } from './components/AgentFeed';
import { DispatchPanel } from './components/DispatchPanel';
import { InventoryFleetDrawer } from './components/InventoryFleetDrawer';
import { DemoGuide } from './components/DemoGuide';
import { Bar, HoldKey, Key, KeyGroup, cx } from './ui/controls';
import { Gauge, IstClock, RollingDigits, SplitFlap, useSpringAttr } from './ui/readouts';
import { Label, Panel } from './ui/Panel';
import { IconClose, IconPlayPause, IconRadarReset, IconSpark } from './ui/icons';
import { SPRING } from './ui/motion';

/** JSON fetch that throws the server's `error` message on any non-2xx response. */
async function api<T = unknown>(method: 'GET' | 'POST' | 'DELETE', url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

const SPEEDS = [1, 2, 4] as const;

/** AEGIS command board: subscribes to the swarm (SSE, or polling on serverless) and wires every panel to the API. */
export default function App() {
  const [snapshot, setSnapshot] = useState<SwarmSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [mapMode, setMapMode] = useState<'google' | 'blueprint'>('google');
  const [pinnedLocation, setPinnedLocation] = useState<{ displayName: string; lat: number; lng: number } | null>(null);
  const [dropHazardMode, setDropHazardMode] = useState<HazardType | null>(null);
  const [briefing, setBriefing] = useState<{ text: string; source: string } | null>(null);
  const [loadingBriefing, setLoadingBriefing] = useState(false);
  const [scanningFloods, setScanningFloods] = useState(false);
  const [floodAlert, setFloodAlert] = useState<{
    alertMessage: string;
    targetName: string;
    nearestDepotName: string;
    floodRiskIndex: number;
    analysisSource: string;
    weatherProvider: string;
    topRiskCities: Array<{ nodeId: string; cityName: string; floodRiskIndex: number; precipitationMm: number; forecast24hMm: number }>;
  } | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; error: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const notify = useCallback((text: string, error = false) => {
    clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, error });
    toastTimer.current = setTimeout(() => setToast(null), error ? 6000 : 3800);
  }, []);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // Allow keyboard users to cancel hazard placement mode cleanly with Escape
  useEffect(() => {
    if (!dropHazardMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDropHazardMode(null);
        notify('Hazard drop cancelled.');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dropHazardMode, notify]);

  const nodeMap = useMemo(
    () => new Map((snapshot?.nodes ?? []).map((n) => [n.id, n])),
    [snapshot?.nodes]
  );

  useEffect(() => {
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let sseFailures = 0;
    let cancelled = false;

    const startPolling = () => {
      if (pollTimer || cancelled) return;
      const poll = async () => {
        try {
          const data = await api<SwarmSnapshot>('GET', '/api/state?advance=1');
          if (!cancelled) {
            setSnapshot(data);
            setConnected(true);
          }
        } catch {
          if (!cancelled) setConnected(false);
        }
      };
      void poll();
      pollTimer = setInterval(() => void poll(), 1200);
    };

    const connect = () => {
      if (cancelled) return;
      es = new EventSource('/api/stream');
      es.onopen = () => {
        sseFailures = 0;
        setConnected(true);
      };
      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as SwarmSnapshot;
          setSnapshot(data);
        } catch {
          // Ignore malformed keepalive frames
        }
      };
      es.onerror = () => {
        es?.close();
        sseFailures += 1;
        if (sseFailures >= 2) {
          // Serverless host (e.g. Vercel): seamlessly switch to smooth state polling
          startPolling();
          return;
        }
        setConnected(false);
        retryTimer = setTimeout(connect, 1200);
      };
    };

    connect();
    return () => {
      cancelled = true;
      es?.close();
      if (retryTimer) clearTimeout(retryTimer);
      if (pollTimer) clearInterval(pollTimer);
    };
  }, []);

  /** Runs a user action; any failure is surfaced as an error toast instead of an unhandled rejection. */
  const guard = useCallback(
    async (action: () => Promise<void>): Promise<boolean> => {
      try {
        await action();
        return true;
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Request failed', true);
        return false;
      }
    },
    [notify]
  );

  const handleToggleRunning = () =>
    guard(async () => {
      if (!snapshot) return;
      const res = await api<{ state: SwarmSnapshot }>('POST', '/api/simulation/control', { running: !snapshot.running });
      setSnapshot(res.state);
      notify(snapshot.running ? 'Simulation paused. Agents hold position.' : 'Simulation resumed. Swarm agents back on the move.');
    });

  const handleSpeedChange = (speedMultiplier: number) =>
    guard(async () => {
      const res = await api<{ state: SwarmSnapshot }>('POST', '/api/simulation/control', { speedMultiplier });
      setSnapshot(res.state);
      notify(`Simulation speed set to ${speedMultiplier}x.`);
    });

  const handleReset = () =>
    guard(async () => {
      const res = await api<{ state: SwarmSnapshot }>('POST', '/api/simulation/reset');
      setSnapshot(res.state);
      setBriefing(null);
      setFloodAlert(null);
      setPinnedLocation(null);
      notify(
        snapshot?.theater === 'india'
          ? 'Simulation reset to All-India Monsoon baseline.'
          : 'Simulation reset to Bengaluru Monsoon baseline.'
      );
    });

  const handleNaturalLanguageOrder = (prompt: string) =>
    guard(async () => {
      const res = await api<{ order: ReliefOrder; parserSource: string; state: SwarmSnapshot }>('POST', '/api/orders/nl', { prompt });
      setSnapshot(res.state);
      notify(`Swarm dispatched: ${res.order.title} (${res.parserSource})`);
    });

  const handleStructuredOrder = (payload: {
    title: string;
    targetNodeId: string;
    priority: OrderPriority;
    requestedSupplies: Partial<Record<SupplyType, number>>;
  }) =>
    guard(async () => {
      const res = await api<{ order: ReliefOrder; state: SwarmSnapshot }>('POST', '/api/orders', payload);
      setSnapshot(res.state);
      notify(`SOS dispatched → ${res.order.targetName}`);
    });

  const handleMapDropHazard = (x: number, y: number, type: HazardType) =>
    guard(async () => {
      const res = await api<{ state: SwarmSnapshot }>('POST', '/api/hazards', {
        name: `${type.charAt(0).toUpperCase() + type.slice(1)} Zone (${x},${y})`,
        type,
        severity: 'high',
        x,
        y,
        radius: 66,
      });
      setSnapshot(res.state);
      setDropHazardMode(null);
      notify(`Injected ${type} hazard — SafeRoutePathfinder evaluating active fleet reroutes.`);
    });

  const handleQuickHazard = (preset: {
    name: string;
    type: HazardType;
    severity: 'high' | 'critical';
    x: number;
    y: number;
    radius: number;
  }) =>
    guard(async () => {
      const res = await api<{ state: SwarmSnapshot }>('POST', '/api/hazards', preset);
      setSnapshot(res.state);
      notify(`Hazard injected: ${preset.name}`);
    });

  const handleClearHazard = (hazardId: string) =>
    guard(async () => {
      const res = await api<{ state: SwarmSnapshot }>('DELETE', `/api/hazards/${encodeURIComponent(hazardId)}`);
      setSnapshot(res.state);
      notify('Hazard cleared — road corridors reopened.');
    });

  const handleWeatherPreset = (preset: 'live' | 'clear' | 'monsoon' | 'cyclone') =>
    guard(async () => {
      const res = await api<{ state: SwarmSnapshot }>('POST', '/api/weather', { preset });
      setSnapshot(res.state);
      notify(`Weather telemetry switched to ${preset.toUpperCase()}.`);
    });

  const handleFetchBriefing = async () => {
    setLoadingBriefing(true);
    await guard(async () => {
      const data = await api<{ briefing: string; source: string }>('GET', '/api/briefing');
      setBriefing({ text: data.briefing, source: data.source });
      notify('AI executive briefing ready, shown above the map.');
    });
    setLoadingBriefing(false);
  };

  const handleAiFloodScan = async () => {
    setScanningFloods(true);
    await guard(async () => {
      const data = await api<{
        state?: SwarmSnapshot;
        decision: {
          alertMessage: string;
          targetName: string;
          targetNodeId: string;
          nearestDepotName: string;
          floodRiskIndex: number;
          analysisSource: string;
          weatherProvider: string;
          topRiskCities: Array<{ nodeId: string; cityName: string; floodRiskIndex: number; precipitationMm: number; forecast24hMm: number }>;
        };
      }>('POST', '/api/ai/scan-floods');
      if (data.state) setSnapshot(data.state);
      setFloodAlert(data.decision);
      setSelectedNodeId(data.decision.targetNodeId);
      notify(`AI Flood Alert: ${data.decision.targetName} (${data.decision.floodRiskIndex}% risk) — auto-deploying from ${data.decision.nearestDepotName}.`);
    });
    setScanningFloods(false);
  };

  const handleExportReport = () =>
    guard(async () => {
      const res = await fetch('/api/report');
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `aegis-after-action-report-T${snapshot?.tick ?? 0}.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('After-Action Incident Report downloaded (.md).');
    });

  const handleSwitchTheater = (theater: TheaterId) =>
    guard(async () => {
      const res = await api<{ state: SwarmSnapshot }>('POST', '/api/theater', { theater });
      setSnapshot(res.state);
      setSelectedNodeId(theater === 'india' ? 'bhubaneswar' : 'bellandur');
      setBriefing(null);
      setFloodAlert(null);
      setPinnedLocation(null);
      notify(theater === 'india' ? 'Switched to Pan-India National Relief Network (16 cities).' : 'Switched to Bengaluru Metro Relief Grid.');
    });

  const handleLocateIndianTown = (query: string) =>
    guard(async () => {
      const data = await api<{
        located: { displayName: string; lat: number; lng: number; provider: string };
        nearestNode: { id: string; name: string };
      }>('POST', '/api/google/locate', { query });
      setPinnedLocation(data.located);
      setSelectedNodeId(data.nearestNode.id);
      const shortName = data.located.displayName.split(',')[0];
      await api('POST', '/api/orders', {
        title: `Pan-India Geo SOS → ${shortName} (via ${data.nearestNode.name})`,
        targetNodeId: data.nearestNode.id,
        priority: 'critical',
        requestedSupplies: { medical: 50, water: 90, rescue: 25 },
      });
      notify(`Located ${shortName} (${data.located.provider}) — emergency relief dispatched via ${data.nearestNode.name}!`);
    });

  const handleToggleDropMode = (type: HazardType | null) => {
    setDropHazardMode(type);
    notify(type ? `${type === 'flood' ? 'Flood' : 'Roadblock'} drop armed: click a vehicle's route on the map.` : 'Hazard drop cancelled.');
  };

  const handleSelectNode = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    notify(`SOS target set to ${snapshot?.nodes.find((n) => n.id === nodeId)?.name ?? nodeId}.`);
  };

  if (!snapshot) return <BootScreen connected={connected} />;

  const { metrics, weather } = snapshot;

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main-command"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:border-[1.5px] focus:border-ink focus:bg-yellow focus:px-3 focus:py-2 focus:text-sm focus:font-extrabold focus:text-ink focus:uppercase"
      >
        Skip to Command Center
      </a>

      {/* ---------- Signage band ---------- */}
      <header className="on-dark sticky top-0 z-40 border-b-[3px] border-yellow bg-ink text-panel">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center gap-x-8 gap-y-3 px-4 py-2.5 lg:px-6">
          <div className="flex items-center gap-3">
            <BrandMark />
            <div className="leading-none">
              <h1 className="text-[24px] font-black tracking-[-0.03em] uppercase">
                Aegis<span className="font-normal text-yellow"> Swarm</span>
              </h1>
              <p className="mt-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-panel/70">
                {snapshot.theater === 'india' ? 'Pan-India relief network · 5 agents' : 'Bengaluru relief network · 5 agents'}
              </p>
            </div>
          </div>

          <div className="hidden items-center gap-3 xl:flex" aria-hidden="true">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-panel/70">Conditions</span>
            <SplitFlap text={weather.condition} length={26} cellClassName="h-7 w-[15px] font-mono text-[14px] font-bold" />
          </div>

          <div className="ml-auto flex items-center gap-5">
            <div className="hidden text-right sm:block">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-panel/70">
                {snapshot.theater === 'india' ? 'India · IST' : 'Bengaluru · IST'}
              </div>
              <IstClock className="font-mono text-[20px] font-bold leading-none text-yellow" />
            </div>
            <LiveLamp connected={connected} tick={snapshot.tick} />
          </div>
        </div>
      </header>

      {/* ---------- Control deck ---------- */}
      <div className="border-b-[1.5px] border-ink">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-end gap-x-7 gap-y-4 px-4 pb-4 pt-3 lg:px-6">
          <div role="group" aria-label="Simulation controls" className="flex flex-wrap items-end gap-x-7 gap-y-4">
            <DeckSlot label="Simulation">
              <Key
                tone={snapshot.running ? 'yellow' : 'green'}
                size="lg"
                onClick={handleToggleRunning}
                aria-label={snapshot.running ? 'Pause simulation' : 'Resume simulation'}
                icon={<IconPlayPause playing={snapshot.running} className="size-4" />}
                className="w-[132px]"
                capClassName="justify-start"
              >
                {snapshot.running ? 'Pause' : 'Run'}
              </Key>
            </DeckSlot>

            <DeckSlot label="Speed">
              <div className="flex items-end gap-3">
                <SpeedKnob speed={snapshot.speedMultiplier} />
                <KeyGroup
                  label="Simulation speed"
                  layoutId="speed-lamp"
                  value={snapshot.speedMultiplier}
                  onChange={handleSpeedChange}
                  keyClassName="w-11"
                  options={SPEEDS.map((spd) => ({ value: spd, label: `${spd}x`, ariaLabel: `Simulation speed ${spd}x` }))}
                />
              </div>
            </DeckSlot>

            <DeckSlot label="Reset · hold">
              <HoldKey label="Reset" ariaLabel="Reset simulation" icon={<IconRadarReset />} onConfirm={handleReset} onEarlyRelease={() => notify('Reset is protected: press and hold RESET for about 1 second to confirm.')} />
            </DeckSlot>
          </div>

          <DeckSlot label="Theater">
            <KeyGroup
              label="Operational theater"
              layoutId="theater-lamp"
              value={snapshot.theater}
              onChange={handleSwitchTheater}
              options={[
                { value: 'india' as TheaterId, label: 'All India', ariaLabel: 'Switch to All India national grid' },
                { value: 'bengaluru' as TheaterId, label: 'Bengaluru', ariaLabel: 'Switch to Bengaluru metro grid' },
              ]}
            />
          </DeckSlot>

          <DeckSlot label="Intelligence">
            <div className="flex flex-wrap items-center gap-2">
              <Key tone="red" onClick={handleAiFloodScan} disabled={scanningFloods} aria-busy={scanningFloods} icon={<IconSpark busy={scanningFloods} className="size-3.5 text-yellow" />}>
                {scanningFloods ? 'Scanning…' : 'AI Flood Scan'}
              </Key>
              <Key tone="ink" onClick={handleFetchBriefing} disabled={loadingBriefing} aria-busy={loadingBriefing} icon={<IconSpark busy={loadingBriefing} className="size-3.5 text-yellow" />}>
                {loadingBriefing ? 'Analyzing…' : 'AI Briefing'}
              </Key>
              <Key tone="paper" onClick={handleExportReport} title="Download Markdown After-Action Incident Report">
                Export Report
              </Key>
            </div>
          </DeckSlot>

          {/* Weather instrument */}
          <div
            role="group"
            aria-label="Live Weather Telemetry"
            className="flex flex-wrap items-stretch border-[1.5px] border-ink bg-panel shadow-[3px_3px_0_0_var(--color-ink)] max-sm:w-full xl:ml-auto"
          >
            <div className="flex flex-col justify-center border-r-[1.5px] border-ink px-3 py-1.5">
              <Label>Flood risk</Label>
              <div
                role="meter"
                aria-label="Flood risk index"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={weather.floodRiskIndex}
                aria-valuetext={`${weather.floodRiskIndex}% flood risk`}
                className="flex items-end gap-2"
              >
                <Gauge value={weather.floodRiskIndex} className="h-[38px] w-[66px]" />
                <span className={cx('text-[26px] font-black leading-none tnum', weather.floodRiskIndex >= 70 ? 'text-red' : 'text-ink')}>
                  <RollingDigits value={weather.floodRiskIndex} />
                  <span className="text-[14px]">%</span>
                </span>
              </div>
            </div>
            <Readout label="Precip" value={`${weather.precipitationMm}`} unit="mm" />
            <Readout label="Wind" value={`${weather.windSpeedKmh}`} unit="km/h" />
            {weather.forecast24h && (
              <Readout label="24h Fcst" value={`${weather.forecast24h.rainMm}`} unit={`mm · ${weather.forecast24h.rainChancePct}%`} />
            )}
            <Readout label="Temp" value={`${weather.temperatureC}`} unit="°C" className="hidden 2xl:flex" />
            <div className="flex basis-full flex-col justify-center border-t-[1.5px] border-ink px-3 py-1.5 sm:basis-auto sm:border-t-0 xl:hidden">
              <Label>Conditions</Label>
              <span className="text-[13px] font-extrabold">{weather.condition}</span>
            </div>
          </div>
        </div>
      </div>

      {/* ---------- Main ---------- */}
      <main id="main-command" tabIndex={-1} className="mx-auto w-full max-w-[1680px] flex-1 space-y-7 px-4 py-6 focus:outline-none lg:px-6">
        {/* Live region stays mounted so screen readers reliably announce each new message */}
        <div role="status" aria-live="polite" className="pointer-events-none fixed right-5 top-[64px] z-50 w-[min(400px,calc(100vw-2.5rem))]">
          <AnimatePresence>
            {toast && (
              <m.div key="slot" aria-hidden="true" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} exit={{ scaleX: 0, transition: { delay: 0.2 } }} transition={SPRING} className="h-[5px] border-[1.5px] border-ink bg-ink" />
            )}
          </AnimatePresence>
          <div className="overflow-hidden px-2">
            <AnimatePresence>{toast && <Ticket key={toast.id} text={toast.text} error={toast.error} />}</AnimatePresence>
          </div>
        </div>

        <DemoGuide />

        <AnimatePresence initial={false}>
          {floodAlert && (
            <m.div key="flood-alert" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={SPRING} className="overflow-hidden pb-1 pr-1">
              <Panel
                label="Live AI Flood Forecast & Auto-Deploy Alert"
                plate="AL"
                title="AI Flood Forecast & Area Alert"
                meta={`${floodAlert.analysisSource} · ${floodAlert.weatherProvider}`}
                actions={
                  <Key tone="paper" size="sm" onClick={() => setFloodAlert(null)} aria-label="Dismiss flood alert" icon={<IconClose />}>
                    Dismiss
                  </Key>
                }
              >
                <div className="space-y-3 p-4">
                  <p className="border-l-4 border-red bg-red/10 px-3 py-2 font-mono text-[12px] font-bold text-ink">
                    {floodAlert.alertMessage}
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {floodAlert.topRiskCities.map((c) => (
                      <div key={c.nodeId} className="border-[1.5px] border-ink bg-concrete px-3 py-2 font-mono text-[11px]">
                        <div className="font-extrabold text-ink">{c.cityName}</div>
                        <div className="mt-1 flex items-center justify-between text-[10px]">
                          <span className={c.floodRiskIndex >= 65 ? 'font-bold text-red' : 'text-ink-2'}>
                            Risk {c.floodRiskIndex}/100
                          </span>
                          <span className="text-ink-2">
                            {c.precipitationMm}mm · 24h {c.forecast24hMm}mm
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </Panel>
            </m.div>
          )}
        </AnimatePresence>

        <AnimatePresence initial={false}>
          {briefing && (
            <m.div key="briefing" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={SPRING} className="overflow-hidden pb-1 pr-1">
              <Panel
                label="AI Executive Situation Briefing"
                plate="AI"
                variant="ink"
                title="Executive situation briefing"
                meta={`Source · ${briefing.source}`}
                actions={
                  <Key tone="paper" size="sm" onClick={() => setBriefing(null)} aria-label="Dismiss situation briefing" icon={<IconClose />}>
                    Dismiss
                  </Key>
                }
              >
                <Teleprint text={briefing.text} />
              </Panel>
            </m.div>
          )}
        </AnimatePresence>

        <div className="grid grid-cols-1 items-start gap-7 lg:grid-cols-12">
          <div className="min-w-0 space-y-7 lg:col-span-8">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink-2">
                  Map View · {snapshot.theater === 'india' ? 'All India National Relief Grid' : 'Bengaluru Metro Grid'}
                </span>
                <KeyGroup
                  label="Map display mode"
                  layoutId="map-mode-lamp"
                  value={mapMode}
                  onChange={setMapMode}
                  options={[
                    { value: 'google' as const, label: 'Live Google Map', ariaLabel: 'Live interactive Google Map view' },
                    { value: 'blueprint' as const, label: 'Blueprint Grid', ariaLabel: 'Tactical SVG blueprint view' },
                  ]}
                />
              </div>

              {mapMode === 'google' ? (
                <Panel
                  label="Live Google Map Relief Network"
                  plate="01"
                  title="Relief Network"
                  meta={snapshot.theater === 'india' ? 'ALL INDIA · 21.8°N 79.2°E' : 'BENGALURU · 12.97°N 77.59°E'}
                >
                  <RealMapView
                    theater={snapshot.theater}
                    nodes={snapshot.nodes}
                    edges={snapshot.edges}
                    hazards={snapshot.hazards}
                    vehicles={snapshot.vehicles}
                    orders={snapshot.orders}
                    dropHazardMode={dropHazardMode}
                    selectedNodeId={selectedNodeId}
                    pinnedLocation={pinnedLocation}
                    onSelectNode={handleSelectNode}
                    onMapDropHazard={handleMapDropHazard}
                    onClearHazard={handleClearHazard}
                  />
                  <LineStrips vehicles={snapshot.vehicles} nodeMap={nodeMap} />
                </Panel>
              ) : (
                <TacticalMap
                  theater={snapshot.theater}
                  nodes={snapshot.nodes}
                  edges={snapshot.edges}
                  hazards={snapshot.hazards}
                  vehicles={snapshot.vehicles}
                  orders={snapshot.orders}
                  dropHazardMode={dropHazardMode}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={handleSelectNode}
                  onMapDropHazard={handleMapDropHazard}
                  onClearHazard={handleClearHazard}
                />
              )}
            </div>
            <DispatchPanel
              theater={snapshot.theater}
              nodes={snapshot.nodes}
              selectedNodeId={selectedNodeId}
              dropHazardMode={dropHazardMode}
              geminiEnabled={snapshot.geminiEnabled}
              onToggleDropHazard={handleToggleDropMode}
              onNaturalLanguageOrder={handleNaturalLanguageOrder}
              onStructuredOrder={handleStructuredOrder}
              onQuickHazard={handleQuickHazard}
              onWeatherPreset={handleWeatherPreset}
              onLocateIndianTown={handleLocateIndianTown}
            />
          </div>

          <div className="min-w-0 space-y-7 lg:col-span-4">
            <Panel label="Swarm Key Performance Indicators" plate="02" title="Counters" meta={`${snapshot.vehicles.length} units`}>
              <div className="grid grid-cols-2 gap-px bg-ink">
                <Counter label="Active missions" value={metrics.activeOrders} sub={`Avg ETA ${metrics.avgEtaMinutes} min`} pad={2} />
                <Counter label="Deliveries done" value={metrics.deliveredOrders} sub="Orders closed" pad={2} tone="green" />
                <Counter label="Units delivered" value={metrics.totalUnitsDelivered} sub="Supply units" pad={3} />
                <Counter label="Auto reroutes" value={metrics.autonomousReroutes} sub="Hazard avoidance" pad={2} />
                <Counter label="Active hazards" value={metrics.activeHazards} sub={`Flood risk ${weather.floodRiskIndex}%`} pad={2} tone={metrics.activeHazards ? 'hazard' : undefined} />
                <Counter
                  label="Swarm efficiency"
                  value={metrics.swarmEfficiencyScore}
                  suffix="/100"
                  sub={`Fleet active ${metrics.fleetUtilizationPct}%`}
                  bar={metrics.swarmEfficiencyScore}
                />
              </div>
            </Panel>
            <AgentFeed messages={snapshot.messages} />
          </div>
        </div>

        <InventoryFleetDrawer orders={snapshot.orders} depots={snapshot.depots} vehicles={snapshot.vehicles} />
      </main>

      <footer className="on-dark bg-ink text-panel">
        <div aria-hidden="true" className="hazard-tape h-2 [--tape-size:7px]" />
        <div className="mx-auto flex max-w-[1680px] flex-wrap justify-between gap-2 px-4 py-3 font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] lg:px-6">
          <span>AEGIS Swarm · autonomous emergency logistics</span>
          <span className="text-panel/70">
            {weather.source === 'google-weather-live'
              ? 'Weather · Google Weather API live'
              : weather.source === 'open-meteo-live'
                ? 'Weather · Live 24h forecast'
                : 'Weather · simulation override'}
          </span>
        </div>
      </footer>
    </div>
  );
}

/* ====================================================================== */

function BrandMark() {
  return (
    <svg viewBox="0 0 44 44" aria-hidden="true" className="size-11 shrink-0">
      <rect x="1" y="1" width="42" height="42" className="fill-yellow" />
      <path d="M22 8 37 34H7Z" className="fill-none stroke-ink" strokeWidth={3.4} strokeLinejoin="miter" />
      <path d="M13 34 22 18 31 34" className="fill-ink" />
      <rect x="20" y="25" width="4" height="9" className="fill-yellow" />
    </svg>
  );
}

function DeckSlot({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span aria-hidden="true" className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-2">
        {label}
      </span>
      {children}
    </div>
  );
}

function Readout({ label, value, unit, className }: { label: string; value: string; unit: string; className?: string }) {
  return (
    <div className={cx('flex flex-col justify-center border-r-[1.5px] border-ink px-3 py-1.5 last:border-r-0', className)}>
      <Label>{label}</Label>
      <span className="text-[22px] font-black leading-none tnum">
        {value}
        <span className="ml-0.5 text-[12px] font-bold">{unit}</span>
      </span>
    </div>
  );
}

/** Decorative rotary selector that turns to the active speed detent. */
function SpeedKnob({ speed }: { speed: number }) {
  const deg = speed >= 4 ? 60 : speed >= 2 ? 0 : -60;
  const knob = useSpringAttr<SVGGElement>(deg, (d) => `rotate(${d.toFixed(2)} 20 20)`, { stiffness: 260, damping: 16 });
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" className="mb-0.5 size-10">
      {[-60, 0, 60].map((d) => (
        <line key={d} x1="20" y1="2" x2="20" y2="5" transform={`rotate(${d} 20 20)`} className="stroke-ink" strokeWidth={2} />
      ))}
      <circle cx="20" cy="21.5" r="13" className="fill-ink" />
      <g ref={knob}>
        <circle cx="20" cy="20" r="13" className="fill-panel stroke-ink" strokeWidth={2} />
        {Array.from({ length: 16 }, (_, i) => (
          <line key={i} x1="20" y1="8" x2="20" y2="10" transform={`rotate(${i * 22.5} 20 20)`} className="stroke-ink/30" strokeWidth={1} />
        ))}
        <rect x="18.5" y="8.5" width="3" height="8" className="fill-ink" />
      </g>
    </svg>
  );
}

function LiveLamp({ connected, tick }: { connected: boolean; tick: number }) {
  const reduce = useReducedMotion();
  return (
    <div className="flex items-center gap-2.5 border-[1.5px] border-panel/30 px-2.5 py-1.5">
      <span aria-hidden="true" className="relative grid size-3 place-items-center">
        {connected && !reduce && (
          <m.span className="absolute inset-0 bg-green" animate={{ scale: [1, 2.4], opacity: [0.7, 0] }} transition={{ duration: 1.2, repeat: Infinity, ease: 'easeOut' }} />
        )}
        <span className={cx('relative size-3 border border-ink', connected ? 'bg-green shadow-[0_0_8px_var(--color-green)]' : 'anim-blink bg-red')} />
      </span>
      <span className="font-mono text-[12px] font-bold uppercase tracking-[0.06em] tnum">{connected ? `LIVE · T${tick}` : 'RECONNECTING'}</span>
    </div>
  );
}

function Counter({
  label,
  value,
  sub,
  pad,
  suffix,
  tone,
  bar,
}: {
  label: string;
  value: number;
  sub: string;
  pad?: number;
  suffix?: string;
  tone?: 'green' | 'hazard';
  bar?: number;
}) {
  return (
    <div className="relative flex min-h-[118px] flex-col overflow-hidden bg-panel px-3.5 pb-3 pt-2.5">
      {tone === 'hazard' && <div aria-hidden="true" className="hazard-tape is-live absolute inset-x-0 top-0 h-1.5 [--tape-size:5px]" />}
      {/* Yellow flash whenever the reading changes */}
      <m.span
        key={value}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-yellow"
        initial={{ opacity: 0.55 }}
        animate={{ opacity: 0 }}
        transition={{ duration: 0.9, ease: 'easeOut' }}
      />
      <span className="relative font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-2">{label}</span>
      <span className={cx('relative mt-1.5 flex items-baseline gap-1 text-[42px] leading-none font-black tracking-[-0.03em]', tone === 'green' ? 'text-green' : 'text-ink')}>
        <RollingDigits value={value} pad={pad} />
        {suffix && <span className="font-mono text-[13px] font-bold tracking-normal text-ink-2">{suffix}</span>}
      </span>
      <div className="relative mt-auto space-y-1.5 pt-2">
        {bar !== undefined && <Bar pct={bar} tone="blue" />}
        <p className="font-mono text-[10.5px] font-semibold text-ink-2 tnum">{sub}</p>
      </div>
    </div>
  );
}

/** Thermal-printer ticket that feeds down out of the slot under the signage band. */
function Ticket({ text, error }: { text: string; error: boolean }) {
  const stamp = new Date().toLocaleTimeString('en-GB', { hour12: false });
  return (
    <m.div
      initial={{ y: '-105%' }}
      animate={{ y: 0 }}
      exit={{ y: '-105%', transition: { duration: 0.25, ease: 'easeIn' } }}
      transition={{ type: 'spring', stiffness: 260, damping: 26 }}
      className={cx('perforated border-x-[1.5px] border-ink pb-4 pt-2.5', error ? 'bg-red text-panel' : 'bg-panel text-ink')}
    >
      <div className={cx('flex items-center justify-between border-b border-dashed px-3 pb-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.08em]', error ? 'border-panel/50' : 'border-ink/40')}>
        <span>{error ? '■ Fault' : '■ Acknowledged'}</span>
        <span className="tnum">{stamp}</span>
      </div>
      <p className="px-3 pt-2 text-[13.5px] leading-snug font-bold">{error ? `Error: ${text}` : text}</p>
    </m.div>
  );
}

/** Briefing text arrives line by line, like a teleprinter feeding paper. */
function Teleprint({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="bg-panel bg-[repeating-linear-gradient(to_bottom,transparent_0_27px,var(--color-rule)_27px_28px)] px-5 py-4">
      <pre className="max-w-[96ch] whitespace-pre-wrap font-mono text-[13px] leading-[28px] text-ink">
        {lines.map((line, i) => (
          <m.span
            key={i}
            className="block min-h-[28px]"
            initial={{ opacity: 0, clipPath: 'inset(0 100% 0 0)' }}
            animate={{ opacity: 1, clipPath: 'inset(0 0% 0 0)' }}
            transition={{ duration: 0.45, delay: Math.min(i, 18) * 0.07, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {line || ' '}
          </m.span>
        ))}
      </pre>
    </div>
  );
}

function BootScreen({ connected }: { connected: boolean }) {
  return (
    <div role="status" className="flex min-h-screen flex-col items-center justify-center gap-5 bg-ink text-panel">
      <BrandMark />
      <SplitFlap text="AEGIS SWARM" length={11} cellClassName="h-12 w-8 font-mono text-[26px] font-bold" />
      <p className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-yellow">
        {connected ? 'Initializing AEGIS Multi-Agent Swarm' : 'Connecting to AEGIS command server'}
        <span className="anim-blink ml-1" aria-hidden="true">
          ▮
        </span>
      </p>
      <div aria-hidden="true" className="hazard-tape is-live h-2 w-48 [--tape-size:6px]" />
    </div>
  );
}
