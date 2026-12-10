import type { MapNode, RoadEdge, SupplierDepot, Vehicle } from '../types.js';

/** Lat/lng extent of the All-India theater, used to project cities onto the swarm grid. */
export const INDIA_BOUNDS = {
  minLat: 7.5,
  maxLat: 35.5,
  minLng: 68.0,
  maxLng: 96.0,
} as const;

/** Lat/lng extent of the Bengaluru metro theater. */
export const BENGALURU_BOUNDS = {
  minLat: 12.82,
  maxLat: 13.13,
  minLng: 77.45,
  maxLng: 77.78,
} as const;

function projectIndia(lat: number, lng: number): { x: number; y: number } {
  const x = Math.round(((lng - INDIA_BOUNDS.minLng) / (INDIA_BOUNDS.maxLng - INDIA_BOUNDS.minLng)) * 900 + 50);
  const y = Math.round(((INDIA_BOUNDS.maxLat - lat) / (INDIA_BOUNDS.maxLat - INDIA_BOUNDS.minLat)) * 560 + 40);
  return { x, y };
}

/** All-India theater: 16 cities projected onto the swarm grid. */
export function createIndiaNodes(): MapNode[] {
  const cities: Array<Omit<MapNode, 'x' | 'y'>> = [
    { id: 'srinagar', name: 'Srinagar Rescue Post', type: 'shelter', lat: 34.0837, lng: 74.7973, zone: 'North', populationAffected: 1120 },
    { id: 'delhi', name: 'Delhi NCR NDRF Depot', type: 'depot', lat: 28.6139, lng: 77.209, zone: 'North' },
    { id: 'jaipur', name: 'Jaipur Logistics Hub', type: 'hub', lat: 26.9124, lng: 75.7873, zone: 'North-West' },
    { id: 'lucknow', name: 'Lucknow Trauma Ctr', type: 'hospital', lat: 26.8467, lng: 80.9462, zone: 'North', populationAffected: 1640 },
    { id: 'patna', name: 'Patna Flood Relief Camp', type: 'shelter', lat: 25.5941, lng: 85.1376, zone: 'East', populationAffected: 3450 },
    { id: 'guwahati', name: 'Guwahati Assam Flood Camp', type: 'shelter', lat: 26.1445, lng: 91.7362, zone: 'North-East', populationAffected: 2890 },
    { id: 'ahmedabad', name: 'Ahmedabad Supply Depot', type: 'depot', lat: 23.0225, lng: 72.5714, zone: 'West' },
    { id: 'nagpur', name: 'Nagpur Central Air Hub', type: 'depot', lat: 21.1458, lng: 79.0882, zone: 'Central' },
    { id: 'kolkata', name: 'Kolkata Eastern Depot', type: 'depot', lat: 22.5726, lng: 88.3639, zone: 'East' },
    { id: 'bhubaneswar', name: 'Bhubaneswar Cyclone Camp', type: 'shelter', lat: 20.2961, lng: 85.8245, zone: 'East', populationAffected: 3120 },
    { id: 'mumbai', name: 'Mumbai Coastal Shelter', type: 'shelter', lat: 19.076, lng: 72.8777, zone: 'West', populationAffected: 4200 },
    { id: 'pune', name: 'Pune Rapid Hub', type: 'hub', lat: 18.5204, lng: 73.8567, zone: 'West' },
    { id: 'hyderabad', name: 'Hyderabad Med Trauma Ctr', type: 'hospital', lat: 17.385, lng: 78.4867, zone: 'South', populationAffected: 1780 },
    { id: 'bengaluru', name: 'Bengaluru / NIAT-SVYASA Hub', type: 'depot', lat: 12.9716, lng: 77.5946, zone: 'South' },
    { id: 'chennai', name: 'Chennai Cyclone Relief', type: 'shelter', lat: 13.0827, lng: 80.2707, zone: 'South', populationAffected: 2760 },
    { id: 'kochi', name: 'Kochi Kerala Flood Camp', type: 'shelter', lat: 9.9312, lng: 76.2673, zone: 'South', populationAffected: 2310 },
  ];

  return cities.map((c) => ({ ...c, ...projectIndia(c.lat, c.lng) }));
}

/** National highway corridors between the All-India cities. */
export function createIndiaEdges(): RoadEdge[] {
  const raw: Array<[string, string, number, number]> = [
    ['srinagar', 'delhi', 810, 62],
    ['delhi', 'jaipur', 280, 75],
    ['delhi', 'lucknow', 550, 78],
    ['delhi', 'nagpur', 1050, 74],
    ['jaipur', 'ahmedabad', 660, 74],
    ['jaipur', 'nagpur', 920, 70],
    ['lucknow', 'patna', 530, 68],
    ['lucknow', 'nagpur', 780, 70],
    ['patna', 'guwahati', 880, 62],
    ['patna', 'kolkata', 580, 70],
    ['guwahati', 'kolkata', 980, 60],
    ['ahmedabad', 'mumbai', 525, 78],
    ['ahmedabad', 'pune', 660, 72],
    ['ahmedabad', 'nagpur', 860, 72],
    ['mumbai', 'pune', 150, 75],
    ['pune', 'nagpur', 710, 72],
    ['pune', 'hyderabad', 560, 74],
    ['pune', 'bengaluru', 840, 78],
    ['nagpur', 'hyderabad', 500, 78],
    ['nagpur', 'bhubaneswar', 830, 68],
    ['nagpur', 'kolkata', 1120, 70],
    ['kolkata', 'bhubaneswar', 440, 74],
    ['bhubaneswar', 'hyderabad', 1040, 72],
    ['bhubaneswar', 'chennai', 1220, 74],
    ['hyderabad', 'bengaluru', 570, 82],
    ['hyderabad', 'chennai', 630, 76],
    ['bengaluru', 'chennai', 350, 80],
    ['bengaluru', 'kochi', 540, 68],
    ['chennai', 'kochi', 690, 70],
  ];

  return raw.map(([from, to, distanceKm, baseSpeedKmh]) => ({
    id: `${from}__${to}`,
    from,
    to,
    distanceKm,
    baseSpeedKmh,
    status: 'clear',
    hazardSeverity: 0,
  }));
}

/** All-India regional supplier depots. */
export function createIndiaDepots(): SupplierDepot[] {
  return [
    {
      id: 'depot-delhi',
      nodeId: 'delhi',
      name: 'Delhi NCR NDRF National Depot',
      supplies: { medical: 520, water: 640, food: 600, rescue: 320, power: 260 },
      reserved: { medical: 0, water: 0, food: 0, rescue: 0, power: 0 },
      reliabilityScore: 98,
    },
    {
      id: 'depot-ahmedabad',
      nodeId: 'ahmedabad',
      name: 'Ahmedabad Western Logistics',
      supplies: { medical: 340, water: 580, food: 540, rescue: 240, power: 220 },
      reserved: { medical: 0, water: 0, food: 0, rescue: 0, power: 0 },
      reliabilityScore: 95,
    },
    {
      id: 'depot-nagpur',
      nodeId: 'nagpur',
      name: 'Nagpur Zero-Mile Air Reserve',
      supplies: { medical: 480, water: 520, food: 480, rescue: 290, power: 240 },
      reserved: { medical: 0, water: 0, food: 0, rescue: 0, power: 0 },
      reliabilityScore: 97,
    },
    {
      id: 'depot-kolkata',
      nodeId: 'kolkata',
      name: 'Kolkata Eastern Relief Hub',
      supplies: { medical: 380, water: 620, food: 580, rescue: 300, power: 190 },
      reserved: { medical: 0, water: 0, food: 0, rescue: 0, power: 0 },
      reliabilityScore: 94,
    },
    {
      id: 'depot-bengaluru',
      nodeId: 'bengaluru',
      name: 'Bengaluru / NIAT-SVYASA Depot',
      supplies: { medical: 540, water: 650, food: 590, rescue: 280, power: 310 },
      reserved: { medical: 0, water: 0, food: 0, rescue: 0, power: 0 },
      reliabilityScore: 99,
    },
  ];
}

/** All-India seed fleet, parked at their home depots. */
export function createIndiaVehicles(nodes: MapNode[]): Vehicle[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const pos = (nodeId: string) => {
    const n = byId.get(nodeId)!;
    return { x: n.x, y: n.y };
  };

  return [
    {
      id: 'veh-trk-01',
      callsign: 'IND-TRK-01',
      type: 'truck',
      status: 'idle',
      homeNodeId: 'delhi',
      currentNodeId: 'delhi',
      position: pos('delhi'),
      batteryOrFuelPct: 96,
      capacityUnits: 340,
      speedMultiplier: 1.0,
      canTraverseFlood: false,
      canBypassRoadblock: false,
      activeMissionId: null,
      route: [],
      routeSegmentIndex: 0,
      segmentProgress: 0,
    },
    {
      id: 'veh-trk-02',
      callsign: 'IND-TRK-02',
      type: 'truck',
      status: 'idle',
      homeNodeId: 'bengaluru',
      currentNodeId: 'bengaluru',
      position: pos('bengaluru'),
      batteryOrFuelPct: 95,
      capacityUnits: 350,
      speedMultiplier: 1.0,
      canTraverseFlood: false,
      canBypassRoadblock: false,
      activeMissionId: null,
      route: [],
      routeSegmentIndex: 0,
      segmentProgress: 0,
    },
    {
      id: 'veh-trk-03',
      callsign: 'IND-TRK-03',
      type: 'truck',
      status: 'idle',
      homeNodeId: 'kolkata',
      currentNodeId: 'kolkata',
      position: pos('kolkata'),
      batteryOrFuelPct: 91,
      capacityUnits: 320,
      speedMultiplier: 1.0,
      canTraverseFlood: false,
      canBypassRoadblock: false,
      activeMissionId: null,
      route: [],
      routeSegmentIndex: 0,
      segmentProgress: 0,
    },
    {
      id: 'veh-trk-04',
      callsign: 'IND-TRK-04',
      type: 'truck',
      status: 'idle',
      homeNodeId: 'ahmedabad',
      currentNodeId: 'ahmedabad',
      position: pos('ahmedabad'),
      batteryOrFuelPct: 95,
      capacityUnits: 340,
      speedMultiplier: 1.0,
      canTraverseFlood: false,
      canBypassRoadblock: false,
      activeMissionId: null,
      route: [],
      routeSegmentIndex: 0,
      segmentProgress: 0,
    },
    {
      id: 'veh-amp-01',
      callsign: 'NDRF-AMP-01',
      type: 'amphibious',
      status: 'idle',
      homeNodeId: 'kolkata',
      currentNodeId: 'kolkata',
      position: pos('kolkata'),
      batteryOrFuelPct: 96,
      capacityUnits: 240,
      speedMultiplier: 0.95,
      canTraverseFlood: true,
      canBypassRoadblock: false,
      activeMissionId: null,
      route: [],
      routeSegmentIndex: 0,
      segmentProgress: 0,
    },
    {
      id: 'veh-amp-02',
      callsign: 'NDRF-AMP-02',
      type: 'amphibious',
      status: 'idle',
      homeNodeId: 'ahmedabad',
      currentNodeId: 'ahmedabad',
      position: pos('ahmedabad'),
      batteryOrFuelPct: 94,
      capacityUnits: 240,
      speedMultiplier: 0.95,
      canTraverseFlood: true,
      canBypassRoadblock: false,
      activeMissionId: null,
      route: [],
      routeSegmentIndex: 0,
      segmentProgress: 0,
    },
    {
      id: 'veh-drn-01',
      callsign: 'GARUDA-DRN-01',
      type: 'drone',
      status: 'idle',
      homeNodeId: 'nagpur',
      currentNodeId: 'nagpur',
      position: pos('nagpur'),
      batteryOrFuelPct: 98,
      capacityUnits: 100,
      speedMultiplier: 1.85,
      canTraverseFlood: true,
      canBypassRoadblock: true,
      activeMissionId: null,
      route: [],
      routeSegmentIndex: 0,
      segmentProgress: 0,
    },
    {
      id: 'veh-drn-02',
      callsign: 'GARUDA-DRN-02',
      type: 'drone',
      status: 'idle',
      homeNodeId: 'bengaluru',
      currentNodeId: 'bengaluru',
      position: pos('bengaluru'),
      batteryOrFuelPct: 97,
      capacityUnits: 100,
      speedMultiplier: 1.85,
      canTraverseFlood: true,
      canBypassRoadblock: true,
      activeMissionId: null,
      route: [],
      routeSegmentIndex: 0,
      segmentProgress: 0,
    },
  ];
}
