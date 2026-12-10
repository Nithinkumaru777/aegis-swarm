import { SwarmEngine } from '../server/src/agents/orchestratorAgent.js';
import { createApp } from '../server/src/app.js';

// Serverless entrypoint for Vercel: starts on Pan-India National Grid without background setInterval.
// The client automatically polls /api/state?advance=1 when SSE is unavailable on serverless runtimes.
const engine = new SwarmEngine(false, 'india');
const { app } = createApp(engine);

/** Vercel serverless handler: the full Express API (validation, security headers, rate limits) over one in-memory swarm. */
export default app;
