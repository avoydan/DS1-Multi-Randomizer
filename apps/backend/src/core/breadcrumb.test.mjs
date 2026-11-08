import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// The backend's startup breadcrumbs (docs/STARTUP_DIAGNOSTICS.md). The module reads DS1TR_USER_DATA when it loads, like the packaged backend gets it from the shell.
const dir = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-backend-crumb-'));
process.env.DS1TR_USER_DATA = dir;
const { breadcrumb, trackChild, trackRequest } = await import('../../dist/core/breadcrumb.js');
const read = async () => (await readFile(path.join(dir, 'logs', 'startup.log'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line));

test.after(() => rm(dir, { recursive: true, force: true }));

test('stages, request durations and child processes are flushed lines in the shared startup log', async () => {
  breadcrumb('BACKEND_LISTENING', 'INFO', { port: 1234 });
  const done = trackRequest('/api/world-data/prepare');
  const other = trackRequest('/api/world-data/prepare');
  done(); other();
  const child = Object.assign(new EventEmitter(), { pid: 4242 });
  trackChild('FogHost', child);
  child.emit('close', 0);
  const lines = await read();
  assert.deepEqual(lines.map((line) => `${line.c}:${line.p}:${line.s}`), [
    'backend:BACKEND_LISTENING:INFO', 'backend:REQUEST:START', 'backend:REQUEST:START', 'backend:REQUEST:DONE', 'backend:REQUEST:DONE', 'backend:CHILD_PROCESS:INFO', 'backend:CHILD_PROCESS:INFO',
  ]);
  assert.notEqual(lines[1].n, lines[2].n, 'concurrent requests of one route are told apart');
  assert.equal(typeof lines[3].ms, 'number');
  assert.deepEqual([lines[5].event, lines[5].childPid, lines[6].event, lines[6].code], ['spawned', 4242, 'exit', 0]);
  assert.ok(lines.every((line) => line.pid === process.pid && typeof line.t === 'string'));
});

test('the heavy routes and both child process kinds are instrumented, and nothing is instrumented by reading a request body', async () => {
  const server = await readFile(new URL('../server.ts', import.meta.url), 'utf8');
  assert.match(server, /if \(activityKind \|\| BREADCRUMB_ROUTES\.has\(url\.pathname\)\) res\.once\('close', trackRequest\(url\.pathname\)\);/u);
  assert.match(server, /BREADCRUMB_ROUTES: ReadonlySet<string> = new Set\(\['\/api\/installation\/validate', '\/api\/game\/detect', '\/api\/game\/state', '\/api\/pipeline\/plan'\]\)/u);
  for (const file of ['../adapters/fogHostProcess.ts', '../adapters/combinedRandomizerDataToolExecutor.ts']) {
    assert.match(await readFile(new URL(file, import.meta.url), 'utf8'), /trackChild\('(FogHost|DsrDataTool)', child\);/u, file);
  }
});
