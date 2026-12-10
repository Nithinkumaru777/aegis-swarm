import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { SwarmEngine } from '../src/agents/orchestratorAgent.js';

const fresh = () => createApp(new SwarmEngine(false));

describe('API validation & error handling', () => {
  it('rejects unknown target nodes, malformed ids and unexpected fields with 400', async () => {
    const { app } = fresh();
    const base = { title: 'Valid title', priority: 'high', requestedSupplies: { water: 10 } };

    const unknown = await request(app).post('/api/orders').send({ ...base, targetNodeId: 'atlantis' });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error).toMatch(/Unknown target node/);

    const malformedId = await request(app).post('/api/orders').send({ ...base, targetNodeId: '../../etc' });
    expect(malformedId.status).toBe(400);

    const extraField = await request(app)
      .post('/api/orders')
      .send({ ...base, targetNodeId: 'kengeri', isAdmin: true });
    expect(extraField.status).toBe(400);

    const negative = await request(app)
      .post('/api/orders')
      .send({ ...base, targetNodeId: 'kengeri', requestedSupplies: { water: -5 } });
    expect(negative.status).toBe(400);
  });

  it('returns JSON (not HTML or a stack trace) for malformed and oversized bodies', async () => {
    const { app } = fresh();
    const malformed = await request(app).post('/api/orders').set('Content-Type', 'application/json').send('{"title":');
    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({ error: 'Malformed request' });

    const huge = await request(app)
      .post('/api/orders/nl')
      .send({ prompt: 'x'.repeat(20_000) });
    expect(huge.status).toBe(413);
    expect(huge.body).toEqual({ error: 'Payload too large' });
  });

  it('returns a JSON 404 for unknown API routes and unknown hazards', async () => {
    const { app } = fresh();
    const route = await request(app).get('/api/does-not-exist');
    expect(route.status).toBe(404);
    expect(route.headers['content-type']).toMatch(/json/);

    const hazard = await request(app).delete('/api/hazards/haz-nope');
    expect(hazard.status).toBe(404);
  });

  it('caps active hazards with 409 Conflict', async () => {
    const { app } = fresh();
    let last = 201;
    for (let i = 0; i < 15 && last === 201; i += 1) {
      last = (await request(app).post('/api/hazards').send({ name: `Storm ${i}`, type: 'storm', severity: 'low', x: 30, y: 30 }))
        .status;
    }
    expect(last).toBe(409);
  });

  it('switches weather presets and rejects unknown presets', async () => {
    const { app } = fresh();
    const cyclone = await request(app).post('/api/weather').send({ preset: 'cyclone' });
    expect(cyclone.status).toBe(200);
    expect(cyclone.body.state.weather.condition).toMatch(/Cyclonic/);

    const clear = await request(app).post('/api/weather').send({ preset: 'clear' });
    expect(clear.body.state.weather.floodRiskIndex).toBe(12);

    expect((await request(app).post('/api/weather').send({ preset: 'tsunami' })).status).toBe(400);
  });

  it('applies simulation controls and rejects out-of-range speeds', async () => {
    const { app } = fresh();
    const paused = await request(app).post('/api/simulation/control').send({ running: false, speedMultiplier: 2 });
    expect(paused.body.state.running).toBe(false);
    expect(paused.body.state.speedMultiplier).toBe(2);
    expect((await request(app).post('/api/simulation/control').send({ speedMultiplier: 50 })).status).toBe(400);

    const reset = await request(app).post('/api/simulation/reset');
    expect(reset.body.state.tick).toBe(0);
  });

  it('gates reset behind X-Admin-Token only when ADMIN_TOKEN is configured', async () => {
    const { app } = fresh();
    process.env.ADMIN_TOKEN = 'op-secret-123';
    try {
      expect((await request(app).post('/api/simulation/reset')).status).toBe(401);
      expect((await request(app).post('/api/simulation/reset').set('X-Admin-Token', 'wrong')).status).toBe(401);
      const ok = await request(app).post('/api/simulation/reset').set('X-Admin-Token', 'op-secret-123');
      expect(ok.status).toBe(200);
      expect(ok.body.state.tick).toBe(0);
    } finally {
      delete process.env.ADMIN_TOKEN;
    }
    expect((await request(app).post('/api/simulation/reset')).status).toBe(200);
  });

  it('dispatches natural-language commands end to end', async () => {
    const { app } = fresh();
    const res = await request(app)
      .post('/api/orders/nl')
      .send({ prompt: 'Urgent: 30 medical kits to Indiranagar Trauma Ctr' });
    expect(res.status).toBe(201);
    expect(res.body.parserSource).toBe('deterministic-nlp');
    expect(res.body.order.targetNodeId).toBe('indiranagar');
    expect(res.body.order.requestedSupplies).toEqual({ medical: 30 });

    expect((await request(app).post('/api/orders/nl').send({ prompt: 'hi' })).status).toBe(400);
  });
});

describe('Security headers & rate limiting', () => {
  it('sends a strict Content-Security-Policy and hardening headers', async () => {
    const { app } = fresh();
    const res = await request(app).get('/api/health');
    const csp = res.headers['content-security-policy'];
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['access-control-allow-origin']).toBeUndefined(); // CORS is opt-in
  });

  it('throttles mutation bursts with 429 while reads stay available', async () => {
    const { app } = fresh();
    let throttled = false;
    for (let i = 0; i < 70 && !throttled; i += 1) {
      throttled = (await request(app).post('/api/simulation/control').send({ running: true })).status === 429;
    }
    expect(throttled).toBe(true);
    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});

describe('Server-Sent Events stream', () => {
  it('streams snapshots with SSE headers, fans out ticks, and closes cleanly on shutdown', async () => {
    const engine = new SwarmEngine(false);
    const { app, closeStreams } = createApp(engine);
    const server = app.listen(0);
    const { port } = server.address() as AddressInfo;

    try {
      const { headers, frames, ended } = await new Promise<{
        headers: http.IncomingHttpHeaders;
        frames: string[];
        ended: Promise<void>;
      }>((resolve, reject) => {
        http
          .get({ port, path: '/api/stream' }, (res) => {
            const frames: string[] = [];
            const ended = new Promise<void>((done) => res.on('end', done));
            res.setEncoding('utf8');
            res.on('data', (chunk: string) => {
              frames.push(chunk);
              if (frames.length === 1) engine.stepTick(); // trigger one broadcast after the initial frame
              if (frames.length === 2) resolve({ headers: res.headers, frames, ended });
            });
          })
          .on('error', reject);
      });

      expect(headers['content-type']).toBe('text/event-stream');
      expect(headers['cache-control']).toContain('no-cache');
      expect(headers['x-accel-buffering']).toBe('no');
      expect(frames[0]).toContain('retry: 2000');
      const tick = JSON.parse(frames[1].replace(/^data: /, '')) as { tick: number };
      expect(tick.tick).toBe(1);

      closeStreams();
      await ended; // shutdown path ends open streams so server.close() can finish
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});

describe('Vercel serverless polling fallback (VERCEL=1)', () => {
  it('disables SSE with 501 and advances the clock via GET /api/state?advance=1, throttled to real time', async () => {
    process.env.VERCEL = '1';
    try {
      const { app } = fresh();
      const stream = await request(app).get('/api/stream');
      expect(stream.status).toBe(501);
      expect(stream.body.error).toMatch(/polling/);

      const before = (await request(app).get('/api/state')).body.tick;
      const advanced = await request(app).get('/api/state?advance=1');
      expect(advanced.status).toBe(200);
      expect(advanced.body.tick).toBe(before + 1);

      // A second tab polling immediately must not double-step the simulation.
      const again = await request(app).get('/api/state?advance=1');
      expect(again.body.tick).toBe(before + 1);

      // Plain reads never advance, and a paused simulation never advances.
      expect((await request(app).get('/api/state')).body.tick).toBe(before + 1);
      await request(app).post('/api/simulation/control').send({ running: false });
      expect((await request(app).get('/api/state?advance=1')).body.tick).toBe(before + 1);
    } finally {
      delete process.env.VERCEL;
    }
  });

  it('ignores ?advance=1 outside serverless, where the background loop owns the clock', async () => {
    const { app } = fresh();
    const before = (await request(app).get('/api/state')).body.tick;
    expect((await request(app).get('/api/state?advance=1')).body.tick).toBe(before);
  });
});

describe('XSS defence in depth', () => {
  it('refuses markup in hazard names, which are rendered inside Leaflet HTML tooltips', async () => {
    const { app } = fresh();
    const res = await request(app)
      .post('/api/hazards')
      .send({ name: '<img src=x onerror=alert(1)>', type: 'flood', severity: 'high', x: 500, y: 320 });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain('<img');
  });
});
