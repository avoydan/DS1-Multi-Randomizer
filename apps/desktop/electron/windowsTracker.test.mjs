import assert from 'node:assert/strict';
import test from 'node:test';
import { IMAGE_PATH_CAPACITY, PROCESS_QUERY_LIMITED_INFORMATION, Win32Error, createKoffiWin32Api, toBool, toHandle } from '../dist-electron/win32Api.js';
import { describeLoadError, loadWin32Api, trackerSupported } from '../dist-electron/win32Loader.js';
import {
  GAME_EXECUTABLE, IDENTITY_RECHECK_MS, MAX_CONSECUTIVE_ERRORS, POLL_ACTIVE_MS, POLL_IDLE_MS, REJECT_CACHE_MS, comparablePath, createWindowsTrackerFactory, isGameImage,
} from '../dist-electron/windowsGameWindowTracker.js';

// The Windows game window tracker, tested on mocks only (docs/CHALLENGE_OVERLAY.md). No native module is loaded, no Windows function is called, no window or game exists here. These tests say how
// the code behaves for the answers a fake Windows gives it. They say nothing about what the real Windows APIs return, which is the first thing the isolated runtime QA checks.

const GAME = 'C:\\Games\\Steam\\steamapps\\common\\DARK SOULS REMASTERED\\DarkSoulsRemastered.exe';

// ---- a fake Koffi: records every declaration and call; its "Windows" is a small state object --------------------------------------------------------------------------------------------------
function fakeKoffi(world = {}) {
  const state = {
    foreground: 100, windows: new Map([[100, { pid: 4242, visible: true, iconic: false, client: { w: 1280, h: 720 }, origin: { x: 50, y: 40 } }]]),
    processes: new Map([[4242, GAME]]), nextHandle: 7000, openHandles: new Set(), opens: [], closes: [], declared: [], loaded: [], unloaded: [], failDeclare: null, failLoad: null,
    queryOutcome: 'ok', closeResult: 1, rawReturns: {}, ...world,
  };
  const impl = {
    GetForegroundWindow: () => ('GetForegroundWindow' in state.rawReturns ? state.rawReturns.GetForegroundWindow : state.foreground),
    IsWindow: (hwnd) => (state.windows.has(hwnd) ? 1 : 0),
    IsWindowVisible: (hwnd) => (state.windows.get(hwnd)?.visible ? 1 : 0),
    IsIconic: (hwnd) => (state.windows.get(hwnd)?.iconic ? 1 : 0),
    GetWindowThreadProcessId: (hwnd, out) => { const w = state.windows.get(hwnd); if (!w) return 0; out.writeUInt32LE(w.pid, 0); return 77; },
    GetClientRect: (hwnd, rect) => { const w = state.windows.get(hwnd); if (!w) return 0; rect.writeInt32LE(0, 0); rect.writeInt32LE(0, 4); rect.writeInt32LE(w.client.w, 8); rect.writeInt32LE(w.client.h, 12); return 1; },
    ClientToScreen: (hwnd, point) => { const w = state.windows.get(hwnd); if (!w) return 0; point.writeInt32LE(w.origin.x, 0); point.writeInt32LE(w.origin.y, 4); return 1; },
    OpenProcess: (access, inherit, pid) => {
      state.opens.push({ access, inherit, pid });
      if (!state.processes.has(pid)) return 0;
      const handle = state.nextHandle++; state.openHandles.add(handle); return handle;
    },
    QueryFullProcessImageNameW: (handle, flags, name, size) => {
      if (!state.openHandles.has(handle)) return 0;
      if (state.queryOutcome === 'throw') throw new Error('native failure');
      if (state.queryOutcome === 'fail') return 0;
      const image = state.processes.get(state.lastPid);
      const bytes = Buffer.from(image, 'utf16le'); bytes.copy(name); size.writeUInt32LE(state.queryOutcome === 'badlength' ? 0 : image.length, 0); return 1;
    },
    CloseHandle: (handle) => { state.closes.push(handle); state.openHandles.delete(handle); return state.closeResult; },
  };
  const wrapOpen = impl.OpenProcess;
  impl.OpenProcess = (access, inherit, pid) => { state.lastPid = pid; return wrapOpen(access, inherit, pid); };
  const library = (name) => ({
    func: (prototype) => {
      const fn = /(\w+)\(/u.exec(prototype)[1];
      state.declared.push({ library: name, fn, prototype });
      if (state.failDeclare === fn) throw new Error('syntax error in the prototype');
      return (...args) => impl[fn](...args);
    },
    unload: () => { state.unloaded.push(name); },
  });
  return { state, koffi: { load: (name) => { if (state.failLoad) throw new Error('cannot load'); state.loaded.push(name); return library(name); } } };
}

// ---- win32Api: the passive reads --------------------------------------------------------------------------------------------------------------------------------------------------------
test('only the approved passive functions are declared: the ten of the owner decision, from user32 and kernel32 and nothing else', () => {
  const { state, koffi } = fakeKoffi();
  createKoffiWin32Api(koffi);
  assert.deepEqual(state.loaded, ['user32.dll', 'kernel32.dll']);
  assert.deepEqual(state.declared.map((entry) => entry.fn).sort(), ['ClientToScreen', 'CloseHandle', 'GetClientRect', 'GetForegroundWindow', 'GetWindowThreadProcessId', 'IsIconic', 'IsWindow', 'IsWindowVisible', 'OpenProcess', 'QueryFullProcessImageNameW']);
  for (const entry of state.declared) assert.match(entry.prototype, /__stdcall/u);
});

test('window handles are 64-bit: they are passed as intptr_t, never as 32-bit values', () => {
  const { state, koffi } = fakeKoffi();
  createKoffiWin32Api(koffi);
  for (const entry of state.declared.filter((declared) => declared.fn !== 'OpenProcess' && declared.fn !== 'GetForegroundWindow')) assert.match(entry.prototype, /intptr_t (hwnd|process|handle)/u, entry.fn);
  assert.match(state.declared.find((entry) => entry.fn === 'GetForegroundWindow').prototype, /^intptr_t /u);
  assert.match(state.declared.find((entry) => entry.fn === 'OpenProcess').prototype, /^intptr_t /u);
});

test('the foreground window, the process of a window, visibility and minimization are read and validated', () => {
  const { state, koffi } = fakeKoffi();
  const api = createKoffiWin32Api(koffi);
  assert.equal(api.foregroundWindow(), 100);
  assert.equal(api.windowProcessId(100), 4242);
  assert.equal(api.isWindow(100), true);
  assert.equal(api.isWindowVisible(100), true);
  assert.equal(api.isIconic(100), false);
  state.windows.get(100).iconic = true; state.windows.get(100).visible = false;
  assert.equal(api.isIconic(100), true);
  assert.equal(api.isWindowVisible(100), false);
  assert.equal(api.windowProcessId(555), null, 'a window that does not exist has no process');
  assert.equal(api.isWindow(555), false);
});

test('values that are not what Windows documents are errors, not guesses: wrong types, 64-bit values past the safe range, negative handles', () => {
  const { state, koffi } = fakeKoffi();
  const api = createKoffiWin32Api(koffi);
  state.rawReturns.GetForegroundWindow = 0;
  assert.equal(api.foregroundWindow(), null, 'no foreground window is a normal answer');
  for (const bad of ['100', 1.5, Number.NaN, null, undefined, 2n ** 70n, {}]) {
    state.rawReturns.GetForegroundWindow = bad;
    assert.throws(() => api.foregroundWindow(), (error) => error instanceof Win32Error && /bad-handle/u.test(error.code), String(bad));
  }
  state.rawReturns.GetForegroundWindow = 5n;
  assert.equal(api.foregroundWindow(), 5, 'a small BigInt is a handle');
  assert.equal(toHandle(-1, 'x'), null, 'a negative value is no window');
  assert.throws(() => toBool('1', 'x'), Win32Error);
  assert.equal(toBool(0, 'x'), false);
  assert.equal(toBool(4, 'x'), true);
  for (const bad of [0, -3, 1.5, '12', Number.NaN, 2 ** 60]) assert.throws(() => api.isWindow(bad), (error) => error instanceof Win32Error && /bad-argument/u.test(error.code), String(bad));
});

test('the client area is returned in physical screen pixels, negative origins included, and a window with no usable area is null', () => {
  const { state, koffi } = fakeKoffi();
  const api = createKoffiWin32Api(koffi);
  assert.deepEqual(api.clientRect(100), { x: 50, y: 40, width: 1280, height: 720 });
  state.windows.get(100).origin = { x: -2560, y: -300 };
  assert.deepEqual(api.clientRect(100), { x: -2560, y: -300, width: 1280, height: 720 });
  state.windows.get(100).client = { w: 0, h: 0 };
  assert.equal(api.clientRect(100), null, 'a minimized window has an empty client area');
  state.windows.get(100).client = { w: 99999, h: 720 };
  assert.equal(api.clientRect(100), null, 'an impossible size is refused');
  state.windows.get(100).client = { w: 1280, h: 720 }; state.windows.get(100).origin = { x: 2 ** 30, y: 0 };
  assert.equal(api.clientRect(100), null, 'an impossible position is refused');
  assert.equal(api.clientRect(555), null);
});

test('the process image is asked for with PROCESS_QUERY_LIMITED_INFORMATION only, the handle is closed, and no other access right is ever used', () => {
  const { state, koffi } = fakeKoffi();
  const api = createKoffiWin32Api(koffi);
  state.processes.set(4242, GAME);
  const image = api.processImagePath(4242);
  assert.equal(image, GAME);
  assert.deepEqual(state.opens, [{ access: PROCESS_QUERY_LIMITED_INFORMATION, inherit: 0, pid: 4242 }]);
  assert.equal(PROCESS_QUERY_LIMITED_INFORMATION, 0x1000);
  assert.equal(state.openHandles.size, 0);
  assert.deepEqual(api.handles, { opened: 1, closed: 1, closeFailed: 0 });
});

test('every handle that was opened is closed: a failed query, a native exception, a nonsense length and an unreadable process all end with opened = closed', () => {
  for (const queryOutcome of ['fail', 'throw', 'badlength']) {
    const { state, koffi } = fakeKoffi({ queryOutcome });
    const api = createKoffiWin32Api(koffi);
    try { api.processImagePath(4242); } catch { /* the error is the answer */ }
    assert.equal(state.openHandles.size, 0, `${queryOutcome}: nothing is left open`);
    assert.deepEqual(api.handles, { opened: 1, closed: 1, closeFailed: 0 }, queryOutcome);
  }
  const { state, koffi } = fakeKoffi();
  const api = createKoffiWin32Api(koffi);
  assert.equal(api.processImagePath(9999), null, 'OpenProcess refused (no such process, no access): nothing was opened, nothing is closed');
  assert.deepEqual(api.handles, { opened: 0, closed: 0, closeFailed: 0 });
  assert.deepEqual(state.closes, []);
});

test('a CloseHandle that fails is counted, not hidden', () => {
  const { koffi } = fakeKoffi({ closeResult: 0 });
  const api = createKoffiWin32Api(koffi);
  api.processImagePath(4242);
  assert.deepEqual(api.handles, { opened: 1, closed: 0, closeFailed: 1 });
});

test('the buffer for the image path is bounded and a path of the right size is decoded as UTF-16', () => {
  assert.equal(IMAGE_PATH_CAPACITY, 4096);
  const { state, koffi } = fakeKoffi();
  const api = createKoffiWin32Api(koffi);
  state.processes.set(4242, 'C:\\Gry\\Mroczne Dusze – zażółć\\DarkSoulsRemastered.exe');
  assert.equal(api.processImagePath(4242), 'C:\\Gry\\Mroczne Dusze – zażółć\\DarkSoulsRemastered.exe');
});

test('a library that cannot be loaded, a prototype that is refused, and a call after dispose are all Win32Errors with a code', () => {
  assert.throws(() => createKoffiWin32Api(fakeKoffi({ failLoad: true }).koffi), (error) => error.code === 'library-load-failed');
  assert.throws(() => createKoffiWin32Api(fakeKoffi({ failDeclare: 'IsIconic' }).koffi), (error) => error.code === 'declare-failed:IsIconic');
  const { state, koffi } = fakeKoffi();
  const api = createKoffiWin32Api(koffi);
  api.dispose(); api.dispose();
  assert.deepEqual(state.unloaded, ['user32.dll', 'kernel32.dll'], 'unloaded once');
  assert.throws(() => api.foregroundWindow(), (error) => error.code === 'disposed');
});

// ---- the lazy loader --------------------------------------------------------------------------------------------------------------------------------------------------------------
test('Koffi is required only when the loader runs, never on import; an unsupported platform never touches it', () => {
  let required = 0;
  const requireKoffi = () => { required += 1; return fakeKoffi().koffi; };
  assert.equal(required, 0, 'importing the module required nothing');
  assert.throws(() => loadWin32Api({ platform: 'linux', arch: 'x64', requireKoffi }), (error) => /unsupported-platform:linux-x64/u.test(error.code));
  assert.throws(() => loadWin32Api({ platform: 'win32', arch: 'arm64', requireKoffi }), (error) => /unsupported-platform:win32-arm64/u.test(error.code));
  assert.equal(required, 0);
  const api = loadWin32Api({ platform: 'win32', arch: 'x64', requireKoffi });
  assert.equal(required, 1);
  assert.equal(typeof api.foregroundWindow, 'function');
  assert.equal(trackerSupported('win32', 'x64'), true);
  assert.equal(trackerSupported('win32', 'ia32'), false);
  assert.equal(trackerSupported('darwin', 'arm64'), false);
});

test('a missing or broken binding is a short, safe diagnostic: no user name, bounded, never an unhandled error', () => {
  const missing = () => { throw new Error("Cannot find module 'koffi' in C:\\Users\\Jan Kowalski\\AppData\\Local\\Programs\\app.asar\\node_modules"); };
  let failure;
  try { loadWin32Api({ platform: 'win32', arch: 'x64', requireKoffi: missing }); } catch (error) { failure = error; }
  assert.ok(failure instanceof Win32Error);
  assert.match(failure.code, /^koffi-load-failed: Cannot find module/u);
  assert.equal(failure.code.includes('Kowalski'), false);
  assert.ok(failure.code.length <= 200);
  assert.match(describeLoadError(new Error('x'.repeat(1000))), /^koffi-load-failed: x{1,160}$/u);
  assert.throws(() => loadWin32Api({ platform: 'win32', arch: 'x64', requireKoffi: () => ({}) }), (error) => /unexpected module/u.test(error.code));
  assert.throws(() => loadWin32Api({ platform: 'win32', arch: 'x64', requireKoffi: () => null }), Win32Error);
});

// ---- the polling tracker, on a fake Windows and fake timers ----------------------------------------------------------------------------------------------------------------------------
function fakeApi(initial = {}) {
  const s = {
    foreground: null, windows: new Map(), images: new Map(), calls: { imagePath: 0, foreground: 0, clientRect: 0, windowProcessId: 0 }, throwOn: null, disposed: 0, ...initial,
  };
  const maybeThrow = (name) => { if (s.throwOn === name || s.throwOn === '*') throw new Win32Error(`fake-${name}`); };
  return {
    s,
    api: {
      handles: { opened: 0, closed: 0, closeFailed: 0 },
      foregroundWindow: () => { s.calls.foreground += 1; maybeThrow('foregroundWindow'); return s.foreground; },
      isWindow: (hwnd) => { maybeThrow('isWindow'); return s.windows.has(hwnd); },
      isWindowVisible: (hwnd) => s.windows.get(hwnd)?.visible ?? false,
      isIconic: (hwnd) => s.windows.get(hwnd)?.iconic ?? false,
      windowProcessId: (hwnd) => { s.calls.windowProcessId += 1; maybeThrow('windowProcessId'); return s.windows.get(hwnd)?.pid ?? null; },
      processImagePath: (pid) => { s.calls.imagePath += 1; maybeThrow('processImagePath'); return s.images.get(pid) ?? null; },
      clientRect: (hwnd) => { s.calls.clientRect += 1; return s.windows.get(hwnd)?.rect ?? null; },
      dispose: () => { s.disposed += 1; },
    },
  };
}
const rect = (x = 0, y = 0, width = 1920, height = 1080) => ({ x, y, width, height });
const gameWindow = (extra = {}) => ({ pid: 4242, visible: true, iconic: false, rect: rect(), ...extra });

function trackerHarness({ expected = GAME, win = {}, loadFails = false } = {}) {
  const fake = fakeApi({ foreground: 100, windows: new Map([[100, gameWindow()]]), images: new Map([[4242, GAME]]), ...win });
  const clock = { now: 1_000_000, timers: [], loads: 0, cleared: 0 };
  const timers = { setTimeout: (callback, ms) => { const timer = { callback, ms, live: true }; clock.timers.push(timer); return timer; }, clearTimeout: (timer) => { timer.live = false; clock.cleared += 1; } };
  const deps = {
    loadApi: () => { clock.loads += 1; if (loadFails) throw new Win32Error('koffi-load-failed: nope'); return fake.api; },
    timers, now: () => clock.now, expectedExecutable: () => expected, log: () => undefined,
  };
  const factory = createWindowsTrackerFactory(deps, true);
  const events = [];
  const failures = [];
  const tracker = factory.create();
  /** Runs the pending timeout (advancing the clock by its delay) and returns the delay that was scheduled. */
  const step = () => { const pending = clock.timers.filter((timer) => timer.live); assert.equal(pending.length, 1, 'exactly one pending read'); const [timer] = pending; timer.live = false; clock.now += timer.ms; timer.callback(); return timer.ms; };
  const pending = () => clock.timers.filter((timer) => timer.live);
  return { tracker, factory, fake, clock, events, failures, step, pending, start: () => tracker.start((state) => events.push(state), (reason) => failures.push(reason)) };
}

test('nothing is loaded and no timer exists until the tracker is started', () => {
  const h = trackerHarness();
  assert.equal(h.clock.loads, 0);
  assert.equal(h.clock.timers.length, 0);
  h.start();
  assert.equal(h.clock.loads, 1);
});

test('the game is recognised by its process image, not its title, and a window of another program is ignored', () => {
  const h = trackerHarness({ win: { foreground: 200, windows: new Map([[200, gameWindow({ pid: 9 })]]), images: new Map([[9, 'C:\\Windows\\explorer.exe']]) } });
  h.start();
  assert.deepEqual(h.events, []);
  h.fake.s.windows.set(100, gameWindow()); h.fake.s.images.set(4242, GAME); h.fake.s.foreground = 100;
  h.step();
  assert.deepEqual(h.events.at(-1), { kind: 'visible', clientRect: rect(), foreground: true });
  assert.equal(Object.keys(h.fake.api).some((name) => /title|text|class/iu.test(name)), false, 'the API offers no way to read a title');
});

test('a program with the right name in a different folder is not the configured game; with no folder known the name decides; the comparison ignores case and slashes', () => {
  assert.equal(isGameImage('D:\\Other\\DarkSoulsRemastered.exe', GAME), false);
  assert.equal(isGameImage(GAME.toUpperCase(), GAME), true);
  assert.equal(isGameImage(GAME.replace(/\\/gu, '/'), GAME), true);
  assert.equal(isGameImage('\\\\?\\' + GAME, GAME), true);
  assert.equal(isGameImage('D:\\Other\\DarkSoulsRemastered.exe', null), true);
  assert.equal(isGameImage('D:\\Other\\DarkSoulsII.exe', null), false);
  assert.equal(isGameImage('D:\\x\\NotDarkSoulsRemastered.exe', null), false);
  assert.equal(comparablePath('C:/A/b/'), 'c:\\a\\b');
  assert.equal(GAME_EXECUTABLE, 'DarkSoulsRemastered.exe');
  const h = trackerHarness({ expected: 'D:\\Elsewhere\\DarkSoulsRemastered.exe' });
  h.start();
  assert.deepEqual(h.events, [], 'the right program name in the wrong installation is not followed');
});

test('follow: foreground -> visible and foreground; alt-tab -> visible, not foreground; minimized -> minimized; closed -> absent; back to the game -> visible again', () => {
  const h = trackerHarness();
  h.start();
  assert.deepEqual(h.events.at(-1), { kind: 'visible', clientRect: rect(), foreground: true });
  h.fake.s.foreground = 300;                                   // alt-tab to another program
  h.step();
  assert.deepEqual(h.events.at(-1), { kind: 'visible', clientRect: rect(), foreground: false });
  h.fake.s.windows.get(100).iconic = true;                      // minimized
  h.step();
  assert.deepEqual(h.events.at(-1), { kind: 'minimized' });
  h.fake.s.windows.get(100).iconic = false; h.fake.s.foreground = 100;   // restored
  h.step();
  assert.deepEqual(h.events.at(-1), { kind: 'visible', clientRect: rect(), foreground: true });
  h.fake.s.windows.delete(100);                                 // the game ends
  h.step();
  assert.deepEqual(h.events.at(-1), { kind: 'absent' });
  h.fake.s.foreground = 100; h.fake.s.windows.set(100, gameWindow({ pid: 5555 })); h.fake.s.images.set(5555, GAME);   // started again (a new process)
  h.step();
  assert.deepEqual(h.events.at(-1), { kind: 'visible', clientRect: rect(), foreground: true });
});

test('moving to another monitor, resizing and changing DPI show up as a new client rectangle, and only then (a state that did not change is not reported)', () => {
  const h = trackerHarness();
  h.start();
  const count = h.events.length;
  h.step(); h.step();
  assert.equal(h.events.length, count, 'the same state is not reported again');
  h.fake.s.windows.get(100).rect = rect(1920, -200, 1920, 1080);   // another monitor, above the primary
  h.step();
  assert.deepEqual(h.events.at(-1).clientRect, rect(1920, -200, 1920, 1080));
  h.fake.s.windows.get(100).rect = rect(1920, -200, 1280, 720);    // resized
  h.step();
  assert.deepEqual(h.events.at(-1).clientRect, rect(1920, -200, 1280, 720));
  h.fake.s.windows.get(100).rect = rect(-3840, 0, 3840, 2160);     // a 200% monitor to the left (negative coordinates)
  h.step();
  assert.deepEqual(h.events.at(-1).clientRect, rect(-3840, 0, 3840, 2160));
  assert.equal(h.events.length, count + 3);
});

test('a hidden window or one with no client area is treated as not showing (the overlay hides)', () => {
  const h = trackerHarness();
  h.start();
  h.fake.s.windows.get(100).visible = false; h.step();
  assert.deepEqual(h.events.at(-1), { kind: 'minimized' });
  h.fake.s.windows.get(100).visible = true; h.fake.s.windows.get(100).rect = null; h.step();
  assert.deepEqual(h.events.at(-1), { kind: 'minimized' });
});

test('polling rate: about 200 ms while the game is in the foreground, about 500 ms otherwise (searching, minimized, in the background); one pending read at a time', () => {
  assert.equal(POLL_ACTIVE_MS, 200);
  assert.equal(POLL_IDLE_MS, 500);
  const h = trackerHarness();
  h.start();
  assert.equal(h.pending().length, 1);
  assert.equal(h.pending()[0].ms, POLL_ACTIVE_MS, 'game active');
  h.fake.s.foreground = 300; assert.equal(h.step(), POLL_ACTIVE_MS); assert.equal(h.pending()[0].ms, POLL_IDLE_MS, 'game in the background');
  h.fake.s.windows.get(100).iconic = true; h.step(); assert.equal(h.pending()[0].ms, POLL_IDLE_MS, 'minimized');
  h.fake.s.windows.delete(100); h.step(); assert.equal(h.pending()[0].ms, POLL_IDLE_MS, 'game gone: searching');
});

test('reads never overlap: a tick that fires while one is running does nothing', () => {
  const h = trackerHarness();
  h.start();
  const [timer] = h.pending();
  let reentered = 0;
  const original = h.fake.api.foregroundWindow;
  h.fake.api.foregroundWindow = () => { if (reentered === 0) { reentered += 1; timer.callback(); } return original(); };
  timer.live = false; h.clock.now += 200; timer.callback();
  assert.equal(h.pending().length, 1, 'one next read, not two');
});

test('the process image is not asked for on every tick: once to identify, again only when the window returns to the foreground and every IDENTITY_RECHECK_MS in the foreground', () => {
  const h = trackerHarness();
  h.start();
  assert.equal(h.fake.s.calls.imagePath, 1);
  for (let i = 0; i < 100; i += 1) h.step();                    // 100 ticks of 200 ms = 20 s in the foreground
  assert.equal(h.fake.s.calls.imagePath, 1, `no image queries in 20 s (the recheck is every ${IDENTITY_RECHECK_MS} ms)`);
  h.clock.now += IDENTITY_RECHECK_MS; h.step();
  assert.equal(h.fake.s.calls.imagePath, 2);
  h.fake.s.foreground = 300; h.step(); h.step();
  assert.equal(h.fake.s.calls.imagePath, 2, 'in the background it is not asked');
  h.fake.s.foreground = 100; h.step();
  assert.equal(h.fake.s.calls.imagePath, 3, 'asked again when the window returns');
});

test('the rejected window of another program is remembered briefly: sitting in a browser does not query its process every tick', () => {
  const h = trackerHarness({ win: { foreground: 200, windows: new Map([[200, gameWindow({ pid: 9 })]]), images: new Map([[9, 'C:\\Program Files\\Browser\\browser.exe']]) } });
  h.start();
  for (let i = 0; i < 40; i += 1) h.step();                     // 40 x 500 ms = 20 s
  const queries = h.fake.s.calls.imagePath;
  assert.ok(queries <= 1 + Math.ceil(20_000 / REJECT_CACHE_MS) + 1, `image queries while a stranger is in front: ${queries}`);
  assert.ok(queries >= 2, 'but it is asked again after the cache expires (a process id can be reused)');
});

test('a reused window handle or process id is not trusted: if the window now belongs to another process, the identity is dropped at once', () => {
  const h = trackerHarness();
  h.start();
  h.fake.s.windows.get(100).pid = 6000;                          // Windows reused the handle for another program's window
  h.fake.s.images.set(6000, 'C:\\Windows\\notepad.exe');
  h.step();
  assert.deepEqual(h.events.at(-1), { kind: 'absent' });
  h.step();
  assert.deepEqual(h.events.at(-1), { kind: 'absent' }, 'and it is not followed as the game');
});

test('the identity is checked again: if the process behind the same window is no longer the game, the overlay hides', () => {
  const h = trackerHarness();
  h.start();
  h.fake.s.foreground = 300; h.step();
  h.fake.s.images.set(4242, 'C:\\Temp\\other.exe');              // the same process id now names another image
  h.fake.s.foreground = 100; h.step();
  assert.deepEqual(h.events.at(-1), { kind: 'absent' });
});

test('a read that fails hides the overlay at once; a few failures in a row stop the tracker with a reason; a success resets the count', () => {
  const h = trackerHarness();
  h.start();
  h.fake.s.throwOn = 'isWindow'; h.step();
  assert.deepEqual(h.events.at(-1), { kind: 'absent' });
  h.fake.s.throwOn = null; h.step();                              // recovered: found again from the foreground window
  assert.deepEqual(h.events.at(-1), { kind: 'visible', clientRect: rect(), foreground: true });
  for (let round = 0; round < 3; round += 1) { h.fake.s.throwOn = '*'; for (let i = 0; i < MAX_CONSECUTIVE_ERRORS - 1; i += 1) h.step(); h.fake.s.throwOn = null; h.step(); }
  assert.deepEqual(h.failures, [], 'failures separated by a success never add up');
  h.fake.s.throwOn = '*';
  for (let i = 0; i < MAX_CONSECUTIVE_ERRORS - 1; i += 1) h.step();
  assert.deepEqual(h.failures, []);
  h.step();
  assert.equal(h.failures.length, 1);
  assert.match(h.failures[0], /^read-failed:fake-/u);
  assert.equal(h.pending().length, 0, 'the tracker stopped: no more reads');
  assert.equal(h.fake.s.disposed, 1, 'and released the native functions');
});

test('a binding that cannot be loaded is reported at start with its code; no timer, nothing to release, the application goes on', () => {
  const h = trackerHarness({ loadFails: true });
  h.start();
  assert.deepEqual(h.failures, ['koffi-load-failed: nope']);
  assert.equal(h.pending().length, 0);
  assert.equal(h.fake.s.disposed, 0);
  h.tracker.stop(); h.tracker.stop();
});

test('stop clears the pending read and releases the native functions once, and a tracker can be stopped twice', () => {
  const h = trackerHarness();
  h.start();
  assert.equal(h.pending().length, 1);
  h.tracker.stop(); h.tracker.stop();
  assert.equal(h.pending().length, 0);
  assert.equal(h.fake.s.disposed, 1);
  const count = h.events.length;
  h.fake.s.foreground = 300;
  assert.equal(h.events.length, count, 'nothing is reported after stop');
});

test('the tracker factory is available only where the platform is supported, and creating a tracker loads nothing', () => {
  const deps = { loadApi: () => { throw new Error('must not load'); }, timers: { setTimeout: () => 1, clearTimeout: () => undefined }, now: () => 0, expectedExecutable: () => null, log: () => undefined };
  assert.equal(createWindowsTrackerFactory(deps, false).available, false);
  const factory = createWindowsTrackerFactory(deps, true);
  assert.equal(factory.available, true);
  factory.create();
});
