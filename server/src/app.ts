import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { SwarmEngine } from './agents/orchestratorAgent.js';
import { GoogleRoutesService } from './services/googleRoutesService.js';
import type { SwarmSnapshot } from './types.js';
import {
  CreateHazardSchema,
  CreateOrderSchema,
  HazardIdSchema,
  LocateSchema,
  NaturalLanguageCommandSchema,
  RouteGeometryQuerySchema,
  SimControlSchema,
  SwarmRequestError,
  TheaterSchema,
  WeatherModeSchema,
} from './schemas.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MAX_SSE_STREAMS = 200;
const SSE_HEARTBEAT_MS = 20_000;
const SERVERLESS_TICK_MS = 900;

/** Constant-time token comparison; hashing first equalises lengths so timingSafeEqual never throws. */
function tokensMatch(given: string | undefined, expected: string): boolean {
  if (!given) return false;
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

/** Builds the Express app: security middleware, Zod-validated routes, SSE fan-out and SPA hosting. Returns the app, its engine and closeStreams for graceful shutdown. */
export function createApp(engine = new SwarmEngine(false)) {
  const app = express();
  const routesService = new GoogleRoutesService();

  // Cloud Run terminates TLS at one Google front-end hop; trust it so rate limits key on the real client IP.
  app.set('trust proxy', 1);

  app.use(
    helmet({
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      contentSecurityPolicy: {
        // Helmet defaults (script-src 'self', object-src 'none', frame-ancestors 'self', …) plus
        // Google Maps / CARTO raster tile hosts for the live interactive India map, and
        // no upgrade-insecure-requests so a local `npm start` over plain HTTP still loads assets.
        directives: {
          imgSrc: ["'self'", 'data:', 'blob:', 'https://*.google.com', 'https://*.googleapis.com', 'https://*.gstatic.com', 'https://*.basemaps.cartocdn.com'],
          upgradeInsecureRequests: null,
        },
      },
    })
  );

  // Restrict sensitive browser hardware APIs explicitly
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
    next();
  });

  // The SPA is served same-origin; cross-origin access is opt-in via CORS_ORIGIN (comma-separated).
  const allowedOrigins = (process.env.CORS_ORIGIN ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (allowedOrigins.length > 0) app.use(cors({ origin: allowedOrigins }));

  app.use(express.json({ limit: '16kb' }));

  app.use(
    '/api',
    rateLimit({ windowMs: 60_000, limit: 240, standardHeaders: 'draft-7', legacyHeaders: false }),
    // Mutations and the (potentially LLM-backed) briefing get a tighter budget.
    rateLimit({
      windowMs: 60_000,
      limit: 60,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      skip: (req) => req.method === 'GET' && req.path !== '/briefing',
    })
  );

  /** Enforces constant-time X-Admin-Token authentication on sensitive simulation mutations when ADMIN_TOKEN is set. */
  const requireAdminToken = (req: Request, res: Response, next: NextFunction) => {
    const adminToken = process.env.ADMIN_TOKEN;
    if (adminToken && !tokensMatch(req.get('x-admin-token'), adminToken)) {
      res.status(401).json({ error: 'This sensitive operation requires a valid X-Admin-Token header' });
      return;
    }
    next();
  };

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: process.env.K_SERVICE ?? 'aegis-swarm',
      revision: process.env.K_REVISION ?? 'local',
      timestamp: new Date().toISOString(),
      geminiEnabled: engine.geminiService.isEnabled(),
      serverless: process.env.VERCEL === '1',
    });
  });

  // Serverless (Vercel) has no background interval: polling clients drive the clock, throttled to one
  // tick per SERVERLESS_TICK_MS so several open tabs never run the simulation faster than real time.
  let lastServerlessTick = 0;
  app.get('/api/state', (req, res) => {
    const now = Date.now();
    if (
      req.query.advance === '1' &&
      process.env.VERCEL === '1' &&
      engine.getSnapshot().running &&
      now - lastServerlessTick >= SERVERLESS_TICK_MS
    ) {
      lastServerlessTick = now;
      res.json(engine.stepTick());
      return;
    }
    res.json(engine.getSnapshot());
  });

  // Real-time Server-Sent Events: one engine subscription, serialized once per tick, fanned out to all clients.
  const streams = new Set<Response>();
  let unsubscribe: (() => void) | null = null;
  const fanOut = (snapshot: SwarmSnapshot) => {
    const frame = `data: ${JSON.stringify(snapshot)}\n\n`;
    for (const stream of streams) stream.write(frame);
  };

  app.get('/api/stream', (_req, res) => {
    if (process.env.VERCEL === '1') {
      res.status(501).json({ error: 'SSE disabled on serverless; client uses /api/state polling.' });
      return;
    }
    if (streams.size >= MAX_SSE_STREAMS) {
      res.status(503).json({ error: 'Too many live connections. Retry shortly.' });
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`retry: 2000\ndata: ${JSON.stringify(engine.getSnapshot())}\n\n`);

    streams.add(res);
    unsubscribe ??= engine.subscribe(fanOut);
    const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), SSE_HEARTBEAT_MS);

    // res 'close' fires on client disconnect and on our own res.end() during shutdown.
    res.on('close', () => {
      clearInterval(heartbeat);
      streams.delete(res);
      if (streams.size === 0 && unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
    });
  });

  app.post('/api/orders', (req, res) => {
    const parsed = CreateOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid relief order payload', details: z.flattenError(parsed.error) });
      return;
    }
    const order = engine.createReliefOrder(parsed.data);
    res.status(201).json({ order, state: engine.getSnapshot() });
  });

  app.post('/api/orders/nl', async (req, res) => {
    const parsed = NaturalLanguageCommandSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Prompt must be 5–320 characters.' });
      return;
    }
    const result = await engine.createOrderFromNaturalLanguage(parsed.data.prompt);
    res.status(201).json({ ...result, state: engine.getSnapshot() });
  });

  app.post('/api/hazards', (req, res) => {
    const parsed = CreateHazardSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid hazard payload', details: z.flattenError(parsed.error) });
      return;
    }
    const hazard = engine.injectHazard(parsed.data);
    res.status(201).json({ hazard, state: engine.getSnapshot() });
  });

  app.delete('/api/hazards/:id', requireAdminToken, (req, res) => {
    const idCheck = HazardIdSchema.safeParse(req.params.id);
    if (!idCheck.success || !engine.clearHazard(idCheck.data)) {
      res.status(404).json({ error: 'Active hazard not found' });
      return;
    }
    res.json({ cleared: true, state: engine.getSnapshot() });
  });

  app.post('/api/weather', async (req, res) => {
    const parsed = WeatherModeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid weather preset' });
      return;
    }
    res.json({ state: await engine.setWeatherMode(parsed.data.preset) });
  });

  app.get('/api/briefing', async (_req, res) => {
    res.json(await engine.geminiService.generateSituationBriefing(engine.getSnapshot()));
  });

  app.post('/api/ai/scan-floods', async (_req, res) => {
    res.status(201).json(await engine.runAiFloodScanAndDeploy());
  });

  app.get('/api/routes/geometry', async (req, res) => {
    const parsed = RouteGeometryQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid numeric fromLat, fromLng, toLat, toLng coordinates required.' });
      return;
    }
    const { fromLat, fromLng, toLat, toLng } = parsed.data;
    const geometry = await routesService.getRoadGeometry(fromLat, fromLng, toLat, toLng);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json(geometry);
  });

  app.post('/api/google/locate', async (req, res) => {
    const parsed = LocateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Location query must be 2–100 characters.' });
      return;
    }
    const located = await routesService.geocodeLocation(parsed.data.query);
    if (!located) {
      res.status(404).json({ error: `Could not locate "${parsed.data.query}" in India.` });
      return;
    }
    const snap = engine.getSnapshot();
    const nearestNode = snap.nodes
      .filter((n) => n.type !== 'depot')
      .reduce((best, cur) =>
        Math.hypot(cur.lat - located.lat, cur.lng - located.lng) <
        Math.hypot(best.lat - located.lat, best.lng - located.lng)
          ? cur
          : best
      );
    res.json({ located, nearestNode });
  });

  app.get('/api/report', (req, res) => {
    const report = engine.generateAfterActionReport();
    if (req.query.format === 'json') {
      res.json(report);
      return;
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="aegis-after-action-report.md"');
    res.send(report.markdown);
  });

  app.post('/api/simulation/control', requireAdminToken, (req, res) => {
    const parsed = SimControlSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid control parameters' });
      return;
    }
    if (parsed.data.running !== undefined) engine.setRunning(parsed.data.running);
    if (parsed.data.speedMultiplier !== undefined) engine.setSpeed(parsed.data.speedMultiplier);
    res.json({ state: engine.getSnapshot() });
  });

  app.post('/api/simulation/reset', requireAdminToken, (_req, res) => {
    res.json({ state: engine.resetSimulation(true) });
  });

  app.post('/api/theater', requireAdminToken, (req, res) => {
    const parsed = TheaterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid theater (expected "india" or "bengaluru")' });
      return;
    }
    res.json({ state: engine.setTheater(parsed.data.theater) });
  });

  // Unknown API routes must not fall through to the SPA's index.html.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Serve built React frontend in production (Cloud Run)
  const clientDistDir = path.resolve(__dirname, '../client');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir, { index: false, maxAge: '1h' }));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  // Central error handler: never leak stack traces or internal messages to clients.
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof SwarmRequestError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number' ? err.status : 500;
    if (status >= 400 && status < 500) {
      res.status(status).json({ error: status === 413 ? 'Payload too large' : 'Malformed request' });
      return;
    }
    console.error('[AEGIS-SWARM] Unhandled request error', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  /** Ends every open SSE stream (used for graceful shutdown so server.close() can complete). */
  const closeStreams = () => {
    for (const stream of streams) stream.end();
  };

  return { app, engine, closeStreams };
}
