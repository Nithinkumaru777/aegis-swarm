import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { SwarmEngine } from '../src/agents/orchestratorAgent.js';
import { createApp } from '../src/app.js';
import { decodeGooglePolyline } from '../src/services/googleRoutesService.js';

describe('Advanced Multi-Agent Swarm Features', () => {
  it('autonomously splits oversized relief manifests (>350u) into 2 coordinated convoy legs', () => {
    const engine = new SwarmEngine(false);
    const beforeOrders = engine.getSnapshot().orders.length;

    const primary = engine.createReliefOrder({
      title: 'Bellandur Mega Relief',
      targetNodeId: 'bellandur',
      priority: 'critical',
      requestedSupplies: { medical: 80, water: 160, food: 120, power: 60 }, // 420 units > 350u max single vehicle
    });

    const snap = engine.getSnapshot();
    expect(primary.title).toContain('[Convoy 1/2]');
    expect(snap.orders.length).toBe(beforeOrders + 2);
    expect(snap.orders.some((o) => o.title.includes('[Convoy 2/2]'))).toBe(true);
    expect(snap.messages.some((m) => m.eventType === 'CONVOY_SPLIT_DISPATCH')).toBe(true);
  });

  it('autonomously hands off a cut-off ground truck mission to an idle aerial drone', () => {
    const engine = new SwarmEngine(false);
    const snap = engine.getSnapshot();

    // Create a small 40u mission assigned to a truck, then block all corridors to Whitefield
    for (const v of snap.vehicles) {
      if (v.type === 'drone' || v.type === 'amphibious') {
        v.status = 'returning'; // temporarily occupy so truck takes initial order
      }
    }
    const order = engine.createReliefOrder({
      title: 'Whitefield Cut-Off Test',
      targetNodeId: 'whitefield',
      priority: 'critical',
      requestedSupplies: { medical: 40 },
    });
    expect(order.assignedVehicleCallsign).toMatch(/TRK/);

    // Make SKY-DRN-01 idle and ready for handoff
    const drone = snap.vehicles.find((v) => v.callsign === 'SKY-DRN-01')!;
    drone.status = 'idle';
    drone.activeMissionId = null;

    // Surround Whitefield with a critical roadblock so no ground truck can reach it
    const wf = snap.nodes.find((n) => n.id === 'whitefield')!;
    engine.injectHazard({
      name: 'Whitefield Total Blockade',
      type: 'roadblock',
      severity: 'critical',
      x: wf.x,
      y: wf.y,
      radius: 120,
    });

    const after = engine.getSnapshot();
    const updatedOrder = after.orders.find((o) => o.id === order.id)!;
    expect(updatedOrder.assignedVehicleCallsign).toBe('SKY-DRN-01');
    expect(updatedOrder.status).toBe('rerouted');
    expect(after.messages.some((m) => m.eventType === 'SWARM_HANDOFF')).toBe(true);
  });

  it('triggers predictive depot pre-staging when severe cyclone weather is detected', async () => {
    const engine = new SwarmEngine(false);
    const snap = await engine.setWeatherMode('cyclone');

    expect(snap.weather.floodRiskIndex).toBeGreaterThanOrEqual(85);
    expect(snap.messages.some((m) => m.eventType === 'PREDICTIVE_RESTAGE')).toBe(true);
  });

  it('GET /api/report serves downloadable Markdown and JSON After-Action Incident Reports', async () => {
    const { app } = createApp(new SwarmEngine(false));

    const mdRes = await request(app).get('/api/report');
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers['content-type']).toContain('text/markdown');
    expect(mdRes.text).toContain('# AEGIS Swarm — After-Action Emergency Logistics Report');
    expect(mdRes.text).toContain('## Operational KPIs');

    const jsonRes = await request(app).get('/api/report?format=json');
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.body.metrics.swarmEfficiencyScore).toBeGreaterThan(0);
    expect(typeof jsonRes.body.markdown).toBe('string');
  });

  it('POST /api/theater switches cleanly between Pan-India National Grid and Bengaluru Metro Grid', async () => {
    const { app } = createApp(new SwarmEngine(false));

    const india = await request(app).post('/api/theater').send({ theater: 'india' });
    expect(india.status).toBe(200);
    expect(india.body.state.theater).toBe('india');
    expect(india.body.state.nodes.some((n: { id: string }) => n.id === 'delhi')).toBe(true);
    expect(india.body.state.nodes.some((n: { id: string }) => n.id === 'mumbai')).toBe(true);
    expect(india.body.state.nodes.some((n: { id: string }) => n.id === 'bengaluru')).toBe(true);

    const blr = await request(app).post('/api/theater').send({ theater: 'bengaluru' });
    expect(blr.status).toBe(200);
    expect(blr.body.state.theater).toBe('bengaluru');
    expect(blr.body.state.nodes.some((n: { id: string }) => n.id === 'bellandur')).toBe(true);
  });

  it('POST /api/ai/scan-floods scans regional weather, alerts highest-risk area, and auto-deploys relief', async () => {
    const engine = new SwarmEngine(false, 'india');
    const { app } = createApp(engine);

    const res = await request(app).post('/api/ai/scan-floods');
    expect(res.status).toBe(201);
    expect(res.body.decision.targetNodeId).toBeTruthy();
    expect(res.body.decision.nearestDepotName).toBeTruthy();
    expect(res.body.decision.alertMessage).toContain('FLOOD ALERT');
    expect(res.body.order.title).toContain('AI Flood Auto-Deploy');
    expect(res.body.state.messages.some((m: { eventType: string }) => m.eventType === 'AI_AREA_ALERT')).toBe(true);
  });

  it('decodes Google Routes v2 encoded polylines and serves real highway geometry via GET /api/routes/geometry', async () => {
    const decoded = decodeGooglePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(decoded.length).toBe(3);
    expect(decoded[0][0]).toBeCloseTo(38.5, 1);
    expect(decoded[0][1]).toBeCloseTo(-120.2, 1);

    const { app } = createApp(new SwarmEngine(false, 'india'));
    const bad = await request(app).get('/api/routes/geometry');
    expect(bad.status).toBe(400);

    const outOfRange = await request(app).get('/api/routes/geometry?fromLat=999&fromLng=77&toLat=13&toLng=80');
    expect(outOfRange.status).toBe(400);

    const badLocate = await request(app).post('/api/google/locate').send({ query: 'x' });
    expect(badLocate.status).toBe(400);

    const res = await request(app).get('/api/routes/geometry?fromLat=12.9716&fromLng=77.5946&toLat=13.0827&toLng=80.2707');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('max-age=3600');
    expect(Array.isArray(res.body.waypoints)).toBe(true);
    expect(res.body.waypoints.length).toBeGreaterThanOrEqual(2);
    expect(res.body.distanceKm).toBeGreaterThan(200);
  });
});
