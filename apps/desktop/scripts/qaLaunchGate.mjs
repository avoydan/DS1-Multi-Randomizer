// THE LAUNCH GATE of the QA tooling (docs/RELEASE_GATE.md, "The launch gate"). Build-time and QA tooling only: nothing here ships in the application.
//
// Every QA tool that starts the application starts it HERE and nowhere else. The gate exists because of the E06 incident: a driver ran three starts 1.2 s apart, although the agreed protocol was
// at least 90 seconds between any two starts, and a start was called PASSED although the application had ended its backend by force. The rules are in the code, not in the discipline of a driver:
//
//   * ONE LEDGER of every start, in one fixed place (the repository's own QA state folder, found from the location of this file, never from an argument or the working directory). A different
//     driver, a different experiment, a different folder of the application or of its user data all write to, and are judged by, the same ledger.
//   * AT LEAST 90 SECONDS (MIN_GAP_MS) since the previous attempt has ENDED, measured here, waited here. No function of the gate takes a shorter gap, and no tool has an option for one.
//   * NO START while: a STOP file exists; an incident is open; an earlier attempt is not known to have ended completely (and the owner has not resolved the incident that names it); the ledger
//     is damaged or shorter than it was; the security product's log shows an analysis of the previous attempt that was never reported finished (the stop signal) or is still in progress; the user data folder is still in use; the same
//     experiment already had its one start.
//   * EVERY ATTEMPT IS IDENTIFIED: the executable (path, size, SHA-256), the full argument list, the user data folder, the temp folder, the Chromium log of THIS start (its own file) and the
//     process id; later notes add what the application reports about itself (backend id, child process ids, the debugging port it was given).
//   * THE DEBUGGING PORT is chosen by the application's own network stack (`--remote-debugging-port=0`) and read from the file Chromium writes; a driver never picks a number. This removes
//     collisions between numbers picked by drivers. It is not claimed to remove every conflict.
//   * AN ATTEMPT ENDS ONLY WHEN IT IS CONCLUDED: a driver reports the end and whether the complete end was confirmed. An attempt that is not concluded, or concluded as incomplete, blocks every
//     later start until the owner resolves its incident.
//
// The gate starts no process but the application it is asked to start, lists no processes and kills nothing.
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, createReadStream, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { listIncidents, openIncident } from './qaIncidents.mjs';
import { ANALYSIS_TIMEOUT_MS, ANALYSIS_TIMEOUT_TEXT, attemptScope, defaultSecurityLogs, describeAnalysed, securitySnapshot } from './qaSecurityLog.mjs';

/** The least time between the complete end of one attempt and the start of the next. A constant: there is no parameter, option or environment variable that changes it. */
export const MIN_GAP_MS = 90_000;
/** How long the conclusion of an attempt waits for the security product to report the end of the scans it started (read from its log every few seconds): until the detector's own limit has passed for each of them. */
const SCAN_POLL_MS = 5_000;
export const SCAN_SETTLE_MS = ANALYSIS_TIMEOUT_MS + SCAN_POLL_MS;
const WATCH_INTERVAL_MS = 2_000;

export const GATE_FILES = Object.freeze({ ledger: 'launch-ledger.jsonl', state: 'launch-gate-state.json', mutex: 'launch-gate.mutex', stop: 'LAUNCH-STOP.json' });
/** STOP files that block every start: the gate's own, and the system-stall STOP of a session in a folder next to it. Session files of other names lock only their own session tools. */
const STOP_NAMES = new Set([GATE_FILES.stop, 'SYSTEM-STALL-STOP.json']);
/** The arguments the gate sets itself; a driver that passes one of them is refused (it would pick a port, a log file or a data folder behind the gate's back). */
const OWNED_ARGUMENTS = /^--(remote-debugging-port|user-data-dir|log-file|enable-logging)(=|$)/u;
/**
 * The executables the packaged product consists of: its main executable and the helper programs it starts. A single-file Portable build unpacks them into a folder of the temp folder and starts
 * them there, so an analysis of one of these names inside the temp folder of an attempt is an analysis of that attempt (qaSecurityLog.mjs, "WHICH FILES BELONG TO AN ATTEMPT").
 */
/** The name of the application's default user data folder under %APPDATA% (what a start without arguments uses). */
export const DEFAULT_USER_DATA_NAME = 'ds1-triple-randomizer-desktop';
export const PRODUCT_EXECUTABLES = Object.freeze(['DS1 Multi Randomizer.exe', 'FogHost.exe', 'DsrDataTool.exe']);
/** Outcome classes that are a suspicion about the machine, not about the application: they also write the STOP file. */
const SYSTEM_LEVEL = new Set(['SUSPECTED_SYSTEM_STALL', 'SUSPECTED_PROCESS_START_STALL', 'SECURITY_SANDBOX_SIGNAL']);

export class LaunchRefused extends Error {
  constructor(refusals) {
    super(['The launch gate refused to start the application:', ...refusals.map((entry) => `  [${entry.code}] ${entry.text}`), '  Nothing was started, nothing was deleted, and no process was stopped.'].join('\n'));
    this.name = 'LaunchRefused';
    this.refusals = refusals;
  }
}

const iso = (ms) => new Date(ms).toISOString();
const pad = (value) => String(value).padStart(2, '0');
const stamp = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`; };

/** The ledger is JSON lines. A line that does not parse is counted as damage: a damaged record never unlocks anything. */
export function foldLedger(text) {
  const attempts = new Map();
  let records = 0;
  let damaged = 0;
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    if (!line.trim()) continue;
    records += 1;
    let record;
    try { record = JSON.parse(line); } catch { damaged += 1; continue; }
    if (!record || typeof record.id !== 'string' || typeof record.r !== 'string') { damaged += 1; continue; }
    if (!attempts.has(record.id)) attempts.set(record.id, { id: record.id, begin: null, spawned: null, spawnFailed: null, end: null, notes: [] });
    const attempt = attempts.get(record.id);
    if (record.r === 'begin') attempt.begin = record;
    else if (record.r === 'spawned') attempt.spawned = record;
    else if (record.r === 'spawn-failed') attempt.spawnFailed = record;
    else if (record.r === 'end') attempt.end = record;
    else if (record.r === 'external') attempt.external = record; // the last record of an id is the one that counts (its end, once it is known)
    else attempt.notes.push(record);
  }
  return { attempts: [...attempts.values()], records, damaged };
}

/** 'concluded' (the complete end was confirmed), 'not-started' (the process was never created), 'incomplete' (ended, but the complete end was not confirmed) or 'open' (no end on record). */
export function attemptState(attempt) {
  if (attempt.external) return 'concluded'; // not a start by the gate: it only counts for the gap
  if (attempt.end) return attempt.end.complete === true ? 'concluded' : 'incomplete';
  if (attempt.spawnFailed) return 'not-started';
  return 'open';
}

/** The attempts an incident names: `evidence.launchId`, or `evidence.launchIds` of a driver that ended abnormally with several of them. */
const namedBy = (incident) => [incident.evidence?.launchId, ...(Array.isArray(incident.evidence?.launchIds) ? incident.evidence.launchIds : [])].filter((value) => typeof value === 'string');

const lastTimeOf = (attempt) => Math.max(...[attempt.begin?.at, attempt.spawned?.at, attempt.spawnFailed?.at, attempt.end?.at, attempt.external?.at].map((value) => Date.parse(value ?? '')).filter(Number.isFinite), 0);

/**
 * The decision, as a pure function of what is on record. `refusals` is every reason not to start at all; `waitMs` is how long the gap still has to run when there is none.
 * An attempt that is open or incomplete is released only by a RESOLVED incident that names it (`evidence.launchId`): the owner's decision, recorded by the incident tool, never by the gate.
 */
export function evaluateGate({ ledger, state = null, incidents = [], stopMarkers = [], nowMs, experiment = null }) {
  const refusals = [];
  for (const marker of stopMarkers) refusals.push({ code: 'stop-file', text: `a STOP file exists: ${marker}. Only the owner clears it.` });
  for (const incident of incidents.filter((entry) => entry.status === 'open')) refusals.push({ code: 'open-incident', text: `incident ${incident.id} is unresolved (${incident.classification ?? incident.kind}): ${incident.summary}` });
  if (ledger.damaged > 0) refusals.push({ code: 'ledger-damaged', text: `${ledger.damaged} record(s) of the launch ledger cannot be read; a damaged record never unlocks a start` });
  if (state && Number.isInteger(state.records) && ledger.records < state.records) refusals.push({ code: 'ledger-truncated', text: `the launch ledger has ${ledger.records} record(s) but ${state.records} were written` });
  const released = new Set(incidents.filter((entry) => entry.status === 'resolved').flatMap(namedBy));
  for (const attempt of ledger.attempts) {
    const stateOf = attemptState(attempt);
    if ((stateOf === 'open' || stateOf === 'incomplete') && !released.has(attempt.id)) {
      refusals.push({ code: stateOf === 'open' ? 'attempt-open' : 'attempt-incomplete', text: `attempt ${attempt.id} (${attempt.begin?.tool ?? 'unknown tool'}, process ${attempt.spawned?.pid ?? 'not recorded'}) ${stateOf === 'open' ? 'has no end on record' : 'ended without a confirmed complete end'}; the owner resolves the incident that names it` });
    }
  }
  if (experiment !== null && ledger.attempts.some((attempt) => attempt.begin?.experiment === experiment)) refusals.push({ code: 'experiment-already-started', text: `experiment "${experiment}" already had its one start` });
  const referenceMs = Math.max(0, Date.parse(state?.lastAt ?? '') || 0, ...ledger.attempts.map(lastTimeOf));
  if (referenceMs > nowMs + 5_000) refusals.push({ code: 'clock-behind-ledger', text: `the clock (${iso(nowMs)}) is earlier than the last record of the ledger (${iso(referenceMs)})` });
  const waitMs = referenceMs === 0 ? 0 : Math.max(0, referenceMs + MIN_GAP_MS - nowMs);
  return { refusals, waitMs, referenceMs };
}

/**
 * The starts an application's own start-up log holds: one per ELECTRON_BOOT line, with the time of its last line and whether it recorded the end of its own quit. Lines that are not JSON
 * or carry no time are skipped.
 */
export function startupSessions(text) {
  const sessions = [];
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    if (!line.trim()) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    const at = Date.parse(entry?.t ?? '');
    if (!Number.isFinite(at)) continue;
    if (entry.p === 'ELECTRON_BOOT' && entry.s === 'START') sessions.push({ bootMs: at, lastMs: at, quit: false });
    const current = sessions.at(-1);
    if (!current) continue;
    current.lastMs = Math.max(current.lastMs, at);
    if (entry.p === 'APP_QUIT' && entry.s === 'DONE') current.quit = true;
  }
  return sessions;
}

/** SHA-256 and size of a file, streamed. */
export function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    let bytes = 0;
    const stream = createReadStream(file);
    stream.on('data', (chunk) => { bytes += chunk.length; hash.update(chunk); });
    stream.on('end', () => resolve({ sha256: hash.digest('hex'), bytes }));
    stream.on('error', reject);
  });
}

/**
 * A DETACHED start: not in the job object that Node puts its ordinary children in (a child in that job is killed when the driver exits, and then nothing could be left for inspection).
 * This is the only place of the QA tooling that creates the application's process. Exported for the gate's own tests on tiny synthetic processes; no tool calls it (a test guards that).
 */
export function spawnDetachedProcess(command, args = [], env = undefined) {
  const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: false, ...(env ? { env } : {}) });
  const exited = new Promise((resolve) => { child.once('exit', (code, signal) => resolve({ code, signal })); child.once('error', (error) => resolve({ error: String(error) })); });
  return { pid: child.pid, exited, exitCode: () => child.exitCode, unref: () => child.unref() };
}

/** The port Chromium was given, from the file it writes into the user data folder; null until it exists. */
export function readDevToolsPort(userData) {
  try { const port = Number(readFileSync(path.join(userData, 'DevToolsActivePort'), 'utf8').split(/\r?\n/u)[0]); return Number.isInteger(port) && port > 0 ? port : null; } catch { return null; }
}

function stopMarkersIn(stateFolder) {
  const found = [];
  const look = (folder) => { for (const name of STOP_NAMES) { const file = path.join(folder, name); if (existsSync(file)) found.push(file); } };
  look(stateFolder);
  let names = [];
  try { names = readdirSync(stateFolder, { withFileTypes: true }); } catch { /* no folder yet: no marker */ }
  for (const entry of names) if (entry.isDirectory()) look(path.join(stateFolder, entry.name));
  return found;
}

/**
 * A gate over explicit folders and injectable time, hashing, spawning and log reading. For tests. The tools use `productionLaunchGate()`, which takes no argument at all.
 */
export function createLaunchGate({ stateFolder, incidentsFolder, clock = () => Date.now(), sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), spawnProcess = spawnDetachedProcess, hashFile = sha256File, securityLogs = defaultSecurityLogs(), readSecurity = securitySnapshot, watch = true, report = () => {}, productExecutables = [], defaultUserData = null }) {
  if (!stateFolder || !incidentsFolder) throw new Error('a launch gate needs its state folder and the incidents folder (there is no default: a gate that can be pointed elsewhere by an omitted argument is no gate)');
  const files = { ledger: path.join(stateFolder, GATE_FILES.ledger), state: path.join(stateFolder, GATE_FILES.state), mutex: path.join(stateFolder, GATE_FILES.mutex), stop: path.join(stateFolder, GATE_FILES.stop) };
  const watchers = new Map();

  const readLedger = () => { try { return foldLedger(readFileSync(files.ledger, 'utf8')); } catch (error) { if (error && error.code === 'ENOENT') return foldLedger(''); throw error; } };
  const readState = () => { try { return JSON.parse(readFileSync(files.state, 'utf8')); } catch { return null; } };
  /** One record, on the disk before the next step: a crash keeps what was done. */
  function append(record) {
    mkdirSync(stateFolder, { recursive: true });
    const handle = openSync(files.ledger, 'a');
    try { writeSync(handle, `${JSON.stringify(record)}\n`); fsyncSync(handle); } finally { closeSync(handle); }
    const previous = readState();
    writeFileSync(files.state, `${JSON.stringify({ schema: 1, records: (Number.isInteger(previous?.records) ? previous.records : readLedger().records - 1) + 1, lastAt: record.at }, null, 2)}\n`);
  }
  function writeStop(details) {
    mkdirSync(stateFolder, { recursive: true });
    try { writeFileSync(files.stop, `${JSON.stringify({ schema: 1, at: iso(clock()), ...details, note: 'absolute STOP: nothing else is started; only the owner clears this file' }, null, 2)}\n`, { flag: 'wx' }); } catch { /* the first STOP stays as it is */ }
  }
  async function judge(experiment) {
    return evaluateGate({ ledger: readLedger(), state: readState(), incidents: await listIncidents(incidentsFolder), stopMarkers: stopMarkersIn(stateFolder), nowMs: clock(), experiment });
  }
  /**
   * A start of the application that this ledger did not make (a start by hand, from the Start menu or a shortcut): seen in the application's OWN start-up log of its default user data folder,
   * the only place such a start leaves a trace the gate can read as text. Only the last start in that log is looked at. null when there is no default folder, no log, or the last start is
   * an attempt of this ledger. A start with another user data folder leaves no trace here and is not seen.
   */
  function outsideStart() {
    if (!defaultUserData) return null;
    let text;
    try { text = readFileSync(path.join(defaultUserData, 'logs', 'startup.log'), 'utf8'); } catch { return null; }
    const last = startupSessions(text).at(-1);
    if (!last) return null;
    const folder = path.resolve(defaultUserData).toLowerCase();
    const ledger = readLedger();
    const ours = ledger.attempts.some((attempt) => attempt.begin?.userData && path.resolve(attempt.begin.userData).toLowerCase() === folder
      && Date.parse(attempt.begin.at) - 5_000 <= last.bootMs && (!attempt.end || Date.parse(attempt.end.at) + 5_000 >= last.bootMs));
    if (ours) return null;
    const startedAt = iso(last.bootMs);
    return { startedAt, endedAt: iso(last.lastMs), lastMs: last.lastMs, quitRecorded: last.quit, running: !last.quit && existsSync(path.join(defaultUserData, 'lockfile')), known: ledger.attempts.some((attempt) => attempt.external?.kind === 'application-start-outside-gate' && attempt.external.startedAt === startedAt) };
  }
  /** Writes a start that was not made by the gate to the ledger, so that the gap counts from its end. */
  function appendExternal(fields) {
    const id = fields.id ?? `X-${stamp(clock())}-${randomBytes(2).toString('hex')}`;
    append({ r: 'external', id, at: fields.endedAt ?? fields.startedAt, ...fields, id });
    return id;
  }
  /**
   * The turn of a start: every refusal of the gate (STOP files, incidents, attempts without a confirmed end, the security product's log about the previous attempt, an application running
   * outside the gate) and then the gap. Used by a launch of the application and by a start that only counts for the gap. Returns when the start may be made; throws LaunchRefused otherwise.
   */
  async function waitForTurn({ experiment = null, tool, extraRefusals = () => [] }) {
    for (let round = 0; ; round += 1) {
      await nameBlockingAttempts();
      const outside = outsideStart();
      if (outside && !outside.running && !outside.known) appendExternal({ kind: 'application-start-outside-gate', source: 'detected', startedAt: outside.startedAt, endedAt: outside.endedAt, quitRecorded: outside.quitRecorded, detail: 'a start of the application in its default user data folder that no attempt of this ledger made (read from the application\'s own start-up log)' });
      const verdict = await judge(experiment);
      const refusals = [...verdict.refusals, ...extraRefusals()];
      if (outside?.running) refusals.push({ code: 'application-running-outside-gate', text: `the application is running in its default user data folder and this ledger did not start it (started ${outside.startedAt}); close it, then wait for the gap` });
      if (refusals.length > 0) throw new LaunchRefused(refusals);
      const security = await previousAttemptSecurity();
      if (security) {
        // The stop signal is a system-level class and writes the STOP file; an analysis that is only still in progress blocks through its incident, as it does at the conclusion of an attempt.
        if (security.custody) writeStop({ class: 'SECURITY_SANDBOX_SIGNAL', launchId: security.previous.id, summary: security.problems.join('; ') });
        await openIncident(incidentsFolder, {
          ...(security.custody ? { kind: 'security-sandbox-signal', classification: 'SECURITY_SANDBOX_SIGNAL' } : { kind: 'attempt-not-concluded', classification: 'ATTEMPT_NOT_CONCLUDED' }),
          summary: security.problems.join('; '), stage: tool, runId: experiment, processes: [{ role: 'application', pid: security.previous.spawned.pid }], evidence: { launchId: security.previous.id, ledger: files.ledger },
        }, new Date(clock())).catch(() => undefined);
        throw new LaunchRefused(security.problems.map((text) => ({ code: 'security-log', text })));
      }
      if (verdict.waitMs <= 0) return;
      if (round >= 3) throw new LaunchRefused([{ code: 'gap-not-reached', text: `the gap of ${MIN_GAP_MS / 1000} s was not reached after waiting for it (the clock or the ledger changed)` }]);
      report(`launch gate: waiting ${Math.ceil(verdict.waitMs / 1000)} s (at least ${MIN_GAP_MS / 1000} s after the end of the previous start)`);
      await sleep(verdict.waitMs);
    }
  }
  function takeMutex(tool) {
    mkdirSync(stateFolder, { recursive: true });
    try { const mutex = openSync(files.mutex, 'wx'); writeSync(mutex, JSON.stringify({ pid: process.pid, tool, at: iso(clock()) })); closeSync(mutex); }
    catch (error) {
      if (error && error.code === 'EEXIST') throw new LaunchRefused([{ code: 'gate-busy', text: `another launch is being prepared, or a driver ended inside the gate (${files.mutex}). Look at the ledger, make sure nothing is starting, then remove that file by hand.` }]);
      throw error;
    }
  }
  /** An attempt that blocks and that no incident names yet gets one, so that the owner has something to resolve. Opened once per attempt. */
  async function nameBlockingAttempts() {
    const incidents = await listIncidents(incidentsFolder);
    const named = new Set(incidents.flatMap(namedBy));
    for (const attempt of readLedger().attempts) {
      const stateOf = attemptState(attempt);
      if ((stateOf !== 'open' && stateOf !== 'incomplete') || named.has(attempt.id)) continue;
      await openIncident(incidentsFolder, {
        kind: 'attempt-not-concluded', classification: 'ATTEMPT_NOT_CONCLUDED',
        summary: `attempt ${attempt.id} of ${attempt.begin?.tool ?? 'an unknown tool'} ${stateOf === 'open' ? 'has no end on record (its driver did not conclude it)' : 'ended without a confirmed complete end'}`,
        stage: attempt.begin?.tool ?? null, runId: attempt.begin?.experiment ?? null,
        processes: attempt.spawned ? [{ role: 'application', pid: attempt.spawned.pid }] : [],
        evidence: { launchId: attempt.id, ledger: files.ledger, userData: attempt.begin?.userData ?? null, chromiumLog: attempt.begin?.chromiumLog ?? null },
      }, new Date(clock()));
    }
  }
  /**
   * The security product's log about the previous attempt, read once more before the next start (an entry can reach the log after the attempt was concluded): an analysis in the state TIMEOUT
   * there (a scan that was started and not reported finished within the detector's limit) is a STOP; an analysis that is still PENDING refuses the start; each opens an incident that names the attempt. Unreadable logs refuse nothing and prove nothing. An attempt whose incident the owner has
   * RESOLVED is not judged again: the log never changes, and the owner's decision about it is the last word.
   */
  async function previousAttemptSecurity() {
    const previous = readLedger().attempts.filter((attempt) => attempt.spawned && attempt.begin).at(-1);
    if (!previous) return null;
    if ((await listIncidents(incidentsFolder)).some((entry) => entry.status === 'resolved' && namedBy(entry).includes(previous.id))) return null;
    const snapshot = readSecurity({ logs: securityLogs, executable: previous.begin.executable, scope: previous.begin.scan ?? null, sinceMs: Date.parse(previous.begin.at), nowMs: clock() });
    if (!snapshot.available) return null;
    const problems = [];
    const late = snapshot.scans.timeout ?? [];
    const custody = late.length > 0;
    if (custody) problems.push(`the security product never reported the end of its analysis of attempt ${previous.id} (state TIMEOUT): scan ${late.map((entry) => entry.id).join(', ')} of ${describeAnalysed(late[0])}, started ${late[0].at}, has no "finished" entry in its detection log`);
    if (!custody && (snapshot.scans.pending?.length ?? 0) > 0) problems.push(`the security product's analysis of attempt ${previous.id} is still in progress (state PENDING: scan ${snapshot.scans.pending.map((entry) => entry.id).join(', ')})`);
    return problems.length > 0 ? { previous, problems, custody } : null;
  }
  function startWatch(id, executable, scope, sinceMs, logFolder) {
    if (!watch || !securityLogs?.detections) return null;
    try {
      const flag = new SharedArrayBuffer(8);
      const worker = new Worker(new URL('./qaSecurityWatch.mjs', import.meta.url), { workerData: { file: securityLogs.detections, sandboxFile: securityLogs.autosandbox ?? null, executable, scope, sinceMs, stopFile: files.stop, launchId: id, flag, intervalMs: WATCH_INTERVAL_MS, watchFile: logFolder ? path.join(logFolder, `${id}-security-watch.jsonl`) : null } });
      worker.on('error', () => undefined);
      worker.unref();
      const entry = { view: new Int32Array(flag), worker };
      watchers.set(id, entry);
      return entry;
    } catch { return null; }
  }
  function stopWatch(id) {
    const entry = watchers.get(id);
    if (!entry) return false;
    watchers.delete(id);
    const seen = Atomics.load(entry.view, 0) === 1;
    Atomics.store(entry.view, 1, 1);
    Atomics.notify(entry.view, 1);
    return seen;
  }

  return {
    files,
    /** What the gate would decide now, without starting, waiting or writing anything. */
    async status(experiment = null) {
      const verdict = await judge(experiment);
      const outside = outsideStart();
      const refusals = [...verdict.refusals, ...(outside?.running ? [{ code: 'application-running-outside-gate', text: `the application is running in its default user data folder and this ledger did not start it (started ${outside.startedAt})` }] : [])];
      const waitMs = outside && !outside.running && !outside.known ? Math.max(verdict.waitMs, outside.lastMs + MIN_GAP_MS - clock(), 0) : verdict.waitMs;
      return { ...verdict, refusals, waitMs, outsideStart: outside, minGapMs: MIN_GAP_MS, ledgerFile: files.ledger };
    },

    /**
     * A start that is NOT a launch of the application by the gate but counts for the gap all the same: a headless development Electron of a test, a test program of the installer. It waits for
     * its turn exactly as a launch does, runs `run`, and writes the beginning and the end to the ledger (the beginning first, so that a run that never returns still counts).
     */
    async external({ tool, kind, detail = null } = {}, run) {
      if (!tool || !kind || typeof run !== 'function') throw new Error('an external start needs the tool that makes it, its kind and the function that makes it');
      takeMutex(tool);
      try {
        await waitForTurn({ tool });
        const startedAt = iso(clock());
        const id = appendExternal({ tool, kind, source: 'tool', startedAt, endedAt: null, detail });
        let result; let failure = null;
        try { result = await run(); } catch (error) { failure = error; }
        appendExternal({ id, tool, kind, source: 'tool', startedAt, endedAt: iso(clock()), detail, ...(failure ? { error: String(failure).slice(0, 300) } : {}) });
        if (failure) throw failure;
        return result;
      } finally {
        try { unlinkSync(files.mutex); } catch { /* already gone */ }
      }
    },

    /** When the gate began the last start of the application in this user data folder (ms), or null. Lines of the folder's start-up log written before that belong to an earlier session. */
    sessionStartMs(userData) {
      const folder = path.resolve(userData).toLowerCase();
      const at = Date.parse(readLedger().attempts.filter((attempt) => attempt.begin?.userData && path.resolve(attempt.begin.userData).toLowerCase() === folder).at(-1)?.begin?.at ?? '');
      return Number.isFinite(at) ? at : null;
    },

    /** Writes down a start somebody made outside the tools (the Setup, an uninstaller, a start by hand), so that the gap counts from its end. Declared, not measured. */
    recordExternal({ kind, startedAt = null, endedAt, detail = null, tool = 'declared' } = {}) {
      if (!kind || !Number.isFinite(Date.parse(endedAt ?? ''))) throw new Error('a declared start needs its kind and the time it ended (ISO 8601)');
      if (Date.parse(endedAt) > clock() + 5_000) throw new Error('a declared start cannot end in the future');
      return appendExternal({ tool, kind, source: 'declared', startedAt: startedAt ?? endedAt, endedAt: new Date(Date.parse(endedAt)).toISOString(), detail });
    },

    /**
     * Starts the application once. Waits for the gap here. Throws LaunchRefused when a start is not allowed.
     * request: { tool, executable, userData, experiment?, purpose?, args?, cdp? (default true), logFolder? (a Chromium log of this start is written there), reuseUserData?, env?, plain? }
     *
     * `plain: true` is the start a person makes: the executable gets NO argument at all (no user data folder, no debugging port, no Chromium log), so the application uses its own default user
     * data folder. `userData` is then that default folder, named by the driver, and the gate uses it only for its own checks (the lock of a running application, an earlier start in it). Every
     * rule of the gate applies unchanged: the ledger, the gap, the STOP files, the incidents, the security product's log.
     */
    async launch(request) {
      const { tool, executable, userData, experiment = null, purpose = null, args = [], logFolder = null, reuseUserData = false, env = undefined, plain = false } = request ?? {};
      const cdp = plain ? false : (request?.cdp ?? true);
      if (!tool || typeof tool !== 'string') throw new Error('a launch needs the name of the tool that asks for it');
      if (!executable || !path.isAbsolute(executable) || !existsSync(executable)) throw new Error(`a launch needs an existing executable with an absolute path (got "${executable}")`);
      if (!userData || !path.isAbsolute(userData)) throw new Error('a launch needs the user data folder of this start (an absolute path)');
      if (plain && (args.length > 0 || logFolder || request?.cdp === true)) throw new Error('a plain start passes no argument to the application: it takes no args, no debugging port and no Chromium log');
      const owned = args.find((argument) => OWNED_ARGUMENTS.test(String(argument)));
      if (owned) throw new Error(`"${owned}" is set by the launch gate itself (the data folder, the debugging port and the Chromium log of a start are not a driver's choice)`);
      takeMutex(tool);
      try {
        await waitForTurn({ experiment, tool, extraRefusals: () => [
          ...(existsSync(path.join(userData, 'lockfile')) ? [{ code: 'user-data-in-use', text: `the user data folder still has the lock of a running application: ${userData}` }] : []),
          ...(!reuseUserData && readLedger().attempts.some((attempt) => attempt.begin?.userData === userData) ? [{ code: 'user-data-reused', text: `the user data folder was used by an earlier start: ${userData}` }] : []),
        ] });
        const beganMs = clock();
        const id = `L-${stamp(beganMs)}-${randomBytes(2).toString('hex')}`;
        const identity = await hashFile(executable);
        const chromiumLog = logFolder ? path.join(logFolder, `${id}-chromium.log`) : null;
        if (logFolder) mkdirSync(logFolder, { recursive: true });
        const finalArgs = plain ? [] : [`--user-data-dir=${userData}`, ...(cdp ? ['--remote-debugging-port=0'] : []), ...(chromiumLog ? ['--enable-logging=file', `--log-file=${chromiumLog}`, '--v=1'] : []), ...args.map(String)];
        const environment = env ?? process.env;
        // The files of this attempt, for the detector: the executable, its application folder when it is started from one, and what is unpacked into the temp folder it is started with
        // under one of the attempt's executable names. A driver cannot widen or narrow this: it is derived from what is started and from the product's own list.
        const scan = attemptScope({ executable, appFolder: existsSync(path.join(path.dirname(executable), 'resources')) ? path.dirname(executable) : null, tempFolders: [environment.TMP, environment.TEMP].filter(Boolean), names: productExecutables });
        append({ r: 'begin', id, at: iso(beganMs), tool, experiment, purpose, driverPid: process.pid, executable, exeSha256: identity.sha256, exeBytes: identity.bytes, args: finalArgs, userData, temp: environment.TEMP ?? environment.TMPDIR ?? null, chromiumLog, cdp: cdp ? 'dynamic' : 'none', ...(plain ? { plain: true } : {}), scan });
        const watcher = startWatch(id, executable, scan, beganMs, logFolder);
        const callBeganMs = clock();
        let child;
        try { child = spawnProcess(executable, finalArgs, env); }
        catch (error) { stopWatch(id); append({ r: 'spawn-failed', id, at: iso(clock()), error: String(error).slice(0, 300) }); throw error; }
        const launchCallMs = clock() - callBeganMs;
        if (!Number.isInteger(child.pid)) { stopWatch(id); append({ r: 'spawn-failed', id, at: iso(clock()), error: 'the process was not created (no process id)' }); throw new Error(`the application could not be started: ${executable}`); }
        append({ r: 'spawned', id, at: iso(clock()), pid: child.pid, launchCallMs });
        return {
          id, pid: child.pid, executable, scan, userData, chromiumLog, experiment, tool, launchCallMs, launchBeganAtMs: callBeganMs,
          exited: child.exited, exitCode: child.exitCode, unref: child.unref,
          /** The debugging port the application was given, or null while Chromium has not written it yet. */
          cdpPort: () => (cdp ? readDevToolsPort(userData) : null),
          /** True as soon as the watching thread has seen an analysis of this start run into TIMEOUT (a scan started in the security product's detection log without a reported end; no file is read by this call). A PENDING analysis is not a signal. */
          securitySignal: () => (watcher ? Atomics.load(watcher.view, 0) === 1 : false),
        };
      } finally {
        try { unlinkSync(files.mutex); } catch { /* already gone */ }
      }
    },

    /** Adds what became known about a running attempt (the backend's process id, the debugging port, the ids of its child processes). */
    note(attempt, fields) { append({ r: 'note', id: attempt.id, at: iso(clock()), ...fields }); },

    /**
     * Ends an attempt on record. `complete` is the driver's own confirmation that everything the attempt started has ended; the gate adds what the security product's log says and can only
     * make the answer stricter. An attempt that is not complete gets an incident that names it (the driver's own details, or a plain one), and a system-level outcome also writes the STOP file.
     * @returns { complete, reasons, incidentId, security }
     */
    async conclude(attempt, { complete, outcome, summary = '', details = {}, incident = null, leftRunning = [] } = {}) {
      const watched = stopWatch(attempt.id);
      const sinceMs = attempt.launchBeganAtMs ?? clock();
      let security = readSecurity({ logs: securityLogs, executable: attempt.executable, scope: attempt.scan ?? null, sinceMs, nowMs: clock() });
      const reasons = [];
      const timedOut = (snapshot) => snapshot.available && (snapshot.scans.timeout?.length ?? 0) > 0;
      const pending = (snapshot) => snapshot.available && (snapshot.scans.pending?.length ?? 0) > 0;
      let custody = watched || timedOut(security);
      if (complete === true && !custody && pending(security)) {
        // The product is still working on this start (a scan it started has no reported end yet: PENDING): its end is waited for here, inside the time that has to pass anyway
        // before a next start. An analysis that is not completed in that time has run into TIMEOUT by then.
        for (let waited = 0; waited < SCAN_SETTLE_MS && !custody && pending(security); waited += SCAN_POLL_MS) {
          await sleep(SCAN_POLL_MS);
          security = readSecurity({ logs: securityLogs, executable: attempt.executable, scope: attempt.scan ?? null, sinceMs, nowMs: clock() });
          if (!security.available) break;
          custody = custody || timedOut(security);
        }
      }
      if (custody) reasons.push(`${ANALYSIS_TIMEOUT_TEXT}${timedOut(security) ? `: scan ${security.scans.timeout.map((entry) => `${entry.id}${entry.match ? ` of ${describeAnalysed(entry)}` : ''}`).join(', ')}` : ''}`);
      if (!custody && pending(security)) reasons.push(`the security product's analysis of this start was still in progress (state PENDING: scan ${security.scans.pending.map((entry) => entry.id).join(', ')}) when the attempt was concluded`);
      if (complete !== true) reasons.push('the driver did not confirm the complete end of the attempt');
      const completeFinal = reasons.length === 0;
      const outcomeClass = custody ? 'SECURITY_SANDBOX_SIGNAL' : outcome;
      let incidentId = null;
      if (!completeFinal) {
        const base = custody
          ? { kind: 'security-sandbox-signal', classification: 'SECURITY_SANDBOX_SIGNAL', summary: reasons[0] }
          : (incident ?? { kind: 'attempt-not-concluded', classification: 'ATTEMPT_NOT_CONCLUDED', summary: `attempt ${attempt.id}: ${reasons.join('; ')}` });
        if (SYSTEM_LEVEL.has(base.classification)) writeStop({ class: base.classification, launchId: attempt.id, summary: base.summary });
        const opened = await openIncident(incidentsFolder, {
          ...base, stage: base.stage ?? attempt.tool, runId: base.runId ?? attempt.experiment,
          processes: base.processes ?? [{ role: 'application', pid: attempt.pid }, ...leftRunning.filter((entry) => entry.pid !== attempt.pid)],
          evidence: { ...(base.evidence ?? {}), launchId: attempt.id, ledger: files.ledger, userData: attempt.userData, chromiumLog: attempt.chromiumLog },
        }, new Date(clock()));
        incidentId = opened.id;
      }
      append({
        r: 'end', id: attempt.id, at: iso(clock()), complete: completeFinal, outcome: outcomeClass, summary: String(summary).slice(0, 500), reasons, incidentId, leftRunning, details,
        security: { available: security.available, reason: security.reason ?? null, scansStarted: security.scans.started, analyses: security.scans.analyses ?? [], pending: security.scans.pending ?? [], timeout: security.scans.timeout ?? [], scansOpen: security.scans.open, autosandboxEntries: security.autosandbox.entries, autosandboxLastResult: security.autosandbox.last },
      });
      return { complete: completeFinal, reasons, incidentId, custody, outcome: outcomeClass, security };
    },
  };
}

/**
 * The gate of this repository: its state folder is found from the location of this file. It takes NO argument, so no tool can point it at another ledger, another clock or another gap.
 */
export function productionLaunchGate() {
  const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const stateFolder = path.join(repository, '.workspace', 'final-qa');
  // The application's default user data folder (what a start by hand uses): where the gate looks for a start it did not make.
  const defaultUserData = process.env.APPDATA ? path.join(process.env.APPDATA, DEFAULT_USER_DATA_NAME) : null;
  return createLaunchGate({ stateFolder, incidentsFolder: path.join(stateFolder, 'incidents'), report: (line) => console.log(line), productExecutables: PRODUCT_EXECUTABLES, defaultUserData });
}
