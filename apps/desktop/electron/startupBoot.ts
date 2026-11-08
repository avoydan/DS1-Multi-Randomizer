import { app } from 'electron';
import path from 'node:path';
import { statSync } from 'node:fs';
import {
  breadcrumb, cachedExecutableSha, classifyExecution, detectFirstRun, initStartupLog, logContext, memoryFields, setLogContext, sha256File, type BreadcrumbFields,
} from './startupLog.js';

/**
 * The very first module of the main process (imported before everything else, docs/STARTUP_DIAGNOSTICS.md): it opens the startup breadcrumb log, records how long the
 * operating system took to run our first line (`loaderDelayMs`), identifies the executable that is running and decides whether this is the first start of this
 * installation. Nothing here does any work beyond a few stat calls, one system-memory call and one flushed line each.
 *
 * `loaderDelayMs` is `Date.now()` at the first line of this module minus `process.getCreationTime()`. `getCreationTime` is the process object's creation time as
 * Windows reports it (GetProcessTimes, `CreationTime`): the moment the operating system created the process. The first line of JavaScript runs after the executable's
 * image was mapped, its DLLs loaded (ffmpeg, d3dcompiler, vulkan, ...), Electron and Chromium initialised, V8's snapshot and ICU data read, `app.asar` opened and this
 * module loaded. So a large value PROVES that something held the process back AFTER it existed and before our code ran (a DLL or data file load held up, an on-access
 * scan of a file the process opens, memory starvation, a stalled disk). It does NOT measure anything BEFORE the process object exists: the click, the shell's reputation
 * check (SmartScreen), a scan that must finish before Windows creates the process, the portable launcher's extraction. A small value therefore does not prove that
 * nothing was held up; the harness measures that part from the outside (launch -> process creation).
 */
export const userDataDir = app.getPath('userData');
initStartupLog(userDataDir, 'main');
const firstJsAtMs = Date.now();
const created = typeof process.getCreationTime === 'function' ? process.getCreationTime() : null;
export const executionKind = classifyExecution({ packaged: app.isPackaged, executable: process.execPath, env: process.env });
export const executablePath = process.execPath;
let executableSize = 0;
try { executableSize = statSync(process.execPath).size; } catch { /* unreadable */ }
/**
 * Extended diagnostics (hashing the running executable, the 90 s heartbeat) exist only for QA: development, or `DS1TR_STARTUP_DIAGNOSTICS=1`. A release build never rereads its
 * 235 MB executable, the very file the protection software may be examining: it records the path, the kind, the version, the first-run reason and `loaderDelayMs` only.
 */
export const extendedDiagnostics = !app.isPackaged || process.env.DS1TR_STARTUP_DIAGNOSTICS === '1';
const cachedSha = extendedDiagnostics ? cachedExecutableSha(userDataDir, process.execPath) : null;
/** Full SHA-256 once known (from the marker or after the deferred hash), otherwise null. */
export let executableSha256: string | null = cachedSha;
setLogContext({ v: app.getVersion(), kind: executionKind, exe: cachedSha ? cachedSha.slice(0, 12) : extendedDiagnostics ? 'pending' : 'off' });

/** The system-memory figures of this moment (one system call); see `memoryFields` for what every field means. */
export const memorySnapshot = (): BreadcrumbFields => memoryFields(() => process.getSystemMemoryInfo());

breadcrumb('ELECTRON_BOOT', 'START', {
  version: app.getVersion(), packaged: app.isPackaged, electron: process.versions.electron,
  loaderDelayMs: created ? Math.round((firstJsAtMs - created) * 10) / 10 : null, processCreatedAt: created ? new Date(created).toISOString() : null,
  ppid: process.ppid, argc: process.argv.length, exePath: process.execPath, exeSizeMB: Math.round(executableSize / 1048576), exeSha256: cachedSha ?? (extendedDiagnostics ? 'pending' : 'off'),
  ...memorySnapshot(),
});
export const firstRun = detectFirstRun(userDataDir, app.getVersion());
breadcrumb('FIRST_RUN', 'INFO', { firstRun: firstRun.firstRun, reasons: firstRun.reasons.join(',') || 'none', userDataExisted: firstRun.userDataExisted });

/**
 * Hashes the running executable (streamed, after the start has completed so it never competes with it) and records it: `EXECUTABLE_IDENTITY` with the full SHA-256 and how long
 * the hash took. A copy that was hashed before at the same path is not hashed again (the marker holds the hash); a Portable start always has a new path.
 */
export async function recordExecutableIdentity(): Promise<string | null> {
  if (!extendedDiagnostics) return null;
  if (executableSha256) { breadcrumb('EXECUTABLE_IDENTITY', 'INFO', { sha256: executableSha256, cached: true, kind: executionKind, folder: path.basename(path.dirname(process.execPath)) }); return executableSha256; }
  const began = Date.now();
  const sha = await sha256File(process.execPath);
  if (sha) { executableSha256 = sha; setLogContext({ exe: sha.slice(0, 12) }); }
  breadcrumb('EXECUTABLE_IDENTITY', sha ? 'INFO' : 'FAIL', { sha256: sha ?? null, cached: false, hashMs: Date.now() - began, kind: executionKind, folder: path.basename(path.dirname(process.execPath)) });
  return sha;
}

/** What the backend child is told so that its lines carry the same version / kind / executable identity (it is the same executable run as Node). */
export const backendContext = (): string => JSON.stringify(logContext());
