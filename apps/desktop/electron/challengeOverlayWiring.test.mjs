import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseAppliedWorldResult } from '../dist-electron/challengeOverlayModel.js';
import { shouldHideToTray, trayWanted } from '../dist-electron/trayPolicy.js';

// Challenge Overlay wiring (docs/CHALLENGE_OVERLAY.md): the answer parser, the tray policy and static checks of the sources. Static checks read the TEXT of the files; they say what the code
// contains, not how it behaves on Windows. Nothing here runs Electron, a window or the game.

const read = (name) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const world = { seedCode: 'DS1TR-ABC', masterSeed: 'my seed', profile: 'ds1tr-gen-v7', status: 'UNSPOILED', firstViewedAt: null, appVersion: '1.1.0' };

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

test('the tray exists only with the overlay AND its setting on, and never hides a quitting application', () => {
  assert.equal(trayWanted({ enabled: true, tray: true }), true);
  assert.equal(trayWanted({ enabled: true, tray: false }), false);
  assert.equal(trayWanted({ enabled: false, tray: true }), false);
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

test('the overlay modules start no process, open no connection and use none of the forbidden techniques', () => {
  const files = ['challengeOverlayController.ts', 'challengeOverlayGeometry.ts', 'challengeOverlayModel.ts', 'challengeOverlaySettings.ts', 'challengeOverlayTimers.ts', 'challengeOverlayWindow.ts', 'gameWindowTracker.ts', 'overlayPreload.cts', 'trayPolicy.ts'];
  const forbidden = [/child_process/, /\bspawn\b/, /\bexec(Sync|File)?\b/, /\bfork\(/, /utilityProcess/, /(?<![#\w.])fetch\(/, /\bhttp(s)?\b/, /WebSocket/, /\bnet\b\./, /desktopCapturer/, /ffi|koffi|ref-napi|node-gyp|\.node\b/i,
    /SetWinEventHook|WINEVENT_INCONTEXT|SetParent|SetWindowsHook|WH_KEYBOARD|WH_MOUSE|globalShortcut|uIOhook|powerShell|tasklist|wmic|Get-Process/i, /readProcessMemory|OpenProcess|CreateRemoteThread|LoadLibrary/i, /safeStorage|DPAPI|randomBytes|randomUUID|Math\.random|createHmac|createCipher|createSign|machine-?id|hostname\(|userInfo\(|networkInterfaces/i];
  for (const file of files) {
    const source = strip(read(file));
    for (const pattern of forbidden) assert.equal(pattern.test(source), false, `${file} matches ${pattern}`);
  }
});

test('the overlay preload exposes only a one-way listener and sends nothing', () => {
  const source = strip(read('overlayPreload.cts'));
  assert.equal((source.match(/exposeInMainWorld/g) ?? []).length, 1);
  assert.ok(source.includes("'overlayHost'"));
  assert.ok(source.includes('onView'));
  assert.equal(/ipcRenderer\.(send|invoke|sendSync|postMessage)/.test(source), false);
  assert.equal(/ipcRenderer\.on\('overlay:view'/.test(source), true);
});

test('main: every overlay IPC handler checks that the sender is the main window, and nothing is created before the window exists', () => {
  const source = strip(read('main.ts'));
  const handlers = [...source.matchAll(/ipcMain\.(?:handle|on)\('(overlay:[a-z-]+)'[\s\S]*?\n\}?\)?;?\n?/g)].map((match) => match[1]);
  assert.deepEqual(handlers.sort(), ['overlay:get', 'overlay:preview', 'overlay:set', 'overlay:world-answer', 'overlay:world-changed']);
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

test('this build has no game window tracker, so the overlay is reported as unable to follow the game', () => {
  const source = strip(read('main.ts'));
  assert.ok(source.includes('const gameWindowTracker = noGameWindowTracker;'));
});
