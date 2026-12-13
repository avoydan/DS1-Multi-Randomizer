// The "free cursor" feature was removed as unnecessary process-management complexity during the system-stall investigation (docs/DECISIONS.md, docs/incidents/2026-11-08-system-stall.md).
// These tests keep it removed: no setting, no UI, no IPC, no watcher, no tasklist probe, no helper executable in the build or the package. They do not claim the feature caused anything.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { migrateSettings } from '../dist-electron/settings.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.join(here, '..');
const repository = path.join(desktop, '..', '..');
const read = (...parts) => readFileSync(path.join(repository, ...parts), 'utf8');

const walk = (dir, out = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'dist-electron' || entry.name === 'release') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
};
/** Every product source of the desktop application (the tests themselves name the removed things on purpose and are not scanned). */
const productSources = () => ['electron', 'src', 'dev-preview'].flatMap((folder) => walk(path.join(desktop, folder)))
  .filter((file) => /\.(ts|tsx|cts|json|css|html)$/u.test(file) && !/\.test\.(mjs|ts)$/u.test(file));

const REMOVED = /freeCursor|free-cursor|cursor-shortcut|cursorHelper|CursorHelper|createGameProcessProbe|DIAGNOSTIC_CURSOR|GameCursorHelper|game-cursor-helper|GAME_CURSOR_HELPER/u;

test('no product source of the desktop application mentions the removed free-cursor feature, its helper, its probe or the diagnostic guard', () => {
  const files = productSources();
  assert.ok(files.length > 50, 'the scan really reads the product sources');
  // The one allowed mention: the list of keys an old settings.json may still carry, which the reader ignores (settings.ts).
  const allowed = path.join(desktop, 'electron', 'settings.ts');
  const hits = files.filter((file) => file !== allowed && REMOVED.test(readFileSync(file, 'utf8'))).map((file) => path.relative(desktop, file));
  assert.deepEqual(hits, []);
  const mentions = readFileSync(allowed, 'utf8').split(/\r?\n/u).filter((line) => REMOVED.test(line));
  assert.equal(mentions.length, 1);
  assert.match(mentions[0], /REMOVED_SETTING_KEYS: readonly string\[\] = \['freeCursorInMenus', 'freeCursorShortcut', 'updates'\];/u);
});

test('the watcher, its tests and the helper project no longer exist', () => {
  assert.equal(existsSync(path.join(here, 'cursorHelper.ts')), false);
  assert.equal(existsSync(path.join(here, 'cursorHelper.test.mjs')), false);
  assert.equal(existsSync(path.join(repository, 'tools', 'game-cursor-helper')), false);
});

test('the application has no startup or periodic tasklist.exe: the main process never lists processes', () => {
  const main = readFileSync(path.join(here, 'main.ts'), 'utf8');
  assert.doesNotMatch(main.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, ''), /tasklist|createGameProcessProbe/u);
  // The only process creations left in the main process: the backend (a utility process), the game launch the person asked for, and taskkill when the backend does not stop by itself.
  assert.equal((main.match(/\butilityProcess\.fork\(/gu) ?? []).length, 1);
  assert.equal((main.match(/\bspawn\(/gu) ?? []).length, 1);
  assert.deepEqual([...main.matchAll(/execFile\('([^']+)'/gu)].map((match) => match[1]), ['taskkill']);
});

test('the settings file, the IPC bridge and the preview carry only Skill Issue Mode as a local convenience', () => {
  const preload = readFileSync(path.join(here, 'preload.cts'), 'utf8');
  const bridge = /gameConveniences: \{([\s\S]*?)\n  \},/u.exec(preload)?.[1] ?? '';
  assert.match(bridge, /skillIssueMode/u);
  assert.doesNotMatch(bridge, /[Cc]ursor/u);
  assert.deepEqual([...readFileSync(path.join(here, 'main.ts'), 'utf8').matchAll(/ipcMain\.handle\('(game-conveniences:[^']+)'/gu)].map((match) => match[1]).sort(),
    ['game-conveniences:get-skill-issue-mode', 'game-conveniences:set-skill-issue-mode']);
});

test('an old settings.json that still has the removed keys is read without an error and is not rewritten because of them', () => {
  const old = { gamePath: 'D:\\Games\\DSR', freeCursorInMenus: true, freeCursorShortcut: 'Ctrl+Shift+F8', skillIssueMode: true };
  assert.deepEqual(migrateSettings(old), { settings: { gamePath: 'D:\\Games\\DSR', skillIssueMode: true }, changed: false });
  assert.doesNotThrow(() => migrateSettings({ freeCursorInMenus: { nested: [1] }, freeCursorShortcut: null }));
});

test('the build, the release policy and the verifier no longer know GameCursorHelper, and the package has no helper entry for it', () => {
  for (const file of [['apps', 'desktop', 'scripts', 'package-win.mjs'], ['tools', 'release', 'release-policy.json'], ['tools', 'release', 'release-verify.mjs'], ['tools', 'release', 'release-tools.test.mjs'], ['.gitignore']]) {
    assert.doesNotMatch(read(...file), /GameCursorHelper|game-cursor-helper|gameCursorHelper|cursorHelper/u, file.join('/'));
  }
  const policy = JSON.parse(read('tools', 'release', 'release-policy.json'));
  assert.deepEqual(policy.ds1trExecutables.map((entry) => path.basename(entry.path)), ['DS1 Multi Randomizer.exe', 'DsrDataTool.exe', 'FogHost.exe']);
  assert.equal(policy.ds1trExecutables.some((entry) => /cursor/iu.test(entry.path)), false);
});
