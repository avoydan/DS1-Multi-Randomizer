#!/usr/bin/env node
// The core randomizer vocabulary of one (or every) language next to the English source: what the button, the state, the term and the failure say, in the
// places a person meets them. Used by the semantic QA and by a native reviewer who has little time: this is the page to read first.
//   node tools/i18n/core-matrix.mjs de            Markdown table for one language (English | German)
//   node tools/i18n/core-matrix.mjs all           one table per language
//   node tools/i18n/core-matrix.mjs de --json     the same as JSON
import { LANGUAGES, loadFlat } from './lib.mjs';

/** concept -> keys that carry it. A key is listed under the concept it is the clearest example of. */
export const CORE = [
  ['Randomizer', ['game.components.ready', 'game.components.attention', 'game.components.checking', 'game.components.readyNote']],
  ['Seed', ['common.copySeed', 'common.loadSeed', 'common.copied']],
  ['Seed Code', ['app.run.seedAria', 'seed.label', 'seed.placeholder', 'app.views.seed.title', 'app.views.seed.note', 'app.views.presets.seedTerm', 'seed.load']],
  ['Preset', ['app.views.presets.presetTerm', 'app.preset.apply', 'app.preset.export', 'app.preset.exported', 'app.preset.applied', 'app.nav.transferNote']],
  ['Profile', ['history.legacy', 'history.buildHint']],
  ['Generate', ['app.run.randomize', 'app.run.chooseSettings', 'app.progress.combined', 'app.progress.fog']],
  ['Generate again', ['app.run.randomizeAgain']],
  ['Retry', ['game.components.retry', 'app.generationFailed.retry']],
  ['Apply to game', ['app.run.apply', 'history.applyPlay', 'app.run.readyTitle']],
  ['Restore', ['app.run.restore', 'app.run.restoreShared', 'app.views.presets.reset', 'app.preset.resetDone', 'history.restoreFirst', 'history.status.restored']],
  ['Applied', ['history.status.applied', 'app.state.active']],
  ['Ready', ['app.state.vanilla', 'game.status.ready']],
  ['Failed', ['app.generationFailed.title', 'app.generationFailed.worldKept', 'app.generationFailed.exhausted', 'app.generationFailed.hint']],
  ['Retired', ['history.retired', 'history.retiredHint', 'history.regenerateRetired', 'errors.codes.RETIRED_PROFILE']],
  ['World', ['app.views.seed.currentTitle', 'app.views.seed.none', 'history.status.generated', 'history.dialog.deleteTitle', 'app.tabs.world']],
  ['Run', ['history.title', 'history.empty']],
  ['Fog / Passage', ['common.chips.fog', 'app.tabs.transitions']],
  ['Item / Enemy / Boss / Key', ['app.tabs.items', 'app.tabs.combat', 'app.tabs.keys', 'common.chips.items', 'common.chips.enemies', 'common.chips.bosses']],
  ['Buttons', ['game.changeFolder', 'common.cancel', 'common.close', 'common.launchGame', 'support.ui.export', 'main.saveFileTitle', 'history.delete', 'history.regenerate']],
  ['States', ['app.state.interrupted', 'app.state.version-changed', 'app.state.modified', 'app.state.invalid']],
  ['Failure and stale', ['errors.codes.FOG_RETRIES_EXHAUSTED', 'errors.codes.FOG_PREREQUISITES_MISSING', 'errors.codes.PIPELINE_FAILED', 'app.run.stale']],
  ['Preset or Seed Code', ['app.views.presets.differenceTitle', 'app.views.presets.presetText', 'app.views.presets.seedText', 'app.views.transfer.noSeed']],
];

const [target, ...flags] = process.argv.slice(2);
if (!target || target === '--help') { console.log('node tools/i18n/core-matrix.mjs <code|all> [--json]'); process.exit(target ? 0 : 1); }
const en = loadFlat('en');
const cell = (text) => String(text ?? '(missing)').replace(/\|/gu, '\\|').replace(/\r?\n/gu, ' ');
const rowsFor = (code) => {
  const flat = loadFlat(code);
  return CORE.flatMap(([concept, keys]) => keys.map((key) => ({ concept, key, en: en[key] ?? en[`${key}_other`] ?? null, text: flat[key] ?? flat[`${key}_other`] ?? null })));
};
const codes = target === 'all' ? LANGUAGES.map((entry) => entry.code).filter((code) => code !== 'en') : [target];
for (const code of codes) {
  const rows = rowsFor(code);
  if (flags.includes('--json')) { console.log(JSON.stringify({ code, rows }, null, 2)); continue; }
  console.log(`## ${code}\n\n| Concept | Key | English | ${code} |\n|---|---|---|---|`);
  for (const row of rows) console.log(`| ${row.concept} | ${row.key} | ${cell(row.en)} | ${cell(row.text)} |`);
  console.log('');
}
