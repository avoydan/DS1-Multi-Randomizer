import { createHash } from 'node:crypto';
import { closeSync, createReadStream, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, statSync, writeFileSync, writeSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Crash-resistant startup breadcrumbs (docs/STARTUP_DIAGNOSTICS.md).
 *
 * `<userData>/logs/startup.log` is append-only JSON lines. Every breadcrumb is written, flushed to the disk (fsync) and closed before the call returns, so the last
 * line survives a crash, a killed process and a hard reset of the PC. It records WHEN each stage of the start began and ended, in which process, and how the machine
 * looked at that moment, never anything secret (no settings values, no game paths, no tokens, no environment). It never throws and never blocks on anything but the
 * disk write itself.
 *
 * This module is imported FIRST by the main process, so the first line exists before Electron's `ready`, before any other module of the application is loaded and
 * before any child process exists. `loaderDelayMs` of that first line is the time between the operating system creating the process and the first line of JavaScript:
 * a long value means the executable was held up before our code ran (loader, antivirus, reputation checks).
 */

export type BreadcrumbStatus = 'START' | 'DONE' | 'FAIL' | 'INFO';
export interface BreadcrumbFields { [key: string]: string | number | boolean | null | undefined }

const MAX_BYTES = 512 * 1024;
const startedAtMs = Date.now();
let logFile: string | null = null;
let component = 'main';
const starts = new Map<string, number>();
let context: BreadcrumbFields = {};

/**
 * Fields added to EVERY following breadcrumb of this process (and, through DS1TR_STARTUP_CTX, of the backend): version, kind (setup / portable / unpacked / development) and
 * the short executable hash `exe`. Antivirus and reputation caches work on the identity of the file, so every line says which file it belongs to.
 */
export function setLogContext(fields: BreadcrumbFields): void { context = { ...context, ...fields }; }
export function logContext(): BreadcrumbFields { return { ...context }; }

function resolveUserData(): string {
  // `app.getPath('userData')` is available before `ready`, but this module must work in plain Node (tests, the backend), so it derives the same folder itself when asked.
  const explicit = process.env.DS1TR_USER_DATA;
  if (explicit) return explicit;
  const appData = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'ds1-triple-randomizer-desktop');
}

/** Points the log at a folder (the Electron main process passes `app.getPath('userData')`; the backend inherits DS1TR_USER_DATA). */
export function initStartupLog(userDataDir: string = resolveUserData(), name = 'main'): string {
  component = name;
  logFile = path.join(userDataDir, 'logs', 'startup.log');
  try {
    mkdirSync(path.dirname(logFile), { recursive: true });
    if (existsSync(logFile) && statSync(logFile).size > MAX_BYTES) renameSync(logFile, path.join(path.dirname(logFile), 'startup.previous.log'));
  } catch { /* diagnostics must never stop the application */ }
  return logFile;
}

export function startupLogPath(): string | null { return logFile; }

/** One line, flushed and closed. */
export function breadcrumb(phase: string, status: BreadcrumbStatus = 'INFO', fields: BreadcrumbFields = {}): void {
  if (!logFile) return;
  try {
    const key = `${component}:${phase}`;
    let durationMs: number | undefined;
    if (status === 'START') starts.set(key, Date.now());
    else if ((status === 'DONE' || status === 'FAIL') && starts.has(key)) { durationMs = Date.now() - (starts.get(key) as number); starts.delete(key); }
    const line = JSON.stringify({
      t: new Date().toISOString(), up: Date.now() - startedAtMs, pid: process.pid, c: component, p: phase, s: status,
      ...context, ...(durationMs !== undefined ? { ms: durationMs } : {}), ...fields,
    });
    const handle = openSync(logFile, 'a');
    try { writeSync(handle, `${line}\n`); fsyncSync(handle); } finally { closeSync(handle); }
  } catch { /* never throw from a breadcrumb */ }
}

/** Runs a step and records START / DONE / FAIL around it. */
export async function stage<T>(phase: string, body: () => Promise<T> | T, fields: BreadcrumbFields = {}): Promise<T> {
  breadcrumb(phase, 'START', fields);
  try {
    const result = await body();
    breadcrumb(phase, 'DONE');
    return result;
  } catch (error) {
    breadcrumb(phase, 'FAIL', { error: error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200) });
    throw error;
  }
}

/**
 * What Electron's `process.getSystemMemoryInfo()` returns (kilobytes, from the Windows `GlobalMemoryStatusEx` call). On Windows `swapTotal` is the COMMIT LIMIT
 * (`ullTotalPageFile`: physical memory plus the pagefile) and `swapFree` is the commit still available (`ullAvailPageFile`): the commit actually charged is the difference.
 */
export interface SystemMemoryInfo { total: number; free: number; swapTotal?: number; swapFree?: number }

/**
 * One lightweight snapshot, no WMI and no child process (a single system call). Field meanings (all megabytes):
 *  - `physTotalMB`  installed physical memory;
 *  - `physFreeMB`   physical memory available to a new allocation without paging (free + standby);
 *  - `commitLimitMB` the commit limit (physical memory + pagefile size);
 *  - `commitUsedMB` the commit charge: memory the system has promised to processes (limit - available commit); above `physTotalMB` means the system is relying on the pagefile;
 *  - `commitFreeMB` the commit still available before allocations start to fail;
 *  - `commitPct`    commitUsedMB as a percentage of the limit (not of physical memory);
 *  - `pagefileMB`   commit limit minus physical memory: the size of the pagefile(s) that is counted towards the limit.
 * Without an Electron-provided source (tests, the backend) only the physical figures from `os` are available.
 */
export function memoryFields(read?: () => SystemMemoryInfo): BreadcrumbFields {
  try {
    const info = read ? read() : { total: os.totalmem() / 1024, free: os.freemem() / 1024 };
    const mb = (kilobytes: number): number => Math.round(kilobytes / 1024);
    const fields: BreadcrumbFields = { physTotalMB: mb(info.total), physFreeMB: mb(info.free) };
    if (typeof info.swapTotal === 'number' && typeof info.swapFree === 'number' && info.swapTotal > 0) {
      fields.commitLimitMB = mb(info.swapTotal);
      fields.commitFreeMB = mb(info.swapFree);
      fields.commitUsedMB = mb(info.swapTotal - info.swapFree);
      fields.commitPct = Math.round(((info.swapTotal - info.swapFree) / info.swapTotal) * 100);
      fields.pagefileMB = Math.max(0, mb(info.swapTotal - info.total));
    }
    return fields;
  } catch { return {}; }
}

export type ExecutionKind = 'setup' | 'portable' | 'unpacked' | 'development';

/** What kind of copy is running: the portable launcher sets PORTABLE_EXECUTABLE_DIR; an installed copy has the uninstaller next to it; any other packaged folder is "unpacked". */
export function classifyExecution(input: { packaged: boolean; executable: string; env: NodeJS.ProcessEnv }): ExecutionKind {
  if (!input.packaged) return 'development';
  if (input.env.PORTABLE_EXECUTABLE_DIR) return 'portable';
  const directory = path.dirname(input.executable);
  return existsSync(path.join(directory, 'Uninstall DS1 Multi Randomizer.exe')) ? 'setup' : 'unpacked';
}

/** SHA-256 of a file, streamed (never loaded whole). Resolves null when the file cannot be read. */
export function sha256File(file: string): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const hash = createHash('sha256');
      const stream = createReadStream(file);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('error', () => resolve(null));
      stream.on('end', () => resolve(hash.digest('hex')));
    } catch { resolve(null); }
  });
}

/** The executable's identity as recorded in the first-run marker, when the same path, size and time were hashed before (a Portable start always has a new path). */
export function cachedExecutableSha(userDataDir: string, executable: string): string | null {
  try {
    const previous = JSON.parse(readFileSync(stateFile(userDataDir), 'utf8')) as Partial<InstallState>;
    const now = currentState('');
    if (previous.executable === executable && previous.executableSize === now.executableSize && previous.executableMtimeMs === now.executableMtimeMs && typeof previous.executableSha256 === 'string') return previous.executableSha256;
  } catch { /* none */ }
  return null;
}

export interface FirstRunInfo { firstRun: boolean; reasons: string[]; userDataExisted: boolean }

interface InstallState { version: string; executable: string; executableSize: number; executableMtimeMs: number; executableSha256?: string }

const stateFile = (userDataDir: string): string => path.join(userDataDir, 'install-state.json');

function currentState(version: string): InstallState {
  let size = 0;
  let mtime = 0;
  try { const stat = statSync(process.execPath); size = stat.size; mtime = Math.round(stat.mtimeMs); } catch { /* unreadable: counted as a change */ }
  return { version, executable: process.execPath, executableSize: size, executableMtimeMs: mtime };
}

/**
 * Is this the first start of THIS installation? It compares the marker written at the end of the last complete start with what is running now:
 * no marker (fresh state), another version (first start after an update), another executable path (first start after an install or a move) or another executable file
 * (a reinstall of the same version). The marker is only written when a start has completed, so a start that never finished is still "first" the next time.
 */
export function detectFirstRun(userDataDir: string, version: string): FirstRunInfo {
  const reasons: string[] = [];
  const userDataExisted = existsSync(path.join(userDataDir, 'Local State')) || existsSync(path.join(userDataDir, 'settings.json')) || existsSync(path.join(userDataDir, 'logs', 'app.log'));
  let previous: Partial<InstallState> | null = null;
  try { previous = JSON.parse(readFileSync(stateFile(userDataDir), 'utf8')) as Partial<InstallState>; } catch { previous = null; }
  const now = currentState(version);
  if (!previous) reasons.push('no-marker');
  else {
    if (previous.version !== now.version) reasons.push(`new-version:${String(previous.version)}->${now.version}`);
    if (previous.executable !== now.executable) reasons.push('new-executable-path');
    if (previous.executableSize !== now.executableSize || previous.executableMtimeMs !== now.executableMtimeMs) reasons.push('new-executable-file');
  }
  return { firstRun: reasons.length > 0, reasons, userDataExisted };
}

/** Called once a start has completed. */
export function markStartComplete(userDataDir: string, version: string, executableSha256?: string | null): void {
  try { writeFileSync(stateFile(userDataDir), JSON.stringify({ ...currentState(version), ...(executableSha256 ? { executableSha256 } : {}) })); } catch { /* optional */ }
}

/**
 * How long and how often the heartbeat runs. A release build keeps a short one (4 beats, 5 s apart: 20 seconds, enough to see the process count and the memory/commit
 * right after the start); the extended plan (45 beats, 2 s apart: 90 seconds) is only for explicit diagnostics (`DS1TR_STARTUP_DIAGNOSTICS=1`, development).
 */
export function heartbeatPlan(extended: boolean): { intervalMs: number; maxBeats: number } {
  return extended ? { intervalMs: 2000, maxBeats: 45 } : { intervalMs: 5000, maxBeats: 4 };
}

export interface HeartbeatDependencies {
  /** Extra numbers from the host (Electron: the number of application processes), never anything sensitive. */
  extra?: () => BreadcrumbFields;
  schedule?: (callback: () => void, delayMs: number) => { unref?: () => void } | unknown;
  cancel?: (handle: unknown) => void;
}

/**
 * A small periodic line while the application starts and for a while afterwards, so that a freeze leaves a record of the last moments: how long the process had been
 * alive, its own memory, the machine's free memory and the number of application processes. Bounded: one timer, at most `maxBeats` lines, then it stops itself.
 */
export function startHeartbeat(intervalMs = 2000, maxBeats = 45, dependencies: HeartbeatDependencies = {}): () => void {
  let beats = 0;
  const schedule = dependencies.schedule ?? ((callback: () => void, delay: number) => setInterval(callback, delay));
  const cancel = dependencies.cancel ?? ((handle: unknown) => clearInterval(handle as ReturnType<typeof setInterval>));
  const handle = schedule(() => {
    beats += 1;
    const memory = process.memoryUsage();
    breadcrumb('HEARTBEAT', 'INFO', {
      n: beats, rssMB: Math.round(memory.rss / 1048576), heapMB: Math.round(memory.heapUsed / 1048576),
      sysFreeMB: Math.round(os.freemem() / 1048576), sysTotalMB: Math.round(os.totalmem() / 1048576), ...(dependencies.extra?.() ?? {}),
    });
    if (beats >= maxBeats) cancel(handle);
  }, intervalMs);
  (handle as { unref?: () => void } | undefined)?.unref?.();
  return () => cancel(handle);
}
