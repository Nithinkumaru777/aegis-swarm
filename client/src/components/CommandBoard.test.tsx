// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LazyMotion, domAnimation } from 'framer-motion';
import { AgentFeed } from './AgentFeed';
import { InventoryFleetDrawer } from './InventoryFleetDrawer';
import { DispatchPanel } from './DispatchPanel';
import { AlertBanners } from './AlertBanners';
import type { AgentMessage, MapNode, ReliefOrder, SupplierDepot, Vehicle } from '../types';

afterEach(cleanup);

const wrap = (ui: React.ReactNode) => render(<LazyMotion features={domAnimation}>{ui}</LazyMotion>);

const SAMPLE_NODES: MapNode[] = [
  { id: 'delhi', name: 'Delhi NCR NDRF Depot', type: 'depot', x: 350, y: 150, lat: 28.61, lng: 77.21, zone: 'North' },
  { id: 'guwahati', name: 'Guwahati Assam Flood Camp', type: 'shelter', x: 800, y: 200, lat: 26.14, lng: 91.73, zone: 'North-East' },
  { id: 'mumbai', name: 'Mumbai Coastal Shelter', type: 'shelter', x: 200, y: 370, lat: 19.07, lng: 72.87, zone: 'West' },
];

const SAMPLE_MESSAGES: AgentMessage[] = [
  {
    id: 'msg-1',
    timestamp: new Date().toISOString(),
    from: 'WeatherSentinel',
    to: 'SwarmOrchestrator',
    eventType: 'HAZARD_DETECTED',
    severity: 'critical',
    summary: 'Bay of Bengal Cyclone Surge detected.',
    confidence: 96,
  },
  {
    id: 'msg-2',
    timestamp: new Date().toISOString(),
    from: 'FleetDispatcher',
    to: 'SwarmOrchestrator',
    eventType: 'VEHICLE_DISPATCHED',
    severity: 'success',
    summary: 'Dispatched NDRF-AMP-01 from Kolkata.',
    confidence: 98,
  },
];

const SAMPLE_ORDERS: ReliefOrder[] = [
  {
    id: 'ord-1',
    title: 'Mumbai Coastal Shelter — Food & Water',
    targetNodeId: 'mumbai',
    targetName: 'Mumbai Coastal Shelter',
    priority: 'critical',
    requestedSupplies: { medical: 40, water: 80 },
    allocatedSupplies: { medical: 40, water: 80 },
    totalUnits: 120,
    status: 'in_transit',
    assignedDepotId: 'depot-ahmedabad',
    assignedDepotName: 'Ahmedabad Western Logistics',
    assignedVehicleId: 'veh-trk-04',
    assignedVehicleCallsign: 'IND-TRK-04',
    routeNodeIds: ['ahmedabad', 'mumbai'],
    routeDistanceKm: 525,
    etaMinutes: 400,
    riskScore: 10,
    rerouteCount: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    reasoning: 'Selected nearest regional depot.',
  },
];

const SAMPLE_DEPOTS: SupplierDepot[] = [
  {
    id: 'depot-delhi',
    nodeId: 'delhi',
    name: 'Delhi NCR NDRF National Depot',
    supplies: { medical: 500, water: 600, food: 500, rescue: 300, power: 250 },
    reserved: { medical: 50, water: 0, food: 0, rescue: 0, power: 0 },
    reliabilityScore: 98,
  },
];

const SAMPLE_VEHICLES: Vehicle[] = [
  {
    id: 'veh-trk-04',
    callsign: 'IND-TRK-04',
    type: 'truck',
    status: 'en_route',
    homeNodeId: 'delhi',
    currentNodeId: 'delhi',
    position: { x: 350, y: 150 },
    batteryOrFuelPct: 95,
    capacityUnits: 340,
    speedMultiplier: 1,
    canTraverseFlood: false,
    canBypassRoadblock: false,
    activeMissionId: 'ord-1',
    route: ['delhi', 'mumbai'],
    routeSegmentIndex: 0,
    segmentProgress: 0.4,
  },
];

describe('Command Board UI Components (DOM & Accessibility)', () => {
  it('AgentFeed renders live ARIA log and filters transmissions by agent role', () => {
    wrap(<AgentFeed messages={SAMPLE_MESSAGES} />);
    expect(screen.getByRole('log')).toBeTruthy();
    expect(screen.getByText(/Bay of Bengal Cyclone Surge/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Fleet/i }));
    expect(screen.queryByText(/Bay of Bengal Cyclone Surge/)).toBeNull();
    expect(screen.getByText(/Dispatched NDRF-AMP-01/)).toBeTruthy();
  });

  it('InventoryFleetDrawer supports ArrowRight keyboard tabs and accessible Google Maps links', () => {
    wrap(<InventoryFleetDrawer orders={SAMPLE_ORDERS} depots={SAMPLE_DEPOTS} vehicles={SAMPLE_VEHICLES} />);

    const mapsLink = screen.getByRole('link', { name: /Google Maps Turn-by-Turn/i });
    expect(mapsLink.getAttribute('rel')).toContain('noopener');

    const ordersTab = screen.getByRole('tab', { name: /Relief Orders/i });
    fireEvent.keyDown(ordersTab, { key: 'ArrowRight' });
    const depotsTab = screen.getByRole('tab', { name: /Regional Depots/i });
    expect(depotsTab.getAttribute('aria-selected')).toBe('true');
    expect(depotsTab.getAttribute('tabindex')).toBe('0');

    fireEvent.keyDown(depotsTab, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: /Autonomous Fleet/i }).getAttribute('aria-selected')).toBe('true');
  });

  it('DispatchPanel exposes explicit labels, Escape keyshortcut hint, and India SOS presets', () => {
    const onStructured = vi.fn().mockResolvedValue(true);
    wrap(
      <DispatchPanel
        theater="india"
        nodes={SAMPLE_NODES}
        selectedNodeId="mumbai"
        dropHazardMode="flood"
        geminiEnabled={false}
        onToggleDropHazard={vi.fn()}
        onNaturalLanguageOrder={vi.fn().mockResolvedValue(true)}
        onStructuredOrder={onStructured}
        onQuickHazard={vi.fn().mockResolvedValue(true)}
        onWeatherPreset={vi.fn().mockResolvedValue(true)}
        onLocateIndianTown={vi.fn().mockResolvedValue(true)}
      />
    );

    expect(screen.getByLabelText(/Enter emergency supply command/i)).toBeTruthy();
    expect(screen.getByLabelText(/Locate any Indian city/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Drop Flood/i }).getAttribute('aria-keyshortcuts')).toBe('Escape');

    fireEvent.click(screen.getByRole('button', { name: /SOS: Guwahati Flood/i }));
    expect(onStructured).toHaveBeenCalledWith(expect.objectContaining({ targetNodeId: 'guwahati', priority: 'critical' }));
  });

  it('AlertBanners renders and dismisses both AI Flood Forecast Alert and Executive Briefing', () => {
    const dismissFlood = vi.fn();
    const dismissBriefing = vi.fn();
    wrap(
      <AlertBanners
        floodAlert={{
          alertMessage: 'FLOOD ALERT — Guwahati',
          targetName: 'Guwahati Assam Flood Camp',
          nearestDepotName: 'Kolkata Eastern Relief Hub',
          floodRiskIndex: 88,
          analysisSource: 'gemini-ai',
          weatherProvider: 'google-weather',
          topRiskCities: [{ nodeId: 'guwahati', cityName: 'Guwahati', floodRiskIndex: 88, precipitationMm: 45, forecast24hMm: 110 }],
        }}
        briefing={{ text: '• Briefing bullet 1', source: 'gemini-ai' }}
        onDismissFloodAlert={dismissFlood}
        onDismissBriefing={dismissBriefing}
      />
    );

    expect(screen.getByText('FLOOD ALERT — Guwahati')).toBeTruthy();
    expect(screen.getByText('• Briefing bullet 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Dismiss flood alert/i }));
    fireEvent.click(screen.getByRole('button', { name: /Dismiss situation briefing/i }));
    expect(dismissFlood).toHaveBeenCalledTimes(1);
    expect(dismissBriefing).toHaveBeenCalledTimes(1);
  });
});
