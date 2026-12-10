import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Spoiler Integrity in the interface (docs/HINT_SHEET.md, section 8): wiring checks over the sources. The record itself, the refusal before the reveal and the persistence are tested
// against the real backend in apps/backend/src/server.spoiler.integration.test.mjs and spoilerIntegrity.test.mjs.
const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (relative) => readFileSync(path.join(desktop, relative), 'utf8');
const locale = (language, name) => JSON.parse(read(`src/locales/${language}/${name}.json`));
const languages = readdirSync(path.join(desktop, 'src', 'locales'));

test('the confirmation records the reveal first and shows the data only when the record succeeded; cancelling and a failed record show nothing', () => {
  const source = read('src/SpoilerReveal.tsx');
  const confirm = source.slice(source.indexOf('const confirm = async'), source.indexOf('const dialog ='));
  assert.match(confirm, /recorded = \(await api\.revealSpoiler\(pending\.id, pending\.surface\)\)\.ok/u);
  assert.match(confirm, /if \(!recorded\) \{[^}]*return;/u, 'a failed record returns before anything is shown');
  assert.ok(confirm.indexOf('api.revealSpoiler') < confirm.indexOf('run?.()'), 'the record comes before the data');
  assert.equal((source.match(/api\.revealSpoiler\(/gu) ?? []).length, 1);
  const cancel = source.slice(source.indexOf('const cancel'), source.indexOf('const confirm'));
  assert.doesNotMatch(cancel, /api\./u, 'cancelling calls no backend');
  assert.match(cancel, /after\.current = null/u);
  assert.match(source, /target\.status === 'SPOILED' \|\| target\.nothingToReveal\) \{ then\(\); return; \}/u, 'only a world that is already spoiled or has nothing to reveal skips the warning');
});

test('every way to open hints goes through the confirmation; nothing opens the Hint Sheet directly', () => {
  const app = read('src/App.tsx');
  assert.equal((app.match(/setHintTarget\(\{/gu) ?? []).length, 1, 'the Hint Sheet is opened in exactly one place');
  assert.match(app, /requestReveal\([\s\S]{0,260}exportFirst \? 'export' : 'hints', \(\) => setHintTarget\(\{ id, exportFirst \}\)\)/u);
  assert.equal((app.match(/openHints\(/gu) ?? []).length, 3, 'the three entry points use it');
  assert.doesNotMatch(app, /api\.spoiler\(|onSpoiler/u, 'the old direct spoiler file call is gone');
});

test('the regular Run history menu has no raw spoiler file; Diagnostics offers it behind the same confirmation', () => {
  const panel = read('src/RunHistoryPanel.tsx');
  assert.doesNotMatch(panel, /viewSpoiler|onSpoiler|View spoiler/u);
  const diagnostics = read('src/DiagnosticsPanel.tsx');
  assert.match(diagnostics, /useSpoilerReveal/u);
  assert.match(diagnostics, /request\(\{ id: entryId, status: info\?\.spoilerIntegrity\.status \}, artifact\.kind === 'raw-spoiler' \? 'raw-spoiler' : 'fog-host-log'/u);
  assert.match(diagnostics, /artifact\.spoiler/u, 'the artifacts that tell where things are are marked as spoilers');
});

test('the badge is text (never colour alone) in every state, and the world details explain the status', () => {
  const panel = read('src/RunHistoryPanel.tsx');
  assert.match(panel, /hints\.integrity\.badge\.\$\{status\}/u);
  assert.match(panel, /status === 'SPOILED' && info\?\.firstViewedAt/u, 'SPOILED shows when it was first viewed');
  assert.match(panel, /info\?\.status \?\? 'UNKNOWN'/u, 'a missing record is UNKNOWN, never UNSPOILED');
  assert.doesNotMatch(panel, /\?\? 'UNSPOILED'/u);
  for (const language of languages) {
    const integrity = locale(language, 'hints').integrity;
    const words = ['UNSPOILED', 'SPOILED', 'UNKNOWN'].map((status) => integrity.badge[status]);
    assert.equal(new Set(words).size, 3, `${language}: the three statuses read differently`);
    assert.ok(integrity.firstViewed.includes('{{when}}'), `${language}: firstViewed carries the date`);
  }
});

test('the English confirmation says exactly what the specification says, and the honesty texts never promise proof', () => {
  const { integrity } = locale('en', 'hints');
  assert.equal(integrity.dialog.reveals, 'This will reveal information about this randomized world.');
  assert.equal(integrity.dialog.permanent, 'Once revealed, this world will be permanently marked as Spoiled in DS1 Multi Randomizer.');
  assert.equal(integrity.dialog.irreversible, 'This cannot be undone from the application.');
  assert.equal(integrity.dialog.confirm, 'Reveal spoilers');
  assert.equal(integrity.dialog.cancel, 'Cancel');
  const help = JSON.stringify(integrity.help);
  assert.match(help, /trust indicator/u);
  assert.match(help, /not a proof/u);
  assert.doesNotMatch(help, /proven|guarantee|tamper|cannot be bypassed|anti-cheat|spoiler-free/iu);
  assert.match(integrity.help.UNKNOWN, /unknown/iu);
});

test('every new text exists in every language with its placeholders', () => {
  const english = locale('en', 'hints');
  const keys = (value, prefix = '') => Object.entries(value).flatMap(([key, child]) => (child && typeof child === 'object' ? keys(child, `${prefix}${key}.`) : [`${prefix}${key}`]));
  const required = [...keys(english.tabs, 'tabs.'), ...keys(english.items, 'items.'), ...keys(english.fog, 'fog.'), ...keys(english.integrity, 'integrity.')];
  assert.ok(required.length > 50);
  const get = (tree, key) => key.split('.').reduce((node, part) => node?.[part], tree);
  for (const language of languages) {
    const hints = locale(language, 'hints');
    for (const key of required) {
      const value = get(hints, key);
      assert.equal(typeof value, 'string', `${language}: hints.${key} is missing`);
      for (const placeholder of get(english, key).match(/\{\{\w+\}\}/gu) ?? []) assert.ok(value.includes(placeholder), `${language}: hints.${key} keeps ${placeholder}`);
    }
    assert.equal(typeof locale(language, 'diagnostics').artifacts.title, 'string', `${language}: diagnostics.artifacts`);
  }
});

test('the Hint Sheet has the two tabs, the Fog views and the filters, and says when there is nothing to show', () => {
  const sheet = read('src/HintSheetPanel.tsx');
  assert.match(sheet, /role="tablist"/u);
  assert.match(sheet, /hints\.tabs\./u);
  for (const key of ['hints.fog.disabled', 'hints.fog.unavailable', 'hints.fog.empty', 'hints.fog.noMatch', 'hints.items.disabled', 'hints.items.unavailable', 'hints.integrity.notRevealed']) assert.ok(sheet.includes(key), key);
  assert.match(sheet, /FOG_HINT_MODES/u);
  assert.match(sheet, /searchFogConnections|searchFogAreaHints/u);
  assert.match(sheet, /oneWayOnly/u);
  assert.match(sheet, /<details className="fog-technical">/u, 'technical ids are behind an expander');
  assert.match(sheet, /fog: ready\?\.fog|fog: /u, 'the export carries the Fog view');
  const english = locale('en', 'hints');
  assert.equal(english.fog.unavailable.startsWith('Fog connection data is not available for this older world.'), true);
  assert.equal(english.fog.disabled, 'Fog/world-transition randomization was not enabled for this world.');
});

test('the new elements have styles and cannot push the page wider', () => {
  const css = read('src/styles.css');
  for (const selector of ['.spoiler-badge', '.spoiler-badge.unspoiled', '.spoiler-badge.spoiled', '.spoiler-badge.unknown', '.hint-tab', '.hint-tab.active', '.fog-list', '.fog-connection', '.fog-technical', '.diagnostic-artifacts', '.artifact-list']) assert.ok(css.includes(selector), selector);
  assert.match(css, /\.fog-side \{[^}]*overflow-wrap: anywhere/u);
  assert.match(css, /\.spoiler-badge \{[^}]*max-width: 100%/u);
  assert.match(css, /\.fog-connection \{[^}]*flex-wrap: wrap/u);
});
