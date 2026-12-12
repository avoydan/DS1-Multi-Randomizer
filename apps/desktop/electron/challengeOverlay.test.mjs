import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_GENERATION_SETTINGS, SETTINGS } from '@ds1tr/contracts';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_CHALLENGE_OVERLAY_SETTINGS, OVERLAY_ANCHORS, OVERLAY_OFFSET_MAX, OVERLAY_OFFSET_MIN, OVERLAY_OPACITY_MAX, OVERLAY_OPACITY_MIN, OVERLAY_PREVIEW_RATIOS, OVERLAY_SCALE_MAX, OVERLAY_SCALE_MIN,
} from '@ds1tr/contracts';
import { ANCHORS, DEFAULTS, OFFSET_MAX, OFFSET_MIN, OPACITY_MAX, OPACITY_MIN, SCALE_MAX, SCALE_MIN, applyOverlayChange, normalizeOverlaySettings } from '../dist-electron/challengeOverlaySettings.js';
import { BASE_CARD, MESSAGE_HEIGHT, MIN_SHRINK, ROW_GAP, ROW_HEIGHT, cardSize, computeOverlayPlacement, monitorScaleAt } from '../dist-electron/challengeOverlayGeometry.js';
import { FULL_ID_MAX_LENGTH, PREVIEW_AREAS, WORLD_TTL_MS, buildOverlayPreview, buildOverlayView, compactWorldId, formatGeneratedAt, previewView } from '../dist-electron/challengeOverlayModel.js';
import { ChallengeOverlayController, REFRESH_INTERVAL_MS, SHOW_REFRESH_MS } from '../dist-electron/challengeOverlayController.js';
import { noGameWindowTracker } from '../dist-electron/gameWindowTracker.js';

// Challenge Overlay (docs/CHALLENGE_OVERLAY.md). Everything here is synthetic: no Electron, no window, no game, no clock. A result here says how the code behaves on the data given; it says
// nothing about how Windows, a real game window, a real DPI change or OBS behave.

test('the electron copies of the constants are the contract (the electron build does not import runtime values from the contracts)', () => {
  assert.deepEqual([...ANCHORS], [...OVERLAY_ANCHORS]);
  assert.deepEqual([OFFSET_MIN, OFFSET_MAX], [OVERLAY_OFFSET_MIN, OVERLAY_OFFSET_MAX]);
  assert.deepEqual([SCALE_MIN, SCALE_MAX], [OVERLAY_SCALE_MIN, OVERLAY_SCALE_MAX]);
  assert.deepEqual([OPACITY_MIN, OPACITY_MAX], [OVERLAY_OPACITY_MIN, OVERLAY_OPACITY_MAX]);
  assert.deepEqual(DEFAULTS, DEFAULT_CHALLENGE_OVERLAY_SETTINGS);
  assert.deepEqual([...Object.keys(PREVIEW_AREAS)], [...OVERLAY_PREVIEW_RATIOS]);
});

test('the approved defaults: off, bottom-right corner, offsets 2% (horizontal) and 15% (vertical), scale 100%, background 70% (30% transparent), Full Seed Code, vertical layout, tags on, no tray', () => {
  assert.deepEqual(normalizeOverlaySettings(undefined), { enabled: false, anchor: 'bottom-right', offsetX: 2, offsetY: 15, scale: 100, backgroundOpacity: 70, idMode: 'seed', layout: 'vertical', showRandomizers: true, tray: false });
  assert.deepEqual(normalizeOverlaySettings('nonsense'), normalizeOverlaySettings(null));
});

test('stored values are validated: bad fields take their default, numbers are clamped, nothing throws', () => {
  const stored = normalizeOverlaySettings({ enabled: 'yes', anchor: 'left', offsetX: 'a', offsetY: null, scale: 'big', backgroundOpacity: 5, idMode: 'huge', tray: 1 });
  assert.deepEqual(stored, { ...DEFAULTS, backgroundOpacity: 20 }, 'every bad field takes its default; a number is clamped, not reset');
  assert.equal(normalizeOverlaySettings({ backgroundOpacity: 1000 }).backgroundOpacity, 100);
  assert.equal(normalizeOverlaySettings({ backgroundOpacity: 20.4 }).backgroundOpacity, 20);
  assert.equal(normalizeOverlaySettings({ backgroundOpacity: Number.NaN }).backgroundOpacity, 70);
  assert.deepEqual(normalizeOverlaySettings({ enabled: true, anchor: 'bottom-left', offsetX: 12.5, offsetY: 99.9, scale: 150, backgroundOpacity: 60, idMode: 'seed', layout: 'minimal', tray: true }), { enabled: true, anchor: 'bottom-left', offsetX: 12.5, offsetY: 99.9, scale: 150, backgroundOpacity: 60, idMode: 'seed', layout: 'minimal', showRandomizers: true, tray: true });
  assert.equal(normalizeOverlaySettings({ idMode: 'both' }).idMode, 'world', 'the removed "both" mode shows the Seed Fingerprint');
  // Saved preferences are never overwritten by the new defaults: a stored top-right 1%/1% at 85% stays exactly that.
  assert.deepEqual(normalizeOverlaySettings({ enabled: true, anchor: 'top-right', offsetX: 1, offsetY: 1, scale: 100, backgroundOpacity: 85, idMode: 'compact', tray: false }),
    { enabled: true, anchor: 'top-right', offsetX: 1, offsetY: 1, scale: 100, backgroundOpacity: 85, idMode: 'world', layout: 'vertical', showRandomizers: true, tray: false });
  assert.equal(normalizeOverlaySettings({ idMode: 'full' }).idMode, 'seed', 'the two old identifier modes keep their meaning under the new names');
  assert.equal(normalizeOverlaySettings({ idMode: 'huge' }).idMode, 'seed', 'an unknown mode is the default, the Full Seed Code');
  assert.equal(normalizeOverlaySettings({ idMode: 'world' }).idMode, 'world', 'a saved Seed Fingerprint stays');
  assert.equal(normalizeOverlaySettings({ showRandomizers: false }).showRandomizers, false, 'a saved OFF stays');
  assert.equal(normalizeOverlaySettings({ showRandomizers: 'no' }).showRandomizers, true);
  assert.equal(normalizeOverlaySettings({}).showRandomizers, true, 'a settings file from before the tags has them on');
  assert.equal(applyOverlayChange(normalizeOverlaySettings({}), { showRandomizers: false }).showRandomizers, false);
  assert.equal(applyOverlayChange(normalizeOverlaySettings({ showRandomizers: false }), { showRandomizers: 'x' }).showRandomizers, false, 'an invalid change keeps what the person had');
  assert.equal(normalizeOverlaySettings({ layout: 'diagonal' }).layout, 'vertical');
  assert.equal(normalizeOverlaySettings({ layout: 'horizontal' }).layout, 'horizontal', 'a saved layout is kept');
});

test('offsets are 0..100 with one decimal, the scale is 50..200 and whole; out-of-range numbers are clamped, not reset', () => {
  const n = (change) => normalizeOverlaySettings(change);
  assert.deepEqual([n({ offsetX: -5 }).offsetX, n({ offsetX: 250 }).offsetX, n({ offsetY: 33.349 }).offsetY, n({ offsetY: 33.35 }).offsetY, n({ offsetX: 0 }).offsetX, n({ offsetX: 100 }).offsetX], [0, 100, 33.3, 33.4, 0, 100]);
  assert.deepEqual([n({ scale: 10 }).scale, n({ scale: 999 }).scale, n({ scale: 72.6 }).scale, n({ scale: 50 }).scale, n({ scale: 200 }).scale], [50, 200, 73, 50, 200]);
  assert.equal(n({ offsetX: Number.NaN }).offsetX, DEFAULTS.offsetX);
  assert.equal(n({ scale: Number.POSITIVE_INFINITY }).scale, DEFAULTS.scale);
});

test('a change from the interface keeps what the person had when a value is invalid, and ignores unknown keys', () => {
  const current = normalizeOverlaySettings({ enabled: true, anchor: 'bottom-right', offsetX: 20, offsetY: 30, scale: 125 });
  const next = applyOverlayChange(current, { anchor: 'nowhere', scale: 150, backgroundOpacity: 400, extra: 'x', enabled: 'maybe', offsetX: 'far' });
  assert.deepEqual([next.anchor, next.scale, next.backgroundOpacity, next.enabled, next.offsetX, next.offsetY], ['bottom-right', 150, 100, true, 20, 30]);
  assert.ok(!('extra' in next));
  assert.deepEqual(applyOverlayChange(current, null), current);
  assert.deepEqual(applyOverlayChange(current, { offsetX: 55.55 }).offsetX, 55.6, 'a change is normalized like a stored value');
});

test('settings stored by the earlier candidates (nine positions and a size) keep their place; the nine positions map to an anchor and offsets', () => {
  // The value the maintainer's own settings file held: the middle of the right edge, size 100.
  assert.deepEqual(normalizeOverlaySettings({ enabled: true, position: 'middle-right', size: 100, backgroundOpacity: 85, idMode: 'compact', tray: true }),
    { enabled: true, anchor: 'top-right', offsetX: 1, offsetY: 50, scale: 100, backgroundOpacity: 85, idMode: 'world', layout: 'vertical', showRandomizers: true, tray: true });
  const expected = {
    'top-left': ['top-left', 1, 1], 'top-center': ['top-left', 50, 1], 'top-right': ['top-right', 1, 1],
    'middle-left': ['top-left', 1, 50], center: ['top-left', 50, 50], 'middle-right': ['top-right', 1, 50],
    'bottom-left': ['bottom-left', 1, 1], 'bottom-center': ['bottom-left', 50, 1], 'bottom-right': ['bottom-right', 1, 1],
  };
  for (const [position, [anchor, offsetX, offsetY]] of Object.entries(expected)) {
    const migrated = normalizeOverlaySettings({ position, size: 125 });
    assert.deepEqual([migrated.anchor, migrated.offsetX, migrated.offsetY, migrated.scale], [anchor, offsetX, offsetY, 125], position);
    assert.ok(!('position' in migrated) && !('size' in migrated), 'the old keys are not kept');
  }
  assert.equal(normalizeOverlaySettings({ position: 'middle-right', size: 130 }).scale, 130);
  assert.equal(normalizeOverlaySettings({ position: 'middle-right', size: 5 }).scale, 50, 'an old size outside the new range is clamped');
  assert.equal(normalizeOverlaySettings({ position: 'sideways' }).anchor, DEFAULTS.anchor, 'an unknown old position is the default');
  // New fields win over old ones; migration is idempotent.
  const mixed = normalizeOverlaySettings({ position: 'bottom-left', size: 150, anchor: 'top-left', offsetX: 7, offsetY: 8, scale: 75 });
  assert.deepEqual([mixed.anchor, mixed.offsetX, mixed.offsetY, mixed.scale], ['top-left', 7, 8, 75]);
  const once = normalizeOverlaySettings({ position: 'center', size: 110 });
  assert.deepEqual(normalizeOverlaySettings(once), once);
});

test('applying a change drops the old keys: only the current fields are saved', () => {
  const current = normalizeOverlaySettings({ position: 'bottom-right', size: 125 });
  assert.deepEqual(Object.keys(applyOverlayChange(current, { offsetX: 3 })).sort(), Object.keys(DEFAULTS).sort());
});

// ---- Placement: the exact formulas of the specification --------------------------------------------------------------------------------------------------------------------------------------
const client = { x: 100, y: 50, width: 1920, height: 1080 };
/** The specification, written out independently of the implementation (the card size passed in is the one after DPI and scale). */
function expectedXY(area, width, height, anchor, offsetX, offsetY) {
  const availableX = Math.max(0, area.width - width);
  const availableY = Math.max(0, area.height - height);
  const px = offsetX / 100;
  const py = offsetY / 100;
  const x = anchor.endsWith('left') ? availableX * px : availableX * (1 - px);
  const y = anchor.startsWith('top') ? availableY * py : availableY * (1 - py);
  return { x: Math.round(area.x + x), y: Math.round(area.y + y) };
}
const place = (anchor, offsetX, offsetY, extra = {}) => computeOverlayPlacement({ clientRect: client, anchor, offsetX, offsetY, scalePercent: 100, scaleFactor: 1, ...extra });

test('the four anchors and the offsets 0, 50 and 100 follow availableX = max(0, W - w), availableY = max(0, H - h)', () => {
  for (const anchor of ANCHORS) for (const offsetX of [0, 50, 100]) for (const offsetY of [0, 50, 100]) {
    const result = place(anchor, offsetX, offsetY);
    assert.equal(result.visible, true);
    const want = expectedXY(client, BASE_CARD.width, BASE_CARD.height, anchor, offsetX, offsetY);
    assert.deepEqual(result.rect, { ...want, width: BASE_CARD.width, height: BASE_CARD.height }, `${anchor} ${offsetX}/${offsetY}`);
  }
  // Literal spot checks (the corner is the corner; 0 is at the chosen edge, 100 at the opposite one).
  assert.deepEqual(place('top-left', 0, 0).rect, { x: 100, y: 50, width: BASE_CARD.width, height: BASE_CARD.height });
  assert.deepEqual(place('top-right', 0, 0).rect, { x: 100 + 1920 - BASE_CARD.width, y: 50, width: BASE_CARD.width, height: BASE_CARD.height });
  assert.deepEqual(place('bottom-left', 0, 0).rect, { x: 100, y: 50 + 1080 - BASE_CARD.height, width: BASE_CARD.width, height: BASE_CARD.height });
  assert.deepEqual(place('bottom-right', 0, 0).rect, { x: 100 + 1920 - BASE_CARD.width, y: 50 + 1080 - BASE_CARD.height, width: BASE_CARD.width, height: BASE_CARD.height });
  assert.deepEqual(place('top-left', 100, 100).rect, { x: 100 + 1920 - BASE_CARD.width, y: 50 + 1080 - BASE_CARD.height, width: BASE_CARD.width, height: BASE_CARD.height }, '100% reaches the opposite corner');
  assert.deepEqual(place('bottom-right', 100, 100).rect, { x: 100, y: 50, width: BASE_CARD.width, height: BASE_CARD.height });
  assert.deepEqual(place('top-right', 50, 50).rect, { x: Math.round(100 + (1920 - BASE_CARD.width) / 2), y: Math.round(50 + (1080 - BASE_CARD.height) / 2), width: BASE_CARD.width, height: BASE_CARD.height }, '50% is the centre from any anchor (window bounds are whole pixels, so an odd card height rounds)');
});

test('the defaults (bottom-right, 2% from the right edge and 15% from the bottom) put the card near the bottom-right corner of the client area', () => {
  const result = place(DEFAULTS.anchor, DEFAULTS.offsetX, DEFAULTS.offsetY);
  assert.equal(DEFAULTS.anchor, 'bottom-right');
  assert.deepEqual(result.rect, { x: Math.round(100 + (1920 - BASE_CARD.width) * 0.98), y: Math.round(50 + (1080 - BASE_CARD.height) * 0.85), width: BASE_CARD.width, height: BASE_CARD.height });
});

test('fractional offsets (step 0.1) are exact and the axes are independent', () => {
  for (const [ox, oy] of [[12.3, 87.6], [0.1, 99.9], [33.3, 66.7], [50.5, 0.1]]) {
    for (const anchor of ANCHORS) {
      assert.deepEqual(place(anchor, ox, oy).rect, { ...expectedXY(client, BASE_CARD.width, BASE_CARD.height, anchor, ox, oy), width: BASE_CARD.width, height: BASE_CARD.height }, `${anchor} ${ox}/${oy}`);
    }
  }
  // Changing X never moves Y and the other way round.
  const base = place('top-left', 10, 10).rect;
  assert.equal(place('top-left', 80, 10).rect.y, base.y);
  assert.equal(place('top-left', 10, 80).rect.x, base.x);
  const bottomRight = place('bottom-right', 10, 10).rect;
  assert.equal(place('bottom-right', 80, 10).rect.y, bottomRight.y);
  assert.equal(place('bottom-right', 10, 80).rect.x, bottomRight.x);
});

test('the scale 50, 100 and 200% sizes the whole card (and therefore the room it has left)', () => {
  for (const scalePercent of [50, 100, 200]) {
    const width = Math.round(BASE_CARD.width * scalePercent / 100);
    const height = Math.round(BASE_CARD.height * scalePercent / 100);
    const result = place('top-right', 25, 75, { scalePercent });
    assert.equal(result.visible, true);
    assert.deepEqual(result.rect, { ...expectedXY(client, width, height, 'top-right', 25, 75), width, height });
    assert.equal(result.scale, scalePercent / 100, 'the zoom of the card is the scale setting');
  }
});

test('the card never leaves the client area: every anchor, offset, scale, client size and DPI', () => {
  const clients = [{ x: 0, y: 0, width: 1920, height: 1080 }, { x: -2560, y: -300, width: 2560, height: 1440 }, { x: 3000, y: 40, width: 1280, height: 720 }, { x: 10, y: 10, width: 640, height: 360 }, { x: 0, y: 0, width: 3440, height: 1440 }, { x: 5, y: 5, width: 400, height: 120 }];
  for (const clientRect of clients) for (const scaleFactor of [1, 1.25, 1.5, 2]) for (const scalePercent of [50, 75, 100, 150, 200]) for (const card of [cardSize('horizontal', 'world', 0), cardSize('vertical', 'seed', 160), cardSize('minimal', 'seed', 300)]) for (const anchor of ANCHORS) for (const offsetX of [0, 0.1, 33.3, 50, 99.9, 100]) for (const offsetY of [0, 50, 100]) {
    const result = computeOverlayPlacement({ clientRect, anchor, offsetX, offsetY, scalePercent, scaleFactor, base: card });
    if (!result.visible) continue;
    const r = result.rect;
    const label = JSON.stringify({ clientRect, scaleFactor, scalePercent, card, anchor, offsetX, offsetY });
    assert.ok(r.x >= clientRect.x && r.y >= clientRect.y, `inside (top-left) ${label}`);
    assert.ok(r.x + r.width <= clientRect.x + clientRect.width && r.y + r.height <= clientRect.y + clientRect.height, `inside (bottom-right) ${label}`);
  }
});

test('DPI: the card keeps its size relative to the game on a 125%, 150% and 200% monitor', () => {
  for (const scaleFactor of [1, 1.25, 1.5, 2]) {
    const clientRect = { x: 0, y: 0, width: 1920 * scaleFactor, height: 1080 * scaleFactor };
    const result = computeOverlayPlacement({ clientRect, anchor: 'top-left', offsetX: 0, offsetY: 0, scalePercent: 100, scaleFactor });
    assert.equal(result.visible, true);
    assert.equal(result.rect.width, Math.round(BASE_CARD.width * scaleFactor));
    assert.equal(result.rect.height, Math.round(BASE_CARD.height * scaleFactor));
    assert.equal(result.scale, 1, 'the zoom is the scale setting, not the DPI (the window system applies DPI)');
    // The same percentages place the card at the same RELATIVE spot on every monitor.
    const mid = computeOverlayPlacement({ clientRect, anchor: 'top-left', offsetX: 50, offsetY: 50, scalePercent: 100, scaleFactor });
    assert.ok(Math.abs((mid.rect.x + mid.rect.width / 2) / clientRect.width - 0.5) < 0.002);
    assert.ok(Math.abs((mid.rect.y + mid.rect.height / 2) / clientRect.height - 0.5) < 0.002);
  }
});

test('a window that moves to a monitor with another DPI is recomputed from the new client rectangle and scale: nothing is remembered', () => {
  const a = computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 1920, height: 1080 }, anchor: 'top-right', offsetX: 0, offsetY: 0, scalePercent: 100, scaleFactor: 1 });
  const b = computeOverlayPlacement({ clientRect: { x: 1920, y: 0, width: 2880, height: 1620 }, anchor: 'top-right', offsetX: 0, offsetY: 0, scalePercent: 100, scaleFactor: 1.5 });
  assert.equal(a.rect.x + a.rect.width, 1920);
  assert.equal(b.rect.x + b.rect.width, 1920 + 2880);
  assert.equal(b.rect.width, Math.round(BASE_CARD.width * 1.5));
});

test('negative coordinates (a monitor left of or above the primary) and a window partly off a monitor are plain numbers', () => {
  const result = computeOverlayPlacement({ clientRect: { x: -1920, y: -200, width: 1920, height: 1080 }, anchor: 'bottom-left', offsetX: 1, offsetY: 1, scalePercent: 100, scaleFactor: 1 });
  assert.deepEqual(result.rect, { ...expectedXY({ x: -1920, y: -200, width: 1920, height: 1080 }, BASE_CARD.width, BASE_CARD.height, 'bottom-left', 1, 1), width: BASE_CARD.width, height: BASE_CARD.height });
  assert.ok(result.rect.x < 0 && result.rect.y < 880);
});

test('a resolution change is a new client rectangle: the same percentages give the new placement', () => {
  const at = (width, height) => computeOverlayPlacement({ clientRect: { x: 0, y: 0, width, height }, anchor: 'bottom-right', offsetX: 5, offsetY: 5, scalePercent: 100, scaleFactor: 1 }).rect;
  assert.deepEqual(at(1280, 720), { ...expectedXY({ x: 0, y: 0, width: 1280, height: 720 }, BASE_CARD.width, BASE_CARD.height, 'bottom-right', 5, 5), width: BASE_CARD.width, height: BASE_CARD.height });
  assert.deepEqual(at(2560, 1440), { ...expectedXY({ x: 0, y: 0, width: 2560, height: 1440 }, BASE_CARD.width, BASE_CARD.height, 'bottom-right', 5, 5), width: BASE_CARD.width, height: BASE_CARD.height });
});

test('a small client area shrinks the card to fit, a tiny one hides it, nonsense hides it', () => {
  const shrunk = computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 400, height: 300 }, anchor: 'top-left', offsetX: 50, offsetY: 50, scalePercent: 200, scaleFactor: 1 });
  assert.equal(shrunk.visible, true);
  assert.ok(shrunk.rect.width <= 400 && shrunk.scale < 2 && shrunk.scale >= 2 * MIN_SHRINK, 'shrunk, not hidden');
  assert.deepEqual([shrunk.rect.x, shrunk.rect.y].map((v) => v >= 0), [true, true]);
  const tall = computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 1920, height: 40 }, anchor: 'top-left', offsetX: 0, offsetY: 100, scalePercent: 100, scaleFactor: 1 });
  assert.equal(tall.visible, true);
  assert.ok(tall.rect.height <= 40 && tall.rect.y + tall.rect.height <= 40, 'a window shorter than the card: the card shrinks inside it');
  assert.deepEqual(computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 40, height: 20 }, anchor: 'top-left', offsetX: 1, offsetY: 1, scalePercent: 100, scaleFactor: 1 }), { visible: false, reason: 'too-small' });
  assert.deepEqual(computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 0, height: 100 }, anchor: 'top-left', offsetX: 1, offsetY: 1, scalePercent: 100, scaleFactor: 1 }), { visible: false, reason: 'no-client-area' });
  assert.deepEqual(computeOverlayPlacement({ clientRect: { x: Number.NaN, y: 0, width: 800, height: 600 }, anchor: 'top-left', offsetX: 1, offsetY: 1, scalePercent: 100, scaleFactor: 1 }), { visible: false, reason: 'no-client-area' });
  assert.equal(computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 800, height: 600 }, anchor: 'top-left', offsetX: 1, offsetY: 1, scalePercent: 100, scaleFactor: Number.NaN }).visible, true, 'a bad scale factor is treated as 1');
  const clamped = computeOverlayPlacement({ clientRect: client, anchor: 'top-left', offsetX: 400, offsetY: -50, scalePercent: 100, scaleFactor: 1 });
  assert.deepEqual(clamped.rect, { x: 100 + 1920 - BASE_CARD.width, y: 50, width: BASE_CARD.width, height: BASE_CARD.height }, 'an offset outside 0..100 is clamped, never outside the window');
});

const SEED = 'DS1TR1-06NWCQQ3-K2HDEE79-Z4WJJR09';

test('the compact World ID is a short public fingerprint of the Seed Code: stable, canonical, different per world, not the code', () => {
  const id = compactWorldId(SEED);
  assert.match(id, /^W-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/u);
  assert.equal(compactWorldId(`  ${SEED.toLowerCase()} `), id, 'whitespace and case do not make another world');
  assert.notEqual(compactWorldId(`${SEED}X`), id);
  assert.ok(!id.includes('06NWCQQ3'));
});

const worldAnswer = (status = 'UNSPOILED', extra = {}) => ({ ok: true, world: { seedCode: SEED, masterSeed: 'my-seed', profile: 'ds1tr-gen-v7', status, firstViewedAt: null, appVersion: '1.1.0', ...extra } });
const input = (overrides = {}) => ({ settings: normalizeOverlaySettings({ enabled: true, idMode: 'world' }), world: worldAnswer(), fetchedAt: 1000, now: 2000, appVersion: '1.2.0', ...overrides });

test('the card shows the token, the status and the version: nothing else about the world (no master seed, profile, title or reveal date; the generation date is its own field)', () => {
  const unspoiled = buildOverlayView(input());
  assert.deepEqual(unspoiled.world, { status: 'UNSPOILED', id: { kind: 'world', value: compactWorldId(SEED) }, tags: [], generated: null });
  assert.deepEqual([unspoiled.kind, unspoiled.appVersion, unspoiled.layout, unspoiled.backgroundOpacity, unspoiled.scale], ['world', '1.2.0', 'vertical', 0.7, 1]);
  const full = buildOverlayView(input({ settings: normalizeOverlaySettings({ enabled: true, idMode: 'seed', scale: 150, backgroundOpacity: 40 }) }));
  assert.deepEqual([full.world.id, full.scale, full.backgroundOpacity], [{ kind: 'seed', value: SEED }, 1.5, 0.4]);
  const saved = buildOverlayView(input({ settings: normalizeOverlaySettings({ enabled: true, idMode: 'both' }) }));
  assert.deepEqual(saved.world.id, { kind: 'world', value: compactWorldId(SEED) }, 'a saved "both" shows the Seed Fingerprint');
  const spoiled = buildOverlayView(input({ world: worldAnswer('SPOILED', { firstViewedAt: '2026-12-10T12:00:00.000Z' }) }));
  assert.equal(spoiled.world.status, 'SPOILED');
  const unknown = buildOverlayView(input({ world: worldAnswer('UNKNOWN', { firstViewedAt: '2026-12-10T12:00:00.000Z' }) }));
  assert.equal(unknown.world.status, 'UNKNOWN');
  for (const view of [unspoiled, full, spoiled, unknown]) {
    const text = JSON.stringify(view);
    assert.ok(!text.includes('my-seed') && !text.includes('ds1tr-gen-v7') && !text.includes('firstViewedAt') && !text.includes('watermark'), 'the view carries no secret and no extra field');
  }
});

test('nothing applied means no card; an unclear state, an error or an old answer means a card that says unavailable, never an old status', () => {
  assert.equal(buildOverlayView(input({ world: { ok: false, reason: 'none' } })), null);
  assert.equal(buildOverlayView(input({ world: { ok: false, reason: 'not-active' } })), null);
  for (const reason of ['unreliable', 'error']) assert.deepEqual([buildOverlayView(input({ world: { ok: false, reason } })).kind, buildOverlayView(input({ world: { ok: false, reason } })).world], ['unavailable', null]);
  const stale = buildOverlayView(input({ now: 1000 + WORLD_TTL_MS + 1 }));
  assert.deepEqual([stale.kind, stale.reason, stale.world], ['unavailable', 'stale', null]);
  assert.equal(buildOverlayView(input({ now: 1000 + WORLD_TTL_MS })).kind, 'world', 'exactly at the TTL it is still fresh');
  assert.equal(buildOverlayView(input({ now: 500 })).kind, 'unavailable', 'a clock that went back is not trusted');
  assert.deepEqual(buildOverlayView(input({ world: null, fetchedAt: null })).kind, 'unavailable');
});

test('a status change to SPOILED changes the next card at once (the card is built from the ledger answer, not from a copy)', () => {
  const before = buildOverlayView(input());
  const after = buildOverlayView(input({ world: worldAnswer('SPOILED', { firstViewedAt: '2026-12-10T12:00:00.000Z' }) }));
  assert.equal(before.world.status, 'UNSPOILED');
  assert.equal(after.world.status, 'SPOILED');
});

test('position, scale and the switch never change the token or the status: the same world gives the same card content under any placement settings', () => {
  const content = (settings) => { const { world } = buildOverlayView(input({ settings: normalizeOverlaySettings({ enabled: true, ...settings }) })); return JSON.stringify(world); };
  const reference = content({});
  for (const settings of [{ anchor: 'bottom-left', offsetX: 90, offsetY: 5 }, { scale: 200 }, { scale: 50, anchor: 'top-left' }, { enabled: false }, { position: 'center', size: 150 }]) assert.equal(content(settings), reference);
  const spoiled = worldAnswer('SPOILED', { firstViewedAt: '2026-12-10T12:00:00.000Z' });
  for (const settings of [{}, { anchor: 'bottom-right', offsetX: 0 }, { scale: 200 }]) {
    assert.equal(buildOverlayView(input({ world: spoiled, settings: normalizeOverlaySettings({ enabled: true, ...settings }) })).world.status, 'SPOILED', 'SPOILED never turns into UNSPOILED by moving, scaling or restarting');
  }
});

test('the tags are the randomizers active in the APPLIED world, in the fixed order, only while the switch is on', () => {
  const all = { items: true, enemies: true, bosses: true, fog: true };
  const view = (settings, answer) => buildOverlayView(input({ settings: normalizeOverlaySettings({ enabled: true, idMode: 'world', ...settings }), world: answer }));
  assert.deepEqual(view({}, worldAnswer('UNSPOILED', { activeRandomizers: { items: true, enemies: false, bosses: true, fog: true } })).world.tags, ['items', 'bosses', 'fog'], 'only the active ones, always items, enemies, bosses, fog');
  assert.deepEqual(view({}, worldAnswer('UNSPOILED', { activeRandomizers: { items: false, enemies: false, bosses: false, fog: false } })).world.tags, []);
  assert.deepEqual(view({ showRandomizers: false }, worldAnswer('UNSPOILED', { activeRandomizers: all })).world.tags, [], 'the switch hides them');
  assert.deepEqual(view({}, worldAnswer()).world.tags, [], 'a record without settings shows no tags');
  assert.ok(view({}, worldAnswer('UNSPOILED', { activeRandomizers: all })).size.height > view({ showRandomizers: false }, worldAnswer('UNSPOILED', { activeRandomizers: all })).size.height, 'the tags have room');
  for (const layout of ['horizontal', 'vertical', 'minimal']) assert.equal(view({ layout }, worldAnswer('UNSPOILED', { activeRandomizers: all })).world.tags.length, 4, layout);
  assert.equal(view({}, { ok: false, reason: 'error' }).world, null, 'an unavailable card has no tags');
});

test('the preview is a sample world with the person\'s own settings, never their applied world', () => {
  const settings = normalizeOverlaySettings({ idMode: 'seed', scale: 125, backgroundOpacity: 50 });
  const view = previewView(settings, 5000, '1.2.0');
  assert.equal(view.kind, 'world');
  assert.match(view.world.id.value, /PREVIEW/u);
  assert.deepEqual([view.scale, view.backgroundOpacity], [1.25, 0.5]);
});

test('the preview places the card with the same code as the overlay, for every proportion, corner and status, and starts nothing', () => {
  for (const [ratio, area] of Object.entries(PREVIEW_AREAS)) for (const anchor of ANCHORS) for (const status of ['UNSPOILED', 'SPOILED', 'UNKNOWN']) {
    const settings = normalizeOverlaySettings({ anchor, offsetX: 12.5, offsetY: 40, scale: 150, idMode: 'world' });
    const preview = buildOverlayPreview(settings, ratio, status, 1000, '1.2.0');
    const real = computeOverlayPlacement({ clientRect: { x: 0, y: 0, ...area }, anchor, offsetX: 12.5, offsetY: 40, scalePercent: 150, scaleFactor: 1, base: cardSize('vertical', 'world', 0, 4) });
    assert.deepEqual(preview.area, area);
    assert.equal(preview.view.world.status, status);
    assert.equal(preview.placement.visible, true);
    assert.deepEqual([preview.placement.x, preview.placement.y, preview.placement.width, preview.placement.height], [real.rect.x, real.rect.y, real.rect.width, real.rect.height]);
  }
  assert.deepEqual(PREVIEW_AREAS['16:9'], { width: 1920, height: 1080 });
  assert.ok(Math.abs(PREVIEW_AREAS['21:9'].width / PREVIEW_AREAS['21:9'].height - 21 / 9) < 0.06);
  assert.ok(Math.abs(PREVIEW_AREAS['16:10'].width / PREVIEW_AREAS['16:10'].height - 1.6) < 0.001);
  const full = buildOverlayPreview(normalizeOverlaySettings({ idMode: 'seed', layout: 'vertical' }), '16:9', 'UNSPOILED', 1, '1.2.0');
  assert.deepEqual([full.placement.width, full.placement.height], [full.view.size.width, full.view.size.height], 'the card with the Seed Code is previewed with its own size');
  assert.ok(full.view.size.height > cardSize('vertical', 'world', 0).height);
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
// The lifecycle tests start in the top-right corner at 1% (the defaults moved to the bottom-right; they are pinned in their own test).
const on = (overrides = {}) => normalizeOverlaySettings({ enabled: true, anchor: 'top-right', offsetX: 1, offsetY: 1, idMode: 'world', ...overrides });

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
  assert.deepEqual(window.bounds, { x: 1671, y: 10, width: 232, height: BASE_CARD.height }, 'top right of the client area (1% of the room left)');
  assert.equal(h.controller.resources.timer, true);
  // The game moves and is resized: the window follows, the card is not redrawn (it is the same) and the backend is not asked.
  const fetches = h.state.fetches;
  await h.game(visible({ clientRect: { x: 2000, y: 100, width: 1280, height: 720 } }));
  assert.deepEqual(window.bounds, { x: 3038, y: 106, width: 232, height: BASE_CARD.height });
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
  assert.equal(window.rendered.at(-1).world.status, 'SPOILED');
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

test('while the card is visible one timer asks again once a minute; an old answer turns into "unavailable"', async () => {
  const h = harness();
  h.controller.configure(on());
  h.controller.setReady(true);
  await h.game(visible());
  const [[, timer]] = [...h.state.timers.entries()];
  assert.equal(timer.ms, REFRESH_INTERVAL_MS);
  const window = h.live()[0];
  h.state.now += REFRESH_INTERVAL_MS;
  timer.callback();
  await h.tick();
  assert.equal(h.state.fetches, 2);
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
  await h.game(visible({ clientRect: { x: 0, y: 0, width: 40, height: 20 } }));
  assert.equal(window.hidden, hidden + 1);
});

test('the DPI of the monitor the game is on sizes the window in physical pixels', async () => {
  const h = harness({ scale: 1.5 });
  h.controller.configure(on({ anchor: 'top-left' }));
  h.controller.setReady(true);
  await h.game(visible({ clientRect: { x: 0, y: 0, width: 2880, height: 1620 } }));
  assert.deepEqual(h.live()[0].bounds, { x: 25, y: 15, width: 348, height: Math.round(BASE_CARD.height * 1.5) });
});

// The full Seed Code is shown whole (wrapped on a taller card), never cut off; one that cannot fit is shown as the compact World ID and labeled so.
const REAL_CODE = 'DS1TR1-06NWCQQ3-32HXEE10-CZNTCSCP-X3K2DSMN-4VKEG5H6-X8D1G60H-NHYX02YS-T7N6FA2P-7ZMEBH0G-NNZS0JR2-T8N1YT66-GQAKVR2J-CGGEP7B8-R265CF2M-N1W00N7B-0G10';
const fullInput = (seedCode) => ({ settings: { ...DEFAULTS, idMode: 'seed' }, now: 1000, fetchedAt: 1000, appVersion: '1.1.0', world: { ok: true, world: { seedCode, masterSeed: 'seed', profile: 'ds1tr-gen-v7', status: 'UNSPOILED', firstViewedAt: null, appVersion: '1.1.0' } } });

test('full mode carries the whole Seed Code of a real length; an over-long one falls back to the labeled compact ID', () => {
  assert.ok(REAL_CODE.length > 120 && REAL_CODE.length <= FULL_ID_MAX_LENGTH);
  const full = buildOverlayView(fullInput(REAL_CODE));
  assert.deepEqual(full.world.id, { kind: 'seed', value: REAL_CODE });
  const longCode = 'DS1TR1-' + 'A'.repeat(FULL_ID_MAX_LENGTH);
  const fallback = buildOverlayView(fullInput(longCode));
  assert.deepEqual(fallback.world.id, { kind: 'world', value: compactWorldId(longCode) });
});

test('the full card is taller and is placed and shrunk like the compact one', () => {
  const compact = cardSize('horizontal', 'world', 0);
  const full = cardSize('horizontal', 'seed', REAL_CODE.length);
  assert.ok(full.height > compact.height && full.width >= compact.width);
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const result = computeOverlayPlacement({ clientRect: area, anchor: 'bottom-right', offsetX: 0, offsetY: 0, scalePercent: 100, scaleFactor: 1, base: full });
  assert.deepEqual(result, { visible: true, rect: { x: 1920 - full.width, y: 1080 - full.height, width: full.width, height: full.height }, scale: 1 });
  const shrunk = computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 200, height: 100 }, anchor: 'top-left', offsetX: 50, offsetY: 50, scalePercent: 100, scaleFactor: 1, base: cardSize('horizontal', 'seed', REAL_CODE.length) });
  assert.equal(shrunk.visible, true);
  assert.ok(shrunk.rect.height <= 100 && shrunk.rect.width <= 200 && shrunk.scale < 1 && shrunk.scale >= MIN_SHRINK);
  assert.deepEqual(computeOverlayPlacement({ clientRect: { x: 0, y: 0, width: 60, height: 60 }, anchor: 'top-left', offsetX: 50, offsetY: 50, scalePercent: 100, scaleFactor: 1, base: cardSize('horizontal', 'seed', REAL_CODE.length) }), { visible: false, reason: 'too-small' });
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
    const placement = computeOverlayPlacement({ clientRect, anchor: 'top-right', offsetX: 0, offsetY: 0, scalePercent: 100, scaleFactor });
    assert.equal(placement.visible, true);
    assert.equal(placement.rect.width, Math.round(BASE_CARD.width * scaleFactor));
    assert.equal(placement.rect.x + placement.rect.width, clientRect.x + clientRect.width, 'right edge at ' + scaleFactor);
    assert.equal(placement.rect.y, clientRect.y);
  }
});

test('the overlay settings are application settings: not in the settings registry, the generation settings, a preset, a Seed Code or the generated inventory (which says so)', () => {
  const ids = SETTINGS.map((setting) => setting.id ?? setting.path ?? '').join(' ');
  const generation = JSON.stringify(DEFAULT_GENERATION_SETTINGS);
  for (const word of ['overlay', 'challengeOverlay', 'tray']) {
    assert.equal(ids.toLowerCase().includes(word.toLowerCase()), false, `registry: ${word}`);
    assert.equal(generation.toLowerCase().includes(word.toLowerCase()), false, `generation settings: ${word}`);
  }
  const inventory = readFileSync(new URL('../../../docs/SETTINGS_INVENTORY.md', import.meta.url), 'utf8');
  assert.match(inventory, /Challenge Overlay settings/u, 'the inventory explains where the application settings live');
  assert.equal(/challengeOverlay|overlay\./u.test(inventory.replace(/Challenge Overlay settings/gu, '')), false, 'no overlay setting is listed as a generator setting');
});

// ---- Live settings: position and scale change the open overlay, nothing is recreated --------------------------------------------------------------------------------------------------------
test('moving or scaling the overlay while it is shown only moves and re-zooms the same window: no new window, no new tracker, no new request, no timer churn', async () => {
  const h = harness();
  let current = on();
  h.controller.configure(current);
  h.controller.setReady(true);
  await h.game(visible());
  const window = h.live()[0];
  const tracker = h.tracker();
  const fetches = h.state.fetches;
  const timers = [...h.state.timers.keys()];
  for (const change of [{ anchor: 'bottom-left', offsetX: 5, offsetY: 5 }, { offsetX: 33.3 }, { scale: 150 }, { scale: 50 }, { anchor: 'top-right', offsetX: 1, offsetY: 1, scale: 100 }]) {
    current = applyOverlayChange(current, change);
    h.controller.configure(current);
    await h.tick();
  }
  assert.equal(h.state.windows.length, 1, 'the one window is reused');
  assert.equal(h.state.trackers.length, 1, 'the one tracker is kept');
  assert.equal(tracker.stopped, 0);
  assert.equal(h.state.fetches, fetches, 'a layout change does not ask the backend');
  assert.deepEqual([...h.state.timers.keys()], timers, 'the one refresh timer is untouched');
  assert.equal(window.destroyed, false);
  assert.deepEqual(window.bounds, { x: 1671, y: 10, width: 232, height: BASE_CARD.height }, 'back at the first place');
});

test('a placement change moves the window and re-zooms the card at once, with the same status', async () => {
  const h = harness({ world: worldAnswer('SPOILED', { firstViewedAt: '2026-12-10T12:00:00.000Z' }) });
  let settings = on();
  h.controller.configure(settings);
  h.controller.setReady(true);
  await h.game(visible());
  const window = h.live()[0];
  settings = applyOverlayChange(settings, { anchor: 'bottom-right', offsetX: 0, offsetY: 0, scale: 200 });
  h.controller.configure(settings);
  await h.tick();
  assert.deepEqual(window.bounds, { x: 1920 - 464, y: 1080 - 2 * BASE_CARD.height, width: 464, height: 2 * BASE_CARD.height });
  assert.equal(lastView(window).scale, 2);
  assert.equal(lastView(window).world.status, 'SPOILED', 'moving never changes the status');
  settings = applyOverlayChange(settings, { enabled: false });
  h.controller.configure(settings);
  settings = applyOverlayChange(settings, { enabled: true });
  h.controller.configure(settings);
  await h.game(visible());
  assert.equal(lastView(h.live()[0]).world.status, 'SPOILED', 'off and on again: the same world, the same status, no regeneration');
  assert.equal(lastView(h.live()[0]).world.id.value, compactWorldId(SEED));
});

test('a restart of the application (a new controller) with the same applied world shows the same token and the same status', async () => {
  const world = worldAnswer('SPOILED', { firstViewedAt: '2026-12-10T12:00:00.000Z' });
  const first = harness({ world });
  first.controller.configure(on()); first.controller.setReady(true);
  await first.game(visible());
  const before = lastView(first.live()[0]);
  first.controller.dispose();
  const second = harness({ world });
  second.controller.configure(on({ anchor: 'bottom-left', offsetX: 20, offsetY: 20, scale: 75 })); second.controller.setReady(true);
  await second.game(visible());
  const after = lastView(second.live()[0]);
  assert.deepEqual([after.world.id, after.world.status], [before.world.id, before.world.status]);
});

test('no applied world means no token and no fictitious status: nothing is drawn, whatever the placement', async () => {
  const h = harness({ world: { ok: false, reason: 'not-active' } });
  h.controller.configure(on({ anchor: 'bottom-right', scale: 200 })); h.controller.setReady(true);
  await h.game(visible());
  assert.equal(h.state.windows.length, 0);
});

// The generation date of the applied world on the card (docs/CHALLENGE_OVERLAY.md): the world's own record, local time, YYYY-MM-DD HH:mm, in every layout.
test('the generation date is YYYY-MM-DD HH:mm in the local time zone, zero padded', () => {
  const NOW = new Date(2026, 11, 12, 18, 0).getTime();
  const local = (year, month, day, hour, minute) => new Date(year, month - 1, day, hour, minute).toISOString();
  assert.equal(formatGeneratedAt(local(2026, 12, 12, 12, 45), NOW), '2026-12-12 12:45');
  assert.equal(formatGeneratedAt(local(2026, 1, 2, 3, 4), NOW), '2026-01-02 03:04', 'zero padded');
  assert.equal(formatGeneratedAt(local(2026, 12, 12, 0, 0), NOW), '2026-12-12 00:00', 'midnight is 00:00, not 24:00');
  assert.equal(formatGeneratedAt(new Date(2026, 11, 12, 12, 45, 59, 999).toISOString(), NOW), '2026-12-12 12:45', 'seconds are dropped, never rounded up');
});

test('without a reliable time the card has no date: null, never the clock, the Apply time or an invented value', () => {
  const NOW = Date.parse('2026-12-12T12:00:00Z');
  for (const value of [undefined, null, '', 'yesterday', 'x', 0, '2017-12-31T23:59:59Z', '2026-12-14T12:00:01Z']) assert.equal(formatGeneratedAt(value, NOW), null, String(value));
  assert.match(formatGeneratedAt('2026-12-12T11:00:00Z', NOW), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/u);
});

test('every layout carries the generation date, and an older world without one says so in every layout', () => {
  const CLOCK = { fetchedAt: Date.parse('2026-12-12T12:00:00Z'), now: Date.parse('2026-12-12T12:00:05Z') };
  for (const layout of ['horizontal', 'vertical', 'minimal']) for (const idMode of ['world', 'seed']) {
    const known = buildOverlayView(input({ settings: normalizeOverlaySettings({ enabled: true, idMode, layout }), world: worldAnswer('UNSPOILED', { generatedAt: '2026-12-10T10:00:00.000Z' }), ...CLOCK }));
    const unknown = buildOverlayView(input({ settings: normalizeOverlaySettings({ enabled: true, idMode, layout }), world: worldAnswer('UNSPOILED'), ...CLOCK }));
    assert.match(known.world.generated, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/u, `${layout}/${idMode}`);
    assert.equal(unknown.world.generated, null, `${layout}/${idMode}: no data, not a made-up date`);
    assert.equal(known.size.height, unknown.size.height, `${layout}/${idMode}: the row is there with or without a date`);
  }
});

test('the date belongs to the world: a later Apply, refresh or clock does not change it', () => {
  const answer = worldAnswer('UNSPOILED', { generatedAt: '2026-12-10T10:00:00.000Z' });
  const first = buildOverlayView(input({ world: answer, fetchedAt: Date.parse('2026-12-12T12:00:00Z'), now: Date.parse('2026-12-12T12:00:05Z') }));
  const later = buildOverlayView(input({ world: answer, fetchedAt: Date.parse('2026-12-20T10:00:00Z'), now: Date.parse('2026-12-20T10:00:05Z') }));
  assert.equal(first.world.generated, later.world.generated);
  const sameWorldAppliedAgain = buildOverlayView(input({ world: worldAnswer('SPOILED', { generatedAt: '2026-12-10T10:00:00.000Z', firstViewedAt: '2026-12-15T09:00:00Z' }), fetchedAt: Date.parse('2026-12-20T10:00:00Z'), now: Date.parse('2026-12-20T10:00:05Z') }));
  assert.equal(sameWorldAppliedAgain.world.generated, first.world.generated, 'the Spoiler Integrity status does not touch it');
});

test('the date row has room in the card: one row more than before in every layout, none on the unavailable card', () => {
  assert.equal(BASE_CARD.height, 93);
  assert.equal(cardSize('horizontal', 'world', 0).height, 2 + 14 + 3 * ROW_HEIGHT + 2 * ROW_GAP);
  assert.equal(cardSize('vertical', 'world', 0).height, 2 + 14 + 4 * ROW_HEIGHT + 3 * ROW_GAP);
  assert.equal(cardSize('minimal', 'world', 0).height, 8 + 4 * ROW_HEIGHT + 3 * ROW_GAP);
  assert.equal(cardSize('vertical', 'none', 0).height, 2 + 14 + 2 * ROW_HEIGHT + MESSAGE_HEIGHT + 2 * ROW_GAP, 'no world: no date row');
});

test('the settings preview always shows a date', () => {
  for (const layout of ['horizontal', 'vertical', 'minimal']) {
    const view = previewView(normalizeOverlaySettings({ enabled: true, layout }), Date.parse('2026-12-12T12:00:00Z'), '1.2.0');
    assert.match(view.world.generated, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/u, layout);
  }
});
