import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, statSync, writeFileSync, writeSync } from 'node:fs';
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
      ...(durationMs !== undefined ? { ms: durationMs } : {}), ...fields,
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

export interface FirstRunInfo { firstRun: boolean; reasons: string[]; userDataExisted: boolean }

interface InstallState { version: string; executable: string; executableSize: number; executableMtimeMs: number }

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
export function markStartComplete(userDataDir: string, version: string): void {
  try { writeFileSync(stateFile(userDataDir), JSON.stringify(currentState(version))); } catch { /* optional */ }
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
