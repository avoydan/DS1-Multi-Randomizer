import { backendContext, executableSha256, extendedDiagnostics, firstRun, memorySnapshot, recordExecutableIdentity, userDataDir as bootUserData } from './startupBoot.js';
import { type BackendAttemptResult, isRetryableBackendFailure, startWithRetry } from './backendStart.js';
import { breadcrumb, heartbeatPlan, markStartComplete, stage, startHeartbeat } from './startupLog.js';
import { app, BrowserWindow, dialog, ipcMain, Menu, shell, type IpcMainInvokeEvent } from 'electron';
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { migrateSettings, normalizeFreeCursorShortcut, normalizeGamePath, type StoredSettings } from './settings.js';
import { createCursorHelper } from './cursorHelper.js';
import { launchGame } from './launchGame.js';
import { DesktopLog, installModeOf } from './appLog.js';
import { MAX_SAVE_BYTES, SAVE_KINDS, parseSaveRequest, saveBytes } from './saveFile.js';
import { isDevToolsShortcut, parseRuntimeBuildInfo, type BuildChannel, type BuildDistribution } from './channel.js';
import { handleWindowOpenRequest, isAllowedRendererNavigation } from './windowSecurity.js';
import { createGameDirectoryPicker } from './gameDirectoryDialog.js';
import type { UpdateController, UpdateState, UpdaterLike } from './updater.js';
import { createInertUpdateOperations, initializeGithubUpdates, shouldScheduleUpdateChecks, unavailableUpdateState, UPDATE_STATE_EVENT } from './updateRuntime.js';
import { mainMessage, normalizeLanguageSetting, resolveLanguage, type AppLanguage, type LanguageSetting, type MainMessageKey } from './language.js';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const runtimeRoot = path.join(process.resourcesPath, 'runtime');
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
let backend: ChildProcess | null = null;
let backendUrl: string | null = null;
let backendError: string | null = null;
let sessionToken = '';
let settings: StoredSettings = {};
let quitting = false;
let mainWindow: BrowserWindow | null = null;
/** Application updates (docs/AUTO_UPDATE.md): the policy lives in updater.ts; this file only wires the real parts. */
let updates: UpdateController | null = null;
let buildDistribution: BuildDistribution = 'github';
let nexusPageUrl: string | null = null;
let updateTiming: { PERIODIC_CHECK_MS: number; STARTUP_CHECK_DELAY_MS: number } | null = null;
let inertUpdates: ReturnType<typeof createInertUpdateOperations> | null = null;
/** Whether the internal test tools are shown: always in an internal or development build, and in a public build only after the optional shortcut (this session only). */
let buildChannel: BuildChannel = 'public';
let devToolsShown = false;
/** The application's own log (userData/logs/app.log); the backend and the support bundle read it. */
const desktopLog = new DesktopLog(path.join(app.getPath('userData'), 'logs', 'app.log'));
/**
 * DIAGNOSTIC A/B BUILD (0.43.0, temporary, reverted by setting this to false or deleting the two guards): the CursorHelper is never armed, so the periodic
 * `tasklist.exe` probe (createGameProcessProbe) never runs. The saved `freeCursorInMenus` preference is kept and shown; the game-process watcher and the helper
 * are simply off. See docs/incidents/2026-11-08-system-stall.md.
 */
const DIAGNOSTIC_CURSOR_PROBE_DISABLED = true;
const cursorHelper = createCursorHelper(
  () => app.isPackaged
    ? path.join(runtimeRoot, 'tools', 'game-cursor-helper', 'GameCursorHelper.exe')
    : path.join(currentDirectory, '..', 'release', 'runtime', 'tools', 'game-cursor-helper', 'GameCursorHelper.exe'),
  (file) => access(file).then(() => true, () => false),
  (message) => desktopLog.write('error', message, 'GAME_CURSOR_HELPER'),
);

/** The language the person chose, or the operating system's when it is Auto (docs/I18N.md). Resolved before the window exists. */
const systemLocales = (): string[] => [...app.getPreferredSystemLanguages(), app.getLocale()];
const languageSetting = (): LanguageSetting => settings.language ?? 'auto';
const currentLanguage = (): AppLanguage => resolveLanguage(settings.language, systemLocales());
const say = (key: MainMessageKey, params?: Record<string, string | number>): string => mainMessage(currentLanguage(), key, params);

async function saveSettings(): Promise<void> {
  try {
    await mkdir(app.getPath('userData'), { recursive: true });
    await writeFile(settingsPath(), JSON.stringify(settings, null, 2));
  } catch { /* settings are a convenience; the app works without them */ }
}

async function loadBuildInfo(): Promise<void> {
  if (!app.isPackaged) { buildChannel = 'internal'; buildDistribution = 'github'; devToolsShown = true; return; }
  let buildInfoText: string | null = null;
  try { buildInfoText = await readFile(path.join(runtimeRoot, 'build-info.json'), 'utf8'); } catch { /* invalid metadata disables application update behavior */ }
  const buildInfo = parseRuntimeBuildInfo(buildInfoText);
  buildChannel = buildInfo.channel;
  buildDistribution = buildInfo.distribution;
  nexusPageUrl = buildInfo.nexusPageUrl;
  devToolsShown = buildChannel === 'internal';
}

async function loadSettings(): Promise<void> {
  try {
    const migrated = migrateSettings(JSON.parse(await readFile(settingsPath(), 'utf8')));
    settings = migrated.settings;
    if (migrated.changed) await saveSettings();
  } catch { settings = {}; }
}

async function stopBackend(): Promise<void> {
  const child = backend;
  backend = null;
  backendUrl = null;
  if (!child?.pid || child.exitCode !== null) return;
  const graceful = new Promise<boolean>((resolve) => {
    const timeout = setTimeout(() => resolve(false), 3000);
    child.once('exit', () => { clearTimeout(timeout); resolve(true); });
    try { child.send('shutdown'); } catch { clearTimeout(timeout); resolve(false); }
  });
  if (await graceful) return;
  if (process.platform === 'win32') {
    await new Promise<void>((resolve) => {
      execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => resolve());
    });
  } else {
    child.kill();
  }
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

/** One attempt: the previous child (if any) is stopped and gone before the new one is spawned, so at most one backend process exists at any time. */
async function spawnBackendOnce(attemptNumber: number): Promise<BackendAttemptResult> {
  await stopBackend();
  sessionToken = randomUUID();
  const entry = path.join(runtimeRoot, 'apps', 'backend', 'dist', 'server.js');
  const dataTool = path.join(runtimeRoot, 'engines', 'combined', 'vendor', 'tools', 'DsrDataTool', 'DsrDataTool.exe');
  const began = Date.now();
  const timing: { spawnEventMs?: number; firstOutputMs?: number } = {};
  const child = spawn(process.execPath, [entry], {
    cwd: app.getPath('userData'),
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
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
      DS1TR_DISTRIBUTION: buildDistribution,
      DS1TR_STARTUP_CTX: backendContext(),
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
  });
  const spawnReturnedMs = Date.now() - began;
  backend = child;
  breadcrumb('BACKEND_CHILD', 'INFO', { event: 'spawned', childPid: child.pid ?? null, attempt: attemptNumber, spawnCallMs: spawnReturnedMs });
  child.once('spawn', () => { timing.spawnEventMs = Date.now() - began; });
  /** The separate stages of one attempt, from the request to spawn: the call, Node's own 'spawn' event, the first byte the child wrote, and its "listening" line. */
  const logTiming = (outcome: string): void => breadcrumb('BACKEND_TIMING', 'INFO', { attempt: attemptNumber, outcome, spawnCallMs: spawnReturnedMs, spawnEventMs: timing.spawnEventMs, firstOutputMs: timing.firstOutputMs, totalMs: Date.now() - began });
  child.once('exit', (code, signal) => breadcrumb('BACKEND_CHILD', 'INFO', { event: 'exit', childPid: child.pid ?? null, code, signal }));
  desktopLog.write('info', 'backend process started');
  let output = '';
  let errors = '';
  let listening = false;
  let exited = false;
  return new Promise<BackendAttemptResult>((resolve) => {
    const timeout = setTimeout(() => finish(say('backendTimeout')), 15000);
    let finished = false;
    function finish(error?: string): void {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      if (!error) { resolve({ ok: true }); return; }
      const message = `${error}${errors ? ` ${errors.slice(-500)}` : ''}`;
      resolve({ ok: false, error: message, retryable: isRetryableBackendFailure({ exited, elapsedMs: Date.now() - began, stderr: errors }) });
    }
    child.stdout?.on('data', (chunk: Buffer) => {
      if (timing.firstOutputMs === undefined) timing.firstOutputMs = Date.now() - began;
      if (listening) return;
      output = (output + chunk.toString()).slice(-4096);
      const match = output.match(/\[backend\] http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) { listening = true; backendUrl = `http://127.0.0.1:${match[1]}/api`; desktopLog.write('info', 'backend is listening'); breadcrumb('BACKEND_READY', 'INFO', { port: Number(match[1]) }); logTiming('ready'); finish(); }
    });
    child.stderr?.on('data', (chunk: Buffer) => { if (timing.firstOutputMs === undefined) timing.firstOutputMs = Date.now() - began; errors = (errors + chunk.toString()).slice(-4096); });
    child.on('error', (error) => finish(say('backendCannotStart', { reason: error.message })));
    child.on('exit', (code) => {
      exited = true;
      if (!listening) logTiming('exited');
      backendUrl = null;
      finish(say('backendExited', { code: String(code) }));
      if (finished && listening) backendError = `${say('backendExited', { code: String(code) })}${errors ? ` ${errors.slice(-500)}` : ''}`;
    });
  });
}

/**
 * Is the backend working on files right now (a generation, an Apply, a Restore, ...)? Asked before the application restarts to install an update. No running backend
 * means nothing is running; a running backend that cannot answer counts as busy, because "cannot confirm it is idle" must never restart over a half-written game folder.
 */
async function backendHasActivity(): Promise<boolean> {
  const child = backend;
  if (!app.isPackaged || !child || child.exitCode !== null || !backendUrl) return false;
  try {
    const response = await fetch(`${backendUrl}/activity`, { headers: { 'X-DS1TR-Token': sessionToken }, signal: AbortSignal.timeout(2500) });
    if (!response.ok) return true;
    return ((await response.json()) as { busy?: unknown }).busy !== false;
  } catch { return true; }
}

async function createUpdates(): Promise<UpdateController | null> {
  return initializeGithubUpdates(buildDistribution, async () => {
    // Keep every updater/network module behind the immutable build metadata gate. A Nexus or invalid-metadata process does not load electron-updater or GitHub API code.
    const [{ default: electronUpdater }, { UPDATE_SOURCE }, { confirmNoStableReleaseViaGitHubApi }, updaterModule] = await Promise.all([
      import('electron-updater'), import('./updateSource.js'), import('./githubReleaseApi.js'), import('./updater.js'),
    ]);
    updateTiming = { PERIODIC_CHECK_MS: updaterModule.PERIODIC_CHECK_MS, STARTUP_CHECK_DELAY_MS: updaterModule.STARTUP_CHECK_DELAY_MS };
    const controller = new updaterModule.UpdateController({
      createUpdater: () => electronUpdater.autoUpdater as unknown as UpdaterLike,
      currentVersion: app.getVersion(),
      mode: installModeOf(app.isPackaged, process.env),
      buildChannel,
      distribution: 'github',
      source: UPDATE_SOURCE,
      confirmNoStableRelease: confirmNoStableReleaseViaGitHubApi,
      prefs: {
        get: () => ({ autoCheck: settings.updates?.autoCheck !== false, lastCheckAt: settings.updates?.lastCheckAt ?? null, lastCheckOk: settings.updates?.lastCheckOk === true }),
        set: async (patch) => {
          const next = { ...settings.updates };
          if ('autoCheck' in patch) { if (patch.autoCheck === false) next.autoCheck = false; else delete next.autoCheck; }
          if (patch.lastCheckAt !== undefined) next.lastCheckAt = patch.lastCheckAt ?? undefined;
          if (patch.lastCheckOk !== undefined) next.lastCheckOk = patch.lastCheckOk;
          const { updates: _previous, ...rest } = settings;
          settings = Object.keys(next).length > 0 ? { ...rest, updates: next } : rest;
          await saveSettings();
        },
      },
      isOperationActive: backendHasActivity,
      openExternal: (url) => shell.openExternal(url),
      log: (level, message, code) => desktopLog.write(level, message, code),
    });
    controller.subscribe((state) => { mainWindow?.webContents.send(UPDATE_STATE_EVENT, state); });
    return controller;
  });
}

/** The first automatic check waits until the window has been up for a while; a long-running session checks again every few hours (the 24-hour throttle decides whether it really runs). */
function scheduleUpdateChecks(): void {
  if (!shouldScheduleUpdateChecks(buildDistribution, updates !== null)) return;
  if (!updateTiming) return;
  setTimeout(() => { void updates?.maybeAutoCheck(); }, updateTiming.STARTUP_CHECK_DELAY_MS).unref();
  setInterval(() => { void updates?.maybeAutoCheck(); }, updateTiming.PERIODIC_CHECK_MS).unref();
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
    },
  });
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
// Updates: a narrow surface. Only the main window may call it, nothing takes a path or an address, and the renderer never touches the updater object.
const fromMainWindow = (event: IpcMainInvokeEvent): boolean => mainWindow !== null && event.sender === mainWindow.webContents;
ipcMain.handle('game-conveniences:get-free-cursor', (event) => fromMainWindow(event) && settings.freeCursorInMenus === true);
ipcMain.handle('game-conveniences:get-skill-issue-mode', (event) => fromMainWindow(event) && settings.skillIssueMode === true);
ipcMain.handle('game-conveniences:set-skill-issue-mode', async (event, enabled: unknown) => {
  if (!fromMainWindow(event) || typeof enabled !== 'boolean') return false;
  settings = { ...settings, skillIssueMode: enabled };
  await saveSettings();
  desktopLog.write('info', `Skill Issue Mode ${enabled ? 'enabled' : 'disabled'}`);
  return true;
});
ipcMain.handle('game-conveniences:get-free-cursor-shortcut', (event) => fromMainWindow(event) ? settings.freeCursorShortcut ?? 'F10' : null);
ipcMain.handle('game-conveniences:set-free-cursor', async (event, enabled: unknown) => {
  if (!fromMainWindow(event) || typeof enabled !== 'boolean') return false;
  settings = { ...settings, freeCursorInMenus: enabled };
  await saveSettings();
  if (!DIAGNOSTIC_CURSOR_PROBE_DISABLED) await cursorHelper.setEnabled(enabled, settings.freeCursorShortcut ?? 'F10');
  desktopLog.write('info', `free cursor in menus ${enabled ? 'enabled' : 'disabled'}`);
  return true;
});
ipcMain.handle('game-conveniences:set-free-cursor-shortcut', async (event, value: unknown) => {
  if (!fromMainWindow(event)) return false;
  const shortcut = normalizeFreeCursorShortcut(value);
  if (!shortcut) return false;
  if (!await cursorHelper.setShortcut(shortcut)) return false;
  settings = { ...settings, freeCursorShortcut: shortcut };
  await saveSettings();
  return true;
});
function currentUpdateState(): UpdateState {
  if (updates) return updates.getState();
  if (inertUpdates) return inertUpdates.getState();
  const distribution = buildDistribution === 'nexus' ? 'nexus' : 'unavailable';
  return unavailableUpdateState({ distribution, currentVersion: app.getVersion(), autoCheck: settings.updates?.autoCheck !== false, nexusPageUrl });
}
ipcMain.handle('updates:get', (event) => (fromMainWindow(event) ? (updates ?? inertUpdates)?.getState() ?? currentUpdateState() : null));
ipcMain.handle('updates:check', (event) => (fromMainWindow(event) ? updates ? updates.check({ manual: true }) : inertUpdates?.check() ?? currentUpdateState() : null));
ipcMain.handle('updates:download', (event) => (fromMainWindow(event) ? updates?.download() ?? inertUpdates?.download() ?? currentUpdateState() : null));
ipcMain.handle('updates:install', async (event) => (fromMainWindow(event) ? updates ? updates.install() : inertUpdates?.install() ?? { ok: false, code: 'NOT_SUPPORTED', state: currentUpdateState() } : { ok: false, code: 'NOT_SUPPORTED' }));
ipcMain.handle('updates:open-release', async (event) => (fromMainWindow(event) ? updates?.openReleasePage() ?? inertUpdates?.openReleasePage() ?? false : false));
ipcMain.handle('updates:open-nexus-page', async (event) => {
  if (!fromMainWindow(event) || buildDistribution !== 'nexus' || !nexusPageUrl) return false;
  await shell.openExternal(nexusPageUrl);
  return true;
});
ipcMain.handle('updates:set-auto-check', async (event, enabled: unknown) => (fromMainWindow(event) && typeof enabled === 'boolean' ? updates ? updates.setAutoCheck(enabled) : inertUpdates?.setAutoCheck(enabled) ?? currentUpdateState() : null));
ipcMain.handle('game:launch', (_event, gamePath: string) => launchGame(typeof gamePath === 'string' ? gamePath : '', {
  openExternal: (url) => shell.openExternal(url),
  startDetached: async (executable, directory) => {
    const child = spawn(executable, [], { cwd: directory, detached: true, stdio: 'ignore' });
    child.unref();
  },
  exists: (target) => access(target).then(() => true, () => false),
}));

/**
 * The free-cursor option is armed only after the start has completed: arming looks for the game with `tasklist.exe` (a process creation, 175-211 ms on the owner's PC) and nothing
 * in the window or the backend depends on it. The helper itself still starts only while Dark Souls runs; a failure here never reaches the start or the person.
 */
async function armCursorHelperAfterStart(): Promise<void> {
  if (settings.freeCursorInMenus !== true) { breadcrumb('GAME_CURSOR_HELPER', 'INFO', { armed: false }); return; }
  if (DIAGNOSTIC_CURSOR_PROBE_DISABLED) { breadcrumb('GAME_CURSOR_HELPER', 'INFO', { armed: false, diagnosticProbeDisabled: true }); return; }
  try {
    await stage('GAME_CURSOR_HELPER', () => cursorHelper.setEnabled(true, settings.freeCursorShortcut ?? 'F10'), { armedOnly: true, afterStartup: true });
  } catch { /* an optional convenience: the application is already running */ }
}

// One application instance per user data folder: a second start (a double click while the first window is still coming up, the installer's "run after finish" plus a shortcut)
// asks the running one to show itself and exits, so the number of application processes never multiplies with the number of clicks (docs/STARTUP_DIAGNOSTICS.md).
const singleInstance = app.requestSingleInstanceLock();
breadcrumb('SINGLE_INSTANCE_LOCK', 'INFO', { acquired: singleInstance });
app.on('child-process-gone', (_event, details) => breadcrumb('CHILD_PROCESS_GONE', 'FAIL', { type: details.type, reason: details.reason, exitCode: details.exitCode }));
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    breadcrumb('SECOND_INSTANCE', 'INFO');
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); }
  });
  app.whenReady().then(async () => {
    breadcrumb('ELECTRON_READY', 'INFO');
    const beat = heartbeatPlan(extendedDiagnostics);
    startHeartbeat(beat.intervalMs, beat.maxBeats, { extra: () => {
      const metrics = app.getAppMetrics();
      // workingSetSize and privateBytes are kilobytes: the Electron processes' resident and committed (private) memory, summed.
      const workingSetMB = Math.round(metrics.reduce((sum, item) => sum + item.memory.workingSetSize, 0) / 1024);
      const privateMB = Math.round(metrics.reduce((sum, item) => sum + (item.memory.privateBytes ?? 0), 0) / 1024);
      return { appProcesses: metrics.length, appWorkingSetMB: workingSetMB, appPrivateMB: privateMB, backendAlive: backend !== null && backend.exitCode === null, ...memorySnapshot() };
    } });
    await stage('BUILD_INFO', loadBuildInfo);
    await stage('SETTINGS_LOAD', loadSettings);
    if (buildDistribution !== 'github') {
      const distribution = buildDistribution === 'nexus' ? 'nexus' : 'unavailable';
      inertUpdates = createInertUpdateOperations(unavailableUpdateState({ distribution, currentVersion: app.getVersion(), autoCheck: settings.updates?.autoCheck !== false, nexusPageUrl }));
    }
    desktopLog.write('info', `DS1 Multi Randomizer ${app.getVersion()} started (${installModeOf(app.isPackaged, process.env)}, ${buildChannel} channel, ${buildDistribution} distribution), language ${currentLanguage()}`);
    await stage('BACKEND_START', startBackend);
    updates = await stage('UPDATER_INIT', createUpdates, { distribution: buildDistribution });
    await stage('WINDOW_CREATE', createWindow);
    scheduleUpdateChecks();
    markStartComplete(bootUserData, app.getVersion(), executableSha256);
    breadcrumb('STARTUP_COMPLETE', 'INFO', { firstRun: firstRun.firstRun, reasons: firstRun.reasons.join(',') || 'none', ...memorySnapshot() });
    // Nothing below is needed for the application to be usable, and none of it can fail the start.
    void armCursorHelperAfterStart();
    // Only explicit diagnostics hash the running executable (streamed, 235 MB, 3 s after the start): a release build never rereads it.
    if (extendedDiagnostics) setTimeout(() => { void recordExecutableIdentity().then((sha) => { if (sha) markStartComplete(bootUserData, app.getVersion(), sha); }); }, 3000).unref();
  }).catch((error) => { breadcrumb('STARTUP_FAILED', 'FAIL', { error: String(error).slice(0, 200) }); dialog.showErrorBox(say('startupFailedTitle'), String(error)); app.quit(); });
}
app.on('before-quit', (event) => {
  if (quitting) return;
  event.preventDefault();
  quitting = true;
  void stopBackend().finally(() => app.quit());
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
