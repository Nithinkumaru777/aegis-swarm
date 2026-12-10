import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { SwarmEngine } from '../src/agents/orchestratorAgent.js';
import { createApp } from '../src/app.js';
import { buildAfterActionReport } from '../src/services/reportGenerator.js';
import { splitManifestForConvoy, sumSupplyUnits } from '../src/services/convoyPlanner.js';
import { createInitialNodes } from '../src/data/bengaluruGrid.js';
import type { IGeminiService } from '../src/agents/contracts.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('SOLID Single-Responsibility Services & Dependency Inversion', () => {
  it('supports constructor dependency injection via IGeminiService contract', async () => {
    const mockGemini: IGeminiService = {
      isEnabled: () => true,
      parseNaturalLanguageMission: async () => ({
        title: 'Injected Gemini Dispatch',
        targetNodeId: 'bellandur',
        priority: 'critical',
        requestedSupplies: { medical: 30 },
        source: 'gemini-ai',
      }),
      generateSituationBriefing: async () => ({
        briefing: '• Injected mock tactical briefing.',
        source: 'gemini-ai',
      }),
      analyzeFloodAndDispatch: async () => ({
        targetNodeId: 'bellandur',
        targetName: 'Bellandur Flood Zone',
        nearestDepotId: 'depot-ecity',
        nearestDepotName: 'Electronic City Logistics Park',
        floodRiskIndex: 88,
        severity: 'critical',
        alertMessage: 'FLOOD ALERT — Bellandur mock test.',
        recommendedSupplies: { medical: 25, water: 40 },
        analysisSource: 'gemini-ai',
        weatherProvider: 'google-weather',
        topRiskCities: [],
      }),
    };

    const engine = new SwarmEngine(false, 'bengaluru', { geminiService: mockGemini });
    expect(engine.geminiService.isEnabled()).toBe(true);
    const { order, parserSource } = await engine.createOrderFromNaturalLanguage('send help');
    expect(parserSource).toBe('gemini-ai');
    expect(order.title).toBe('Injected Gemini Dispatch');
  });

  it('splitManifestForConvoy prioritizes urgent medical & rescue supplies on leg 1/2', () => {
    const [legA, legB] = splitManifestForConvoy({ medical: 80, rescue: 40, water: 200, food: 120 }, 300);
    expect(legA.medical).toBe(80);
    expect(legA.rescue).toBe(40);
    expect(sumSupplyUnits(legA) + sumSupplyUnits(legB)).toBe(440);
    expect(sumSupplyUnits(legA)).toBeLessThanOrEqual(300);
    expect(sumSupplyUnits(legB)).toBeLessThanOrEqual(300);
  });

  it('buildAfterActionReport formats clean Markdown for both All-India and Bengaluru theaters', () => {
    const indiaEngine = new SwarmEngine(false, 'india');
    const report = buildAfterActionReport(indiaEngine.getSnapshot());
    expect(report.markdown).toContain('All-India National Grid');
    expect(report.markdown).toContain('Operational KPIs');
    expect(report.metrics.activeOrders).toBeGreaterThanOrEqual(2);
    expect(createInitialNodes().length).toBe(16);
  });

  it('protects ALL sensitive control endpoints consistently when ADMIN_TOKEN is configured', async () => {
    vi.stubEnv('ADMIN_TOKEN', 'super-secret-ops-token');
    const engine = new SwarmEngine(false, 'india');
    const { app } = createApp(engine);
    const hazardId = engine.getSnapshot().hazards[0].id;

    // Missing header -> 401 on all 4 sensitive admin endpoints
    expect((await request(app).post('/api/simulation/reset')).status).toBe(401);
    expect((await request(app).post('/api/simulation/control').send({ speedMultiplier: 2 })).status).toBe(401);
    expect((await request(app).post('/api/theater').send({ theater: 'bengaluru' })).status).toBe(401);
    expect((await request(app).delete(`/api/hazards/${hazardId}`)).status).toBe(401);

    // Valid X-Admin-Token -> 200 OK
    const headers = { 'X-Admin-Token': 'super-secret-ops-token' };
    expect((await request(app).post('/api/simulation/control').set(headers).send({ speedMultiplier: 2 })).status).toBe(200);
    expect((await request(app).post('/api/theater').set(headers).send({ theater: 'bengaluru' })).status).toBe(200);
    expect((await request(app).post('/api/simulation/reset').set(headers)).status).toBe(200);
  });

  it('exposes serverless flag on /api/health for zero-501 client startup on Vercel', async () => {
    vi.stubEnv('VERCEL', '1');
    const { app } = createApp(new SwarmEngine(false, 'india'));
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.serverless).toBe(true);
  });
});
