import { backendContext, executableSha256, extendedDiagnostics, firstRun, memorySnapshot, recordExecutableIdentity, userDataDir as bootUserData } from './startupBoot.js';
import { type BackendAttemptResult, isRetryableBackendFailure, startWithRetry } from './backendStart.js';
import { breadcrumb, heartbeatPlan, markStartComplete, stage, startHeartbeat } from './startupLog.js';
import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, screen, session, shell, Tray, utilityProcess, type IpcMainInvokeEvent, type UtilityProcess } from 'electron';
import { spawn, execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { migrateSettings, normalizeGamePath, type StoredSettings } from './settings.js';
import { launchGame } from './launchGame.js';
import { DesktopLog, installModeOf } from './appLog.js';
import { MAX_SAVE_BYTES, SAVE_KINDS, parseSaveRequest, saveBytes } from './saveFile.js';
import { isDevToolsShortcut, parseRuntimeBuildInfo, type BuildChannel, type BuildDistribution } from './channel.js';
import { handleWindowOpenRequest, isAllowedRendererNavigation } from './windowSecurity.js';
import { createGameDirectoryPicker } from './gameDirectoryDialog.js';
import { describeKeyState, keyFileOf, keyMessage, prepareInstallationKey, type InstallationKey } from './spoilerKey.js';
import type { AppliedWorldResult } from '@ds1tr/contracts';
import { ChallengeOverlayController } from './challengeOverlayController.js';
import { realOverlayTimers, realTrackerTimers } from './challengeOverlayTimers.js';
import { createOverlayWindow } from './challengeOverlayWindow.js';
import { monitorScaleAt } from './challengeOverlayGeometry.js';
import { applyOverlayChange, normalizeOverlaySettings } from './challengeOverlaySettings.js';
import { buildOverlayPreview, parseAppliedWorldResult, PREVIEW_AREAS } from './challengeOverlayModel.js';
import { createWindowsTrackerFactory, GAME_EXECUTABLE } from './windowsGameWindowTracker.js';
import { loadWin32Api, trackerSupported } from './win32Loader.js';
import { shouldHideToTray, trayWanted } from './trayPolicy.js';
import { chooseOverlayGameFolder } from './overlayGameFolder.js';
import { mainMessage, normalizeLanguageSetting, resolveLanguage, type AppLanguage, type LanguageSetting, type MainMessageKey } from './language.js';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const runtimeRoot = path.join(process.resourcesPath, 'runtime');
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
let backend: UtilityProcess | null = null;
/** True from a requested stop of the backend until the next backend process exists: its end is then expected, however it ended. */
let backendStopRequested = false;
/** Where the backend child is in its life: asked of the launcher, running, or ended. */
let backendPhase: 'none' | 'launching' | 'running' | 'ended' = 'none';
let backendUrl: string | null = null;
let backendError: string | null = null;
let sessionToken = '';
let settings: StoredSettings = {};
let quitting = false;
let mainWindow: BrowserWindow | null = null;
let buildDistribution: BuildDistribution = 'github';
/** Whether the internal test tools are shown: always in an internal or development build, and in a public build only after the optional shortcut (this session only). */
let buildChannel: BuildChannel = 'public';
let devToolsShown = false;
/** The application's own log (userData/logs/app.log); the backend and the support bundle read it. */
const desktopLog = new DesktopLog(path.join(app.getPath('userData'), 'logs', 'app.log'));

/** The language the person chose, or the operating system's when it is Auto (docs/I18N.md). Resolved before the window exists. */
const systemLocales = (): string[] => [...app.getPreferredSystemLanguages(), app.getLocale()];
const languageSetting = (): LanguageSetting => settings.language ?? 'auto';
const currentLanguage = (): AppLanguage => resolveLanguage(settings.language, systemLocales());
const say = (key: MainMessageKey, params?: Record<string, string | number>): string => mainMessage(currentLanguage(), key, params);

/**
 * The overlay position and scale change continuously while a slider is dragged: the card follows at once (the controller is configured with every change), but the file is written once the
 * changes pause, and once more on quit if a write is still pending. Other settings keep saving at once.
 */
let settingsSaveTimer: NodeJS.Timeout | null = null;
function queueSettingsSave(): void {
  if (settingsSaveTimer !== null) clearTimeout(settingsSaveTimer);
  settingsSaveTimer = setTimeout(() => { settingsSaveTimer = null; void saveSettings(); }, 400);
}
function flushSettingsSave(): void {
  if (settingsSaveTimer === null) return;
  clearTimeout(settingsSaveTimer);
  settingsSaveTimer = null;
  try { mkdirSync(app.getPath('userData'), { recursive: true }); writeFileSync(settingsPath(), JSON.stringify(settings, null, 2)); } catch { /* settings are a convenience */ }
}
async function saveSettings(): Promise<void> {
  try {
    await mkdir(app.getPath('userData'), { recursive: true });
    await writeFile(settingsPath(), JSON.stringify(settings, null, 2));
  } catch { /* settings are a convenience; the app works without them */ }
}

async function loadBuildInfo(): Promise<void> {
  if (!app.isPackaged) { buildChannel = 'internal'; buildDistribution = 'github'; devToolsShown = true; return; }
  let buildInfoText: string | null = null;
  try { buildInfoText = await readFile(path.join(runtimeRoot, 'build-info.json'), 'utf8'); } catch { /* unreadable metadata falls back to the public channel */ }
  const buildInfo = parseRuntimeBuildInfo(buildInfoText);
  buildChannel = buildInfo.channel;
  buildDistribution = buildInfo.distribution;
  devToolsShown = buildChannel === 'internal';
}

async function loadSettings(): Promise<void> {
  try {
    const migrated = migrateSettings(JSON.parse(await readFile(settingsPath(), 'utf8')));
    settings = migrated.settings;
    if (migrated.changed) await saveSettings();
  } catch { settings = {}; }
}

/**
 * How long a backend that was asked to stop may take before it is ended by force. The backend's own stop has a shorter fixed end (requests in flight get 1.5 s, apps/backend
 * gracefulShutdown.ts), so this limit is reached only by a backend that no longer answers. It is not the fix for a slow stop and must not be raised to hide one.
 */
const BACKEND_STOP_GRACE_MS = 3_000;

/**
 * Stops the backend child and records how it ended (docs/DIAGNOSTICS.md, BACKEND_STOP). The normal end is the backend's own: it is asked over the private channel, finishes or cuts its
 * requests, ends its helper processes and exits with code 0. An end by force stays as the last resort for a backend that does not answer, and it is always recorded as a failure:
 * a forced end is an incorrect stop, never a quiet one.
 */
async function stopBackend(reason: string): Promise<void> {
  const child = backend;
  const phase = backendPhase;
  backend = null;
  backendUrl = null;
  if (!child) return;
  // A utility process has a process id only while it runs: none before its launch has finished and none after it ended.
  const pid = child.pid;
  if (pid === undefined) {
    // A launch that has not produced a process yet is given up: the launch itself ends the process the moment it exists (BACKEND_CHILD "abandoned").
    if (phase === 'launching') breadcrumb('BACKEND_STOP', 'INFO', { event: 'launch-abandoned', reason });
    return;
  }
  backendStopRequested = true;
  const began = Date.now();
  const ended: { code: number | null } = { code: null };
  const exitedInTime = await new Promise<boolean>((resolve) => {
    const timeout = setTimeout(() => resolve(false), BACKEND_STOP_GRACE_MS);
    child.once('exit', (code) => { ended.code = code; clearTimeout(timeout); resolve(true); });
    try { child.postMessage('shutdown'); } catch { clearTimeout(timeout); resolve(false); }
  });
  if (exitedInTime) {
    const clean = ended.code === 0;
    breadcrumb('BACKEND_STOP', clean ? 'INFO' : 'FAIL', { event: 'ended', reason, childPid: pid, graceful: clean, forced: false, code: ended.code, ms: Date.now() - began });
    if (!clean) desktopLog.write('warning', `the backend ended with exit code ${String(ended.code)} when it was asked to stop`, 'BACKEND_STOP_UNCLEAN');
    return;
  }
  breadcrumb('BACKEND_STOP', 'FAIL', { event: 'forced', reason, childPid: pid, graceful: false, forced: true, graceMs: BACKEND_STOP_GRACE_MS });
  desktopLog.write('error', `the backend did not stop within ${BACKEND_STOP_GRACE_MS} ms of the request and was ended by force`, 'BACKEND_STOP_FORCED');
  if (process.platform === 'win32') {
    // By its own id, with its helper processes: a backend that no longer answers cannot end them itself.
    await new Promise<void>((resolve) => {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve());
    });
  } else {
    child.kill();
  }
  breadcrumb('BACKEND_STOP', 'FAIL', { event: 'forced-done', reason, childPid: pid, ms: Date.now() - began });
}

/** At most one backend child exists and at most one start is in progress: a second call while a start is running joins it instead of spawning another process. */
let backendStarting: Promise<void> | null = null;
function startBackend(): Promise<void> {
  if (!backendStarting) backendStarting = launchBackend().finally(() => { backendStarting = null; });
  return backendStarting;
}

async function launchBackend(): Promise<void> {
  if (!app.isPackaged) return;
  backendError = null;
  const outcome = await startWithRetry({
    attempt: spawnBackendOnce,
    sleep: (ms) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }),
    onRetry: (next, delayMs, error) => {
      breadcrumb('BACKEND_RETRY', 'INFO', { attempt: next, delayMs, reason: error.slice(0, 120) });
      desktopLog.write('warning', `backend start attempt ${next - 1} failed on a file access error; trying again in ${delayMs} ms`, 'BACKEND_RETRY');
    },
  });
  if (!outcome.ok && outcome.error) {
    backendError = outcome.error;
    desktopLog.write('error', `backend startup problem: ${backendError}`, 'BACKEND_UNAVAILABLE');
  }
  breadcrumb('BACKEND_OUTCOME', outcome.ok ? 'INFO' : 'FAIL', { attempts: outcome.attempts });
}

/**
 * The installation key of the protected spoiler storage, made or opened once per session (docs/HINT_SHEET.md). It is wrapped with Windows DPAPI (`safeStorage`); only the wrapped form is on disk.
 * It goes to the backend over the private IPC channel and nowhere else: not an argument, not the environment, not a log.
 */
let installationKey: Promise<InstallationKey> | null = null;
const spoilerKey = (): Promise<InstallationKey> => (installationKey ??= prepareInstallationKey({ safeStorage, keyFile: keyFileOf(app.getPath('userData')) }).catch((): InstallationKey => ({ state: 'unavailable', key: null, reason: 'unexpected-error' })));

/** The name of the backend among the application's processes (`app.getAppMetrics`, `child-process-gone`). */
const BACKEND_SERVICE_NAME = 'DS1TR backend';
/**
 * How long the creation of the backend process may take. Security software that analyses a new program can hold the creation of a process for about half a minute (docs/DIAGNOSTICS.md); the
 * limit only ends a launch that will never finish.
 */
const BACKEND_LAUNCH_LIMIT_MS = 120_000;
/** From the process existing to its "listening" line. */
const BACKEND_LISTEN_LIMIT_MS = 15_000;

/**
 * One attempt: the previous child (if any) is stopped and gone before the new one is started, so at most one backend process exists at any time.
 *
 * The backend is a utility process of the application (docs/DECISIONS.md): Chromium's own process launcher creates it on its launcher thread and the call returns at once. It must never be
 * created by a synchronous call on this thread: a process creation that is held for longer than 15 seconds while the application starts leaves the network service unconnected (it ends
 * itself), and the window then never loads.
 */
async function spawnBackendOnce(attemptNumber: number): Promise<BackendAttemptResult> {
  await stopBackend('restart');
  sessionToken = randomUUID();
  const key = await spoilerKey();
  desktopLog.write('info', `spoiler storage key: ${describeKeyState(key)}`);
  const entry = path.join(runtimeRoot, 'apps', 'backend', 'dist', 'server.js');
  const dataTool = path.join(runtimeRoot, 'engines', 'combined', 'vendor', 'tools', 'DsrDataTool', 'DsrDataTool.exe');
  const inherited: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) if (value !== undefined) inherited[name] = value;
  // A key is never taken from the environment of a packaged build: the backend ignores this variable there, and it is not even passed on.
  delete inherited.DS1TR_DEV_SPOILER_KEY;
  // A child with this variable would start as plain Node instead of as a utility process.
  delete inherited.ELECTRON_RUN_AS_NODE;
  const began = Date.now();
  const timing: { spawnEventMs?: number; firstOutputMs?: number } = {};
  const child = utilityProcess.fork(entry, [], {
    cwd: app.getPath('userData'),
    env: {
      ...inherited,
      DS1TR_HOST: '127.0.0.1',
      DS1TR_PORT: '0',
      DS1TR_API_TOKEN: sessionToken,
      DS1TR_RUNTIME_ROOT: runtimeRoot,
      DS1TR_DOTNET_PATH: dataTool,
      DS1TR_DATA_TOOL_EXE: dataTool,
      DS1TR_STATE_DIR: path.join(app.getPath('userData'), 'state'),
      DS1TR_USER_DATA: app.getPath('userData'),
      DS1TR_APP_LOG: desktopLog.file,
      DS1TR_DESKTOP_VERSION: app.getVersion(),
      DS1TR_INSTALL_MODE: installModeOf(app.isPackaged, process.env),
      DS1TR_STARTUP_CTX: backendContext(),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    serviceName: BACKEND_SERVICE_NAME,
  });
  const forkReturnedMs = Date.now() - began;
  backend = child;
  backendPhase = 'launching';
  breadcrumb('BACKEND_CHILD', 'INFO', { event: 'requested', attempt: attemptNumber, forkCallMs: forkReturnedMs });
  let childPid: number | null = null;
  /** The separate stages of one attempt, from the request: the process existing ('spawn'), the first byte the child wrote, and its "listening" line. */
  const logTiming = (outcome: string): void => breadcrumb('BACKEND_TIMING', 'INFO', { attempt: attemptNumber, outcome, forkCallMs: forkReturnedMs, spawnCallMs: timing.spawnEventMs, spawnEventMs: timing.spawnEventMs, firstOutputMs: timing.firstOutputMs, totalMs: Date.now() - began });
  let output = '';
  let errors = '';
  let listening = false;
  let exited = false;
  /** The launch was given up, or the application stopped wanting this child, before the process existed: it is ended as soon as it does. */
  let abandoned = false;
  return new Promise<BackendAttemptResult>((resolve) => {
    let timeout = setTimeout(() => { abandoned = true; logTiming('launch-timeout'); finish(say('backendTimeout')); }, BACKEND_LAUNCH_LIMIT_MS);
    let finished = false;
    function finish(error?: string): void {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      if (!error) { resolve({ ok: true }); return; }
      const message = `${error}${errors ? ` ${errors.slice(-500)}` : ''}`;
      resolve({ ok: false, error: message, retryable: isRetryableBackendFailure({ exited, elapsedMs: Date.now() - began - (timing.spawnEventMs ?? 0), stderr: errors }) });
    }
    child.once('spawn', () => {
      timing.spawnEventMs = Date.now() - began;
      childPid = child.pid ?? null;
      if (abandoned || backend !== child) {
        // Nobody waits for this process any more (the launch limit passed, or the application is stopping): it is ended at once, and that is written down.
        breadcrumb('BACKEND_CHILD', 'INFO', { event: 'abandoned', childPid, attempt: attemptNumber, spawnCallMs: timing.spawnEventMs, limitPassed: abandoned });
        child.kill();
        return;
      }
      backendPhase = 'running';
      backendStopRequested = false;
      // The key goes over the private channel of the utility process and nowhere else.
      try { child.postMessage(keyMessage(key)); } catch { /* the backend then has no key and spoiler data stays unavailable; worlds still generate */ }
      breadcrumb('BACKEND_CHILD', 'INFO', { event: 'spawned', childPid, attempt: attemptNumber, spawnCallMs: timing.spawnEventMs, forkCallMs: forkReturnedMs });
      desktopLog.write('info', 'backend process started');
      clearTimeout(timeout);
      timeout = setTimeout(() => finish(say('backendTimeout')), BACKEND_LISTEN_LIMIT_MS);
    });
    child.stdout?.on('data', (chunk: Buffer) => {
      if (timing.firstOutputMs === undefined) timing.firstOutputMs = Date.now() - began;
      if (listening) return;
      output = (output + chunk.toString()).slice(-4096);
      const match = output.match(/\[backend\] http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) { listening = true; backendUrl = `http://127.0.0.1:${match[1]}/api`; desktopLog.write('info', 'backend is listening'); breadcrumb('BACKEND_READY', 'INFO', { port: Number(match[1]) }); logTiming('ready'); finish(); }
    });
    child.stderr?.on('data', (chunk: Buffer) => { if (timing.firstOutputMs === undefined) timing.firstOutputMs = Date.now() - began; errors = (errors + chunk.toString()).slice(-4096); });
    child.on('error', (type, location) => finish(say('backendCannotStart', { reason: `${type} (${location})` })));
    child.once('exit', (code) => {
      exited = true;
      if (backend === child || backend === null) backendPhase = 'ended';
      breadcrumb('BACKEND_CHILD', 'INFO', { event: 'exit', childPid, code });
      if (!listening) logTiming('exited');
      if (backend === child || backend === null) backendUrl = null;
      finish(say('backendExited', { code: String(code) }));
      if (finished && listening && backend === child) backendError = `${say('backendExited', { code: String(code) })}${errors ? ` ${errors.slice(-500)}` : ''}`;
    });
  });
}

/** The DS1TR icon: shipped next to the runtime when packaged, in build/ during development. */
const iconPath = () => (app.isPackaged ? path.join(process.resourcesPath, 'icon.ico') : path.join(currentDirectory, '..', 'build', 'icon.ico'));

async function createWindow(): Promise<void> {
  // The packaged app has no File / Edit / View / Window / Help menu bar; development builds keep Electron's default menu.
  if (app.isPackaged) Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    icon: iconPath(),
    autoHideMenuBar: true,
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: '#0d1016',
    title: 'DS1 Multi Randomizer',
    webPreferences: {
      preload: path.join(currentDirectory, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // No automatic outbound connections: on Windows the built-in spellchecker would download hunspell dictionaries from the Chromium CDN.
      spellcheck: false,
    },
  });
  win.webContents.session.setSpellCheckerEnabled(false);
  mainWindow = win;
  const developmentRendererUrl = process.env.VITE_DEV_SERVER_URL ?? 'http://127.0.0.1:5173';
  const packagedRendererPath = path.join(currentDirectory, '..', 'dist', 'index.html');
  const allowedRendererUrl = app.isPackaged ? pathToFileURL(packagedRendererPath).href : developmentRendererUrl;
  win.webContents.setWindowOpenHandler(({ url }) => handleWindowOpenRequest(url, (externalUrl) => {
    void shell.openExternal(externalUrl).catch(() => desktopLog.write('error', 'Could not open the GPL license page', 'EXTERNAL_PAGE_OPEN_FAILED'));
  }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedRendererNavigation(url, allowedRendererUrl)) event.preventDefault();
  });
  win.webContents.on('will-redirect', (event, url, _isInPlace, isMainFrame) => {
    if (isMainFrame && !isAllowedRendererNavigation(url, allowedRendererUrl)) event.preventDefault();
  });
  // With the optional tray on, closing the window only hides the application; the tray menu's Quit (or any other quit) ends it completely.
  win.on('close', (event) => { if (shouldHideToTray({ trayExists: tray !== null, quitting })) { event.preventDefault(); win.hide(); } });
  win.on('closed', () => { if (mainWindow === win) mainWindow = null; });
  win.webContents.on('did-finish-load', () => breadcrumb('RENDERER_READY', 'INFO'));
  win.webContents.on('render-process-gone', (_event, details) => breadcrumb('RENDERER_GONE', 'FAIL', { reason: details.reason, exitCode: details.exitCode }));
  win.on('unresponsive', () => breadcrumb('WINDOW_UNRESPONSIVE', 'FAIL'));
  win.on('responsive', () => breadcrumb('WINDOW_RESPONSIVE', 'INFO'));
  win.webContents.on('before-input-event', (event, input) => {
    if (!isDevToolsShortcut(input)) return;
    event.preventDefault();
    devToolsShown = !devToolsShown;
    win.webContents.send('dev-tools:changed', devToolsShown);
  });
  if (!app.isPackaged) await win.loadURL(developmentRendererUrl);
  else await win.loadFile(packagedRendererPath);
}

const selectGameDirectory = createGameDirectoryPicker(
  (defaultPath) => dialog.showOpenDialog({ title: say('selectGameFolder'), defaultPath, properties: ['openDirectory'] }),
  () => settings.gamePath ?? app.getPath('documents'),
);
ipcMain.handle('dialog:select-game-directory', selectGameDirectory);
ipcMain.handle('language:get', () => ({ setting: languageSetting(), resolved: currentLanguage() }));
ipcMain.handle('language:set', async (_event, value: unknown) => {
  const next = normalizeLanguageSetting(value);
  if (!next) return { setting: languageSetting(), resolved: currentLanguage() };
  const { language: _previous, ...rest } = settings;
  settings = next === 'auto' ? rest : { ...rest, language: next };
  await saveSettings();
  desktopLog.write('info', `language set to ${next} (resolved ${currentLanguage()})`);
  overlay.languageChanged(currentLanguage());
  return { setting: languageSetting(), resolved: currentLanguage() };
});
// Export a document the renderer made (hint sheet, support bundle): the person chooses where; the renderer never supplies a path.
ipcMain.handle('file:save', async (event, value: unknown) => {
  const request = parseSaveRequest(value);
  if (!request) return { ok: false, canceled: false, code: 'INVALID_REQUEST' };
  const bytes = saveBytes(request);
  if (bytes.length > MAX_SAVE_BYTES) return { ok: false, canceled: false, code: 'TOO_LARGE' };
  const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined;
  const options = { title: say('saveFileTitle'), defaultPath: path.join(app.getPath('documents'), request.defaultName), filters: [{ name: SAVE_KINDS[request.kind].filter, extensions: [SAVE_KINDS[request.kind].extension] }] };
  const chosen = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
  if (chosen.canceled || !chosen.filePath) return { ok: false, canceled: true };
  try {
    await writeFile(chosen.filePath, bytes);
    desktopLog.write('info', `exported ${request.kind} (${bytes.length} bytes)`);
    return { ok: true, name: path.basename(chosen.filePath) };
  } catch (error) {
    desktopLog.write('error', `export failed: ${error instanceof Error ? error.message : String(error)}`, 'WRITE_FAILED');
    return { ok: false, canceled: false, code: 'WRITE_FAILED' };
  }
});
ipcMain.handle('game:remember-path', async (_event, gamePath: unknown) => {
  const normalized = normalizeGamePath(gamePath);
  if (!normalized) return false;
  settings = { ...settings, gamePath: normalized };
  await saveSettings();
  return true;
});
ipcMain.handle('app:dev-tools', () => devToolsShown);
ipcMain.handle('runtime:connection', () => ({
  apiBase: app.isPackaged ? backendUrl : 'http://127.0.0.1:43177/api',
  token: app.isPackaged ? sessionToken : '',
  error: backendError,
  gamePath: settings.gamePath ?? '',
}));
// The settings bridge is a narrow surface: only the main window may call it and nothing takes a path or an address.
const fromMainWindow = (event: { sender: unknown }): boolean => mainWindow !== null && event.sender === mainWindow.webContents;
ipcMain.handle('game-conveniences:get-skill-issue-mode', (event) => fromMainWindow(event) && settings.skillIssueMode === true);
ipcMain.handle('game-conveniences:set-skill-issue-mode', async (event, enabled: unknown) => {
  if (!fromMainWindow(event) || typeof enabled !== 'boolean') return false;
  settings = { ...settings, skillIssueMode: enabled };
  await saveSettings();
  desktopLog.write('info', `Skill Issue Mode ${enabled ? 'enabled' : 'disabled'}`);
  return true;
});
// The Steam verification the Original game files card offers (docs/GAME_REFERENCE.md). A fixed URL: the renderer cannot choose it, and clicking never counts as a finished verification.
ipcMain.handle('game:verify-in-steam', async () => {
  try { await shell.openExternal('steam://validate/570940'); return { ok: true }; } catch (error) {
    desktopLog.write('warning', `Steam verification could not be requested: ${error instanceof Error ? error.message : String(error)}`, 'STEAM_VERIFY_OPEN_FAILED');
    return { ok: false };
  }
});

ipcMain.handle('game:launch', (_event, gamePath: string) => launchGame(typeof gamePath === 'string' ? gamePath : '', {
  openExternal: (url) => shell.openExternal(url),
  startDetached: async (executable, directory) => {
    const child = spawn(executable, [], { cwd: directory, detached: true, stdio: 'ignore' });
    child.unref();
  },
  exists: (target) => access(target).then(() => true, () => false),
}));

// ---- Challenge Overlay (docs/CHALLENGE_OVERLAY.md) -----------------------------------------------------------------------------------------------------------------------------------------
// Off by default. With it off there is no overlay window, no window tracker and no timer. The controller is created idle and is only configured after the backend is ready and the main window is
// shown. Following the game window is a passive poll of the foreground window through Koffi (win32Api.ts), loaded lazily when the overlay is switched on; a missing binding turns the overlay off with
// a diagnostic and never affects the randomizer.
let tray: Tray | null = null;
/** The game folder the interface works with (reported once it validated the installation, and again with every Apply, Restore or reveal); the backend's applied-world answer is about this installation. */
let overlayGamePath = '';
/** The remembered folder counts only while it holds the game executable (checked once per value, never on a poll). */
const rememberedFolderCheck = { folder: '', ok: false };
const overlayGameFolder = (): string => chooseOverlayGameFolder({
  reported: overlayGamePath, remembered: settings.gamePath ?? '',
  hasExecutable: (folder) => { if (rememberedFolderCheck.folder !== folder) { rememberedFolderCheck.folder = folder; rememberedFolderCheck.ok = existsSync(path.join(folder, GAME_EXECUTABLE)); } return rememberedFolderCheck.ok; },
});
/** Why the tracker cannot work (a short code), or null. It is set by the controller when the native binding fails to load or its reads keep failing. */
let overlayTrackerFailure: string | null = null;
// The tracker reads the foreground window passively (docs/CHALLENGE_OVERLAY.md). Nothing native is loaded here: `loadWin32Api` runs only when the overlay is switched on and the window is shown.
const gameWindowTracker = createWindowsTrackerFactory({
  loadApi: () => loadWin32Api(),
  timers: realTrackerTimers,
  now: () => Date.now(),
  expectedExecutable: () => { const folder = overlayGameFolder(); return folder ? path.join(folder, GAME_EXECUTABLE) : null; },
  log: (message) => desktopLog.write('warning', message, 'OVERLAY_TRACKER'),
}, trackerSupported());
const overlaySettings = () => normalizeOverlaySettings(settings.challengeOverlay);

/**
 * The applied world is read from the backend by the interface's own loopback client (the only code that calls fetch, docs/OFFLINE.md): the main process asks the main window and checks the answer.
 * No answer in time (no window, no backend, a hidden or busy interface) is an error answer, and the card then says "unavailable".
 */
const pendingWorldRequests = new Map<number, (result: AppliedWorldResult) => void>();
let worldRequestId = 0;
function fetchAppliedWorld(): Promise<AppliedWorldResult> {
  const gamePath = overlayGameFolder();
  if (!gamePath) return Promise.resolve({ ok: false, reason: 'none' });
  const target = mainWindow;
  if (!target || target.isDestroyed()) return Promise.resolve({ ok: false, reason: 'error' });
  const id = ++worldRequestId;
  return new Promise<AppliedWorldResult>((resolve) => {
    const timer = setTimeout(() => { pendingWorldRequests.delete(id); resolve({ ok: false, reason: 'error' }); }, 5000);
    pendingWorldRequests.set(id, (result) => { clearTimeout(timer); pendingWorldRequests.delete(id); resolve(result); });
    target.webContents.send('overlay:world-request', { id, gamePath });
  });
}

const overlay = new ChallengeOverlayController({
  tracker: gameWindowTracker,
  createWindow: () => createOverlayWindow({ currentDirectory, packaged: app.isPackaged, developmentUrl: process.env.VITE_DEV_SERVER_URL ?? 'http://127.0.0.1:5173', icon: iconPath(), language: currentLanguage() }),
  fetchWorld: fetchAppliedWorld,
  // The DPI scale of the monitor that holds most of the game window (monitors in physical pixels, like the client rectangle).
  scaleFactorAt: (rect) => monitorScaleAt(rect, screen.getAllDisplays().map((display) => ({ bounds: screen.dipToScreenRect(null, display.bounds), scaleFactor: display.scaleFactor }))),
  now: () => Date.now(),
  ...realOverlayTimers,
  onTrackerFailure: (reason) => { overlayTrackerFailure = reason; },
  appVersion: app.getVersion(),
  log: (message) => desktopLog.write('info', message),
});

/** The tray exists only while the overlay and its tray setting are both on; with it gone a hidden window is shown again, so the application is never left running invisibly. */
function syncTray(): void {
  if (trayWanted(overlaySettings()) && tray === null) {
    try {
      tray = new Tray(iconPath());
      tray.setToolTip(say('trayTooltip'));
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: say('trayShow'), click: () => { mainWindow?.show(); mainWindow?.focus(); } },
        { label: say('trayQuit'), click: () => { app.quit(); } },
      ]));
      tray.on('click', () => { mainWindow?.show(); mainWindow?.focus(); });
    } catch { tray = null; desktopLog.write('error', 'The tray icon could not be created', 'TRAY_FAILED'); }
  } else if (!trayWanted(overlaySettings()) && tray !== null) {
    tray.destroy();
    tray = null;
    if (mainWindow && !mainWindow.isVisible()) mainWindow.show();
  }
}
const overlayState = () => ({
  settings: overlaySettings(),
  capabilities: {
    tracking: gameWindowTracker.available && overlayTrackerFailure === null,
    reason: !gameWindowTracker.available ? 'unsupported-platform' as const : overlayTrackerFailure !== null ? 'native-tracker-failed' as const : null,
    detail: overlayTrackerFailure,
  },
});
ipcMain.handle('overlay:get', (event) => (fromMainWindow(event) ? overlayState() : null));
ipcMain.handle('overlay:set', async (event, change: unknown) => {
  if (!fromMainWindow(event)) return null;
  let next = applyOverlayChange(overlaySettings(), change);
  // The overlay cannot be switched on in a build that cannot follow the game window: it would claim to work and never appear.
  if (!gameWindowTracker.available && next.enabled) next = { ...next, enabled: false };
  settings = { ...settings, challengeOverlay: next };
  queueSettingsSave();
  overlay.configure(next);
  syncTray();
  return overlayState();
});
// The preview is pure computation with the same placement code as the real overlay: no tracker, no window, no native library.
ipcMain.handle('overlay:preview', (event, request: unknown) => {
  if (!fromMainWindow(event)) return null;
  const asked = typeof request === 'object' && request !== null ? request as { settings?: unknown; ratio?: unknown; status?: unknown } : {};
  const ratio = (typeof asked.ratio === 'string' && asked.ratio in PREVIEW_AREAS ? asked.ratio : '16:9') as keyof typeof PREVIEW_AREAS;
  const status = asked.status === 'SPOILED' || asked.status === 'UNKNOWN' ? asked.status : 'UNSPOILED';
  return buildOverlayPreview(applyOverlayChange(overlaySettings(), asked.settings), ratio, status, Date.now(), app.getVersion());
});
ipcMain.on('overlay:world-answer', (event, id: unknown, result: unknown) => {
  if (!fromMainWindow(event) || typeof id !== 'number') return;
  pendingWorldRequests.get(id)?.(parseAppliedWorldResult(result));
});
// The interface reports the installation it validated and works with (once its check passed, and whenever it changes): from then on the tracker and the world request use it, whatever an old
// settings.json remembers. A change of the folder is a change of the applied world; the same folder again is not (no flicker, no needless request).
ipcMain.on('overlay:game-path', (event, gamePath: unknown) => {
  if (!fromMainWindow(event)) return;
  const normalized = normalizeGamePath(gamePath);
  if (!normalized || normalized === overlayGamePath || !existsSync(path.join(normalized, GAME_EXECUTABLE))) return;
  overlayGamePath = normalized;
  overlay.worldChanged();
});
ipcMain.on('overlay:world-changed', (event, gamePath: unknown) => {
  if (!fromMainWindow(event)) return;
  const normalized = normalizeGamePath(gamePath);
  if (normalized) overlayGamePath = normalized;
  overlay.worldChanged();
});

// One application instance per user data folder: a second start (a double click while the first window is still coming up, the installer's "run after finish" plus a shortcut)
// asks the running one to show itself and exits, so the number of application processes never multiplies with the number of clicks (docs/DIAGNOSTICS.md).
const singleInstance = app.requestSingleInstanceLock();
breadcrumb('SINGLE_INSTANCE_LOCK', 'INFO', { acquired: singleInstance });
// Every end of a child process is recorded, the backend's included. Only an end that Chromium itself reports as clean is not a failure; a killed, crashed or abnormally ended child is one,
// whether or not the application had asked it to stop (a stop that had to be forced is an incorrect stop, docs/DIAGNOSTICS.md).
app.on('child-process-gone', (_event, details) => {
  breadcrumb('CHILD_PROCESS_GONE', details.reason === 'clean-exit' ? 'INFO' : 'FAIL', {
    type: details.type, reason: details.reason, exitCode: details.exitCode, name: details.name ?? null, serviceName: details.serviceName ?? null,
    stopRequested: details.name === BACKEND_SERVICE_NAME ? backendStopRequested : null, quitting,
  });
});
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    breadcrumb('SECOND_INSTANCE', 'INFO');
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); }
  });
  app.whenReady().then(async () => {
    // First thing, before any window or renderer exists: no automatic outbound connections, so no hunspell dictionary download from the Chromium CDN.
    session.defaultSession.setSpellCheckerEnabled(false);
    breadcrumb('ELECTRON_READY', 'INFO');
    const beat = heartbeatPlan(extendedDiagnostics);
    startHeartbeat(beat.intervalMs, beat.maxBeats, { extra: () => {
      const metrics = app.getAppMetrics();
      // workingSetSize and privateBytes are kilobytes: the Electron processes' resident and committed (private) memory, summed.
      const workingSetMB = Math.round(metrics.reduce((sum, item) => sum + item.memory.workingSetSize, 0) / 1024);
      const privateMB = Math.round(metrics.reduce((sum, item) => sum + (item.memory.privateBytes ?? 0), 0) / 1024);
      return { appProcesses: metrics.length, appWorkingSetMB: workingSetMB, appPrivateMB: privateMB, backendAlive: backend !== null && backend.pid !== undefined, ...memorySnapshot() };
    } });
    await stage('BUILD_INFO', loadBuildInfo);
    await stage('SETTINGS_LOAD', loadSettings);
    desktopLog.write('info', `DS1 Multi Randomizer ${app.getVersion()} started (${installModeOf(app.isPackaged, process.env)}, ${buildChannel} channel, ${buildDistribution} distribution), language ${currentLanguage()}`);
    await stage('BACKEND_START', startBackend);
    await stage('WINDOW_CREATE', createWindow);
    // Only now (backend ready, main window shown) can the overlay exist; with it off nothing is created.
    overlay.configure(overlaySettings());
    overlay.setReady(true);
    syncTray();
    markStartComplete(bootUserData, app.getVersion(), executableSha256);
    breadcrumb('STARTUP_COMPLETE', 'INFO', { firstRun: firstRun.firstRun, reasons: firstRun.reasons.join(',') || 'none', ...memorySnapshot() });
    // Only explicit diagnostics hash the running executable (streamed, 235 MB, 3 s after the start): a release build never rereads it.
    if (extendedDiagnostics) setTimeout(() => { void recordExecutableIdentity().then((sha) => { if (sha) markStartComplete(bootUserData, app.getVersion(), sha); }); }, 3000).unref();
  }).catch((error) => { breadcrumb('STARTUP_FAILED', 'FAIL', { error: String(error).slice(0, 200) }); dialog.showErrorBox(say('startupFailedTitle'), String(error)); app.quit(); });
}
/**
 * The one way the application ends. The order is fixed (docs/ARCHITECTURE.md, "Stopping the backend"):
 *   1. the processes of the application are written down by id, so that their end can be confirmed afterwards without searching for them;
 *   2. the interface goes first: with no page left nothing sends the backend a new request, and the requests of the page end with it;
 *   3. the backend is asked to stop and its end is awaited (stopBackend);
 *   4. only then does the application quit.
 */
app.on('before-quit', (event) => {
  if (quitting) return;
  event.preventDefault();
  quitting = true;
  breadcrumb('APP_QUIT', 'START');
  breadcrumb('APP_PROCESSES', 'INFO', { event: 'at-quit', processes: app.getAppMetrics().map((item) => `${item.pid}:${item.type}${item.name ? `:${item.name}` : ''}`).join(',') });
  flushSettingsSave();
  overlay.dispose();
  tray?.destroy();
  tray = null;
  for (const window of BrowserWindow.getAllWindows()) window.destroy();
  void stopBackend('quit').finally(() => { breadcrumb('APP_QUIT', 'DONE'); app.quit(); });
});
app.on('window-all-closed', () => {
  // While the application is stopping, the windows are closed by the stop itself; it quits when the backend has ended.
  if (!quitting && process.platform !== 'darwin') app.quit();
});
