// Packaged-runtime QA of the protected spoiler storage (docs/HINT_SHEET.md, section 11), on a REAL packaged build (release/win-unpacked): the packaged Electron main process makes the
// installation key with the real Windows DPAPI, hands it to the packaged backend over IPC, and a world is generated, revealed, decrypted, restarted, regenerated, applied, restored,
// deleted and cleared. The renderer is asked for the backend address and token through CDP (the same `window.desktop.connection()` the interface uses); everything else is the real API.
// Nothing is published or installed; the user data folder is a temporary one (`--user-data-dir`), never the real application data.
//
// Usage: DS1TR_GOLDEN_GAME_SOURCE=<clean game copy> node apps/desktop/scripts/packagedStorageQa.mjs [<the unpacked app folder, or the Portable executable>]
import { spawn } from 'node:child_process';
import { cp, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..', '..');
const unpacked = process.argv[2] ?? path.join(repo, 'apps', 'desktop', 'release', 'win-unpacked');
const source = process.env.DS1TR_GOLDEN_GAME_SOURCE;
if (!source) throw new Error('set DS1TR_GOLDEN_GAME_SOURCE to a clean game copy');
const { buildSettings, seedCodeForProfile } = await import(new URL('../../backend/scripts/goldenCompatibility.mjs', import.meta.url));
const { executableName, managedRoots } = await import(new URL('../../backend/dist/core/gameState.js', import.meta.url));

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const userData = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-packaged-'));
const gameCopy = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-packaged-game-'));
await cp(path.join(source, executableName), path.join(gameCopy, executableName));
for (const managed of managedRoots) await cp(path.join(source, ...managed.split('/')), path.join(gameCopy, ...managed.split('/')), { recursive: true });
// A folder (win-unpacked) or the path of a single executable (the Portable build).
const executable = /\.exe$/iu.test(unpacked) ? unpacked : path.join(unpacked, (await readdir(unpacked)).find((name) => /\.exe$/iu.test(name) && !/uninstall|elevate/iu.test(name)));
const debugPort = 9333 + Math.floor(Math.random() * 400);

async function launch() {
  const child = spawn(executable, [`--user-data-dir=${userData}`, `--remote-debugging-port=${debugPort}`], { stdio: 'ignore', detached: false, windowsHide: false });
  for (let attempt = 0; attempt < 200; attempt += 1) {
    await sleep(500);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
      const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
      if (page) { const connection = await evaluate(page.webSocketDebuggerUrl, 'window.desktop && window.desktop.connection()'); if (connection?.apiBase) return { child, connection }; }
    } catch { /* starting */ }
  }
  throw new Error('the packaged application did not come up');
}

function evaluate(wsUrl, expression) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    const timer = setTimeout(() => { socket.close(); reject(new Error('CDP timeout')); }, 15000);
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    socket.onmessage = (event) => { const message = JSON.parse(event.data); if (message.id === 1) { clearTimeout(timer); socket.close(); resolve(message.result?.result?.value); } };
    socket.onerror = () => { clearTimeout(timer); reject(new Error('CDP error')); };
  });
}

async function stop(child) {
  await new Promise((resolve) => { const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); killer.on('exit', resolve); });
  await sleep(1500);
}

const api = (connection) => async (route, body = {}) => (await fetch(`${connection.apiBase}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DS1TR-Token': connection.token }, body: JSON.stringify(body) })).json();

let skippedLocked = 0;
/** Chromium keeps a few files locked while the application runs; they are counted, not hidden. */
const readSafely = async (file) => { try { return (await readFile(file)).toString('latin1'); } catch { skippedLocked += 1; return ''; } };

async function walk(directory) {
  const out = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) { const full = path.join(directory, entry.name); if (entry.isDirectory()) out.push(...await walk(full)); else out.push(full); }
  return out;
}
const GAME = /\.(dcx|msb|param|emevd|emeld|bdt|bhd|nfd|tpf|bnd|msgbnd|luabnd|anibnd|hkx|fnt|fev|flver|nvm|mcp|mcg|itl|btl|esd|evd|exe|dll|lua|bin|pak|dat|ldb|log|blob)$/iu;

try {
  let { child, connection } = await launch();
  let call = api(connection);
  check('the packaged application started and exposes its backend', connection.apiBase.startsWith('http://127.0.0.1:'));
  const keyFile = path.join(userData, 'keys', 'installation-key.json');
  let keyText = '';
  for (let attempt = 0; attempt < 10 && keyText === ''; attempt += 1) { keyText = await readFile(keyFile, 'utf8').catch(() => ''); if (keyText === '') await sleep(500); }
  check('the installation key file exists and holds only a DPAPI-wrapped key', /electron-safeStorage/u.test(keyText) && !/"key"/u.test(keyText), `${keyText.length} bytes`);
  const capabilities = await (await fetch(`${connection.apiBase}/capabilities`, { headers: { 'X-DS1TR-Token': connection.token } })).json();
  check('a public build has no Internal QA', capabilities.internalQa === false, JSON.stringify(capabilities));

  const settings = buildSettings({ items: { keyPlacement: 'shuffled', randomizeLordSouls: true } });
  const seedCode = seedCodeForProfile('ds1tr-gen-v7', 'packaged-spoiler-qa', settings);
  check('pristine import', (await call('/game/import', { gamePath: gameCopy })).ok === true);
  check('world data', (await call('/world-data/prepare', { gamePath: gameCopy })).ok === true);
  const generation = await fetch(`${connection.apiBase}/runs/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DS1TR-Token': connection.token }, body: JSON.stringify({ gamePath: gameCopy, seedCode, output: { generateSpoilerLog: true } }) });
  const result = [...(await generation.text()).matchAll(/event: result\ndata: (.*)\n/gu)].map((match) => JSON.parse(match[1])).pop();
  check('generate (v7, items + enemies + bosses + Fog, spoiler log on)', result?.ok === true, result?.code ?? '');
  const canonical = result.seedCode;

  const stateRoot = path.join(userData, 'state');
  const markers = (await call('/history/list')).entries[0];
  check('the world is UNSPOILED and the storage is ready', markers.spoilerIntegrity.status === 'UNSPOILED');
  const refused = await call('/hints/get', { id: markers.id });
  check('hints are refused before the reveal', refused.code === 'SPOILER_NOT_REVEALED');

  // Spoiler-bearing plaintext anywhere in the user data folder (everything the application wrote).
  const listing = (await walk(userData)).filter((file) => !GAME.test(file) && !file.includes(`${path.sep}installs${path.sep}`) && !file.includes(`${path.sep}world-data${path.sep}`));
  const hits = [];
  for (const file of listing) {
    const text = await readSafely(file);
    if (/"randomizedLocation"|"placements"\s*:\s*\{\s*"(items|gifts|shops|enemyDrops|bossRewards)"|keyAreas|"twoWay"|=== GLOBAL ITEM|ITEM AND BOSS LOCATIONS|"ds1tr-hint-data"|"ds1tr-fog-connections"/u.test(text)) hits.push(path.relative(userData, file));
  }
  check('no spoiler-bearing plaintext in the user data folder before the reveal', hits.length === 0, `${listing.length} files scanned, ${skippedLocked} locked Chromium files skipped${hits.length ? `: ${hits.join(', ')}` : ''}`);
  const names = (await walk(stateRoot)).map((file) => path.basename(file));
  check('the sealed artifacts exist', ['hints.enc', 'fog-connections.enc', 'spoiler.enc', 'foghost.log.enc', 'spoiler-integrity.enc'].every((name) => names.includes(name)), names.filter((name) => name.endsWith('.enc')).join(','));
  check('no plaintext reports remain', !names.some((name) => ['hints.json', 'randomizer.json', 'spoiler.txt', 'cheat-locations.txt', 'fog-connections.json', 'foghost.log', 'spoiler-integrity.json'].includes(name)));

  // Reveal and decrypt in the packaged backend.
  const revealed = await call('/spoiler/reveal', { id: markers.id, surface: 'hints' });
  check('reveal records SPOILED with a first-view time', revealed.ok && revealed.integrity.status === 'SPOILED' && /^\d{4}-/u.test(revealed.integrity.firstViewedAt));
  const firstViewed = revealed.integrity.firstViewedAt;
  const hints = await call('/hints/get', { id: markers.id });
  check('Items hints and Fog connections are decrypted', hints.ok && hints.document.records.length > 100 && hints.fog.connections.length > 50, `${hints.document?.records?.length} records, ${hints.fog?.connections?.length} connections`);
  const spoiler = await call('/history/spoiler', { id: markers.id });
  check('the raw spoiler is decrypted', spoiler.ok && spoiler.text.length > 10000);
  const hostLog = await call('/history/artifact', { id: markers.id, kind: 'fog-host-log' });
  check('the FogHost log is decrypted', hostLog.ok);
  const afterReveal = (await walk(userData)).filter((file) => !GAME.test(file) && !file.includes(`${path.sep}installs${path.sep}`) && !file.includes(`${path.sep}world-data${path.sep}`));
  const newHits = [];
  for (const file of afterReveal) { const text = await readSafely(file); if (/"randomizedLocation"|"placements"\s*:\s*\{\s*"(items|gifts|shops|enemyDrops|bossRewards)"|keyAreas|"twoWay"|=== GLOBAL ITEM|"ds1tr-hint-data"/u.test(text)) newHits.push(path.relative(userData, file)); }
  check('revealing wrote no plaintext copy', newHits.length === 0, newHits.join(', '));

  // Restart: the DPAPI key survives, the status and the first-view time persist, the data decrypts again.
  const keyBefore = await readFile(keyFile, 'utf8');
  await stop(child);
  ({ child, connection } = await launch());
  call = api(connection);
  const restarted = (await call('/history/list')).entries[0];
  check('after a restart the status is still SPOILED with the same first-view time', restarted.spoilerIntegrity.status === 'SPOILED' && restarted.spoilerIntegrity.firstViewedAt === firstViewed);
  check('the key file is unchanged by the restart', (await readFile(keyFile, 'utf8')) === keyBefore);
  const again = await call('/hints/get', { id: restarted.id });
  check('after a restart the hints still decrypt (the same DPAPI key)', again.ok && again.document.records.length === hints.document.records.length);

  // Regenerate the same world: same Seed Code, same status, fresh sealed files.
  const regenerated = await fetch(`${connection.apiBase}/runs/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DS1TR-Token': connection.token }, body: JSON.stringify({ gamePath: gameCopy, seedCode: canonical, output: { generateSpoilerLog: true } }) });
  const regeneratedResult = [...(await regenerated.text()).matchAll(/event: result\ndata: (.*)\n/gu)].map((match) => JSON.parse(match[1])).pop();
  const list = (await call('/history/list')).entries;
  check('Regenerate files keeps one entry and the SPOILED status', regeneratedResult?.ok === true && list.length === 1 && list[0].spoilerIntegrity.status === 'SPOILED');
  check('the regenerated world decrypts to the same hints', (await call('/hints/get', { id: list[0].id })).document.records.length === hints.document.records.length);

  // Apply / Restore through the packaged backend on a game copy.
  const activation = await call('/game/activate', { gamePath: gameCopy, packagePath: regeneratedResult.packagePath });
  check('Apply to game verifies the package and applies it', activation.ok === true, activation.code ?? '');
  const restored = await call('/game/restore', { gamePath: gameCopy });
  check('Restore original game', restored.ok === true, restored.code ?? '');

  // Support bundle: no spoiler data, no key.
  const bundle = await call('/support/bundle', { gamePath: gameCopy, language: 'en', worldId: list[0].id, summaryText: 's', readmeText: 'r' });
  const raw = Buffer.from(bundle.contentBase64 ?? '', 'base64').toString('latin1');
  check('the support bundle is built without spoiler data or keys', bundle.ok === true && !/keyAreas|randomizedLocation|\.enc\b/u.test(raw));

  // Deleting the entry and clearing the history keep the record (the ledger outlives them).
  await call('/history/delete', { id: list[0].id });
  await call('/history/clear', { onlyOldProfiles: false });
  const regeneratedAgain = await fetch(`${connection.apiBase}/runs/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DS1TR-Token': connection.token }, body: JSON.stringify({ gamePath: gameCopy, seedCode: canonical, output: { generateSpoilerLog: false } }) });
  await regeneratedAgain.text();
  const afterDelete = (await call('/history/list')).entries[0];
  check('after deleting the entry and clearing the history the same Seed Code is still SPOILED', afterDelete.spoilerIntegrity.status === 'SPOILED' && afterDelete.spoilerIntegrity.firstViewedAt === firstViewed);

  await stop(child);
} catch (error) {
  check('the QA run completed', false, String(error));
} finally {
  await rm(userData, { recursive: true, force: true }).catch(() => undefined);
  await rm(gameCopy, { recursive: true, force: true }).catch(() => undefined);
}
const failed = results.filter((entry) => !entry.ok);
console.log(failed.length === 0 ? `RESULT: PASS (${results.length} checks)` : `RESULT: FAIL (${failed.length} of ${results.length})`);
process.exitCode = failed.length === 0 ? 0 : 1;
void stat;
