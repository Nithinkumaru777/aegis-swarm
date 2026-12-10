import { SwarmEngine } from './agents/orchestratorAgent.js';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT) || 8080;

const engine = new SwarmEngine(true, 'india');
const { app, closeStreams } = createApp(engine);

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[AEGIS-SWARM] Command server listening on http://0.0.0.0:${PORT}`);
});

let shuttingDown = false;
function shutdown(signal: NodeJS.Signals) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[AEGIS-SWARM] ${signal} received — draining connections`);
  engine.stopLoop();
  closeStreams(); // SSE responses never end on their own and would block server.close()
  server.close(() => process.exit(0));
  // Cloud Run sends SIGKILL 10 s after SIGTERM; exit cleanly before that if a socket lingers.
  setTimeout(() => process.exit(1), 8_000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
