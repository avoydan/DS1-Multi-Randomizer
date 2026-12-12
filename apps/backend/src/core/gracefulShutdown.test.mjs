// The controlled stop of the backend's HTTP server, on a real `http.Server` bound to a loopback port. No Electron, no application: only the server contract.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import test from 'node:test';
import { trackChild } from '../../dist/core/breadcrumb.js';
import { endChildren, liveChildCount, rememberChild } from '../../dist/core/childRegistry.js';
import { DRAIN_LIMIT_MS, installShutdown } from '../../dist/core/gracefulShutdown.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A server whose handler is given by the test, with the stop installed the way server.ts installs it. */
async function serve(handler, { drainMs, endChildren: end } = {}) {
  const events = [];
  let exited;
  const exit = new Promise((resolve) => { exited = resolve; });
  const server = http.createServer((req, res) => { if (shutdown.refuse(res)) return; handler(req, res); });
  const shutdown = installShutdown(server, { log: (event, fields) => events.push({ event, ...fields }), exit: (code) => exited(code), endChildren: end, drainMs });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, shutdown, events, exit, port: server.address().port };
}

const get = (port, agent, pathName = '/') => new Promise((resolve, reject) => {
  const req = http.get({ host: '127.0.0.1', port, path: pathName, agent }, (res) => {
    let body = '';
    res.on('data', (chunk) => { body += chunk; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    res.on('error', reject);
  });
  req.on('error', reject);
});

test('the limit for requests in flight is shorter than the three seconds the shell waits before it ends the backend by force', () => {
  assert.ok(DRAIN_LIMIT_MS >= 500 && DRAIN_LIMIT_MS <= 2_000);
});

test('an idle keep-alive connection does not delay the stop: closed at once, exit code 0', async () => {
  const agent = new http.Agent({ keepAlive: true });
  const { shutdown, events, exit, port } = await serve((_req, res) => res.end('ok'));
  try {
    assert.equal((await get(port, agent)).status, 200);
    const began = Date.now();
    shutdown.begin('test');
    assert.equal(await exit, 0);
    assert.ok(Date.now() - began < 500, 'no wait for the keep-alive timeout');
    assert.deepEqual(events.map((entry) => entry.event), ['requested', 'closed']);
    assert.equal(events[1].interruptedRequests, 0);
  } finally { agent.destroy(); }
});

test('a request in flight when the stop is asked finishes, its connection is not kept alive, and the stop ends well inside the limit (the E05/E06 case)', async () => {
  const agent = new http.Agent({ keepAlive: true });
  const { shutdown, events, exit, port } = await serve((_req, res) => { setTimeout(() => res.end('done'), 200); });
  try {
    const pending = get(port, agent);
    await sleep(50);
    const began = Date.now();
    shutdown.begin('test');
    const response = await pending;
    assert.equal(response.status, 200);
    assert.equal(response.body, 'done', 'the request in flight was answered in full');
    assert.equal(response.headers.connection, 'close', 'the connection is not offered for reuse');
    assert.equal(await exit, 0);
    const took = Date.now() - began;
    assert.ok(took < 1_000, `the stop took ${took} ms; without the fix the kept-alive connection holds it for the keep-alive timeout`);
    assert.equal(events.at(-1).event, 'closed');
    assert.equal(events.at(-1).interruptedRequests, 0);
    assert.equal(events[0].activeRequests, 1);
  } finally { agent.destroy(); }
});

test('after the stop is asked no new connection is accepted, and a request on a connection that is still open is refused with 503', async () => {
  const { shutdown, exit, port } = await serve((_req, res) => { setTimeout(() => res.end('late'), 150); });
  const pending = get(port, new http.Agent({ keepAlive: false }));
  await sleep(30);
  shutdown.begin('test');
  await assert.rejects(get(port, new http.Agent({ keepAlive: false })), /ECONNREFUSED|ECONNRESET/u, 'the server no longer listens');
  // The refusal itself, as the handler's first line gives it.
  const written = {};
  const fake = { writeHead(status, headers) { written.status = status; written.headers = headers; }, end(body) { written.body = body; } };
  assert.equal(shutdown.refuse(fake), true);
  assert.equal(written.status, 503);
  assert.equal(written.headers.Connection, 'close');
  assert.equal((await pending).body, 'late');
  assert.equal(await exit, 0);
});

test('before a stop nothing is refused', async () => {
  const { shutdown, exit, port } = await serve((_req, res) => res.end('ok'));
  assert.equal(shutdown.closing, false);
  assert.equal(shutdown.refuse({ writeHead() { throw new Error('must not answer'); }, end() {} }), false);
  assert.equal((await get(port, new http.Agent({ keepAlive: false }))).status, 200);
  shutdown.begin('test');
  assert.equal(shutdown.closing, true);
  assert.equal(await exit, 0);
});

test('a response that never ends (an event stream) is cut after the limit: helper processes are ended, the cut is recorded, exit code 0', async () => {
  let endedChildren = 0;
  const { shutdown, events, exit, port } = await serve((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write('event: tick\n\n'); }, { drainMs: 200, endChildren: () => { endedChildren += 1; return endedChildren === 1 ? 2 : 0; } });
  const request = http.get({ host: '127.0.0.1', port, agent: new http.Agent({ keepAlive: true }) });
  request.on('error', () => undefined);
  await new Promise((resolve) => request.on('response', (res) => { res.on('error', () => undefined); res.resume(); resolve(); }));
  const began = Date.now();
  shutdown.begin('test');
  assert.equal(await exit, 0);
  const took = Date.now() - began;
  assert.ok(took >= 180 && took < 1_500, `cut after the limit, not earlier and not much later (${took} ms)`);
  assert.deepEqual(events.map((entry) => entry.event), ['requested', 'drain-timeout', 'closed']);
  assert.equal(events[1].activeRequests, 1);
  assert.equal(events[1].endedChildren, 2);
  assert.equal(events[2].interruptedRequests, 1, 'a stop that cut work says so');
  assert.equal(events[2].endedChildren, 2);
});

test('a second stop request does nothing: one closed record, one exit', async () => {
  let exits = 0;
  const events = [];
  const server = http.createServer((_req, res) => res.end('ok'));
  const shutdown = installShutdown(server, { log: (event) => events.push(event), exit: () => { exits += 1; } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  shutdown.begin('first');
  shutdown.begin('second');
  await sleep(100);
  assert.equal(exits, 1);
  assert.deepEqual(events, ['requested', 'closed']);
});

test('a stop asked before the server listens (an interrupted start) still ends with exit code 0', async () => {
  const events = [];
  let code = null;
  const server = http.createServer((_req, res) => res.end('ok'));
  const shutdown = installShutdown(server, { log: (event, fields) => events.push({ event, ...fields }), exit: (value) => { code = value; } });
  shutdown.begin('early');
  assert.equal(code, 0);
  assert.equal(events[0].listening, false);
  assert.equal(events.at(-1).event, 'closed');
});

test('helper processes are remembered only while they run, and the stop ends what is left by its handle', () => {
  const child = Object.assign(new EventEmitter(), { killed: 0, kill() { this.killed += 1; return true; } });
  const finished = Object.assign(new EventEmitter(), { kill() { throw new Error('a process that has ended is not touched'); } });
  rememberChild(child);
  // The breadcrumb helper every helper launch already calls registers the process too.
  trackChild('Synthetic', finished);
  assert.equal(liveChildCount(), 2);
  finished.emit('exit', 0);
  assert.equal(liveChildCount(), 1);
  assert.equal(endChildren(), 1);
  assert.equal(child.killed, 1);
  assert.equal(liveChildCount(), 0);
  assert.equal(endChildren(), 0);
});

test('server.ts uses the one stop path: the handler refuses first, the shell message starts the stop, and every helper spawn is registered', async () => {
  const source = (name) => readFile(new URL(name, import.meta.url), 'utf8');
  const server = await source('../server.ts');
  assert.match(server, /http\.createServer\(async \(req, res\) => \{\s*(?:\/\/[^\n]*\n\s*)*if \(shutdown\.refuse\(res\)\) return;/u);
  assert.match(server, /if \(message !== 'shutdown'\) return;[\s\S]{0,200}shutdown\.begin\('shell-request'\)/u);
  assert.doesNotMatch(server, /server\.close\(/u, 'the server is closed only by the stop module');
  assert.equal(server.split('process.exit(').length - 1, 1, 'one exit: the end of the stop');
  for (const adapter of ['combinedRandomizerDataToolExecutor.ts', 'fogHostProcess.ts', 'ownerQaLoadout.ts']) {
    assert.match(await source(`../adapters/${adapter}`), /trackChild\('[A-Za-z]+', child\)|rememberChild\(child\)/u, `${adapter} registers the process it starts`);
  }
  assert.match(await source('./breadcrumb.ts'), /export function trackChild\(.*\): void \{\s*rememberChild\(/u);
});
