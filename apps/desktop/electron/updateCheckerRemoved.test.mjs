// The in-app update check was removed: the shipped application is offline-only for updates (docs/DECISIONS.md, 2026-12-08). A new version is downloaded by hand from the official
// distribution page. These tests keep it removed: no UI, no setting, no IPC, no timer, no updater library, no request of the application's own to GitHub for a version.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { migrateSettings } from '../dist-electron/settings.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.join(here, '..');
const repository = path.join(desktop, '..', '..');
const read = (...parts) => readFileSync(path.join(...parts), 'utf8');
const codeOnly = (text) => text.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

const walk = (dir, out = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'dist-electron', 'release'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
};
/** Every product source of the desktop application (the tests name the removed things on purpose and are not scanned). */
const productSources = () => ['electron', 'src', 'dev-preview'].flatMap((folder) => walk(path.join(desktop, folder)))
  .filter((file) => /\.(ts|tsx|cts|json|css|html)$/u.test(file) && !/\.test\.(mjs|ts)$/u.test(file));

const UPDATE_CHECKER = /electron-updater|autoUpdater|checkForUpdates|githubReleaseApi|updateSource|UpdateController|UpdaterLike|UpdateState|useUpdates|UpdatePanel|UpdateCard|UpdateNotice|setAutoCheck|openReleasePage|openNexusPage|UPDATER_INIT|scheduleUpdateChecks|PERIODIC_CHECK_MS|STARTUP_CHECK_DELAY_MS|api\.github\.com|['"`]updates:/u;

test('no product source of the desktop application mentions an update checker', () => {
  const files = productSources();
  assert.ok(files.length > 50, 'the scan really reads the product sources');
  const hits = files.filter((file) => UPDATE_CHECKER.test(read(file))).map((file) => path.relative(desktop, file));
  assert.deepEqual(hits, []);
});

test('the updater modules, the Updates panel and its hook no longer exist, and the library is not a dependency', () => {
  for (const gone of ['electron/updater.ts', 'electron/updateRuntime.ts', 'electron/githubReleaseApi.ts', 'electron/updateSource.ts', 'src/ui/UpdatePanel.tsx', 'src/ui/useUpdates.ts', 'scripts/stage-dependencies.mjs']) {
    assert.equal(existsSync(path.join(desktop, gone)), false, gone);
  }
  assert.equal(JSON.parse(read(desktop, 'package.json')).dependencies['electron-updater'], undefined);
  assert.doesNotMatch(read(repository, 'package-lock.json'), /node_modules\/electron-updater/u);
});

test('the Updates section is not in the interface: no card, no button, no switch, no "last checked" line, in both languages', () => {
  const views = read(desktop, 'src', 'ui', 'OtherViews.tsx');
  assert.match(views, /export function AppSettingsView\(\{ children \}: \{ children: ReactNode \}\)/u);
  assert.match(views, /export function AboutView\(\{ version, logo \}: \{ version: string; logo: string \}\)/u);
  assert.doesNotMatch(views, /[Uu]pdate/u);
  assert.doesNotMatch(codeOnly(read(desktop, 'src', 'App.tsx')), /[Uu]pdate/u, 'the application shell has no update state, notice or panel');
  for (const language of ['en', 'pl']) {
    const app = JSON.parse(read(desktop, 'src', 'locales', language, 'app.json'));
    assert.equal(app.update, undefined, `${language}: no update strings`);
    assert.equal(JSON.stringify(app).search(/Check for updates|Sprawdź aktualizacje|Automatic update checks|Automatyczne sprawdzanie aktualizacji|Last checked|Ostatnio sprawdzono/u), -1, `${language}: no update wording is left`);
  }
});

test('the preload bridge, the typings and the main process have no update IPC, no update timer and no GitHub version lookup', () => {
  const preload = read(desktop, 'electron', 'preload.cts');
  const main = codeOnly(read(desktop, 'electron', 'main.ts'));
  assert.doesNotMatch(preload, /updates|[Uu]pdater/u);
  assert.doesNotMatch(read(desktop, 'src', 'global.d.ts'), /updates|[Uu]pdate/u);
  assert.deepEqual([...main.matchAll(/ipcMain\.handle\('([^']+)'/gu)].map((match) => match[1]).filter((name) => /update/iu.test(name)), []);
  assert.doesNotMatch(main, /setInterval\(/u, 'no periodic timer (the only one was the update check)');
  assert.doesNotMatch(main, /github\.com|githubusercontent|releases\/latest|\bfetch\(|https?\.request|net\.request/u, 'the main process makes no request of its own');
  assert.doesNotMatch(read(desktop, 'dev-preview', 'stub.ts'), /updates|[Uu]pdate/u, 'the browser preview stub has no update API either');
});

test('outbound requests of the renderer: only to the local backend', () => {
  const calls = productSources().filter((file) => file.includes(`${path.sep}src${path.sep}`) && /\.(ts|tsx)$/u.test(file))
    .flatMap((file) => [...codeOnly(read(file)).matchAll(/\bfetch\(([^,)]+)/gu)].map((match) => [path.relative(desktop, file), match[1]]));
  assert.ok(calls.length >= 3, 'the scan finds the backend calls');
  for (const [file, target] of calls) assert.match(target, /apiBase/u, `${file}: fetch(${target}) goes to the local backend`);
});

test('the update-related settings of an old settings.json are ignored without an error and are not a reason to rewrite the file', () => {
  const old = { gamePath: 'D:\\Games\\DSR', updates: { autoCheck: false, lastCheckAt: '2026-11-08T10:00:00.000Z', lastCheckOk: true }, skillIssueMode: true };
  assert.deepEqual(migrateSettings(old), { settings: { gamePath: 'D:\\Games\\DSR', skillIssueMode: true }, changed: false });
  assert.deepEqual(migrateSettings({ updates: { autoCheck: false } }), { settings: {}, changed: false });
  assert.doesNotThrow(() => migrateSettings({ updates: 5 }));
  assert.doesNotThrow(() => migrateSettings({ updates: { lastCheckAt: { nested: [1] }, dismissed: ['0.99.0'], channel: 'beta' } }));
  assert.deepEqual(migrateSettings({ updates: { autoCheck: false }, somethingElse: 1 }), { settings: {}, changed: true }, 'any other unknown key still marks the file for rewriting, as before');
});
