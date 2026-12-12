import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { parseAppliedWorldResult } from '../dist-electron/challengeOverlayModel.js';
import { shouldHideToTray, trayWanted } from '../dist-electron/trayPolicy.js';

// Challenge Overlay wiring (docs/CHALLENGE_OVERLAY.md): the answer parser, the tray policy and static checks of the sources. Static checks read the TEXT of the files; they say what the code
// contains, not how it behaves on Windows. Nothing here runs Electron, a window or the game.

const read = (name) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const world = { seedCode: 'DS1TR-ABC', masterSeed: 'my seed', profile: 'ds1tr-gen-v7', status: 'UNSPOILED', firstViewedAt: null, generatedAt: '2026-12-10T10:00:00.000Z', appVersion: '1.1.0' };

test('the applied-world answer is checked: a good one passes, anything else is an error answer', () => {
  assert.deepEqual(parseAppliedWorldResult({ ok: true, world }), { ok: true, world });
  assert.deepEqual(parseAppliedWorldResult({ ok: false, reason: 'unreliable' }), { ok: false, reason: 'unreliable' });
  for (const bad of [null, undefined, 5, 'x', [], {}, { ok: true }, { ok: true, world: null }, { ok: false, reason: 'weird' }, { ok: true, world: { ...world, status: 'PURPLE' } }, { ok: true, world: { ...world, seedCode: '' } }, { ok: true, world: { ...world, profile: 1 } }]) {
    const parsed = parseAppliedWorldResult(bad);
    if (bad && typeof bad === 'object' && bad.ok === false && bad.reason === 'weird') assert.deepEqual(parsed, { ok: false, reason: 'error' });
    else assert.equal(parsed.ok === true, false, JSON.stringify(bad));
  }
});

test('only a SPOILED world carries a first-view time, and a SPOILED one without it is not shown as a fact', () => {
  assert.equal(parseAppliedWorldResult({ ok: true, world: { ...world, status: 'SPOILED', firstViewedAt: '2026-12-01T10:00:00Z' } }).world.firstViewedAt, '2026-12-01T10:00:00Z');
  assert.equal(parseAppliedWorldResult({ ok: true, world: { ...world, status: 'SPOILED', firstViewedAt: null } }).ok, false);
  assert.equal(parseAppliedWorldResult({ ok: true, world: { ...world, status: 'SPOILED', firstViewedAt: 'not a date' } }).ok, false);
  assert.equal(parseAppliedWorldResult({ ok: true, world: { ...world, status: 'UNSPOILED', firstViewedAt: '2026-12-01T10:00:00Z' } }).world.firstViewedAt, null);
});

test('the tray is an application setting independent of the overlay, and never hides a quitting application', () => {
  for (const enabled of [true, false]) {
    assert.equal(trayWanted({ enabled, tray: true }), true, 'the tray follows its own setting, with the overlay on or off');
    assert.equal(trayWanted({ enabled, tray: false }), false);
  }
  assert.equal(shouldHideToTray({ trayExists: true, quitting: false }), true);
  assert.equal(shouldHideToTray({ trayExists: true, quitting: true }), false);
  assert.equal(shouldHideToTray({ trayExists: false, quitting: false }), false);
});

test('the overlay window is a click-through, non-focusable, inactive-showing, sandboxed, locked-down window', () => {
  const source = strip(read('challengeOverlayWindow.ts'));
  for (const needle of ['focusable: false', 'skipTaskbar: true', 'frame: false', 'transparent: true', 'setIgnoreMouseEvents(true)', 'showInactive()', 'sandbox: true', 'contextIsolation: true', 'nodeIntegration: false', 'devTools: false', "action: 'deny'", "'will-navigate'"]) {
    assert.ok(source.includes(needle), `missing ${needle}`);
  }
  // It never takes the focus, never hides itself from capture (OBS can see it), never opens developer tools.
  for (const forbidden of ['.focus(', 'setContentProtection', 'openDevTools', 'moveTop', 'setSkipTaskbar(false)']) assert.equal(source.includes(forbidden), false, `must not contain ${forbidden}`);
});

const OVERLAY_MODULES = ['challengeOverlayController.ts', 'challengeOverlayGeometry.ts', 'challengeOverlayModel.ts', 'challengeOverlaySettings.ts', 'challengeOverlayTimers.ts', 'challengeOverlayWindow.ts', 'gameWindowTracker.ts',
  'overlayPreload.cts', 'trayPolicy.ts', 'win32Api.ts', 'win32Loader.ts', 'windowsGameWindowTracker.ts'];

// The contract of the game window tracker (owner decision 2026-12-11), as two lists that are checked against the real sources:
//  - APPROVED: a passive read of the foreground window and of the identity and client area of the game window, through exactly ten documented functions, in win32Api.ts only.
//  - FORBIDDEN: everything that starts, injects, hooks, reads the memory of, changes or steers a process or a window. These stay forbidden in EVERY overlay module, win32Api.ts included.
const APPROVED_NATIVE_FUNCTIONS = ['ClientToScreen', 'CloseHandle', 'GetClientRect', 'GetForegroundWindow', 'GetWindowThreadProcessId', 'IsIconic', 'IsWindow', 'IsWindowVisible', 'OpenProcess', 'QueryFullProcessImageNameW'];
const FORBIDDEN = [
  // starting or talking to processes
  /child_process/, /\bspawn(Sync)?\b/, /\bexec(Sync|File|FileSync)?\b/, /\bfork\(/, /utilityProcess/, /powershell/i, /\btasklist\b/i, /\bwmic\b/i, /\bcmd\.exe\b/i, /Get-Process/i,
  // the network and capture
  /(?<![#\w.])fetch\(/, /\bhttp(s)?\b/, /WebSocket/, /desktopCapturer/,
  // hooks, injection, the memory of another process, tokens, jobs
  /SetWinEventHook|WINEVENT_INCONTEXT|SetWindowsHookEx|\bWH_[A-Z]+|globalShortcut|uIOhook|SetParent/, /ReadProcessMemory|WriteProcessMemory|VirtualAllocEx|VirtualQueryEx|CreateRemoteThread|LoadLibrary|PROCESS_ALL_ACCESS|PROCESS_VM_|OpenProcessToken|AdjustTokenPrivileges|CreateJobObject|AssignProcessToJobObject/,
  // enumerating, steering, changing windows and the cursor
  /EnumWindows|EnumProcesses|CreateToolhelp32Snapshot|Process32|FindWindow|GetWindowText|GetClassName/, /SetForegroundWindow|SetFocus|SetActiveWindow|BringWindowToTop|SetWindowPos|MoveWindow|ShowWindow|SetWindowLong|SendMessage|PostMessage|SendInput|keybd_event|mouse_event/,
  /SetCursorPos|ClipCursor|ShowCursor|GetCursorPos|SetCapture/,
  // secrets and identifiers (the tracker uses none)
  /safeStorage|DPAPI|randomBytes|randomUUID|Math\.random|createHmac|createCipher|createSign|machine-?id|hostname\(|userInfo\(|networkInterfaces/i,
];

test('the overlay modules use none of the forbidden techniques: no process, network, hook, memory read, window steering, cursor or secret', () => {
  for (const file of OVERLAY_MODULES) {
    const source = strip(read(file));
    for (const pattern of FORBIDDEN) assert.equal(pattern.test(source), false, `${file} matches ${pattern}`);
  }
});

test('the native functions are declared in win32Api.ts only, and they are exactly the ten approved passive ones', () => {
  const declared = [...strip(read('win32Api.ts')).matchAll(/__stdcall (\w+)\(/g)].map((match) => match[1]).sort();
  assert.deepEqual(declared, APPROVED_NATIVE_FUNCTIONS);
  for (const file of OVERLAY_MODULES.filter((name) => name !== 'win32Api.ts')) assert.equal(/__stdcall|\.func\(|koffi\.load|\.load\('/.test(strip(read(file))), false, `${file} declares a native function`);
});

test('OpenProcess is called in one place and only with PROCESS_QUERY_LIMITED_INFORMATION; every handle is closed in a finally block', () => {
  const source = strip(read('win32Api.ts'));
  const calls = [...source.matchAll(/(?<!__stdcall )OpenProcess\(([^)]*)\)/g)].map((match) => match[1]);
  assert.deepEqual(calls, ['PROCESS_QUERY_LIMITED_INFORMATION, 0, pid']);
  assert.match(source, /export const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;/);
  assert.match(source, /try \{[\s\S]*QueryFullProcessImageNameW[\s\S]*\} finally \{[\s\S]*CloseHandle\(handle\)/);
});

test('Koffi is required in one place, inside a function (lazily), and in no other file; nothing imports it at the top', () => {
  const loader = strip(read('win32Loader.ts'));
  assert.match(loader, /load\('koffi'\)/);
  assert.match(loader, /load\(vendored\)/);
  assert.match(loader, /'vendor', 'koffi', 'index\.cjs'/);
  assert.match(loader, /const defaultRequire = \(\): unknown => \{/, 'inside a function, never at module level');
  assert.equal(/^(const|let|var)\s+\w+\s*=\s*(load|require)/m.test(loader), false);
  for (const file of readdirSync(new URL('.', import.meta.url)).filter((name) => /\.(ts|cts)$/.test(name) && name !== 'win32Loader.ts')) {
    const source = strip(read(file));
    assert.equal(/from 'koffi'|require\('koffi'\)|import\('koffi'\)/.test(source), false, `${file} loads Koffi`);
  }
  const main = strip(read('main.ts'));
  assert.equal(/koffi/i.test(main), false, 'main.ts never names Koffi: it only calls the lazy loader');
  assert.ok(main.includes('loadApi: () => loadWin32Api()'));
  assert.equal(/^\s*(const|let)\s+\w+\s*=\s*loadWin32Api\(/m.test(main), false, 'the loader is not run at module level');
});

test('the overlay preload exposes only a one-way listener and sends nothing', () => {
  const source = strip(read('overlayPreload.cts'));
  assert.equal((source.match(/exposeInMainWorld/g) ?? []).length, 1);
  assert.ok(source.includes("'overlayHost'"));
  assert.ok(source.includes('onView'));
  assert.ok(source.includes('onLanguage'));
  assert.equal(/ipcRenderer\.(send|invoke|sendSync|postMessage)/.test(source), false);
  assert.deepEqual([...source.matchAll(/ipcRenderer\.on\('([^']+)'/g)].map((match) => match[1]), ['overlay:view', 'overlay:language']);
});

test('main: every overlay IPC handler checks that the sender is the main window, and nothing is created before the window exists', () => {
  const source = strip(read('main.ts'));
  const handlers = [...source.matchAll(/ipcMain\.(?:handle|on)\('(overlay:[a-z-]+)'[\s\S]*?\n\}?\)?;?\n?/g)].map((match) => match[1]);
  assert.deepEqual(handlers.sort(), ['overlay:game-path', 'overlay:get', 'overlay:preview', 'overlay:set', 'overlay:world-answer', 'overlay:world-changed']);
  for (const name of handlers) {
    const start = source.indexOf(`'${name}'`);
    const chunk = source.slice(start, start + 400);
    assert.ok(/fromMainWindow\(/.test(chunk), `${name} does not check the sender`);
  }
  // The main process starts no request of its own: the applied world comes through the interface's loopback client.
  assert.equal(/(?<![#\w.])fetch\(/.test(source), false);
  assert.ok(source.includes("'overlay:world-request'"));
  // Configured and made ready only after the main window stage; disposed on quit.
  assert.ok(source.indexOf("stage('WINDOW_CREATE', createWindow)") < source.indexOf('overlay.configure(overlaySettings())'));
  assert.ok(source.indexOf('overlay.configure(overlaySettings())') < source.indexOf('overlay.setReady(true)'));
  assert.ok(/overlay\.dispose\(\)/.test(source));
  // The overlay cannot be switched on where nothing can follow the game window.
  assert.ok(/!gameWindowTracker\.available && next\.enabled/.test(source));
  // The preload of the main window offers the overlay settings, not the card channel.
  const preload = strip(read('preload.cts'));
  assert.equal(preload.includes('overlay:view'), false);
});

test('main builds the tracker factory from the lazy loader and the platform check, and reports a failed tracker to the interface instead of failing', () => {
  const source = strip(read('main.ts'));
  assert.ok(source.includes('createWindowsTrackerFactory({'));
  assert.ok(source.includes('trackerSupported()'));
  assert.ok(source.includes('onTrackerFailure: (reason) => { overlayTrackerFailure = reason; }'));
  assert.ok(source.includes("'native-tracker-failed'"));
  assert.ok(source.includes('overlay.languageChanged(currentLanguage())'));
  // The tracker's timer is not main.ts's: main.ts still has no periodic timer of its own.
  assert.equal(/setInterval\(/.test(source), false);
});

test('regression: the overlay follows the folder the interface validated, never a stale remembered path (the card vanished after a restart)', async () => {
  const { chooseOverlayGameFolder } = await import('../dist-electron/overlayGameFolder.js');
  const real = 'C:\\Games\\DARK SOULS REMASTERED';
  const stale = 'C:\\Games\\DARK SOULS REMASTERED\\facegen';
  const holds = (folder) => folder === real;
  assert.equal(chooseOverlayGameFolder({ reported: real, remembered: stale, hasExecutable: holds }), real, 'the reported folder wins');
  assert.equal(chooseOverlayGameFolder({ reported: '', remembered: stale, hasExecutable: holds }), '', 'a remembered subfolder without the executable is not used (before the interface reported)');
  assert.equal(chooseOverlayGameFolder({ reported: '', remembered: real, hasExecutable: holds }), real, 'a remembered folder that holds the executable is a valid fallback');
  assert.equal(chooseOverlayGameFolder({ reported: '', remembered: '', hasExecutable: holds }), '');
  const main = strip(read('main.ts'));
  assert.doesNotMatch(main.slice(main.indexOf('const gameWindowTracker'), main.indexOf('const overlaySettings')), /settings\.gamePath/u, 'the tracker does not read the remembered path directly');
  assert.match(main, /const gamePath = overlayGameFolder\(\);/u, 'the world request uses the chosen folder');
  assert.match(main, /ipcMain\.on\('overlay:game-path'/u);
  assert.match(strip(read('preload.cts')), /gamePath: \(gamePath: string\)/u);
  const app = strip(readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8'));
  assert.match(app, /overlay\?\.gamePath\(config\.gamePath\)/u, 'the interface reports its validated installation');
  assert.match(app, /overlayAppliedWorld\(gamePathRef\.current \|\| request\.gamePath\)/u, 'the interface answers about its own installation');
});

test('the generation time of a world is a date or nothing: a missing or damaged one never turns the answer into an error and never becomes a date', () => {
  assert.equal(parseAppliedWorldResult({ ok: true, world }).world.generatedAt, '2026-12-10T10:00:00.000Z');
  for (const bad of [undefined, null, '', 'yesterday', 12345, {}, 'x'.repeat(100)]) {
    const parsed = parseAppliedWorldResult({ ok: true, world: { ...world, generatedAt: bad } });
    assert.equal(parsed.ok, true, String(bad));
    assert.equal(parsed.world.generatedAt, null, String(bad));
  }
});
