// Bookkeeping for one packaged-QA run (apps/desktop/scripts/packagedStorageQa.mjs): a lock against parallel runs, a log folder per run, and the application's own logs preserved before the temporary
// user data folder is deleted. It starts no process and touches nothing outside the folders it is given (docs/INTERNAL_QA.md, "Packaged QA runs").
//
// Rules, from the owner's QA-hardening decision of 2026-12-10:
//   * one packaged run at a time: the lock is a file created exclusively; a run that did not finish properly leaves it in place and the next run REFUSES to start until a person has looked at the
//     previous run's folder and removed the lock by hand. The lock is never cleared automatically and no process is ever killed because of it (a process id can be reused by Windows);
//   * every run has its own folder `<root>/<runId>/` with `run.json` (status), `results.log` (one line per check, written as it happens, so a crash keeps what was done) and `preserved/`;
//   * `app.log` and `startup.log` are copied (redacted, size-capped) into `preserved/` BEFORE the user data folder is deleted, on PASS, FAIL, timeout and exception. The whole user data folder is never
//     archived, and a copy that would contain spoiler-bearing text is not written at all;
//   * existing run folders and diagnostic material are never deleted by this code.
import { randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { mkdir, open, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { openIncidents, refusalText } from './qaIncidents.mjs';

export const LOCK_FILE_NAME = 'packaged-qa.lock';
export const PRESERVED_LOGS = ['logs/app.log', 'logs/startup.log'];
const MAX_LOG_BYTES = 2 * 1024 * 1024;

/** The same markers the QA uses to detect spoiler-bearing plaintext. */
export const SPOILER_MARKERS = /"randomizedLocation"|"placements"\s*:\s*\{\s*"(items|gifts|shops|enemyDrops|bossRewards)"|keyAreas|"twoWay"|=== GLOBAL ITEM|ITEM AND BOSS LOCATIONS|"ds1tr-hint-data"|"ds1tr-fog-connections"/u;

const pad = (value) => String(value).padStart(2, '0');

/** `qa-20261210T200203Z-9f3a`: sortable, unambiguous (UTC), unique enough for one machine. */
export function newRunId(now = new Date(), suffix = randomBytes(2).toString('hex')) {
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  return `qa-${stamp}-${suffix}`;
}

export const runFolder = (root, runId) => path.join(root, runId);

/**
 * Takes the lock or reports who holds it. Never removes an existing lock: a lock that is still there means the previous run did not finish properly (or is still running).
 * @returns {Promise<{ ok: true, release: (status: string) => Promise<void> } | { ok: false, lockFile: string, held: object | null }>}
 */
export async function acquireRunLock(root, run, { incidentsFolder } = {}) {
  // The persistent STOP lock comes first: an unresolved incident refuses the run before anything is created (docs/RELEASE_GATE.md). A driver passes the folder explicitly; there is no default.
  if (incidentsFolder) {
    const incidents = await openIncidents(incidentsFolder);
    if (incidents.length > 0) return { ok: false, lockFile: null, held: null, incidents };
  }
  await mkdir(root, { recursive: true });
  const lockFile = path.join(root, LOCK_FILE_NAME);
  const content = JSON.stringify({ runId: run.runId, pid: run.pid, startedAt: run.startedAt, runFolder: runFolder(root, run.runId) }, null, 2);
  let handle;
  try {
    handle = await open(lockFile, 'wx');
  } catch (error) {
    if (error && error.code === 'EEXIST') {
      let held = null;
      try { held = JSON.parse(await readFile(lockFile, 'utf8')); } catch { /* unreadable: still a lock */ }
      return { ok: false, lockFile, held };
    }
    throw error;
  }
  try { await handle.writeFile(content); } finally { await handle.close(); }
  return {
    ok: true,
    /** Releases the lock only for a run that ended normally (`passed` or `failed`) and only if the lock is still this run's. Any other ending (`stopped`, `interrupted`, `crashed`) keeps it. */
    async release(status) {
      if (status !== 'passed' && status !== 'failed') return;
      try {
        const current = JSON.parse(await readFile(lockFile, 'utf8'));
        if (current.runId === run.runId) await unlink(lockFile);
      } catch { /* already gone or not ours: leave it */ }
    },
  };
}

export function refusalMessage(refusal) {
  if (refusal.incidents?.length > 0) return refusalText(refusal.incidents);
  const held = refusal.held;
  return [
    'Packaged QA refused to start: another run is in progress, or the previous run did not finish properly.',
    held ? `  previous run: ${held.runId} (started ${held.startedAt}, process ${held.pid}); its folder: ${held.runFolder}` : '  the lock file could not be read.',
    `  lock file: ${refusal.lockFile}`,
    '  Look at the previous run folder (run.json, results.log, preserved/), make sure no application process of that run is still alive, then delete the lock file by hand and start again.',
    '  Nothing was started, nothing was deleted, and no process was stopped.',
  ].join('\n');
}

async function writeJsonAtomic(file, value) {
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temporary, file);
}

/** Creates the run folder and `run.json` (status `running`). */
export async function createRunRecord(root, runId, details) {
  const folder = runFolder(root, runId);
  await mkdir(path.join(folder, 'preserved'), { recursive: true });
  const record = { schema: 1, runId, status: 'running', ...details };
  await writeJsonAtomic(path.join(folder, 'run.json'), record);
  return { folder, record };
}

export async function finishRunRecord(folder, patch) {
  const file = path.join(folder, 'run.json');
  let record = {};
  try { record = JSON.parse(await readFile(file, 'utf8')); } catch { /* rewritten from the patch alone */ }
  await writeJsonAtomic(file, { ...record, ...patch });
}

/** Synchronous on purpose: a line is on the disk before the next step starts, so a crash or a kill keeps everything that was done. */
export const appendResultLine = (folder, line) => appendFileSync(path.join(folder, 'results.log'), `${line}\n`);

/** Redaction of what a log must never carry into the preserved copy: tokens, keys, long hexadecimal values (hashes, keys), long base64 runs. */
export function redactLog(text) {
  return text
    .replace(/("(?:[A-Za-z0-9_-]*(?:token|key|secret|password|authorization)[A-Za-z0-9_-]*)"\s*:\s*)"[^"]*"/giu, '$1"[redacted]"')
    .replace(/((?:X-DS1TR-Token|DS1TR_API_TOKEN|DS1TR_DEV_SPOILER_KEY|authorization)\s*[:=]\s*)\S+/giu, '$1[redacted]')
    .replace(/\b[0-9a-f]{32,}\b/giu, '[redacted-hex]')
    .replace(/[A-Za-z0-9+/_-]{48,}={0,2}/gu, '[redacted-long-value]');
}

async function readTail(file) {
  const info = await stat(file);
  const handle = await open(file, 'r');
  try {
    const length = Math.min(info.size, MAX_LOG_BYTES);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, info.size - length);
    return { text: buffer.toString('utf8'), truncated: info.size > MAX_LOG_BYTES };
  } finally { await handle.close(); }
}

/**
 * Copies the application's own logs out of the user data folder into the run folder, redacted. Best effort and never throws: whatever could not be copied is listed with the reason.
 * Locked or missing files are reported, not retried forever; a copy whose redacted text still carries spoiler markers is not written.
 */
export async function preserveLogs(userData, folder, files = PRESERVED_LOGS) {
  const saved = [];
  const skipped = [];
  for (const relative of files) {
    const source = path.join(userData, ...relative.split('/'));
    try {
      const { text, truncated } = await readTail(source);
      const redacted = redactLog(text);
      if (SPOILER_MARKERS.test(redacted)) { skipped.push({ file: relative, reason: 'spoiler-bearing text; not copied' }); continue; }
      const target = path.join(folder, 'preserved', relative.replace(/[\\/]/gu, '__'));
      await writeFile(target, `${truncated ? '[older part omitted: only the last 2 MiB is kept]\n' : ''}${redacted}`);
      saved.push(relative);
    } catch (error) {
      skipped.push({ file: relative, reason: error && error.code === 'ENOENT' ? 'not there' : `unreadable (${error && error.code ? error.code : 'error'})` });
    }
  }
  return { saved, skipped };
}

/** Errors that mean "another program has the file open right now" (a scanner, an indexer). The only ones worth a retry; everything else is a verdict. */
const SHARING_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);
const defaultPause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads the installation key file of a run and says EXACTLY what it found: present, missing, empty or unreadable (with the error code). The application makes this file, writes it atomically and
 * reads it back BEFORE it starts the backend (electron/spoilerKey.ts, main.ts), and a test only gets to this point after the backend is listening, so a file that is missing or empty here is a
 * finding, never something to wait for: it is reported at once. Only a sharing violation is retried (bounded) and every error seen is returned, even when a later attempt succeeded.
 * An earlier version swallowed every error and printed "0 bytes" for a missing, an empty and a locked file alike.
 */
export async function inspectKeyFile(file, { attempts = 10, delayMs = 500, pause = defaultPause, read = readFile } = {}) {
  const sharingErrors = [];
  let lastCode = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const text = await read(file, 'utf8');
      const info = await stat(file).catch(() => null);
      const base = { bytes: Buffer.byteLength(text), text, attempts: attempt, sharingErrors, modified: info ? info.mtime.toISOString() : null };
      return text.length === 0 ? { ...base, status: 'empty' } : { ...base, status: 'present' };
    } catch (error) {
      const code = error && error.code ? String(error.code) : 'ERROR';
      lastCode = code;
      if (code === 'ENOENT') return { status: 'missing', code, bytes: 0, text: '', attempts: attempt, sharingErrors, siblings: await readdir(path.dirname(file)).catch(() => null) };
      if (!SHARING_CODES.has(code)) return { status: 'unreadable', code, bytes: 0, text: '', attempts: attempt, sharingErrors };
      sharingErrors.push(code);
      if (attempt < attempts) await pause(delayMs);
    }
  }
  return { status: 'unreadable', code: lastCode, bytes: 0, text: '', attempts, sharingErrors };
}

/** One line for a result log. Never contains the file's text. */
export function describeKeyInspection(result) {
  const lock = result.sharingErrors.length ? `, ${result.sharingErrors.length} sharing error(s) on the way: ${[...new Set(result.sharingErrors)].join('/')}` : '';
  if (result.status === 'present') return `${result.bytes} bytes${lock}`;
  if (result.status === 'empty') return `the file EXISTS but is EMPTY (0 bytes, modified ${result.modified})${lock}`;
  if (result.status === 'missing') return `the file is MISSING (ENOENT); the folder holds: ${result.siblings ? (result.siblings.join(', ') || 'nothing') : 'unknown (no such folder)'}`;
  return `the file could not be read: ${result.code} after ${result.attempts} attempt(s)${lock}`;
}

