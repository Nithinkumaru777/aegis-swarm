import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const PORT = 18087;
const root = path.resolve(import.meta.dirname, '../..');
const preload = pathToFileURL(path.join(root, 'server/tests/fixtures/stdin-signal.mjs')).href;

describe('Graceful shutdown (real process)', () => {
  it('on SIGTERM closes open SSE streams and exits 0 well inside the Cloud Run 10 s window', async () => {
    const child = spawn(process.execPath, ['--import', 'tsx', '--import', preload, 'server/src/index.ts'], {
      cwd: root,
      env: { ...process.env, PORT: String(PORT), GEMINI_API_KEY: '' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const exited = new Promise<number | null>((resolve) => child.on('exit', resolve));

    try {
      await new Promise<void>((resolve, reject) => {
        child.stdout.on('data', (chunk: Buffer) => chunk.toString().includes('listening') && resolve());
        child.on('exit', () => reject(new Error('server exited before listening')));
      });

      // Open a live SSE client (IPv4: index.ts binds 0.0.0.0) and wait for its first snapshot frame.
      // Wrapped in an object: resolving with a bare Promise would adopt it and wait for the stream to end.
      const stream = await new Promise<{ ended: Promise<void> }>((resolve, reject) => {
        http
          .get({ host: '127.0.0.1', port: PORT, path: '/api/stream' }, (res) => {
            const ended = new Promise<void>((done) => res.on('close', done));
            res.once('data', () => resolve({ ended }));
          })
          .on('error', reject);
      });

      const started = Date.now();
      child.stdin.write('SIGTERM\n');

      await stream.ended;
      expect(await exited).toBe(0);
      expect(Date.now() - started).toBeLessThan(5_000);
    } finally {
      child.kill();
    }
  }, 30_000);
});
