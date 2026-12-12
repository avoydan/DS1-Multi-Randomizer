// Packaged-runtime QA of the protected spoiler storage (docs/HINT_SHEET.md, section 11), on a REAL packaged build (release/win-unpacked): the packaged Electron main process makes the
// installation key with the real Windows DPAPI, hands it to the packaged backend over IPC, and a world is generated, revealed, decrypted, restarted, regenerated, applied, restored,
// deleted and cleared. The renderer is asked for the backend address and token through CDP (the same `window.desktop.connection()` the interface uses); everything else is the real API.
// Nothing is published or installed; the user data folder is a temporary one (`--user-data-dir`), never the real application data.
//
// Usage: DS1TR_GOLDEN_GAME_SOURCE=<clean game copy> node apps/desktop/scripts/packagedStorageQa.mjs [<the unpacked app folder, or the Portable executable>]
//
// Run hygiene (docs/INTERNAL_QA.md, "Packaged QA runs"; qaRun.mjs): ONE run at a time (a lock file under .workspace/qa-runs/; a run that did not finish properly keeps it and the next run refuses to
// start until a person has looked at the previous run folder), one log folder per run (.workspace/qa-runs/<runId>/: run.json, results.log, preserved/ with redacted copies of app.log and startup.log,
// written BEFORE the temporary user data folder is touched), an overall time limit (DS1TR_QA_TIMEOUT_MS, default 20 minutes), and no deletion of anything from an unsuccessful run: its user data folder is
// left where it is and named in run.json. Exit codes: 0 pass, 1 fail, 3 refused (lock held or an unresolved incident), 4 time limit, 5 interrupted or crashed, 6 stopped (an incident was opened).
//
// EVERY START GOES THROUGH THE LAUNCH GATE (qaLaunchGate.mjs; docs/RELEASE_GATE.md, "The launch gate"): the restart in the middle of this run is a second start and waits at least 90 seconds after the
// complete end of the first one; a backend that had to be ended by force is a FAILED check; an end that is not confirmed stops the run with an incident.
//
// The application is started DETACHED and this script NEVER kills it (qaAppControl.mjs, docs/RELEASE_GATE.md): it asks it to close itself and waits for its process to end. An application that does not end,
// or one that is still running when this script times out, is crashed or is interrupted, is LEFT RUNNING for inspection: an incident (the persistent STOP lock) names its process id and the script ends by itself.
import { cp, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CloseBlockedError, browserSocketOf, closeControlled } from './qaAppControl.mjs';
import { MIN_GAP_MS, SCAN_SETTLE_MS, productionLaunchGate } from './qaLaunchGate.mjs';
import { createRealIo, waitForEnd } from './qaStartClose.mjs';
import { START_LIMITS, describeBackendStop, shutdownFacts } from './qaStartup.mjs';
import { acquireRunLock, appendResultLine, createRunRecord, describeKeyInspection, finishRunRecord, inspectKeyFile, newRunId, preserveLogs, refusalMessage } from './qaRun.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..', '..');
const unpacked = process.argv[2] ?? path.join(repo, 'apps', 'desktop', 'release', 'win-unpacked');
const source = process.env.DS1TR_GOLDEN_GAME_SOURCE;
if (!source) throw new Error('set DS1TR_GOLDEN_GAME_SOURCE to a clean game copy');
const { buildSettings, seedCodeForProfile } = await import(new URL('../../backend/scripts/goldenCompatibility.mjs', import.meta.url));
const { executableName, managedRoots } = await import(new URL('../../backend/dist/core/gameState.js', import.meta.url));

const results = [];
let runFolderPath = null;
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail });
  const line = `${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`;
  console.log(line);
  if (runFolderPath) appendResultLine(runFolderPath, line);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A folder (win-unpacked) or the path of a single executable (the Portable build).
const executable = path.resolve(/\.exe$/iu.test(unpacked) ? unpacked : path.join(unpacked, (await readdir(unpacked)).find((name) => /\.exe$/iu.test(name) && !/uninstall|elevate/iu.test(name))));

// One run at a time, before anything is created or copied.
const qaRoot = path.join(repo, '.workspace', 'qa-runs');
const incidentsFolder = path.join(repo, '.workspace', 'final-qa', 'incidents');
const runId = newRunId();
const startedAt = new Date().toISOString();
const lock = await acquireRunLock(qaRoot, { runId, pid: process.pid, startedAt }, { incidentsFolder });
if (!lock.ok) {
  console.error(refusalMessage(lock));
  process.exit(3);
}
const { folder: runFolder } = await createRunRecord(qaRoot, runId, {
  startedAt, mode: /\.exe$/iu.test(unpacked) ? 'single-executable' : 'unpacked-folder', executable: path.basename(executable), node: process.version, qaProcess: process.pid,
});
runFolderPath = runFolder;
console.log(`QA run ${runId}; logs: ${runFolder}`);

let userData = null;
let gameCopy = null;
/** The application process this run started (and only that one), as the launch gate's attempt: { id, pid, exited, exitCode(), unref(), cdpPort(), securitySignal() }. It is never killed. */
let currentChild = null;
/** The attempts whose end is on record in the launch gate's ledger, and the incident the gate opened for one whose end was not complete. */
const concludedAttempts = new Set();
let stopIncident = null;
let refusedByGate = false;
const gate = productionLaunchGate();
const io = createRealIo({ gate, tool: 'packaged-storage-qa', executable, userDataRoot: os.tmpdir(), logFolder: runFolder });
class StopRun extends Error {}
let concluded = false;
/** Writes the end of the run once: the preserved logs first, then run.json, then the lock (only a normal PASS or FAIL releases it). Never deletes anything. */
async function conclude(status, detail = {}) {
  if (concluded) return;
  concluded = true;
  const preserved = userData ? await preserveLogs(userData, runFolder) : { saved: [], skipped: [] };
  await finishRunRecord(runFolder, {
    status, endedAt: new Date().toISOString(), checks: results.length, failed: results.filter((entry) => !entry.ok).length, preserved,
    userDataFolder: userData ?? undefined, userDataKept: status !== 'passed', ...detail,
  }).catch(() => undefined);
  await lock.release(status);
}
/** An application this run started that is not known to have ended is LEFT RUNNING: an incident names it (nothing else would remember its id) and its handle is released so that this script can end. */
async function leaveForInspection(kind, why) {
  // An attempt whose end is not on record: still running, or ended without this run having confirmed and recorded it.
  const running = currentChild && !concludedAttempts.has(currentChild.id) ? currentChild : null;
  if (!running) return null;
  concludedAttempts.add(running.id);
  const summary = `${why}; the application it started is left ${running.exitCode() === null ? 'running for inspection' : 'as it ended, without a confirmed complete end'}`;
  // The launch gate records the end of the attempt as NOT complete and opens the incident that names it: no later start until the owner resolves it.
  const verdict = await gate.conclude(running, {
    complete: false, outcome: kind, summary,
    incident: { kind, summary, stage: 'packaged-storage-qa', runId, processes: [{ role: 'qa-driver', pid: process.pid }, { role: 'application', pid: running.pid }], evidence: incidentEvidence() },
  }).catch(() => null);
  const incident = verdict?.incidentId ? { id: verdict.incidentId } : null;
  if (incident) stopIncident = incident;
  running.unref();
  const line = `LEFT FOR INSPECTION  application ${running.pid}${incident ? `; incident ${incident.id} (${kind}): QA is locked until the owner resolves it` : '; THE INCIDENT COULD NOT BE OPENED, the attempt stays unconcluded in the launch ledger and blocks every later start'}; this script kills nothing`;
  console.error(line);
  appendResultLine(runFolder, line);
  return incident ?? { id: null };
}
function incidentEvidence() {
  return { runFolder, runRecord: path.join(runFolder, 'run.json'), resultsLog: path.join(runFolder, 'results.log'), userDataFolders: userData ? [userData] : [] };
}
async function abort(status, exitCode, why) {
  console.error(`QA run ${status}: ${why}`);
  await leaveForInspection(status === 'timeout' ? 'driver-timeout' : 'driver-crashed', `the QA run ${status} (${why})`);
  await conclude(status, { reason: why });
  process.exit(exitCode);
}
// The default covers the two waits at the launch gate and the two confirmed ends of this run on top of the work itself.
const timeoutMs = Number(process.env.DS1TR_QA_TIMEOUT_MS) > 0 ? Number(process.env.DS1TR_QA_TIMEOUT_MS) : 20 * 60 * 1000 + 2 * (MIN_GAP_MS + SCAN_SETTLE_MS + START_LIMITS.endConfirmMs);
setTimeout(() => { void abort('timeout', 4, `the time limit of ${timeoutMs} ms was reached`); }, timeoutMs).unref();
process.on('SIGINT', () => { void abort('interrupted', 5, 'SIGINT'); });
process.on('SIGTERM', () => { void abort('interrupted', 5, 'SIGTERM'); });
process.on('uncaughtException', (error) => { void abort('crashed', 5, `uncaught exception: ${String(error).slice(0, 300)}`); });
process.on('unhandledRejection', (error) => { void abort('crashed', 5, `unhandled rejection: ${String(error).slice(0, 300)}`); });

userData = await mkdtemp(path.join(path.resolve(process.env.DS1TR_QA_USERDATA_ROOT ?? os.tmpdir()), 'ds1tr-packaged-'));
gameCopy = await mkdtemp(path.join(process.env.DS1TR_QA_WORKSPACE_ROOT ?? os.tmpdir(), 'ds1tr-packaged-game-'));
await finishRunRecord(runFolder, { userDataFolder: userData });
await cp(path.join(source, executableName), path.join(gameCopy, executableName));
for (const managed of managedRoots) await cp(path.join(source, ...managed.split('/')), path.join(gameCopy, ...managed.split('/')), { recursive: true });

/** One start, through the launch gate: it waits for the gap, refuses a start that is not allowed (LaunchRefused), and gives the application a debugging port of its own choosing. */
async function launch() {
  const child = await gate.launch({ tool: 'packaged-storage-qa', executable, userData, logFolder: runFolder, reuseUserData: true, purpose: 'packaged storage QA' });
  currentChild = child;
  appendResultLine(runFolder, `LAUNCHED  application ${child.pid} attempt ${child.id} userData ${userData} chromiumLog ${child.chromiumLog}`);
  for (let attempt = 0; attempt < 200; attempt += 1) {
    await sleep(500);
    // The stop signal of the security product's log: nothing more is asked of the application or of the machine.
    if (child.securitySignal()) throw new StopRun('the security product\'s analysis of the executable under test was not confirmed as ended within 60 s (state TIMEOUT: "Sandboxing" without "no custody")');
    if (child.exitCode() !== null) throw new Error(`the packaged application ended by itself (exit code ${child.exitCode()}) before it came up`);
    const debugPort = child.cdpPort();
    if (debugPort === null) continue;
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

/** A controlled close of the application this run started: the request goes through its own endpoint and nothing is killed. An application that does not end raises CloseBlockedError and is left running. */
async function stop(child, connection = null) {
  if (concludedAttempts.has(child.id)) return;
  if (child.exitCode() === null) {
    const result = await closeControlled({ handle: child, browserSocket: () => browserSocketOf(child.cdpPort()) });
    check('the application ended after a controlled close request', result.asked && result.closed, result.closed ? `${result.ms} ms${result.asked ? '' : '; the request was not confirmed as delivered'}` : `NOT ENDED within the limit; process ${child.pid} is left running`);
    if (!result.closed) throw new CloseBlockedError(child.pid, result.ms);
  }
  // What the application says about its own end (its log is complete now), then the end of its backend and of its other processes, by their own ids. Nothing is listed and nothing is ended.
  const facts = shutdownFacts(await io.readStartupLog(userData));
  const backendStop = describeBackendStop(facts);
  check('the backend stopped on request by itself with exit code 0 (not ended by force)', backendStop.ok, backendStop.detail);
  check('the application recorded no failure', facts.failures.length === 0, [...new Set(facts.failures.map((entry) => entry.p))].join(', '));
  const pids = [...new Set([...(facts.backendPid !== null ? [facts.backendPid] : []), ...facts.processes.map((entry) => entry.pid)])].filter((pid) => pid !== child.pid);
  const end = await waitForEnd({ io, userData, connection, pids });
  const complete = end.pending.length === 0 && facts.backendPid !== null;
  const why = end.pending.length > 0 ? end.pending.map((entry) => entry.text).join(', ') : facts.backendPid === null ? 'the backend process id is not in the startup log, so its end cannot be confirmed' : '';
  check('the complete end of the application was confirmed (its backend and its other processes are gone)', complete, complete ? `${pids.length} process id(s) checked, ${end.ms} ms` : why);
  concludedAttempts.add(child.id);
  const summary = complete ? 'the application ended completely after a controlled close' : `the application's main process ended, but the complete end was not confirmed: ${why}`;
  const verdict = await gate.conclude(child, {
    complete, outcome: complete ? 'ENDED' : 'ATTEMPT_NOT_CONCLUDED', summary, details: { backendPid: facts.backendPid, backendStop: facts.backendStop, processes: facts.processes, pending: end.pending.map((entry) => entry.text) },
    incident: complete ? null : { kind: 'attempt-not-concluded', classification: 'ATTEMPT_NOT_CONCLUDED', summary, stage: 'packaged-storage-qa', runId, evidence: incidentEvidence() },
  });
  if (verdict.incidentId) stopIncident = { id: verdict.incidentId };
  // The gate's answer is the final one: it also reads the security product's log, and it can only be stricter than this run's own.
  if (!verdict.complete) throw new StopRun(`the end of attempt ${child.id} is not complete (${verdict.reasons.join('; ')}); incident ${verdict.incidentId}`);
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
  // The application writes the key file and reads it back BEFORE it starts the backend, and this point is reached only after the backend is listening: no waiting for the file. What was found is reported as it is.
  const keyInspection = await inspectKeyFile(keyFile);
  const keyText = keyInspection.text;
  check('the installation key file exists and holds only a DPAPI-wrapped key', keyInspection.status === 'present' && /electron-safeStorage/u.test(keyText) && !/"key"/u.test(keyText), describeKeyInspection(keyInspection));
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
  await stop(child, connection);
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

  await stop(child, connection);
} catch (error) {
  check('the QA run completed', false, String(error));
  if (error && error.name === 'LaunchRefused') refusedByGate = true;
  // A failure with an attempt whose end is not on record yet (an error in the middle, an application that never came up): one controlled close and one confirmation of its end; an application that does not
  // end is left running, not killed. After a stop (a blocked close, the stop signal, an unconfirmed end) nothing more is asked of the application.
  if (currentChild && !concludedAttempts.has(currentChild.id) && !(error instanceof CloseBlockedError) && !(error instanceof StopRun)) await stop(currentChild).catch(() => undefined);
} finally {
  // The game copy is only a copy of the clean game: it always goes. The user data folder (the application's own state, logs included) is deleted only after a clean PASS; otherwise it stays.
  await rm(gameCopy, { recursive: true, force: true }).catch(() => undefined);
}
const failed = results.filter((entry) => !entry.ok);
// An application that is still running at the end did not close in control: it is left for inspection, which is a STOP (an incident), not an ordinary failure.
const left = await leaveForInspection(currentChild?.securitySignal() ? 'security-sandbox-signal' : 'close-blocked', currentChild?.securitySignal() ? 'the security product\'s analysis of the executable under test was not confirmed as ended within 60 s (state TIMEOUT: "Sandboxing" without "no custody")' : 'the application did not end, or its complete end was not confirmed, after a controlled close request');
const stopped = left !== null || stopIncident !== null;
if (stopIncident?.id) { const line = `INCIDENT  ${stopIncident.id}; QA is locked until the owner resolves it`; console.error(line); appendResultLine(runFolder, line); }
console.log(failed.length === 0 && !stopped ? `RESULT: PASS (${results.length} checks)` : `RESULT: ${stopped ? 'STOP' : 'FAIL'} (${failed.length} of ${results.length})`);
const finalStatus = failed.length === 0 && !stopped ? 'passed' : stopped ? 'stopped' : 'failed';
await conclude(finalStatus);
if (finalStatus === 'passed') await rm(userData, { recursive: true, force: true }).catch(() => undefined);
else console.log(`The user data folder of this run was kept: ${userData}`);
process.exitCode = finalStatus === 'passed' ? 0 : stopped ? 6 : refusedByGate ? 3 : 1;
void stat;
