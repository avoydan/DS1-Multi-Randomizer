// Start / close cycles of a packaged build with the Challenge Overlay OFF (docs/RELEASE_GATE.md, stage 2). It needs no game files.
//
// Usage: node apps/desktop/scripts/startCloseCycles.mjs [<the unpacked app folder, or the Portable executable>] [--cycles=3]
//
// Each cycle: start the application with a fresh throwaway --user-data-dir, wait until the page asks for the backend address and the backend answers (the time is recorded), check that the installation
// key file exists, ask the application to close itself (CDP Browser.close: the same path as closing the window), and wait for the process to END. The next cycle starts only after the previous process
// has ended and its backend no longer answers. Nothing polls the process table: the only process watched is the one this script started, by its own handle. Nothing is ever killed:
// a close that does not finish within the limit is reported as FAIL (a blocked close is exactly what is being looked for) and the run stops with that process left alone, its id in the log.
//
// Run hygiene is the one of packagedStorageQa.mjs (qaRun.mjs): one run at a time through the lock, one log folder per run under .workspace/qa-runs/, redacted copies of app.log and startup.log preserved,
// the user data folders kept when a run does not pass. Exit codes: 0 pass, 1 fail, 3 refused (lock held), 5 interrupted or crashed.
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireRunLock, appendResultLine, createRunRecord, finishRunRecord, newRunId, preserveLogs, refusalMessage } from './qaRun.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..', '..');
const positional = process.argv.slice(2).filter((argument) => !argument.startsWith('--'));
const cyclesArgument = process.argv.slice(2).find((argument) => argument.startsWith('--cycles='));
const cycles = cyclesArgument ? Math.max(1, Math.min(20, Number(cyclesArgument.slice('--cycles='.length)) || 3)) : 3;
const target = positional[0] ?? path.join(repo, 'apps', 'desktop', 'release', 'win-unpacked');
const READY_LIMIT_MS = 100_000;
const CLOSE_LIMIT_MS = 45_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const executable = /\.exe$/iu.test(target) ? target : path.join(target, (await readdir(target)).find((name) => /\.exe$/iu.test(name) && !/uninstall|elevate/iu.test(name)));

const qaRoot = path.join(repo, '.workspace', 'qa-runs');
const runId = newRunId();
const startedAt = new Date().toISOString();
const lock = await acquireRunLock(qaRoot, { runId, pid: process.pid, startedAt });
if (!lock.ok) { console.error(refusalMessage(lock)); process.exit(3); }
const { folder: runFolder } = await createRunRecord(qaRoot, runId, { startedAt, kind: 'start-close-cycles', cycles, executable: path.basename(executable), node: process.version, qaProcess: process.pid });
console.log(`Start/close cycles ${runId}; logs: ${runFolder}`);
console.log(`Application under test: ${executable}`);

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail });
  const line = `${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`;
  console.log(line);
  appendResultLine(runFolder, line);
};
const metrics = [];
const userDataFolders = [];
let concluded = false;
async function conclude(status, detail = {}) {
  if (concluded) return;
  concluded = true;
  const preserved = [];
  for (const folder of userDataFolders) {
    const target = path.join(runFolder, `cycle-${preserved.length + 1}`);
    await mkdir(path.join(target, 'preserved'), { recursive: true }).catch(() => undefined);
    preserved.push(await preserveLogs(folder, target).catch(() => ({ saved: [], skipped: [] })));
  }
  await finishRunRecord(runFolder, { status, endedAt: new Date().toISOString(), checks: results.length, failed: results.filter((entry) => !entry.ok).length, metrics, preserved, userDataFolders: status === 'passed' ? undefined : userDataFolders, ...detail }).catch(() => undefined);
  await lock.release(status);
}
process.on('SIGINT', () => { void conclude('interrupted', { reason: 'SIGINT' }).then(() => process.exit(5)); });
process.on('uncaughtException', (error) => { void conclude('crashed', { reason: String(error).slice(0, 300) }).then(() => process.exit(5)); });
process.on('unhandledRejection', (error) => { void conclude('crashed', { reason: String(error).slice(0, 300) }).then(() => process.exit(5)); });

const evaluate = (wsUrl, expression) => new Promise((resolve, reject) => {
  const socket = new WebSocket(wsUrl);
  const timer = setTimeout(() => { socket.close(); reject(new Error('CDP timeout')); }, 15_000);
  socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  socket.onmessage = (event) => { const message = JSON.parse(event.data); if (message.id === 1) { clearTimeout(timer); socket.close(); resolve(message.result?.result?.value); } };
  socket.onerror = () => { clearTimeout(timer); reject(new Error('CDP error')); };
});
const closeBrowser = (wsUrl) => new Promise((resolve) => {
  const socket = new WebSocket(wsUrl);
  const timer = setTimeout(() => { socket.close(); resolve(false); }, 10_000);
  socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
  socket.onmessage = () => { clearTimeout(timer); resolve(true); };
  socket.onclose = () => { clearTimeout(timer); resolve(true); };
  socket.onerror = () => { clearTimeout(timer); resolve(false); };
});
const answers = async (url, token) => { try { return (await fetch(`${url}/capabilities`, { headers: { 'X-DS1TR-Token': token }, signal: AbortSignal.timeout(2_000) })).ok; } catch { return false; } };

let stopped = false;
for (let cycle = 1; cycle <= cycles && !stopped; cycle += 1) {
  const userData = await mkdtemp(path.join(process.env.DS1TR_QA_USERDATA_ROOT ?? os.tmpdir(), 'ds1tr-cycle-'));
  userDataFolders.push(userData);
  const debugPort = 9333 + Math.floor(Math.random() * 400);
  const began = Date.now();
  const child = spawn(executable, [`--user-data-dir=${userData}`, `--remote-debugging-port=${debugPort}`], { stdio: 'ignore', detached: false, windowsHide: false });
  const exited = new Promise((resolve) => { child.once('exit', (code, signal) => resolve({ code, signal })); child.once('error', (error) => resolve({ error: String(error) })); });
  let connection = null;
  let browserSocket = null;
  while (Date.now() - began < READY_LIMIT_MS && child.exitCode === null) {
    await sleep(500);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
      const page = targets.find((entry) => entry.type === 'page' && entry.webSocketDebuggerUrl);
      if (page) {
        const value = await evaluate(page.webSocketDebuggerUrl, 'window.desktop && window.desktop.connection()');
        if (value?.apiBase) { connection = value; browserSocket = (await (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).json()).webSocketDebuggerUrl; break; }
      }
    } catch { /* starting */ }
  }
  const readyMs = Date.now() - began;
  check(`cycle ${cycle}: the application started and exposes its backend`, connection !== null && (await answers(connection.apiBase, connection.token)), `${readyMs} ms, process ${child.pid}`);
  if (connection === null) { stopped = true; check(`cycle ${cycle}: the process was left alone for inspection`, true, `process ${child.pid} (exit code ${child.exitCode})`); break; }
  const keyText = await readFile(path.join(userData, 'keys', 'installation-key.json'), 'utf8').catch(() => '');
  check(`cycle ${cycle}: the installation key exists and is DPAPI-wrapped`, /electron-safeStorage/u.test(keyText) && !/"key"/u.test(keyText));
  const capabilities = await (await fetch(`${connection.apiBase}/capabilities`, { headers: { 'X-DS1TR-Token': connection.token } })).json().catch(() => ({}));
  check(`cycle ${cycle}: a public build has no Internal QA`, capabilities.internalQa === false);

  const closeBegan = Date.now();
  const asked = browserSocket ? await closeBrowser(browserSocket) : false;
  const outcome = await Promise.race([exited, sleep(CLOSE_LIMIT_MS).then(() => 'timeout')]);
  const closeMs = Date.now() - closeBegan;
  const ended = outcome !== 'timeout';
  check(`cycle ${cycle}: the application ended after a close request`, asked && ended, ended ? `${closeMs} ms` : `NOT ENDED within ${CLOSE_LIMIT_MS} ms; process ${child.pid} left alone`);
  if (!ended) { stopped = true; metrics.push({ cycle, readyMs, closeMs: null, blockedClose: true, pid: child.pid }); break; }
  await sleep(1_000);
  check(`cycle ${cycle}: the backend no longer answers (no orphan)`, !(await answers(connection.apiBase, connection.token)));
  metrics.push({ cycle, readyMs, closeMs, blockedClose: false });
}

const failed = results.filter((entry) => !entry.ok);
console.log(`Backend start times (ms): ${metrics.map((entry) => entry.readyMs).join(', ')}; close times (ms): ${metrics.map((entry) => entry.closeMs).join(', ')}`);
console.log(failed.length === 0 ? `RESULT: PASS (${results.length} checks, ${cycles} cycles)` : `RESULT: FAIL (${failed.length} of ${results.length})`);
const status = failed.length === 0 ? 'passed' : 'failed';
await conclude(status);
if (status === 'passed') for (const folder of userDataFolders) await rm(folder, { recursive: true, force: true }).catch(() => undefined);
else console.log(`The user data folders of this run were kept: ${userDataFolders.join(', ')}`);
process.exitCode = failed.length === 0 ? 0 : 1;
