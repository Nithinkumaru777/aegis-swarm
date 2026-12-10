import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { SwarmEngine } from '../src/agents/orchestratorAgent.js';

describe('AEGIS Swarm REST API & Security Hardening', () => {
  it('GET /api/health returns 200 OK with Helmet security headers', async () => {
    const { app } = createApp(new SwarmEngine(false));
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('aegis-swarm');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('GET /api/state returns complete multi-agent snapshot', async () => {
    const { app } = createApp(new SwarmEngine(false));
    const res = await request(app).get('/api/state');

    expect(res.status).toBe(200);
    expect(res.body.nodes.length).toBe(16);
    expect(res.body.depots.length).toBe(5);
    expect(res.body.vehicles.length).toBe(6);
  });

  it('POST /api/orders rejects invalid payloads with 400 and dispatches valid orders with 201', async () => {
    const { app } = createApp(new SwarmEngine(false));

    const bad = await request(app).post('/api/orders').send({
      title: 'x',
      targetNodeId: 'bellandur',
      priority: 'critical',
      requestedSupplies: {},
    });
    expect(bad.status).toBe(400);

    const good = await request(app).post('/api/orders').send({
      title: 'Indiranagar Trauma Medical Drop',
      targetNodeId: 'indiranagar',
      priority: 'critical',
      requestedSupplies: { medical: 30, water: 40 },
    });
    expect(good.status).toBe(201);
    expect(good.body.order.targetNodeId).toBe('indiranagar');
  });

  it('POST /api/hazards and DELETE /api/hazards/:id manage live hazard zones', async () => {
    const { app } = createApp(new SwarmEngine(false));

    const created = await request(app).post('/api/hazards').send({
      name: 'Hebbal Flyover Flood',
      type: 'flood',
      severity: 'high',
      x: 485,
      y: 165,
      radius: 60,
    });
    expect(created.status).toBe(201);
    const hazardId = created.body.hazard.id;

    const removed = await request(app).delete(`/api/hazards/${hazardId}`);
    expect(removed.status).toBe(200);
    expect(removed.body.cleared).toBe(true);
  });

  it('GET /api/briefing returns structured executive briefing', async () => {
    const { app } = createApp(new SwarmEngine(false));
    const res = await request(app).get('/api/briefing');

    expect(res.status).toBe(200);
    expect(typeof res.body.briefing).toBe('string');
    expect(res.body.briefing.length).toBeGreaterThan(40);
  });
});
