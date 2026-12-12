import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { ROW_GAP, ROW_HEIGHT, SEED_LINE_HEIGHT, MESSAGE_HEIGHT, TAG_HEIGHT, TAG_LINE_GAP, cardSize } from '../../dist-electron/challengeOverlayGeometry.js';

// The Challenge Overlay settings page (docs/CHALLENGE_OVERLAY.md): where the settings live, that the preview starts nothing, that the tray option stays with the application settings and that
// every language has every string. These are static checks of the sources; the screens themselves are looked at in the preview and in the real application.

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const settingsFile = strip(read('src/ui/ChallengeOverlaySettings.tsx'));
const app = read('src/App.tsx');
const otherViews = strip(read('src/ui/OtherViews.tsx'));
const [overlayCard, trayCard] = settingsFile.split('export function TraySettingsCard');

test('the overlay configuration is in "Your game -> Extras" (next to the game conveniences), not in the application settings', () => {
  const extras = app.slice(app.indexOf('className="extras-slot"'));
  const slot = extras.slice(0, extras.indexOf('</div>'));
  assert.ok(slot.includes('<GameConvenienceSettings') && slot.includes('<ChallengeOverlaySettingsCard />'), 'the overlay card is inside the Extras slot');
  assert.equal(otherViews.includes('ChallengeOverlaySettingsCard'), false, 'the application settings view does not show the overlay configuration');
});

test('the tray option stays with the application settings, owns one control, is not gated by the overlay and is not repeated in Extras', () => {
  assert.ok(otherViews.includes('<TraySettingsCard />'), 'the application settings show the tray card');
  assert.equal((overlayCard.match(/\btray\b/gu) ?? []).length, 0, 'the overlay card has no tray control');
  assert.equal((trayCard.match(/type="checkbox"/gu) ?? []).length, 1, 'exactly one switch in the tray card');
  assert.equal(/enabled/u.test(trayCard), false, 'the tray switch does not depend on the overlay switch');
  assert.equal(/anchor|offset|scale|preview/iu.test(trayCard), false, 'the tray card repeats no overlay configuration');
});

test('the overlay card offers: the switch, a 2x2 corner selector, offsets 0-100 step 0.1 and scale 50-200 step 5 with editable numbers, restore defaults for position, scale and background only, ratios, a preview', () => {
  for (const needle of ['OVERLAY_ANCHORS', 'OVERLAY_OFFSET_STEP', 'OVERLAY_SCALE_STEP', 'OVERLAY_PREVIEW_RATIOS', 'role="switch"', 'resetDefaults', 'type="range"', 'inputMode="decimal"', 'overlay-anchor-grid']) assert.ok(overlayCard.includes(needle), `missing ${needle}`);
  const reset = overlayCard.slice(overlayCard.indexOf('const DEFAULT_LOOK'), overlayCard.indexOf('const atDefaults'));
  assert.deepEqual([...reset.matchAll(/(\w+): DEFAULT_CHALLENGE_OVERLAY_SETTINGS\.(\w+)/gu)].map((match) => match[2]), ['anchor', 'offsetX', 'offsetY', 'scale', 'backgroundOpacity'], 'restore defaults touches position, scale and background opacity only (not the switch, the tray, the layout or the identifier)');
  const css = read('src/styles.css');
  assert.match(css, /\.overlay-anchor-grid \{[^}]*grid-template-columns: repeat\(2,/u, 'the corner selector is a 2x2 grid');
});

test('the preview and the live settings are pure: no tracker, no native library, no window of its own, no save per slider tick', () => {
  assert.equal(/koffi|windowsGameWindowTracker|win32|createWindow|BrowserWindow/u.test(settingsFile), false);
  assert.ok(/bridge\.preview\(/u.test(overlayCard), 'the preview is the pure placement of the main process');
  assert.ok(/SEND_INTERVAL_MS = \d+/u.test(overlayCard) && /setTimeout\(flush, SEND_INTERVAL_MS\)/u.test(overlayCard), 'changes are sent at a bounded rate');
  const main = strip(read('electron/main.ts'));
  assert.ok(/queueSettingsSave\(\);/u.test(main) && /flushSettingsSave\(\);/u.test(main), 'the file is written once the movement stops, and on quit');
  const handler = main.slice(main.indexOf("ipcMain.handle('overlay:set'"), main.indexOf("ipcMain.handle('overlay:preview'"));
  assert.equal(/await saveSettings\(/u.test(handler), false, 'overlay:set does not write the file on every change');
  const preview = main.slice(main.indexOf("ipcMain.handle('overlay:preview'"), main.indexOf("ipcMain.on('overlay:world-answer'"));
  assert.equal(/overlay\.configure|saveSettings|gameWindowTracker|createWindow/u.test(preview), false, 'the preview handler touches no controller, tracker, window or file');
});

test('the card has no watermark anywhere: no code, no setting, no style, no translation', () => {
  const files = [];
  const walk = (dir) => { for (const entry of readdirSync(new URL(dir, root), { withFileTypes: true })) { if (entry.isDirectory()) walk(`${dir}${entry.name}/`); else if (/\.(tsx?|cts|css|json)$/u.test(entry.name)) files.push(`${dir}${entry.name}`); } };
  walk('src/'); walk('electron/');
  files.push('../../packages/contracts/src/challengeOverlay.ts');
  for (const file of files) assert.equal(/watermark/iu.test(read(file)), false, `${file} mentions a watermark`);
});

test('the CSS of the card uses the paddings and line heights cardSize counts with (the size comes from the view, so the content is never clipped)', () => {
  const css = read('src/styles.css');
  const rule = (selector) => css.match(new RegExp(`${selector.replace(/\./g, '\\.')} \\{([^}]*)\\}`, 'u'))?.[1] ?? '';
  const card = rule('.overlay-card');
  assert.match(card, /padding: 7px 10px/u);
  assert.match(card, /gap: 3px/u);
  assert.match(card, /border: 1px solid/u);
  assert.equal(ROW_GAP, 3);
  assert.match(rule('.overlay-layout-minimal'), /padding: 4px 6px/u);
  assert.match(rule('.overlay-layout-minimal'), /border: 0/u);
  assert.match(rule('.overlay-head'), new RegExp(`height: ${ROW_HEIGHT}px`, 'u'));
  assert.match(rule('.overlay-id-row'), new RegExp(`height: ${ROW_HEIGHT}px`, 'u'));
  assert.match(rule('.overlay-id-seed'), new RegExp(`line-height: ${SEED_LINE_HEIGHT}px`, 'u'));
  assert.match(rule('.overlay-unavailable'), new RegExp(`height: ${MESSAGE_HEIGHT}px`, 'u'));
  assert.match(rule('.overlay-tag'), new RegExp(`height: ${TAG_HEIGHT}px`, 'u'));
  assert.match(rule('.overlay-tags'), new RegExp(`gap: ${TAG_LINE_GAP}px`, 'u'));
  assert.match(rule('.overlay-name'), new RegExp(`line-height: ${ROW_HEIGHT}px`, 'u'));
  assert.match(rule('.overlay-generated'), new RegExp(`height: ${ROW_HEIGHT}px`, 'u'), 'the generation date row is one row high');
});

test('cardSize: the horizontal card is wide and short, the vertical one narrow and tall, the minimal one has no border; every extra row adds height and a longer Seed Code adds lines', () => {
  const h = cardSize('horizontal', 'world', 0);
  const v = cardSize('vertical', 'world', 0);
  const m = cardSize('minimal', 'world', 0);
  assert.ok(h.width > v.width && h.height < v.height, 'horizontal: wider and lower than vertical');
  assert.equal(v.width, m.width);
  for (const layout of ['horizontal', 'vertical', 'minimal']) {
    const world = cardSize(layout, 'world', 0);
    const seed = cardSize(layout, 'seed', 150);
    assert.ok(seed.height > world.height - ROW_HEIGHT, `${layout}: the Seed Code needs room`);
    assert.ok(cardSize(layout, 'seed', 300).height > cardSize(layout, 'seed', 150).height, `${layout}: a longer code gets more lines`);
    assert.ok(cardSize(layout, 'none', 0).height > 0);
    const plain = cardSize(layout, 'world', 0).height;
    assert.equal(cardSize(layout, 'world', 0, 1).height, plain + ROW_GAP + TAG_HEIGHT, `${layout}: one line of tags`);
    assert.equal(cardSize(layout, 'world', 0, 4).height, plain + ROW_GAP + (layout === 'horizontal' ? TAG_HEIGHT : 2 * TAG_HEIGHT + TAG_LINE_GAP), `${layout}: four tags`);
    assert.equal(cardSize(layout, 'none', 0, 4).height, cardSize(layout, 'none', 0).height, `${layout}: the unavailable card has no tags`);
  }
});

test('the card tells the status by its text, not only by colour, and shows the token, the version and nothing else', () => {
  const card = strip(read('src/ui/ChallengeOverlayCard.tsx'));
  assert.ok(card.includes('hints.integrity.badge.${world.status}'), 'the localized status text');
  assert.ok(card.includes('world.id') && card.includes('view.appVersion') && card.includes('OVERLAY_PRODUCT_NAME') && card.includes('DS1 MULTI RANDOMIZER'), 'name, version, status and identifiers are always drawn');
  assert.ok(card.includes('overlay-layout-'), 'the layout is a class of the card');
  for (const forbidden of ['masterSeed', 'profile', 'firstViewedAt', 'setInterval', 'Date.now', 'new Date']) assert.equal(card.includes(forbidden), false, `the card must not use ${forbidden}`);
});

// ---- Languages ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
const NEW_KEYS = ['showRandomizers', 'idWorld', 'idSeed', 'layout', 'layoutHorizontal', 'layoutVertical', 'layoutMinimal', 'opacityMinimal', 'cornerTopLeft', 'cornerTopRight', 'cornerBottomLeft', 'cornerBottomRight', 'offsetX', 'offsetY', 'scale', 'resetDefaults', 'ratio', 'stateOff', 'stateOn', 'position', 'opacity', 'idMode', 'idHint', 'idCompact', 'idFull', 'preview', 'previewNote', 'unavailable'];
const REMOVED_KEYS = ['idBoth', 'tokenLabel', 'positionAria', 'top', 'middle', 'bottom', 'left', 'center', 'right', 'size', 'seedLabel', 'tray', 'trayNote', 'watermark', 'watermarkNote'];

test('all 24 languages have every new string, the tray strings moved to the application settings, and none keeps an unused overlay string', () => {
  const languages = readdirSync(new URL('src/locales/', root));
  assert.equal(languages.length, 24);
  for (const language of languages) {
    const app = JSON.parse(read(`src/locales/${language}/app.json`));
    for (const key of NEW_KEYS) assert.ok(typeof app.overlay[key] === 'string' && app.overlay[key].trim() !== '', `${language}: overlay.${key}`);
    for (const key of REMOVED_KEYS) assert.equal(key in app.overlay, false, `${language}: overlay.${key} is unused`);
    for (const key of ['trayTitle', 'trayLabel', 'trayNote']) assert.ok(typeof app.views.settings[key] === 'string' && app.views.settings[key].trim() !== '', `${language}: views.settings.${key}`);
    const corners = new Set([app.overlay.cornerTopLeft, app.overlay.cornerTopRight, app.overlay.cornerBottomLeft, app.overlay.cornerBottomRight]);
    assert.equal(corners.size, 4, `${language}: four different corner names`);
  }
});

test('the status labels and the "unavailable" line fit the card: bounded length in every language (the card never relies on clipping)', () => {
  for (const language of readdirSync(new URL('src/locales/', root))) {
    const hints = JSON.parse(read(`src/locales/${language}/hints.json`));
    const app = JSON.parse(read(`src/locales/${language}/app.json`));
    for (const status of ['UNSPOILED', 'SPOILED', 'UNKNOWN']) assert.ok([...hints.integrity.badge[status]].length <= 20, `${language} ${status} is too long for the card header`);
    assert.ok([...app.overlay.unavailable].length <= 60, `${language}: the unavailable line fits two lines of the card`);
  }
});

test('the card draws the generation date row in every layout from the one drawing, with a text for the missing date', () => {
  const card = read('src/ui/ChallengeOverlayCard.tsx');
  assert.match(card, /<div className="overlay-generated">\{world\.generated \? t\('app\.overlay\.generated', \{ date: world\.generated \}\) : t\('app\.overlay\.generatedUnknown'\)\}<\/div>/u);
  assert.equal((card.match(/overlay-generated/gu) ?? []).length, 1, 'one place draws it, so no layout can miss it');
  const generatedAt = card.indexOf('overlay-generated');
  assert.ok(card.indexOf('overlay-tags') < generatedAt && generatedAt < card.indexOf('overlay-id-row'), 'after the tags, before the identifier');
});
