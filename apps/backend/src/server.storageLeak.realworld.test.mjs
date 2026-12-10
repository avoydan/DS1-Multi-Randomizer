import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readZip } from '../dist/core/zipWriter.js';
import { SpoilerVault } from '../dist/core/spoilerVault.js';
import { executableName, managedRoots } from '../dist/core/gameState.js';
import { buildSettings, seedCodeForProfile } from '../scripts/goldenCompatibility.mjs';

// REAL worlds through the REAL server (real engines, real FogHost) on a clean copy of the game: what a person can read on disk before and after the spoilers are revealed
// (docs/HINT_SHEET.md, "Protected storage"). Needs DS1TR_GOLDEN_GAME_SOURCE (a clean game copy) and the built helpers like the golden verify; skipped without it.
//
// The control values come from the world itself: after the generation the test opens its OWN sealed artifacts with the key it gave the backend, and takes from them lines of the raw
// spoiler, item/area pairs of the hint data and entrance pairs of the Fog connections. A name that merely appears (a catalog, a config) is not a finding; a spoiler line, an item next to
// the place it was moved to, or a connection pair is.
const source = process.env.DS1TR_GOLDEN_GAME_SOURCE;
const skip = source ? false : 'set DS1TR_GOLDEN_GAME_SOURCE to a clean Dark Souls Remastered copy (like the golden verify)';
const backendRoot = fileURLToPath(new URL('..', import.meta.url));
const GAME_BINARY = /\.(dcx|msb|param|emevd|emeld|bdt|bhd|nfd|tpf|bnd|msgbnd|luabnd|anibnd|hkx|fnt|fev|flver|nvm|mcp|mcg|itl|btl|esd|evd|tpfbhd|exe|dll|lua|bin)$/iu;
const KEY = randomBytes(32);
const vault = new SpoilerVault(KEY);

async function freePort() {
  return new Promise((resolve, reject) => { const probe = net.createServer(); probe.once('error', reject); probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); }); });
}

async function startServer(stateRoot) {
  const port = await freePort();
  const child = spawn(process.execPath, ['dist/server.js'], {
    cwd: backendRoot, stdio: 'ignore',
    env: { ...process.env, DS1TR_PORT: String(port), DS1TR_STATE_DIR: stateRoot, DS1TR_INTERNAL_QA: '', DS1TR_DEV_SPOILER_KEY: KEY.toString('hex') },
  });
  const url = `http://127.0.0.1:${port}/api`;
  for (let attempt = 0; attempt < 400; attempt += 1) {
    try { if ((await fetch(`${url}/health`)).ok) break; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const post = async (route, body = {}) => (await fetch(`${url}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  return { post, url, stop: async () => { child.kill(); await new Promise((resolve) => setTimeout(resolve, 300)); } };
}

async function walkFiles(directory) {
  const out = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) out.push(...await walkFiles(full)); else out.push(full);
  }
  return out;
}

/** The files a person could open and read as text: everything the application wrote except the pristine game copy, the vanilla Fog data and game binaries. */
async function readableFiles(stateRoot) {
  const out = [];
  for (const file of await walkFiles(stateRoot)) {
    const relative = path.relative(stateRoot, file).replaceAll('\\', '/');
    if (relative.startsWith('installs/') || relative.startsWith('world-data/') || GAME_BINARY.test(file)) continue;
    if ((await stat(file)).size > 30_000_000) continue;
    out.push({ file, relative });
  }
  return out;
}

const STRUCTURE = [/"randomizedLocation"/u, /"placements"\s*:\s*\{\s*"(items|gifts|shops|enemyDrops|bossRewards)"/u, /keyAreas/u, /"twoWay"/u, /=== GLOBAL ITEM/u, /ITEM AND BOSS LOCATIONS/u, /"ds1tr-hint-data"/u, /"ds1tr-fog-connections"/u];

function nearby(text, needle, other, window = 300) {
  let from = 0;
  for (let hits = 0; hits < 60; hits += 1) {
    const at = text.indexOf(needle, from);
    if (at < 0) return false;
    if (text.slice(Math.max(0, at - window), at + needle.length + window).includes(other)) return true;
    from = at + needle.length;
  }
  return false;
}

/** Findings of one file against the controls of one world. */
function findingsIn(text, controls) {
  const found = [];
  for (const pattern of STRUCTURE) if (pattern.test(text)) found.push(`structure ${pattern}`);
  for (const line of controls.lines) if (text.includes(line)) { found.push(`spoiler line "${line.slice(0, 50)}"`); break; }
  for (const [item, area] of controls.items) if (nearby(text, item, area)) { found.push(`item ${item} next to ${area}`); break; }
  for (const connection of controls.connections) if (nearby(text, connection.fromId, connection.toId, 600) && nearby(text, connection.fromArea, connection.toArea, 600)) { found.push(`connection ${connection.fromId} - ${connection.toId}`); break; }
  return found;
}

async function scan(stateRoot, controls) {
  const findings = [];
  for (const { file, relative } of await readableFiles(stateRoot)) {
    const text = (await readFile(file)).toString('latin1');
    for (const finding of findingsIn(text, controls)) findings.push(`${relative}: ${finding}`);
  }
  return findings;
}

function sample(values, count) {
  if (values.length <= count) return values;
  const step = values.length / count;
  return Array.from({ length: count }, (_, index) => values[Math.floor(index * step)]);
}

/** Opens the world's own sealed artifacts (this test knows the key it gave the backend) and takes the control values from them. */
async function controlsOf(world) {
  const key = world.seedCode.replace(/\s+/gu, '').toUpperCase();
  const open = async (file, kind) => { try { const opened = vault.open(kind, key, await readFile(file)); return opened.ok ? opened.data.toString('utf8') : null; } catch { return null; } };
  const hints = await open(path.join(world.runFolder, 'hints.enc'), 'hints');
  const fog = await open(path.join(world.runFolder, 'fog-connections.enc'), 'fog-connections');
  const spoiler = await open(path.join(world.runFolder, 'spoiler.enc'), 'raw-spoiler');
  const controls = { lines: [], items: [], connections: [], hints: hints ? JSON.parse(hints) : null, fog: fog ? JSON.parse(fog) : null, spoiler };
  if (spoiler) controls.lines = sample(spoiler.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line.length >= 40 && (/Item Lot \d+/u.test(line) || /source location:/u.test(line))), 150);
  if (controls.hints) controls.items = sample(controls.hints.records.filter((record) => record.randomized.area !== record.original.area && record.itemName.length >= 6).map((record) => [record.itemName, record.randomized.area]), 40);
  if (controls.fog) controls.connections = sample(controls.fog.connections.map((connection) => ({ fromId: connection.from.id ?? connection.from.area, toId: connection.to.id ?? connection.to.area, fromArea: connection.from.area, toArea: connection.to.area })), 60);
  return controls;
}

const PATCHES = {
  all: { items: { keyPlacement: 'shuffled', randomizeLordSouls: true } },
  items: { enemies: { enabled: false }, fog: { enabled: false } },
  enemies: { items: { enabled: false }, fog: { enabled: false }, enemies: { randomizeBosses: false } },
  bosses: { items: { enabled: false }, fog: { enabled: false }, enemies: { randomizeRegularEnemies: false } },
  fog: { items: { enabled: false }, enemies: { enabled: false } },
};

/** Generates one world through the real server and returns what the test needs to look at it. */
async function generate({ profile, config, spoilerLog, gamePath }) {
  const stateRoot = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-leak-'));
  const server = await startServer(stateRoot);
  // The v5 profile cannot solve every shuffled-keys layout (FOG_KEY_CONFLICT): it is generated with the defaults.
  const seedCode = seedCodeForProfile(profile, profile === 'ds1tr-gen-v5' ? 'golden-v5-route-search-7' : `leak-${profile}-${config}`, buildSettings(profile === 'ds1tr-gen-v5' ? {} : PATCHES[config]));
  const cleanUp = async () => { await server.stop(); await rm(stateRoot, { recursive: true, force: true }); };
  let result;
  try {
  assert.equal((await server.post('/game/import', { gamePath })).ok, true, 'pristine import');
  assert.equal((await server.post('/world-data/prepare', { gamePath })).ok, true, 'world data');
  const response = await fetch(`${server.url}/runs/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gamePath, seedCode, output: { generateSpoilerLog: spoilerLog } }) });
  result = [...(await response.text()).matchAll(/event: result\ndata: (.*)\n/gu)].map((match) => JSON.parse(match[1])).pop();
  assert.equal(result?.ok, true, `generation ${profile}/${config}: ${result?.code} ${result?.message ?? ''}`);
  } catch (error) { await cleanUp(); throw error; }
  const runFolder = path.join(stateRoot, 'runs', path.relative(path.join(stateRoot, 'runs'), result.packagePath).split(path.sep)[0]);
  return { stateRoot, server, seedCode: result.seedCode, result, runFolder, historyId: result.historyId };
}

const CASES = [
  { profile: 'ds1tr-gen-v7', config: 'all', spoilerLog: true },
  { profile: 'ds1tr-gen-v7', config: 'items', spoilerLog: true },
  { profile: 'ds1tr-gen-v7', config: 'items', spoilerLog: false },
  { profile: 'ds1tr-gen-v7', config: 'enemies', spoilerLog: true },
  { profile: 'ds1tr-gen-v7', config: 'bosses', spoilerLog: true },
  { profile: 'ds1tr-gen-v7', config: 'fog', spoilerLog: true },
  { profile: 'ds1tr-gen-v5', config: 'all', spoilerLog: true },
];

for (const spec of CASES) {
  test(`real world ${spec.profile} / ${spec.config} (spoiler log ${spec.spoilerLog ? 'on' : 'off'}): no spoiler-equivalent plaintext before or after the reveal, the viewer writes no copy, the support bundle is clean`, { skip, timeout: 900_000 }, async (t) => {
    const world = await generate({ ...spec, gamePath: source });
    t.after(async () => { await world.server.stop(); await rm(world.stateRoot, { recursive: true, force: true }); });
    const controls = await controlsOf(world);

    // The controls must be real, or an empty scan proves nothing.
    if (spec.config === 'all' || spec.config === 'items') assert.ok(controls.items.length >= 5, 'item controls were taken from the hint data');
    if (spec.config === 'all' || spec.config === 'fog') assert.ok(controls.connections.length >= 10, 'Fog controls were taken from the connection list');
    if (spec.spoilerLog && spec.config !== 'fog') assert.ok(controls.lines.length >= 5, 'spoiler line controls were taken from the raw spoiler');
    if (!spec.spoilerLog) assert.equal(controls.spoiler, null, 'no raw spoiler exists when the spoiler log is off');

    // BEFORE the reveal: nothing readable anywhere in the application's folders, the package metadata and the logs.
    assert.deepEqual(await scan(world.stateRoot, controls), [], 'plaintext spoiler-equivalent content before the reveal');
    const status = (await world.server.post('/history/list')).entries.find((entry) => entry.id === world.historyId)?.spoilerIntegrity?.status;
    assert.equal(status, 'UNSPOILED');
    // A world with neither item hints nor Fog has nothing for the Hint Sheet to reveal (its raw spoiler, if any, is gated all the same).
    if (['all', 'items', 'fog'].includes(spec.config)) assert.equal((await world.server.post('/hints/get', { id: world.historyId })).code, 'SPOILER_NOT_REVEALED');
    if (controls.spoiler) assert.equal((await world.server.post('/history/spoiler', { id: world.historyId })).code, 'SPOILER_NOT_REVEALED', 'the raw spoiler is refused before the reveal');
    const bundle = await world.server.post('/support/bundle', { gamePath: source, language: 'en', worldId: world.historyId, summaryText: 'summary', readmeText: 'readme' });
    assert.equal(bundle.ok, true);
    for (const entry of readZip(Buffer.from(bundle.contentBase64, 'base64'))) {
      assert.deepEqual(findingsIn(entry.data.toString('latin1'), controls), [], `${entry.name} in the support bundle`);
      assert.ok(!/\.enc$|key|hints|fog-connections|spoiler|foghost/iu.test(entry.name), `${entry.name} is not an allowlisted bundle entry`);
      assert.ok(!entry.data.includes(KEY) && !entry.data.toString('latin1').includes(KEY.toString('hex')) && !entry.data.toString('latin1').includes(KEY.toString('base64')), 'the key is not in the bundle');
    }
    assert.equal((await world.server.post('/history/list')).entries.find((entry) => entry.id === world.historyId).spoilerIntegrity.status, 'UNSPOILED', 'nothing above marked the world');

    // AFTER the reveal: the data is served from the sealed files, equals what was sealed, and nothing readable is written.
    const filesBefore = (await readableFiles(world.stateRoot)).map((entry) => entry.relative).sort();
    assert.equal((await world.server.post('/spoiler/reveal', { id: world.historyId, surface: 'hints' })).ok, true);
    const hints = await world.server.post('/hints/get', { id: world.historyId });
    assert.equal(hints.ok, true);
    if (controls.hints) assert.deepEqual(hints.document.records, controls.hints.records, 'the Items hints are what was sealed');
    if (controls.fog) assert.deepEqual(hints.fog.connections, controls.fog.connections, 'the Fog connections are what was sealed');
    if (controls.spoiler !== null && controls.spoiler !== undefined) {
      const raw = await world.server.post('/history/spoiler', { id: world.historyId });
      assert.equal(raw.ok && raw.text, controls.spoiler, 'the raw spoiler is what was sealed');
      assert.equal((await world.server.post('/history/artifact', { id: world.historyId, kind: 'raw-spoiler' })).ok, true);
    }
    const hostLog = await world.server.post('/history/artifact', { id: world.historyId, kind: 'fog-host-log' });
    if (spec.config === 'all' || spec.config === 'fog') assert.equal(hostLog.ok, true, 'the FogHost log opens after the reveal');
    const manifest = await world.server.post('/history/artifact', { id: world.historyId, kind: 'run-manifest' });
    assert.ok(manifest.ok && !manifest.text.includes('keyAreas'), 'the manifest is shown without the area of any key');
    const filesAfter = (await readableFiles(world.stateRoot)).map((entry) => entry.relative).sort();
    assert.deepEqual(filesAfter.filter((name) => !filesBefore.includes(name)), [], 'revealing wrote no new file');
    assert.deepEqual(await scan(world.stateRoot, controls), [], 'plaintext spoiler-equivalent content after the reveal');

    // The sealed files are bound to this world: they do not open as another world's data.
    const sealed = path.join(world.runFolder, 'hints.enc');
    const bytes = await readFile(sealed).catch(() => null);
    if (bytes) assert.equal(vault.open('hints', 'DS1TR1-SOME-OTHER-WORLD', bytes).ok, false);
  });
}

test('a combined-only world still applies and restores after its reports were sealed and its manifest rewritten (the package verifies, the game bytes are what the generator wrote)', { skip, timeout: 900_000 }, async (t) => {
  const gameCopy = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-leak-game-'));
  await cp(path.join(source, executableName), path.join(gameCopy, executableName));
  for (const managed of managedRoots) await cp(path.join(source, ...managed.split('/')), path.join(gameCopy, ...managed.split('/')), { recursive: true });
  const world = await generate({ profile: 'ds1tr-gen-v7', config: 'items', spoilerLog: true, gamePath: gameCopy });
  t.after(async () => { await world.server.stop(); await rm(world.stateRoot, { recursive: true, force: true }); await rm(gameCopy, { recursive: true, force: true }); });
  const manifest = JSON.parse(await readFile(world.result.manifestPath, 'utf8'));
  assert.ok(Array.isArray(manifest.sealedAuxiliary) && manifest.sealedAuxiliary.some((file) => file.path === 'randomizer.json'), 'the removed reports are still accounted for');
  assert.ok(!manifest.files.some((file) => ['randomizer.json', 'spoiler.txt', 'cheat-locations.txt'].includes(file.path)));
  const activation = await world.server.post('/game/activate', { gamePath: gameCopy, packagePath: world.result.packagePath });
  assert.equal(activation.ok, true, `Apply: ${activation.code ?? ''} ${activation.message ?? ''}`);
  const restored = await world.server.post('/game/restore', { gamePath: gameCopy });
  assert.equal(restored.ok, true, `Restore: ${restored.code ?? ''}`);
  void mkdir;
});

// Negative control (needs no game): the scanner above must FIND plaintext spoilers when they are there, or an empty result would prove nothing.
test('the scanner finds plaintext spoiler-equivalent content: a spoiler line, an item next to its new place, a connection pair, the structure of the engine reports', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-scanner-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'runs', 'r'), { recursive: true });
  const controls = {
    lines: ['Randomized: Darkroot Garden / Darkroot Basin (m12_00_00_00, Item Lot 1200082)'],
    items: [['Basement Key', 'Firelink Shrine']],
    connections: [{ fromId: 'o5865_0000', toId: 'o1400_0000', fromArea: 'anorlondo_main', toArea: 'depths_gaping' }],
  };
  const files = {
    'spoiler.txt': 'Alluring Skull\n  Randomized: Darkroot Garden / Darkroot Basin (m12_00_00_00, Item Lot 1200082)\n',
    'hints.json': '{"itemName":"Basement Key","randomized":{"area":"Firelink Shrine"}}',
    'fog.log': 'from anorlondo_main o5865_0000 to depths_gaping o1400_0000',
    'randomizer.json': '{"placements":{"items":[{"randomizedLocation":{}}]}}',
    'keys.json': '{"keyAreas":{"basement_key":"depths"}}',
  };
  for (const [name, text] of Object.entries(files)) await writeFileForScan(path.join(root, 'runs', 'r', name), text);
  await writeFileForScan(path.join(root, 'runs', 'r', 'clean.log'), `Basement Key is a key item.\n${'a catalog line about something else. '.repeat(30)}\nFirelink Shrine is a bonfire.\n`);
  const findings = await scan(root, controls);
  for (const name of Object.keys(files)) assert.ok(findings.some((finding) => finding.includes(name)), `${name} is found`);
  assert.ok(!findings.some((finding) => finding.includes('clean.log')), 'names that merely appear are not a finding');
});

async function writeFileForScan(file, text) {
  const { writeFile } = await import('node:fs/promises');
  await writeFile(file, text);
}
