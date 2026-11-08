// The category-tab layout of the main view (docs/UI_ARCHITECTURE.md): every option is drawn exactly once, an option that cannot do anything is not drawn but never leaves a tab that
// silently looks empty, and moving between tabs, opening the advanced block or switching the language never touches the configuration.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_GENERATION_SETTINGS, SETTINGS, VISIBLE_SETTINGS, applySetting, joinConfig, settingState } from '@ds1tr/contracts';
import * as layout from './layout.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const locales = path.join(here, '..', 'locales');
const load = (language) => Object.fromEntries(readdirSync(path.join(locales, language)).filter((name) => name.endsWith('.json')).map((name) => [name.replace(/\.json$/u, ''), JSON.parse(readFileSync(path.join(locales, language, name), 'utf8'))]));
const resources = { en: load('en'), pl: load('pl') };
const get = (language, key) => key.split('.').reduce((value, part) => (value === undefined || value === null ? undefined : value[part]), resources[language]);
const text = (language, key) => { const value = get(language, key); return typeof value === 'string' ? value.trim() : ''; };
const source = (name) => readFileSync(path.join(here, name), 'utf8');
const config = () => joinConfig(structuredClone(DEFAULT_GENERATION_SETTINGS), 'C:/Games/DSR', 'audit', true);

function* configurations() {
  let seed = 20261108;
  const random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  for (let walk = 0; walk < 60; walk += 1) {
    let current = config();
    yield current;
    for (let step = 0; step < 40; step += 1) {
      const setting = VISIBLE_SETTINGS[Math.floor(random() * VISIBLE_SETTINGS.length)];
      if (setting.kind === 'pool') current = applySetting(current, setting.id, random() < 0.5 ? null : ['c2500']);
      else if (setting.kind === 'toggle') current = applySetting(current, setting.id, random() < 0.5);
      else if (setting.kind === 'range') current = applySetting(current, setting.id, Math.floor(random() * 101));
      else current = applySetting(current, setting.id, setting.choices[Math.floor(random() * setting.choices.length)]);
      yield current;
    }
  }
}

test('the tabs draw every visible option exactly once, and nothing that is hidden or unknown', () => {
  const ids = layout.layoutIds();
  assert.deepEqual([...new Set(ids)].length, ids.length, 'an option appears twice');
  assert.deepEqual(VISIBLE_SETTINGS.map((setting) => setting.id).filter((id) => !ids.includes(id)), [], 'options no tab draws');
  assert.deepEqual(ids.filter((id) => !VISIBLE_SETTINGS.some((setting) => setting.id === id)), [], 'ids the registry does not draw');
  for (const hidden of SETTINGS.filter((setting) => setting.hidden)) assert.ok(!ids.includes(hidden.id), `${hidden.id} is hidden and must stay undrawn`);
  for (const id of ids) assert.ok(layout.tabOf(id), `${id} has no tab`);
});

test('the six tabs match the design, in order, and every tab, banner and panel has a title in both languages', () => {
  assert.deepEqual([...layout.TAB_IDS], ['items', 'combat', 'transitions', 'world', 'keys', 'extras']);
  for (const language of ['en', 'pl']) {
    for (const id of layout.TAB_IDS) {
      assert.ok(text(language, `app.tabs.${id}`), `${language}: tab ${id}`);
      assert.ok(text(language, `app.banner.${id}`), `${language}: banner ${id}`);
      for (const group of layout.tabById(id).groups.filter((entry) => !entry.advanced)) {
        const key = `app.panels.${id}${group.id.charAt(0).toUpperCase()}${group.id.slice(1)}`;
        assert.ok(text(language, key), `${language}: ${key}`);
      }
    }
    assert.ok(text(language, 'app.banner.progress') && text(language, 'app.panels.advancedTitle') && text(language, 'app.reveal.masterOff') && text(language, 'app.reveal.blockedBy') && text(language, 'app.reveal.open'), `${language}: reveal texts`);
  }
});

test('reveal rule: an option that cannot do anything is not drawn, an option that only carries advice is, and the category switches are always drawn', () => {
  const masters = new Set(layout.TABS.map((tab) => tab.master).filter(Boolean));
  for (const current of configurations()) {
    for (const setting of VISIBLE_SETTINGS) {
      const state = settingState(current, setting.id);
      assert.equal(layout.isShown(current, setting.id), state.enabled || state.warning !== undefined, setting.id);
      if (masters.has(setting.id)) assert.equal(state.enabled, true, `${setting.id}: a category switch is never unavailable`);
    }
  }
});

test('no orphans: whatever is hidden has a reason in both languages whose unlocking option is drawn, and a hidden group names it', () => {
  let hidden = 0;
  let groupsChecked = 0;
  for (const current of configurations()) {
    for (const setting of VISIBLE_SETTINGS) {
      if (layout.isShown(current, setting.id)) continue;
      hidden += 1;
      const blocker = layout.blockerOf(current, setting.id);
      assert.ok(blocker, `${setting.id} is hidden but nothing says why`);
      assert.ok(text('en', `help.reasons.${blocker.reason}`) && text('pl', `help.reasons.${blocker.reason}`), `${blocker.reason} has no text`);
      if (blocker.target) {
        assert.ok(layout.tabOf(blocker.target), `${blocker.target} (what unlocks ${setting.id}) is drawn in no tab`);
        assert.ok(layout.isShown(current, blocker.target), `${blocker.target} (what unlocks ${setting.id}) is itself hidden`);
      }
    }
    for (const tab of layout.TABS) {
      const masterOn = !tab.master || current[tab.master.split('.')[0]]?.enabled === true;
      if (!masterOn || tab.id === 'combat') continue;
      for (const group of tab.groups.filter((entry) => !entry.advanced)) {
        if (layout.visibleOf(current, group.ids).length > 0) continue;
        groupsChecked += 1;
        assert.ok(layout.groupBlocker(current, group.ids), `${tab.id}/${group.id}: the group is empty and does not say what unlocks it`);
      }
    }
  }
  assert.ok(hidden > 100 && groupsChecked > 0, `the walk reached few hidden states (${hidden}) or no empty group (${groupsChecked})`);
});

test('the combat tab keeps the design: a master bar, ordinary enemies and bosses side by side, and the rest inside the advanced block', () => {
  const panels = source('CategoryPanels.tsx');
  assert.match(panels, /<div className="panel-pair">[\s\S]*combatRegular[\s\S]*combatBosses/u);
  assert.match(panels, /<AdvancedBlock config=\{config\} ids=\{advancedIds\}>/u);
  assert.deepEqual(layout.COMBAT_LAYOUT.regular.slice(0, 2), ['enemies.regular', 'enemies.scaling']);
  assert.deepEqual(layout.COMBAT_LAYOUT.bosses.slice(0, 2), ['enemies.bosses', 'enemies.bossReplacement']);
});

test('a collapsed advanced block never hides a custom value: the header counts the changed options and opens by itself', () => {
  const panels = source('CategoryPanels.tsx');
  assert.match(panels, /const changed = changedAmong\(config, ids\)\.length/u);
  assert.match(panels, /const open = chosen \?\? changed > 0/u);
  assert.match(panels, /app\.panels\.changed/u);
  const custom = applySetting(config(), 'enemies.fit', 'anywhere');
  assert.deepEqual(layout.changedAmong(custom, ['enemies.fit', 'enemies.algorithm']), ['enemies.fit']);
  assert.deepEqual(layout.changedAmong(config(), layout.layoutIds()), [], 'the recommended configuration has no changed option');
});

test('tabs, the sidebar, the advanced block and the language never change the configuration', () => {
  for (const name of ['AppHeader.tsx', 'Sidebar.tsx', 'layout.ts', 'art.ts']) assert.doesNotMatch(source(name), /applySetting|setConfig|onChange\(/u, `${name} must not edit the configuration`);
  const panels = source('CategoryPanels.tsx');
  assert.equal((panels.match(/onChange\(/gu) ?? []).length, 0, 'the panels only pass onChange to the option rows');
  const app = readFileSync(path.join(here, '..', 'App.tsx'), 'utf8');
  assert.match(app, /<AppHeader tabs=\{view === 'game'\} tab=\{tab\} onTab=\{setTab\}/u);
  assert.doesNotMatch(app, /onTab=\{\(?[^)]*setConfig/u);
});

test('the navigation is Your game, Saved settings, Settings transfer, a rule, App settings, About; Seed Code lives with the transfer', () => {
  const sidebar = source('Sidebar.tsx');
  assert.match(sidebar, /export type ViewId = 'game' \| 'saved' \| 'transfer' \| 'settings' \| 'about'/u);
  assert.match(sidebar, /const MAIN[^\n]*\n[^\n]*'game'[^\n]*'saved'[^\n]*'transfer'/u);
  assert.match(sidebar, /<hr className="nav-rule" \/>/u);
  const app = readFileSync(path.join(here, '..', 'App.tsx'), 'utf8');
  assert.doesNotMatch(app, /setView\('seed'\)/u, 'every "load seed" entry leads to the transfer view');
  assert.match(app, /view === 'transfer'[\s\S]*SeedCodeView[\s\S]*TransferView/u);
  for (const language of ['en', 'pl']) for (const key of ['app.nav.saved', 'app.nav.transfer', 'app.nav.transferNote', 'app.nav.settings', 'app.nav.about']) assert.ok(text(language, key), `${language}: ${key}`);
});

test('the Game conveniences stay mounted whatever tab is open (they report whether generation may start), and the solver route stays internal-only', () => {
  const app = readFileSync(path.join(here, '..', 'App.tsx'), 'utf8');
  assert.match(app, /<div className="extras-slot" hidden=\{tab !== 'extras'\}>\s*<GameConvenienceSettings/u);
  assert.match(app, /internalQa && solverTarget && <SolverRoutePanel/u);
  assert.match(app, /appliedEntry\?\.solverRouteAvailable !== undefined &&/u);
  assert.match(app, /\{internalQa && <button role="menuitem"/u);
});

test('the interface art is a set of named slots with a manifest: every slot has a file, the provenance says OpenAI / ChatGPT, and the UI preview harness is not part of the product build', () => {
  const desktop = path.join(here, '..', '..');
  const manifest = readFileSync(path.join(desktop, 'assets', 'ui', 'ASSETS.md'), 'utf8');
  const slots = [...manifest.matchAll(/^\| `([^`]+)` \|/gmu)].map((match) => match[1]);
  assert.equal(slots.length, 24, 'the manifest lists the 24 slots');
  assert.equal(new Set(slots).size, slots.length);
  for (const slot of slots) {
    const found = ['png', 'webp', 'jpg', 'jpeg'].some((extension) => existsSync(path.join(desktop, 'assets', `${slot}.${extension}`)));
    assert.ok(found, `${slot}: no file`);
  }
  const art = source('art.ts');
  for (const id of ['items', 'combat', 'transitions', 'world', 'keys', 'progress', 'extras']) assert.ok(art.includes(`ui/category-headers/${id}-artwork`) && art.includes(`ui/category-headers/${id}-backdrop`), `art.ts misses the ${id} header slots`);
  for (const id of ['items', 'combat', 'transitions', 'world', 'keys', 'extras']) assert.ok(art.includes(`ui/tab-icons/${id}`), `art.ts misses the ${id} tab icon`);
  for (const slot of ['ui/decor/header-ruins-moon', 'ui/decor/soul-flowers', 'ui/decor/summary-ruins', 'branding/brand-bonfire-sword']) assert.ok(art.includes(slot) && slots.includes(slot), `${slot}`);
  for (const stale of ['src/assets/ui']) assert.ok(!existsSync(path.join(desktop, stale)), `${stale} is the old placeholder folder (no crop of a mockup is shipped)`);
  const provenance = readFileSync(path.join(desktop, 'assets', 'branding', 'PROVENANCE.md'), 'utf8');
  assert.match(provenance, /AI-GENERATED PROJECT ASSET/u);
  assert.match(provenance, /OpenAI \/ ChatGPT/u);
  assert.doesNotMatch(provenance, /generator (not|to be) confirm|unconfirmed|unknown origin/iu, 'the provenance statement is the corrected one');
  assert.doesNotMatch(readFileSync(path.join(desktop, 'vite.config.ts'), 'utf8'), /dev-preview|stub/u);
  assert.doesNotMatch(readFileSync(path.join(desktop, 'index.html'), 'utf8'), /dev-preview|stub/u);
  assert.doesNotMatch(readFileSync(path.join(desktop, 'electron-builder.yml'), 'utf8'), /dev-preview/u);
  assert.ok(existsSync(path.join(desktop, '..', '..', 'docs', 'ui-redesign', 'ds1tr-ui-redesign-mockup.png')) && existsSync(path.join(desktop, '..', '..', 'docs', 'ui-redesign', 'ds1tr-ui-redesign-banners.png')), 'the tracked source art of the redesign');
});

test('one common header component serves every category, and no category header carries text inside a picture', () => {
  const banner = source('CategoryBanner.tsx');
  assert.match(banner, /export function CategoryBanner\(/u);
  const panels = source('CategoryPanels.tsx');
  assert.equal((panels.match(/<CategoryBanner /gu) ?? []).length, 2, 'the category header and the Progress group header share the component');
  assert.doesNotMatch(panels, /function CategoryBanner|banner-artwork|banner-backdrop/u, 'no second implementation of the header');
  assert.match(banner, /\{compact \? <h3>\{title\}<\/h3> : <h2>\{title\}<\/h2>\}<p>\{note\}<\/p>/u, 'title and description are real text');
});

test('the production art is integrated: no placeholder crop is left, every slot is an optimized WebP within a size budget, and the manifest says so', () => {
  const desktop = path.join(here, '..', '..');
  const slotFiles = [];
  const walk = (dir) => { for (const entry of readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else slotFiles.push(full); } };
  walk(path.join(desktop, 'assets', 'ui'));
  const images = slotFiles.filter((file) => /\.(png|webp|jpe?g)$/iu.test(file));
  assert.equal(images.length, 23, 'exactly the 23 slot files of assets/ui (the 24th, the brand sword, is in assets/branding)');
  for (const file of images) assert.match(file, /\.webp$/u, `${file}: the shipped art is WebP (no leftover placeholder JPEG/PNG)`);
  assert.ok(!existsSync(path.join(desktop, 'assets', 'branding', 'brand-bonfire-sword.jpg')) && existsSync(path.join(desktop, 'assets', 'branding', 'brand-bonfire-sword.webp')));
  const sword = path.join(desktop, 'assets', 'branding', 'brand-bonfire-sword.webp');
  images.push(sword);
  let total = 0;
  for (const file of images) { const bytes = readFileSync(file).length; total += bytes; assert.ok(bytes < 200 * 1024, `${file}: ${Math.round(bytes / 1024)} KB is over the 200 KB budget of one slot`); }
  assert.ok(total < 2 * 1024 * 1024, `the art weighs ${Math.round(total / 1024)} KB (budget 2 MB)`);
  const manifest = readFileSync(path.join(desktop, 'assets', 'ui', 'ASSETS.md'), 'utf8');
  assert.doesNotMatch(source('art.ts'), /assets\/\*\*\/\*/u, 'the loader bundles the art slots only, never the whole assets folder (the icon source would end up in dist)');
  assert.match(manifest, /all 24 slots hold the PRODUCTION assets/u);
  assert.doesNotMatch(manifest, /PLACEHOLDERS/u);
  assert.ok(!existsSync(path.join(desktop, 'scripts', 'make-ui-art.ps1')), 'the crop generator of the placeholders is gone');
  assert.ok(existsSync(path.join(desktop, 'scripts', 'optimize-ui-art.py')) && existsSync(path.join(desktop, 'assets', 'ui', 'GENERATION_NOTES.md')));
});
