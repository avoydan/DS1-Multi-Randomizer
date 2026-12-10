import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_GENERATION_SETTINGS } from '@ds1tr/contracts';
import { readZip } from '../dist/core/zipWriter.js';
import { SpoilerVault } from '../dist/core/spoilerVault.js';
import { randomBytes } from 'node:crypto';

// Spoiler Integrity through the real server (docs/HINT_SHEET.md): the data endpoints refuse until the reveal was recorded, the record survives a restart, a deleted or cleared history
// entry, and the surfaces that are not spoilers never mark a world. The marker below sits in every spoiler-bearing file; it must never reach a response before the reveal, nor a support bundle.
const backendRoot = fileURLToPath(new URL('..', import.meta.url));
const MARKER = 'SPOILER-MARKER-ZX81';
// The installation key: in the real application it comes from the desktop shell; a backend run from source takes this development stand-in (a packaged build ignores it).
const KEY = randomBytes(32);
const vault = new SpoilerVault(KEY);
const sealedWith = (kind, seedCode, text) => vault.seal(kind, seedCode.replace(/\s+/gu, '').toUpperCase(), text);
const SEED_A = 'DS1TR1-AAAAAAAA-BBBBBBBB';
const SEED_B = 'DS1TR1-CCCCCCCC-DDDDDDDD';

async function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
  });
}

async function startServer(stateRoot, env = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, ['dist/server.js'], { cwd: backendRoot, env: { ...process.env, DS1TR_PORT: String(port), DS1TR_STATE_DIR: stateRoot, DS1TR_INTERNAL_QA: '', DS1TR_DEV_SPOILER_KEY: KEY.toString('hex'), ...env }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}/api`;
  let ready = false;
  for (let attempt = 0; attempt < 200 && !ready; attempt += 1) {
    try { ready = (await fetch(`${url}/health`)).ok; } catch { /* starting */ }
    if (!ready) await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(ready, true, 'backend starts');
  const post = async (route, body = {}) => (await fetch(`${url}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  return { post, url, stop: async () => { child.kill(); await new Promise((resolve) => setTimeout(resolve, 150)); } };
}

async function seedState(stateRoot) {
  const entries = [];
  for (const [index, { seedCode, fog }] of [{ seedCode: SEED_A, fog: true }, { seedCode: SEED_B, fog: false }].entries()) {
    const runFolder = path.join(stateRoot, 'runs', `run-${index}`);
    const attempt = path.join(runFolder, 'fog-0-0');
    const packagePath = path.join(attempt, 'game');
    await mkdir(path.join(runFolder, 'combined-0', 'seed_x'), { recursive: true });
    await mkdir(packagePath, { recursive: true });
    const settings = structuredClone(DEFAULT_GENERATION_SETTINGS);
    settings.fog.enabled = fog;
    const hintsPath = path.join(runFolder, 'hints.enc');
    await writeFile(hintsPath, sealedWith('hints', seedCode, JSON.stringify({
      format: 'ds1tr-hint-data', schemaVersion: 1, seedCode, generationProfile: 'ds1tr-gen-v7', createdAt: '2026-12-01T10:00:00.000Z', appVersion: '1.1.0', settings, unhintable: 0,
      records: [{ itemId: 1, itemName: `${MARKER} Basement Key`, itemKind: 'goods', importance: 'key', keyName: 'basement_key', transposedFrom: null,
        original: { area: 'Depths', map: 'm', acquisition: 'world pickup', owner: 'Depths', lot: 1 }, randomized: { area: 'Firelink Shrine', map: 'm', acquisition: 'world pickup', owner: 'Firelink Shrine', lot: 2 } }],
    })));
    if (fog) {
      await writeFile(path.join(runFolder, 'fog-connections.enc'), sealedWith('fog-connections', seedCode, JSON.stringify({
        format: 'ds1tr-fog-connections', schemaVersion: 1, seedCode, generationProfile: 'ds1tr-gen-v7', appVersion: '1.1.0', acceptedAttempt: { combinedAttempt: 0, fogAttempt: 0 },
        connections: [{ from: { area: 'depths', id: 'o1400_0000', text: `To ${MARKER}` }, to: { area: 'blighttown', id: 'o1500_0000', text: null }, twoWay: true, fixed: false }],
      })));
    }
    await writeFile(path.join(attempt, 'foghost.log.enc'), sealedWith('fog-host-log', seedCode, `FogHost ${MARKER}\n`));
    const spoilerPath = path.join(runFolder, 'spoiler.enc');
    await writeFile(spoilerPath, sealedWith('raw-spoiler', seedCode, `RAW SPOILER ${MARKER}\n`));
    const manifestPath = path.join(packagePath, 'run-manifest.json');
    // The real manifest of a world with shuffled keys names the area of every key (`keyPlacement.summary.keyAreas`); that is where things are, so no presented copy may carry it.
    await writeFile(manifestPath, JSON.stringify({ appVersion: '1.1.0', attempts: [{ combinedAttempt: 0, fogAttempt: 0, result: 'success' }], keyPlacement: { mode: 'shuffled', effectiveMode: 'shuffled', summary: { mode: 'shuffled', keysMoved: 16, completable: true, keyAreas: { basement_key: `${MARKER}_area` } } } }));
    entries.push({ id: `entry-${index}`, createdAt: `2026-12-0${index + 1}T10:00:00.000Z`, seedCode, profile: 'ds1tr-gen-v7', masterSeed: 'm', settings, status: 'generated', packagePath, manifestPath, spoilerPath, hintsPath });
  }
  await mkdir(path.join(stateRoot, 'history'), { recursive: true });
  await writeFile(path.join(stateRoot, 'history', 'runs.json'), JSON.stringify({ schemaVersion: 1, entries }));
}

const statusOf = (list, id) => list.entries.find((entry) => entry.id === id)?.spoilerIntegrity;

test('the data endpoints refuse until the reveal is recorded; the record outlives a restart, a deleted entry and Clear history; non-spoiler surfaces never mark', async (t) => {
  const stateRoot = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-spoiler-api-'));
  let server = null;
  t.after(async () => { await server?.stop(); await rm(stateRoot, { recursive: true, force: true }); });
  await seedState(stateRoot);
  server = await startServer(stateRoot);

  // Legacy: both worlds were already in the history when the ledger was created, so neither is UNSPOILED.
  let list = await server.post('/history/list');
  assert.equal(statusOf(list, 'entry-0').status, 'UNKNOWN');
  assert.equal(statusOf(list, 'entry-1').status, 'UNKNOWN');
  assert.equal(list.entries.find((entry) => entry.id === 'entry-0').fogHints, 'available');
  assert.equal(list.entries.find((entry) => entry.id === 'entry-1').fogHints, 'disabled');
  assert.equal(list.entries.every((entry) => entry.hintsAvailable === true), true);

  // Before the reveal nothing that tells where things are leaves the backend, whatever the interface does.
  for (const [route, body] of [['/hints/get', { id: 'entry-0' }], ['/history/spoiler', { id: 'entry-0' }], ['/history/artifact', { id: 'entry-0', kind: 'raw-spoiler' }], ['/history/artifact', { id: 'entry-0', kind: 'fog-host-log' }]]) {
    const refused = await server.post(route, body);
    assert.equal(refused.ok, false, `${route} ${JSON.stringify(body)}`);
    assert.equal(refused.code, 'SPOILER_NOT_REVEALED');
    assert.ok(!JSON.stringify(refused).includes(MARKER));
  }

  // Surfaces that are not spoilers: the artifact list, the manifest, the settings, Diagnostics and the support bundle.
  const artifacts = await server.post('/history/artifacts', { id: 'entry-0' });
  assert.deepEqual(artifacts.artifacts.map((entry) => [entry.kind, entry.available, entry.spoiler]), [['run-manifest', true, false], ['raw-spoiler', true, true], ['fog-host-log', true, true]]);
  const manifestArtifact = await server.post('/history/artifact', { id: 'entry-0', kind: 'run-manifest' });
  assert.equal(manifestArtifact.ok, true);
  assert.ok(!manifestArtifact.text.includes(MARKER) && !manifestArtifact.text.includes('keyAreas'), 'the manifest is shown without the area of each key');
  assert.ok(manifestArtifact.text.includes('"keysMoved": 16') && manifestArtifact.text.includes('"completable": true'), 'the counts and checks of the key placement stay');
  const diagnostics = await server.post('/diagnostics', { gamePath: path.join(stateRoot, 'no-game'), language: 'en', worldId: 'entry-0' });
  assert.ok(!JSON.stringify(diagnostics).includes(MARKER), 'Diagnostics does not tell where a key went');
  assert.ok(JSON.stringify(diagnostics).includes('keysMoved'), 'but it still carries the key placement summary');
  const bundle = await server.post('/support/bundle', { gamePath: path.join(stateRoot, 'no-game'), language: 'en', worldId: 'entry-0', summaryText: 'summary', readmeText: 'readme' });
  assert.equal(bundle.ok, true, `the support bundle is built (${bundle.code ?? ''})`);
  {
    for (const entry of readZip(Buffer.from(bundle.contentBase64, 'base64'))) {
      assert.ok(!entry.data.toString('utf8').includes(MARKER), `${entry.name} must not carry spoilers`);
      assert.ok(!/hints|fog-connections|spoiler|foghost/iu.test(entry.name), `${entry.name} is not an allowlisted entry`);
    }
  }
  list = await server.post('/history/list');
  assert.equal(statusOf(list, 'entry-0').status, 'UNKNOWN', 'nothing above marks a world');

  // Reveal: recorded first, then the data is served. An invalid surface is refused and records nothing.
  assert.equal((await server.post('/spoiler/reveal', { id: 'entry-0', surface: 'everything' })).ok, false);
  assert.equal((await server.post('/spoiler/reveal', { id: 'no-such-entry', surface: 'hints' })).ok, false);
  assert.equal(statusOf(await server.post('/history/list'), 'entry-0').status, 'UNKNOWN');
  const revealed = await server.post('/spoiler/reveal', { id: 'entry-0', surface: 'hints' });
  assert.equal(revealed.ok, true);
  assert.equal(revealed.integrity.status, 'SPOILED');
  const firstViewedAt = revealed.integrity.firstViewedAt;
  assert.match(firstViewedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u);
  const hints = await server.post('/hints/get', { id: 'entry-0' });
  assert.equal(hints.ok, true);
  assert.equal(hints.fogState, 'available');
  assert.equal(hints.fog.connections.length, 1);
  assert.ok(hints.document.records[0].itemName.includes(MARKER));
  assert.equal((await server.post('/history/spoiler', { id: 'entry-0' })).ok, true);
  assert.equal((await server.post('/history/artifact', { id: 'entry-0', kind: 'fog-host-log' })).ok, true);
  // The other world is a different world.
  assert.equal(statusOf(await server.post('/history/list'), 'entry-1').status, 'UNKNOWN');
  assert.equal((await server.post('/hints/get', { id: 'entry-1' })).code, 'SPOILER_NOT_REVEALED');
  // A world without Fog: the World / Fog tab says so (state "disabled"), and its Items hints are served after its own reveal.
  assert.equal((await server.post('/spoiler/reveal', { id: 'entry-1', surface: 'hints' })).ok, true);
  const itemsOnly = await server.post('/hints/get', { id: 'entry-1' });
  assert.deepEqual([itemsOnly.ok, itemsOnly.fogState, itemsOnly.fog], [true, 'disabled', null]);

  // Revealing writes nothing readable: every file of the state folder still holds the marker only in sealed form.
  const listing = async (dir) => (await readdir(dir, { withFileTypes: true })).flatMap((entry) => (entry.isDirectory() ? [] : [path.join(dir, entry.name)]));
  const walkFiles = async (dir) => { const out = []; for (const entry of await readdir(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) out.push(...await walkFiles(full)); else out.push(full); } return out; };
  for (const file of await walkFiles(stateRoot)) assert.ok(!(await readFile(file)).toString('latin1').includes(MARKER), `${path.relative(stateRoot, file)} must not hold spoilers in the clear after a reveal`);
  void listing;

  // A restart keeps the record and the first time.
  await server.stop();
  server = await startServer(stateRoot);
  list = await server.post('/history/list');
  assert.equal(statusOf(list, 'entry-0').status, 'SPOILED');
  assert.equal(statusOf(list, 'entry-0').firstViewedAt, firstViewedAt);

  // Deleting the history entry and clearing the history never forget the world; the ledger is a file of its own.
  assert.equal((await server.post('/history/delete', { id: 'entry-0' })).ok, true);
  await server.post('/history/clear', { onlyOldProfiles: false });
  assert.deepEqual((await server.post('/history/list')).entries, []);
  const opened = vault.open('ledger', '', await readFile(path.join(stateRoot, 'spoiler-integrity', 'spoiler-integrity.enc')));
  assert.equal(opened.ok, true, 'the ledger is sealed with the installation key');
  const ledger = JSON.parse(opened.data.toString('utf8'));
  assert.equal(ledger.worlds[SEED_A].status, 'SPOILED');
  assert.equal(ledger.worlds[SEED_A].spoilerFirstViewedAt, firstViewedAt);
  assert.equal(ledger.worlds[SEED_B].status, 'SPOILED');
});

test('a public build has no solver route and never offers one (Internal QA stays separate)', async (t) => {
  const stateRoot = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-spoiler-api-'));
  const server = await startServer(stateRoot);
  t.after(async () => { await server.stop(); await rm(stateRoot, { recursive: true, force: true }); });
  assert.deepEqual(await (await fetch(`${server.url}/capabilities`)).json(), { ok: true, internalQa: false });
  const response = await fetch(`${server.url}/solver-route/get`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'x' }) });
  assert.equal(response.status, 404);
});
