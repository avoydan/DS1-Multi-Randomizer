import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_GENERATION_SETTINGS, SETTINGS } from '@ds1tr/contracts';
import { readFileSync } from 'node:fs';
import { DEFAULT_CHALLENGE_OVERLAY_SETTINGS, OVERLAY_OPACITY_MAX, OVERLAY_OPACITY_MIN, OVERLAY_POSITIONS, OVERLAY_SIZES } from '@ds1tr/contracts';
import { DEFAULTS, OPACITY_MAX, OPACITY_MIN, POSITIONS, SIZES, applyOverlayChange, normalizeOverlaySettings } from '../dist-electron/challengeOverlaySettings.js';
import { BASE_CARD, BASE_CARDS, MARGIN_DIP, MIN_SHRINK, computeOverlayPlacement, monitorScaleAt } from '../dist-electron/challengeOverlayGeometry.js';
import { FULL_ID_MAX_LENGTH, WATERMARK_BUCKET_MS, WORLD_TTL_MS, buildOverlayView, compactWorldId, previewView, watermarkFor } from '../dist-electron/challengeOverlayModel.js';
import { ChallengeOverlayController, REFRESH_INTERVAL_MS, SHOW_REFRESH_MS } from '../dist-electron/challengeOverlayController.js';
import { noGameWindowTracker } from '../dist-electron/gameWindowTracker.js';

// Challenge Overlay (docs/CHALLENGE_OVERLAY.md). Everything here is synthetic: no Electron, no window, no game, no clock. A result here says how the code behaves on the data given; it says
// nothing about how Windows, a real game window, a real DPI change or OBS behave.

test('the electron copies of the constants are the contract (the electron build does not import runtime values from the contracts)', () => {
  assert.deepEqual([...POSITIONS], [...OVERLAY_POSITIONS]);
  assert.deepEqual([...SIZES], [...OVERLAY_SIZES]);
  assert.deepEqual([OPACITY_MIN, OPACITY_MAX], [OVERLAY_OPACITY_MIN, OVERLAY_OPACITY_MAX]);
  assert.deepEqual(DEFAULTS, DEFAULT_CHALLENGE_OVERLAY_SETTINGS);
});

test('the approved defaults: off, top right, 100%, 85%, compact ID, watermark on, no tray', () => {
  assert.deepEqual(normalizeOverlaySettings(undefined), { enabled: false, position: 'top-right', size: 100, backgroundOpacity: 85, idMode: 'compact', dynamicWatermark: true, tray: false });
  assert.deepEqual(normalizeOverlaySettings('nonsense'), normalizeOverlaySettings(null));
});

test('stored values are validated: bad fields take their default, numbers are clamped, nothing throws', () => {
  const stored = normalizeOverlaySettings({ enabled: 'yes', position: 'left', size: 110, backgroundOpacity: 5, idMode: 'huge', dynamicWatermark: 0, tray: 1 });
  assert.deepEqual(stored, { ...DEFAULTS, backgroundOpacity: 20 }, 'every bad field takes its default; a number is clamped, not reset');
  assert.equal(normalizeOverlaySettings({ backgroundOpacity: 1000 }).backgroundOpacity, 100);
  assert.equal(normalizeOverlaySettings({ backgroundOpacity: 20.4 }).backgroundOpacity, 20);
  assert.equal(normalizeOverlaySettings({ backgroundOpacity: Number.NaN }).backgroundOpacity, 85);
  assert.deepEqual(normalizeOverlaySettings({ enabled: true, position: 'bottom-left', size: 150, backgroundOpacity: 60, idMode: 'full', dynamicWatermark: false, tray: true }), { enabled: true, position: 'bottom-left', size: 150, backgroundOpacity: 60, idMode: 'full', dynamicWatermark: false, tray: true });
});

test('a change from the interface keeps what the person had when a value is invalid, and ignores unknown keys', () => {
  const current = normalizeOverlaySettings({ enabled: true, position: 'center', size: 125 });
  const next = applyOverlayChange(current, { position: 'nowhere', size: 150, backgroundOpacity: 400, extra: 'x', enabled: 'maybe' });
  assert.deepEqual([next.position, next.size, next.backgroundOpacity, next.enabled], ['center', 150, 100, true]);
  assert.ok(!('extra' in next));
  assert.deepEqual(applyOverlayChange(current, null), current);
});

const client = { x: 100, y: 50, width: 1920, height: 1080 };

test('the nine positions are relative to the client area, with a margin, for every size', () => {
  const place = (position, sizePercent = 100) => computeOverlayPlacement({ clientRect: client, position, sizePercent, scaleFactor: 1 });
  const top = place('top-left');
  assert.deepEqual(top, { visible: true, rect: { x: 100 + MARGIN_DIP, y: 50 + MARGIN_DIP, width: BASE_CARD.width, height: BASE_CARD.height }, scale: 1 });
  const right = place('top-right').rect;
  assert.equal(right.x + right.width, 100 + 1920 - MARGIN_DIP);
  const bottomRight = place('bottom-right').rect;
  assert.deepEqual([bottomRight.x + bottomRight.width, bottomRight.y + bottomRight.height], [100 + 1920 - MARGIN_DIP, 50 + 1080 - MARGIN_DIP]);
  const centre = place('center').rect;
  assert.equal(centre.x + centre.width / 2, 100 + 1920 / 2);
  assert.equal(centre.y + centre.height / 2, 50 + 1080 / 2);
  const middleLeft = place('middle-left').rect;
  assert.deepEqual([middleLeft.x, middleLeft.y + middleLeft.height / 2], [112, 50 + 1080 / 2]);
  for (const position of POSITIONS) for (const size of SIZES) {
    const r = place(position, size);
    assert.equal(r.visible, true);
    assert.ok(r.rect.x >= client.x && r.rect.y >= client.y && r.rect.x + r.rect.width <= client.x + client.width && r.rect.y + r.rect.height <= client.y + client.height, `${position} ${size} stays inside the client area`);
    assert.equal(r.rect.width, Math.round(BASE_CARD.width * size / 100));
  }
});

test('DPI: the card keeps its size relative to the game on a 125%, 150% and 200% monitor, and the margin scales too', () => {
  for (const scaleFactor of [1, 1.25, 1.5, 2]) {
    const result = computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 1920 * scaleFactor, height: 1080 * scaleFactor }, position: 'top-left', sizePercent: 100, scaleFactor });
    assert.equal(result.visible, true);
    assert.equal(result.rect.width, Math.round(BASE_CARD.width * scaleFactor));
    assert.equal(result.rect.x, Math.round(MARGIN_DIP * scaleFactor));
    assert.equal(result.scale, 1, 'the zoom is the size setting, not the DPI (the window system applies DPI)');
  }
});

test('a window that moves to a monitor with another DPI is recomputed from the new client rectangle and scale: nothing is remembered', () => {
  const a = computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 1920, height: 1080 }, position: 'top-right', sizePercent: 100, scaleFactor: 1 });
  const b = computeOverlayPlacement({ clientRect: { x: 1920, y: 0, width: 2880, height: 1620 }, position: 'top-right', sizePercent: 100, scaleFactor: 1.5 });
  assert.equal(a.rect.x + a.rect.width, 1920 - 12);
  assert.equal(b.rect.x + b.rect.width, 1920 + 2880 - 18);
  assert.equal(b.rect.width, Math.round(288 * 1.5));
});

test('negative coordinates (a monitor left of or above the primary) and a window partly off a monitor are plain numbers', () => {
  const result = computeOverlayPlacement({ clientRect: { x: -1920, y: -200, width: 1920, height: 1080 }, position: 'bottom-left', sizePercent: 100, scaleFactor: 1 });
  assert.deepEqual(result.rect, { x: -1920 + 12, y: -200 + 1080 - 12 - 128, width: 288, height: 128 });
});

test('a small client area shrinks the card, a tiny one hides it, nonsense hides it', () => {
  const shrunk = computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 400, height: 300 }, position: 'top-left', sizePercent: 150, scaleFactor: 1 });
  assert.equal(shrunk.visible, true);
  assert.ok(shrunk.rect.width <= 400 - 24 && shrunk.scale < 1.5 && shrunk.scale >= 1.5 * MIN_SHRINK);
  assert.deepEqual(computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 200, height: 100 }, position: 'center', sizePercent: 100, scaleFactor: 1 }), { visible: false, reason: 'too-small' });
  assert.deepEqual(computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 0, height: 100 }, position: 'center', sizePercent: 100, scaleFactor: 1 }), { visible: false, reason: 'no-client-area' });
  assert.deepEqual(computeOverlayPlacement({ clientRect: { x: Number.NaN, y: 0, width: 800, height: 600 }, position: 'center', sizePercent: 100, scaleFactor: 1 }), { visible: false, reason: 'no-client-area' });
  assert.equal(computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 800, height: 600 }, position: 'center', sizePercent: 100, scaleFactor: Number.NaN }).visible, true, 'a bad scale factor is treated as 1');
});

const SEED = 'DS1TR1-06NWCQQ3-K2HDEE79-Z4WJJR09';

test('the compact World ID is a short public fingerprint of the Seed Code: stable, canonical, different per world, not the code', () => {
  const id = compactWorldId(SEED);
  assert.match(id, /^W-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/u);
  assert.equal(compactWorldId(`  ${SEED.toLowerCase()} `), id, 'whitespace and case do not make another world');
  assert.notEqual(compactWorldId(`${SEED}X`), id);
  assert.ok(!id.includes('06NWCQQ3'));
});

test('the watermark is a pure function of public values: deterministic, changes with the time bucket, the status, the world and the version; no secret, no clock of its own', () => {
  const base = { seedCode: SEED, status: 'UNSPOILED', appVersion: '1.1.0', now: 10 * WATERMARK_BUCKET_MS + 5 };
  const first = watermarkFor(base);
  assert.deepEqual(watermarkFor({ ...base, now: base.now + 1000 }), first, 'the same bucket gives the same pattern');
  assert.deepEqual(watermarkFor({ ...base }), first);
  assert.notDeepEqual(watermarkFor({ ...base, now: base.now + WATERMARK_BUCKET_MS }), first, 'the next bucket gives another pattern');
  assert.notDeepEqual(watermarkFor({ ...base, status: 'SPOILED' }), first);
  assert.notDeepEqual(watermarkFor({ ...base, seedCode: `${SEED}X` }), first);
  assert.notDeepEqual(watermarkFor({ ...base, appVersion: '1.2.0' }), first);
  assert.equal(first.cells.length, 12);
  for (const cell of first.cells) assert.ok(cell.x >= 0 && cell.x <= first.size && cell.y >= 0 && cell.y <= first.size && cell.radius > 0 && cell.opacity > 0 && cell.opacity < 0.3, 'faint and inside its square');
  assert.match(first.token, /^[0-9a-f]{4}$/u);
});

test('the watermark module reads no key, no user or machine identifier and no random state', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('./challengeOverlayModel.ts', import.meta.url), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/\/\/.*$/gmu, '');
  assert.doesNotMatch(code, /safeStorage|installation-key|spoilerKey|DS1TR_|process\.env|os\.|hostname|userInfo|machine|randomBytes|Math\.random|Date\.now|new Date/iu);
  assert.match(code, /from 'node:crypto'/u);
});

const worldAnswer = (status = 'UNSPOILED', extra = {}) => ({ ok: true, world: { seedCode: SEED, masterSeed: 'my-seed', profile: 'ds1tr-gen-v7', status, firstViewedAt: null, appVersion: '1.1.0', ...extra } });
const input = (overrides = {}) => ({ settings: normalizeOverlaySettings({ enabled: true }), world: worldAnswer(), fetchedAt: 1000, now: 2000, appVersion: '1.1.0', ...overrides });

test('the card shows the applied world: name, master seed, World ID or full Seed Code, profile, status; first reveal only when SPOILED', () => {
  const unspoiled = buildOverlayView(input());
  assert.deepEqual(unspoiled.world, { title: 'DS1 Multi Randomizer', masterSeed: 'my-seed', id: compactWorldId(SEED), idKind: 'compact', profile: 'ds1tr-gen-v7', status: 'UNSPOILED', firstViewedAt: null });
  assert.deepEqual([unspoiled.kind, unspoiled.backgroundOpacity, unspoiled.scale], ['world', 0.85, 1]);
  const full = buildOverlayView(input({ settings: normalizeOverlaySettings({ enabled: true, idMode: 'full', size: 150, backgroundOpacity: 40 }) }));
  assert.deepEqual([full.world.id, full.world.idKind, full.scale, full.backgroundOpacity], [SEED, 'full', 1.5, 0.4]);
  const spoiled = buildOverlayView(input({ world: worldAnswer('SPOILED', { firstViewedAt: '2026-12-10T12:00:00.000Z' }) }));
  assert.deepEqual([spoiled.world.status, spoiled.world.firstViewedAt], ['SPOILED', '2026-12-10T12:00:00.000Z']);
  const unknown = buildOverlayView(input({ world: worldAnswer('UNKNOWN', { firstViewedAt: '2026-12-10T12:00:00.000Z' }) }));
  assert.equal(unknown.world.firstViewedAt, null);
  assert.equal(buildOverlayView(input({ settings: normalizeOverlaySettings({ enabled: true, dynamicWatermark: false }) })).watermark, null);
});

test('nothing applied means no card; an unclear state, an error or an old answer means a card that says unavailable, never an old status', () => {
  assert.equal(buildOverlayView(input({ world: { ok: false, reason: 'none' } })), null);
  assert.equal(buildOverlayView(input({ world: { ok: false, reason: 'not-active' } })), null);
  for (const reason of ['unreliable', 'error']) assert.deepEqual([buildOverlayView(input({ world: { ok: false, reason } })).kind, buildOverlayView(input({ world: { ok: false, reason } })).world], ['unavailable', null]);
  const stale = buildOverlayView(input({ now: 1000 + WORLD_TTL_MS + 1 }));
  assert.deepEqual([stale.kind, stale.reason, stale.world, stale.watermark], ['unavailable', 'stale', null, null]);
  assert.equal(buildOverlayView(input({ now: 1000 + WORLD_TTL_MS })).kind, 'world', 'exactly at the TTL it is still fresh');
  assert.equal(buildOverlayView(input({ now: 500 })).kind, 'unavailable', 'a clock that went back is not trusted');
  assert.deepEqual(buildOverlayView(input({ world: null, fetchedAt: null })).kind, 'unavailable');
});

test('a status change to SPOILED changes the next card at once (the card is built from the ledger answer, not from a copy)', () => {
  const before = buildOverlayView(input());
  const after = buildOverlayView(input({ world: worldAnswer('SPOILED', { firstViewedAt: '2026-12-10T12:00:00.000Z' }) }));
  assert.equal(before.world.status, 'UNSPOILED');
  assert.equal(after.world.status, 'SPOILED');
  assert.notDeepEqual(before.watermark, after.watermark);
});

test('the preview is a sample world with the person\'s own settings, never their applied world', () => {
  const settings = normalizeOverlaySettings({ idMode: 'full', size: 125, backgroundOpacity: 50 });
  const view = previewView(settings, 5000, '1.1.0');
  assert.equal(view.kind, 'world');
  assert.equal(view.world.masterSeed, 'preview-seed');
  assert.match(view.world.id, /PREVIEW/u);
  assert.deepEqual([view.scale, view.backgroundOpacity], [1.25, 0.5]);
});

// ---- lifecycle -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

function harness({ trackerAvailable = true, world = worldAnswer(), scale = 1 } = {}) {
  const log = [];
  const state = { now: 1_000_000, world, windows: [], trackers: [], timers: new Map(), nextTimer: 1, fetches: 0, fetchGate: null, failures: [] };
  const deps = {
    tracker: { available: trackerAvailable, create: () => { const tracker = { listener: null, onFailure: null, started: 0, stopped: 0, start(listener, onFailure) { this.listener = listener; this.onFailure = onFailure; this.started += 1; }, stop() { this.stopped += 1; this.listener = null; } }; state.trackers.push(tracker); return tracker; } },
    createWindow: () => { const window = { bounds: null, boundsSet: 0, languages: [], rendered: [], shown: 0, hidden: 0, destroyed: false, setLanguage(language) { this.languages.push(language); }, setPhysicalBounds(rect) { this.bounds = rect; this.boundsSet += 1; }, render(view) { this.rendered.push(view); }, showInactive() { this.shown += 1; }, hide() { this.hidden += 1; }, destroy() { this.destroyed = true; } }; state.windows.push(window); return window; },
    fetchWorld: async () => { state.fetches += 1; if (state.fetchGate) await state.fetchGate; if (state.world instanceof Error) throw state.world; return state.world; },
    scaleFactorAt: () => scale,
    now: () => state.now,
    setInterval: (callback, ms) => { const id = state.nextTimer++; state.timers.set(id, { callback, ms }); return id; },
    clearInterval: (id) => { state.timers.delete(id); },
    appVersion: '1.1.0', log: (message) => log.push(message),
    onTrackerFailure: (reason) => { state.failures.push(reason); },
  };
  const controller = new ChallengeOverlayController(deps);
  const tick = async () => { for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
  const game = async (next) => { state.trackers.at(-1).listener(next); await tick(); };
  return { controller, state, log, tick, game, tracker: () => state.trackers.at(-1), live: () => state.windows.filter((w) => !w.destroyed) };
}
const visible = (extra = {}) => ({ kind: 'visible', clientRect: { x: 0, y: 0, width: 1920, height: 1080 }, foreground: true, ...extra });
const on = (overrides = {}) => normalizeOverlaySettings({ enabled: true, ...overrides });

test('OFF: no window, no tracker, no timer, whatever the application does', async () => {
  const h = harness();
  h.controller.configure(normalizeOverlaySettings({ enabled: false }));
  h.controller.setReady(true);
  h.controller.worldChanged();
  await h.tick();
  assert.deepEqual(h.controller.resources, { tracker: false, window: false, timer: false });
  assert.equal(h.state.trackers.length, 0);
  assert.equal(h.state.fetches, 0, 'the backend is not asked');
});

test('ON but the application is not ready yet (backend not ready, main window not shown): still nothing is created', async () => {
  const h = harness();
  h.controller.configure(on());
  await h.tick();
  assert.deepEqual(h.controller.resources, { tracker: false, window: false, timer: false });
  h.controller.setReady(true);
  assert.deepEqual(h.controller.resources, { tracker: true, window: false, timer: false }, 'only the passive tracker; the window waits for a game window');
});

test('ON in a build with no way to follow the game window: nothing exists and the overlay never appears', async () => {
  const h = harness({ trackerAvailable: false });
  h.controller.configure(on());
  h.controller.setReady(true);
  await h.tick();
  assert.deepEqual(h.controller.resources, { tracker: false, window: false, timer: false });
  assert.equal(noGameWindowTracker.available, false);
  assert.doesNotThrow(() => { const t = noGameWindowTracker.create(); t.start(() => { throw new Error('never'); }); t.stop(); });
});

test('the window appears only for a visible game window in the foreground, follows it, hides when it is minimized or loses the foreground and is destroyed when the game ends', async () => {
  const h = harness();
  h.controller.configure(on());
  h.controller.setReady(true);
  await h.game({ kind: 'absent' });
  assert.equal(h.state.windows.length, 0);
  await h.game(visible({ foreground: false }));
  assert.equal(h.state.windows.length, 0, 'a game in the background does not get a window');
  assert.equal(h.state.fetches, 0, 'and does not make the backend work');
  await h.game(visible());
  assert.equal(h.live().length, 1);
  const window = h.live()[0];
  assert.deepEqual([window.shown, window.rendered.length, window.rendered[0].kind], [1, 1, 'world']);
  assert.deepEqual(window.bounds, { x: 1920 - 12 - 288, y: 12, width: 288, height: 128 }, 'top right of the client area');
  assert.equal(h.controller.resources.timer, true);
  // The game moves and is resized: the window follows, the card is not redrawn (it is the same) and the backend is not asked.
  const fetches = h.state.fetches;
  await h.game(visible({ clientRect: { x: 2000, y: 100, width: 1280, height: 720 } }));
  assert.deepEqual(window.bounds, { x: 2000 + 1280 - 12 - 288, y: 100 + 12, width: 288, height: 128 });
  assert.deepEqual([window.rendered.length, h.state.fetches], [1, fetches]);
  await h.game({ kind: 'minimized' });
  assert.ok(window.hidden >= 1);
  assert.equal(h.controller.resources.timer, false, 'no timer while nothing is shown');
  await h.game(visible({ foreground: false }));
  assert.equal(window.destroyed, false);
  await h.game(visible());
  assert.ok(window.shown >= 2, 'restored: shown again');
  assert.equal(h.live().length, 1, 'the same window is reused');
  await h.game({ kind: 'absent' });
  assert.equal(window.destroyed, true);
  assert.deepEqual(h.controller.resources, { tracker: true, window: false, timer: false });
});

test('switching the overlay off (or closing the application) releases the tracker, the window and the timer', async () => {
  const h = harness();
  h.controller.configure(on());
  h.controller.setReady(true);
  await h.game(visible());
  const tracker = h.tracker();
  const window = h.live()[0];
  assert.deepEqual(h.controller.resources, { tracker: true, window: true, timer: true });
  h.controller.configure(normalizeOverlaySettings({ enabled: false }));
  assert.deepEqual(h.controller.resources, { tracker: false, window: false, timer: false });
  assert.equal(window.destroyed, true);
  assert.equal(tracker.stopped, 1);
  assert.equal(h.state.timers.size, 0);
  // Turned on again: a fresh tracker; the old one is never driven again.
  h.controller.configure(on());
  assert.equal(h.state.trackers.length, 2);
  tracker.listener?.(visible());
  await h.tick();
  assert.equal(h.live().length, 0);
  await h.game(visible());
  assert.equal(h.live().length, 1);
  h.controller.dispose();
  assert.deepEqual(h.controller.resources, { tracker: false, window: false, timer: false });
  assert.equal(h.state.timers.size, 0);
});

test('an answer that arrives after the overlay was switched off is ignored: no window appears from a late answer', async () => {
  const h = harness();
  let release;
  h.state.fetchGate = new Promise((resolve) => { release = resolve; });
  h.controller.configure(on());
  h.controller.setReady(true);
  h.tracker().listener(visible());
  await h.tick();
  h.controller.configure(normalizeOverlaySettings({ enabled: false }));
  release();
  await h.tick();
  assert.equal(h.state.windows.length, 0);
  assert.deepEqual(h.controller.resources, { tracker: false, window: false, timer: false });
});

test('Applied World: nothing applied or a restore hides the card; an unclear state or an error shows "unavailable"; a reveal, an Apply or a Restore changes it at once', async () => {
  const h = harness({ world: { ok: false, reason: 'none' } });
  h.controller.configure(on());
  h.controller.setReady(true);
  await h.game(visible());
  assert.equal(h.state.windows.length, 0, 'no applied world: no window');
  h.state.world = worldAnswer();
  h.controller.worldChanged();
  await h.tick();
  const window = h.live()[0];
  assert.equal(window.rendered.at(-1).world.status, 'UNSPOILED');
  h.state.world = worldAnswer('SPOILED', { firstViewedAt: '2026-12-10T12:00:00.000Z' });
  h.controller.worldChanged();
  await h.tick();
  assert.deepEqual([window.rendered.at(-1).world.status, window.rendered.at(-1).world.firstViewedAt], ['SPOILED', '2026-12-10T12:00:00.000Z']);
  h.state.world = { ok: false, reason: 'unreliable' };
  h.controller.worldChanged();
  await h.tick();
  assert.deepEqual([window.rendered.at(-1).kind, window.rendered.at(-1).world], ['unavailable', null]);
  h.state.world = new Error('backend down');
  h.controller.worldChanged();
  await h.tick();
  assert.equal(window.rendered.at(-1).kind, 'unavailable', 'a failing backend never leaves the last status standing');
  h.state.world = { ok: false, reason: 'none' };
  h.controller.worldChanged();
  await h.tick();
  assert.equal(window.destroyed, true, 'Restore vanilla: the card is gone');
  assert.equal(h.controller.resources.timer, false);
});

test('while the card is visible one timer asks again once a minute (this also rotates the watermark); an old answer turns into "unavailable"', async () => {
  const h = harness();
  h.controller.configure(on());
  h.controller.setReady(true);
  await h.game(visible());
  const [[, timer]] = [...h.state.timers.entries()];
  assert.equal(timer.ms, REFRESH_INTERVAL_MS);
  const window = h.live()[0];
  const first = window.rendered.at(-1).watermark;
  h.state.now += REFRESH_INTERVAL_MS;
  timer.callback();
  await h.tick();
  assert.equal(h.state.fetches, 2);
  assert.notDeepEqual(window.rendered.at(-1).watermark, first, 'a new bucket, a new pattern');
  // The backend stops answering in time: the next draw happens past the TTL with the old answer.
  h.state.now += WORLD_TTL_MS + 1;
  h.state.fetchGate = null;
  h.state.world = new Error('gone');
  timer.callback();
  await h.tick();
  assert.equal(window.rendered.at(-1).kind, 'unavailable');
});

test('a game window too small for the card hides it instead of covering the game', async () => {
  const h = harness();
  h.controller.configure(on());
  h.controller.setReady(true);
  await h.game(visible());
  const window = h.live()[0];
  const hidden = window.hidden;
  await h.game(visible({ clientRect: { x: 0, y: 0, width: 200, height: 100 } }));
  assert.equal(window.hidden, hidden + 1);
});

test('the DPI of the monitor the game is on sizes the window in physical pixels', async () => {
  const h = harness({ scale: 1.5 });
  h.controller.configure(on({ position: 'top-left' }));
  h.controller.setReady(true);
  await h.game(visible({ clientRect: { x: 0, y: 0, width: 2880, height: 1620 } }));
  assert.deepEqual(h.live()[0].bounds, { x: 18, y: 18, width: 432, height: 192 });
});

// The full Seed Code is shown whole (wrapped on a taller card), never cut off; one that cannot fit is shown as the compact World ID and labeled so.
const REAL_CODE = 'DS1TR1-06NWCQQ3-32HXEE10-CZNTCSCP-X3K2DSMN-4VKEG5H6-X8D1G60H-NHYX02YS-T7N6FA2P-7ZMEBH0G-NNZS0JR2-T8N1YT66-GQAKVR2J-CGGEP7B8-R265CF2M-N1W00N7B-0G10';
const fullInput = (seedCode) => ({ settings: { ...DEFAULTS, idMode: 'full' }, now: 1000, fetchedAt: 1000, appVersion: '1.1.0', world: { ok: true, world: { seedCode, masterSeed: 'seed', profile: 'ds1tr-gen-v7', status: 'UNSPOILED', firstViewedAt: null, appVersion: '1.1.0' } } });

test('full mode carries the whole Seed Code of a real length; an over-long one falls back to the labeled compact ID', () => {
  assert.ok(REAL_CODE.length > 120 && REAL_CODE.length <= FULL_ID_MAX_LENGTH);
  const full = buildOverlayView(fullInput(REAL_CODE));
  assert.equal(full.world.idKind, 'full');
  assert.equal(full.world.id, REAL_CODE);
  const longCode = 'DS1TR1-' + 'A'.repeat(FULL_ID_MAX_LENGTH);
  const fallback = buildOverlayView(fullInput(longCode));
  assert.equal(fallback.world.idKind, 'compact');
  assert.equal(fallback.world.id, compactWorldId(longCode));
});

test('the full card is taller and is placed and shrunk like the compact one', () => {
  assert.ok(BASE_CARDS.full.height > BASE_CARDS.compact.height && BASE_CARDS.full.width >= BASE_CARDS.compact.width);
  const client = { x: 0, y: 0, width: 1920, height: 1080 };
  const result = computeOverlayPlacement({ clientRect: client, position: 'bottom-right', sizePercent: 100, scaleFactor: 1, card: 'full' });
  assert.deepEqual(result, { visible: true, rect: { x: 1920 - MARGIN_DIP - BASE_CARDS.full.width, y: 1080 - MARGIN_DIP - BASE_CARDS.full.height, width: BASE_CARDS.full.width, height: BASE_CARDS.full.height }, scale: 1 });
  const shrunk = computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 400, height: 200 }, position: 'center', sizePercent: 100, scaleFactor: 1, card: 'full' });
  assert.equal(shrunk.visible, true);
  assert.ok(shrunk.rect.height < BASE_CARDS.full.height && shrunk.scale < 1 && shrunk.scale >= MIN_SHRINK);
  assert.deepEqual(computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 200, height: 200 }, position: 'center', sizePercent: 100, scaleFactor: 1, card: 'full' }), { visible: false, reason: 'too-small' });
});

// ---- Controller: tracker failures, the applied world after an event, language, bounds ----------------------------------------------------------------------------------------------------------
const lastView = (window) => window.rendered.at(-1);

test('a tracker that cannot work (the binding is missing) turns the overlay off with a reason; nothing else exists; switching it off and on tries again', async () => {
  const h = harness();
  h.controller.configure({ ...DEFAULTS, enabled: true });
  h.controller.setReady(true);
  h.tracker().onFailure('koffi-load-failed: Cannot find module');
  await h.tick();
  assert.equal(h.controller.failure, 'koffi-load-failed: Cannot find module');
  assert.deepEqual(h.state.failures, ['koffi-load-failed: Cannot find module']);
  assert.deepEqual(h.controller.resources, { tracker: false, window: false, timer: false });
  assert.ok(h.log.some((line) => line.includes('koffi-load-failed')));
  h.controller.configure({ ...DEFAULTS, enabled: false });
  assert.equal(h.controller.failure, null);
  assert.deepEqual(h.state.failures, ['koffi-load-failed: Cannot find module', null]);
  h.controller.configure({ ...DEFAULTS, enabled: true });
  assert.equal(h.state.trackers.length, 2, 'a new tracker is made on the next switch-on');
  assert.equal(h.controller.failure, null);
});

test('a tracker that fails while starting (synchronously) and a tracker that cannot even be made are the same failure, not a crash', async () => {
  const h = harness();
  h.state.trackers.length = 0;
  const failing = { available: true, create: () => ({ start: (_listener, onFailure) => onFailure('declare-failed:IsIconic'), stop: () => undefined }) };
  const c1 = new ChallengeOverlayController({ ...Object.assign({}, h.controller === null ? {} : {}), tracker: failing, createWindow: () => { throw new Error('no window expected'); }, fetchWorld: async () => worldAnswer(), scaleFactorAt: () => 1, now: () => 1, setInterval: () => 1, clearInterval: () => undefined, appVersion: '1', log: () => undefined, onTrackerFailure: (reason) => h.state.failures.push(reason) });
  c1.configure({ ...DEFAULTS, enabled: true }); c1.setReady(true);
  assert.equal(c1.failure, 'declare-failed:IsIconic');
  assert.deepEqual(c1.resources, { tracker: false, window: false, timer: false });
  const throwing = { available: true, create: () => { throw new TypeError('boom'); } };
  const c2 = new ChallengeOverlayController({ tracker: throwing, createWindow: () => { throw new Error('no window expected'); }, fetchWorld: async () => worldAnswer(), scaleFactorAt: () => 1, now: () => 1, setInterval: () => 1, clearInterval: () => undefined, appVersion: '1', log: () => undefined });
  c2.configure({ ...DEFAULTS, enabled: true }); c2.setReady(true);
  assert.equal(c2.failure, 'create-failed:TypeError');
});

test('Applied World: a reveal while the game is in the background refreshes at once, so the card that comes back shows SPOILED, never the old UNSPOILED', async () => {
  const h = harness({ world: worldAnswer('UNSPOILED') });
  h.controller.configure({ ...DEFAULTS, enabled: true }); h.controller.setReady(true);
  await h.game(visible());
  assert.equal(lastView(h.live()[0]).world.status, 'UNSPOILED');
  await h.game(visible({ foreground: false }));           // alt-tab to the randomizer
  const fetchesBefore = h.state.fetches;
  h.state.world = worldAnswer('SPOILED', { firstViewedAt: '2026-12-11T10:00:00Z' });
  h.controller.worldChanged();                            // the reveal
  await h.tick();
  assert.equal(h.state.fetches, fetchesBefore + 1, 'asked at once, although nothing is visible');
  await h.game(visible());                                // back to the game
  assert.equal(lastView(h.live()[0]).world.status, 'SPOILED');
});

test('Applied World: after an event the card shows no status until the new answer is in, and an answer asked for before the event is discarded', async () => {
  const h = harness({ world: worldAnswer('UNSPOILED') });
  h.controller.configure({ ...DEFAULTS, enabled: true }); h.controller.setReady(true);
  await h.game(visible());
  const window = h.live()[0];
  const hiddenBefore = window.hidden;
  let release; h.state.fetchGate = new Promise((resolve) => { release = resolve; });
  h.state.world = worldAnswer('SPOILED', { firstViewedAt: '2026-12-11T10:00:00Z' });
  h.controller.worldChanged();
  await h.tick();
  assert.equal(window.hidden, hiddenBefore + 1, 'the card is hidden while the answer is pending');
  release(); h.state.fetchGate = null;
  await h.tick();
  assert.equal(lastView(window).world.status, 'SPOILED');
  assert.equal(h.live().length, 1, 'the same window comes back, it is not recreated');
});

test('Applied World: an answer that was already on its way when the world changed is thrown away and asked for again', async () => {
  const h = harness({ world: worldAnswer('UNSPOILED') });
  h.controller.configure({ ...DEFAULTS, enabled: true }); h.controller.setReady(true);
  let release; h.state.fetchGate = new Promise((resolve) => { release = resolve; });
  await h.game(visible());                                 // first fetch is now waiting on the gate (it will answer UNSPOILED)
  h.state.world = worldAnswer('SPOILED', { firstViewedAt: '2026-12-11T10:00:00Z' });
  h.controller.worldChanged();
  h.state.fetchGate = null; release();
  await h.tick(); await h.tick();
  assert.equal(h.state.fetches, 2);
  assert.equal(lastView(h.live()[0]).world.status, 'SPOILED', 'the pre-event answer never reached the card');
});

test('Applied World: a failed answer after an event is "unavailable" at once (no TTL wait), and the status does not come back from an old answer', async () => {
  const h = harness({ world: worldAnswer('UNSPOILED') });
  h.controller.configure({ ...DEFAULTS, enabled: true }); h.controller.setReady(true);
  await h.game(visible());
  h.state.world = new Error('backend down');
  h.controller.worldChanged();
  await h.tick();
  const view = lastView(h.live()[0]);
  assert.equal(view.kind, 'unavailable');
  assert.equal(view.world, null);
});

test('a card that returns after being hidden asks again when the last answer is older than SHOW_REFRESH_MS, and not before', async () => {
  const h = harness();
  h.controller.configure({ ...DEFAULTS, enabled: true }); h.controller.setReady(true);
  await h.game(visible());
  await h.game(visible({ foreground: false }));
  const fetches = h.state.fetches;
  h.state.now += SHOW_REFRESH_MS - 1;
  await h.game(visible());
  assert.equal(h.state.fetches, fetches, 'a quick alt-tab does not ask again');
  await h.game(visible({ foreground: false }));
  h.state.now += 2;
  await h.game(visible());
  assert.equal(h.state.fetches, fetches + 1);
});

test('the window is moved only when the rectangle really changed (no repeated moves for the same geometry)', async () => {
  const h = harness();
  h.controller.configure({ ...DEFAULTS, enabled: true }); h.controller.setReady(true);
  await h.game(visible());
  const window = h.live()[0];
  const moves = window.boundsSet;
  await h.game(visible({ foreground: true }));
  await h.game(visible({ clientRect: { x: 0, y: 0, width: 1920, height: 1080 } }));
  assert.equal(window.boundsSet, moves);
  await h.game(visible({ clientRect: { x: 10, y: 0, width: 1920, height: 1080 } }));
  assert.equal(window.boundsSet, moves + 1);
});

test('a change of the interface language reaches the open window and a window made later', async () => {
  const h = harness();
  h.controller.configure({ ...DEFAULTS, enabled: true }); h.controller.setReady(true);
  await h.game(visible());
  h.controller.languageChanged('pl');
  assert.deepEqual(h.live()[0].languages, ['pl']);
  await h.game({ kind: 'absent' });
  await h.game(visible());
  assert.deepEqual(h.live()[0].languages, ['pl'], 'the new window starts in the current language');
});

// ---- Monitors: scale choice for a window on one monitor, on two, and left of the primary ---------------------------------------------------------------------------------------------------
test('the DPI scale is the one of the monitor that holds most of the game window (100%, 125%, 150%, 200%, negative coordinates, a window on the border)', () => {
  const monitors = [
    { bounds: { x: -2560, y: 0, width: 2560, height: 1440 }, scaleFactor: 1.5 },
    { bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    { bounds: { x: 1920, y: -200, width: 3840, height: 2160 }, scaleFactor: 2 },
    { bounds: { x: 0, y: 1080, width: 1600, height: 900 }, scaleFactor: 1.25 },
  ];
  const at = (x, y, width = 800, height = 600) => monitorScaleAt({ x, y, width, height }, monitors);
  assert.equal(at(100, 100), 1);
  assert.equal(at(-2000, 100), 1.5, 'a negative origin (a monitor left of the primary)');
  assert.equal(at(2500, 0), 2);
  assert.equal(at(100, 1100, 800, 500), 1.25);
  assert.equal(at(1500, 100), 1, 'straddling 100% and 200%: 420 of 800 pixels are on the primary');
  assert.equal(at(1700, 100), 2, 'straddling: most of it is on the 200% monitor');
  assert.equal(at(-300, 100), 1, 'straddling the border at x = 0: 500 of 800 pixels are on the primary');
  assert.equal(at(-500, 100), 1.5, 'straddling the border at x = 0: 500 of 800 pixels are on the left monitor');
  assert.equal(at(7000, 5000), 2, 'on no monitor: the nearest one');
  assert.equal(monitorScaleAt({ x: 0, y: 0, width: 10, height: 10 }, []), 1);
  assert.equal(monitorScaleAt({ x: 0, y: 0, width: 10, height: 10 }, [{ bounds: { x: 0, y: 0, width: 100, height: 100 }, scaleFactor: Number.NaN }]), 1);
});

test('the same game window gets a card of the same relative size on 100%, 125%, 150% and 200% monitors, also with a negative origin', () => {
  for (const [scaleFactor, x, y] of [[1, 0, 0], [1.25, 1920, 0], [1.5, -2880, -300], [2, 3840, 100]]) {
    const clientRect = { x, y, width: 1920 * scaleFactor, height: 1080 * scaleFactor };
    const placement = computeOverlayPlacement({ clientRect, position: 'top-right', sizePercent: 100, scaleFactor });
    assert.equal(placement.visible, true);
    assert.equal(placement.rect.width, Math.round(BASE_CARD.width * scaleFactor));
    assert.equal(placement.rect.x + placement.rect.width, clientRect.x + clientRect.width - Math.round(MARGIN_DIP * scaleFactor), `right edge at ${scaleFactor}`);
    assert.equal(placement.rect.y, clientRect.y + Math.round(MARGIN_DIP * scaleFactor));
  }
});

test('the overlay settings are application settings: not in the settings registry, the generation settings, a preset, a Seed Code or the generated inventory (which says so)', () => {
  const ids = SETTINGS.map((setting) => setting.id ?? setting.path ?? '').join(' ');
  const generation = JSON.stringify(DEFAULT_GENERATION_SETTINGS);
  for (const word of ['overlay', 'challengeOverlay', 'watermark', 'tray']) {
    assert.equal(ids.toLowerCase().includes(word.toLowerCase()), false, `registry: ${word}`);
    assert.equal(generation.toLowerCase().includes(word.toLowerCase()), false, `generation settings: ${word}`);
  }
  const inventory = readFileSync(new URL('../../../docs/SETTINGS_INVENTORY.md', import.meta.url), 'utf8');
  assert.match(inventory, /Challenge Overlay settings/u, 'the inventory explains where the application settings live');
  assert.equal(/challengeOverlay|overlay\./u.test(inventory.replace(/Challenge Overlay settings/gu, '')), false, 'no overlay setting is listed as a generator setting');
});
