// DS1 Multi Randomizer makes no automatic outbound Internet connection during normal runtime (docs/SECURITY_AND_PRIVACY.md, docs/NETWORK_AUDIT.md).
// The only runtime download there ever was (Fog data for Seed Codes v1/v2, from raw.githubusercontent.com) is gone, and since 1.0.0 so are the profiles that needed it
// (no legacy data cache, no legacy FogHost, no external data folder). These tests keep the whole shipped
// source (Electron main, renderer, backend, contracts, the Node engine and the .NET helpers) free of it. The same rule is applied to the built package by
// tools/release/release-verify.mjs. Allowed: the loopback API (127.0.0.1) and links a person opens on purpose (GPL page, Nexus page, steam://).
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DOTNET_NETWORK_CLIENTS, FORBIDDEN_EVERYWHERE, FETCH_CALL, JS_NETWORK_CLIENTS, LOOPBACK_URL,
  findDotnetOfflineViolations, findJsOfflineViolations, stripComments, urlLiterals,
} from '../../../tools/release/offline-lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repository = path.join(here, '..', '..', '..');
const rel = (file) => path.relative(repository, file).split(path.sep).join('/');
const read = (...parts) => readFileSync(path.join(repository, ...parts), 'utf8');

const SKIPPED_FOLDERS = new Set(['node_modules', 'dist', 'dist-electron', 'release', 'bin', 'obj', 'tests', 'prototypes', '.workspace', 'dev-preview']);
const walk = (dir, extensions, out = []) => {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIPPED_FOLDERS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, extensions, out);
    else if (extensions.test(entry.name) && !/\.test\.(mjs|ts|tsx)$/u.test(entry.name)) out.push(full);
  }
  return out;
};

const jsSources = {
  backend: walk(path.join(repository, 'apps', 'backend', 'src'), /\.ts$/u),
  electron: walk(path.join(repository, 'apps', 'desktop', 'electron'), /\.(ts|cts)$/u),
  renderer: walk(path.join(repository, 'apps', 'desktop', 'src'), /\.(ts|tsx)$/u),
  contracts: walk(path.join(repository, 'packages', 'contracts', 'src'), /\.ts$/u),
  engine: walk(path.join(repository, 'engines', 'combined', 'vendor', 'src'), /\.(js|mjs|cjs|ts)$/u),
};
const dotnetSources = [
  ...walk(path.join(repository, 'engines', 'combined', 'vendor', 'tools', 'DsrDataTool'), /\.cs$/u),
  ...walk(path.join(repository, 'tools', 'fog-host', 'src'), /\.cs$/u),
  ...walk(path.join(repository, 'tools', 'fog-reconstruction'), /\.cs$/u),
];
// The one shipped module that calls fetch: the renderer's client for the loopback API of the backend it started itself.
const LOOPBACK_CLIENT = 'apps/desktop/src/api.ts';

// URL literals that are not loopback, each with the reason it is not an outbound request.
const ALLOWED_URLS = [
  { file: 'apps/desktop/electron/windowSecurity.ts', url: 'https://www.gnu.org/licenses/gpl-3.0.html', reason: 'GPL page, opened in the browser only when the person clicks the licence link' },
  { file: 'apps/desktop/src/ui/OtherViews.tsx', url: 'https://www.gnu.org/licenses/gpl-3.0.html', reason: 'the licence link itself' },
  { file: 'apps/desktop/electron/channel.ts', url: 'https://www.nexusmods.com', reason: 'origin check of the Nexus page link; the page is opened only on a click' },
  { file: 'apps/backend/src/server.ts', url: 'http://${HOST}', reason: 'the backend’s own loopback address (HOST defaults to 127.0.0.1)' },
  { file: 'tools/fog-host/src/DataRoot.cs', url: 'https://github.com/thefifthmatt/FogMod', reason: 'text of a diagnostic message that names where the data originates; nothing is requested' },
];
const isAllowedUrl = (file, url) => LOOPBACK_URL.test(url) || ALLOWED_URLS.some((entry) => entry.file === file && url.startsWith(entry.url));

test('the scan really reads the shipped sources', () => {
  for (const [name, files] of Object.entries(jsSources)) assert.ok(files.length > 0, `${name} sources found`);
  assert.ok(jsSources.backend.length > 30 && jsSources.renderer.length > 20 && jsSources.electron.length > 10);
  assert.ok(dotnetSources.length > 20, 'the .NET helper sources are found');
  assert.ok(jsSources.renderer.some((file) => rel(file) === LOOPBACK_CLIENT));
});

test('no shipped source names raw.githubusercontent.com, api.github.com or any download switch', () => {
  const hits = [];
  for (const file of [...Object.values(jsSources).flat(), ...dotnetSources]) {
    const code = stripComments(readFileSync(file, 'utf8'));
    for (const [name, pattern] of FORBIDDEN_EVERYWHERE) if (pattern.test(code)) hits.push(`${rel(file)}: ${name}`);
  }
  assert.deepEqual(hits, []);
});

test('no shipped JavaScript or TypeScript uses a network client; fetch is called only by the renderer’s loopback API client', () => {
  const hits = [];
  for (const file of Object.values(jsSources).flat()) {
    const found = findJsOfflineViolations(readFileSync(file, 'utf8'), { fetchAllowed: rel(file) === LOOPBACK_CLIENT });
    for (const name of found) hits.push(`${rel(file)}: ${name}`);
  }
  assert.deepEqual(hits, []);
});

test('the renderer’s loopback client sends every request to the backend API base and nowhere else', () => {
  const code = stripComments(read('apps', 'desktop', 'src', 'api.ts'));
  const calls = [...code.matchAll(/\bfetch\s*\(\s*([^,)]+)/gu)].map((match) => match[1].trim());
  assert.ok(calls.length >= 4, 'the client really calls fetch');
  for (const target of calls) assert.match(target, /^`\$\{apiBase\}/u, `fetch target ${target}`);
  assert.equal(urlLiterals(code).filter((url) => !LOOPBACK_URL.test(url)).length, 0, 'no absolute URL in the client');
});

test('no shipped .NET helper uses a network client (HttpClient, WebClient, WebRequest, sockets, System.Net)', () => {
  const hits = [];
  for (const file of dotnetSources) for (const name of findDotnetOfflineViolations(readFileSync(file, 'utf8'))) hits.push(`${rel(file)}: ${name}`);
  assert.deepEqual(hits, []);
  for (const project of ['tools/fog-host/FogHost.csproj', 'engines/combined/vendor/tools/DsrDataTool/DsrDataTool.csproj', 'tools/fog-reconstruction/FogReconstruction.csproj']) {
    const text = read(...project.split('/'));
    assert.doesNotMatch(text, /System\.Net|Http|Socket|RestSharp|Flurl/iu, `${project} references no network package`);
  }
});

test('every URL literal in shipped code is loopback or an allowlisted link or text that is never requested automatically', () => {
  const offenders = [];
  const markup = [path.join(repository, 'apps', 'desktop', 'index.html'), ...walk(path.join(repository, 'apps', 'desktop', 'src'), /\.css$/u)];
  for (const file of [...Object.values(jsSources).flat(), ...dotnetSources, ...markup]) {
    for (const url of urlLiterals(readFileSync(file, 'utf8'))) if (!isAllowedUrl(rel(file), url)) offenders.push(`${rel(file)}: ${url}`);
  }
  assert.deepEqual(offenders, [], 'a new URL in shipped code needs a reason in ALLOWED_URLS (and docs/NETWORK_AUDIT.md)');
  for (const entry of ALLOWED_URLS) assert.ok(readFileSync(path.join(repository, ...entry.file.split('/')), 'utf8').includes(entry.url.replace(/\$\{HOST\}$/u, '')), `${entry.file} still contains ${entry.url} (remove stale allowlist entries)`);
});

test('the renderer page loads nothing from the Internet: no external script, style, font, image or connection', () => {
  const html = read('apps', 'desktop', 'index.html');
  assert.doesNotMatch(html, /(src|href)\s*=\s*["']https?:/iu);
  const css = walk(path.join(repository, 'apps', 'desktop', 'src'), /\.css$/u).map((file) => readFileSync(file, 'utf8')).join('\n');
  assert.doesNotMatch(css, /url\(\s*["']?https?:|@import\s+(url\()?["']?https?:/iu);
});

test('the Electron spellchecker is off, so Electron never downloads hunspell dictionaries from the Chromium CDN', () => {
  const main = stripComments(read('apps', 'desktop', 'electron', 'main.ts'));
  assert.match(main, /spellcheck:\s*false/u, 'webPreferences.spellcheck is false');
  assert.match(main, /setSpellCheckerEnabled\(\s*false\s*\)/u, 'the session spellchecker is disabled');
  assert.match(main, /whenReady\(\)\.then\(async \(\) => \{\s*session\.defaultSession\.setSpellCheckerEnabled\(\s*false\s*\);/u, 'and it is the first thing done when Electron is ready, before any window exists');
  assert.doesNotMatch(main, /setSpellCheckerDictionaryDownloadURL|setSpellCheckerLanguages|spellcheck:\s*true/u);
});

test('the Electron main process starts no crash reporter, telemetry or other uploader', () => {
  const code = stripComments(Object.values(jsSources).flat().filter((file) => rel(file).startsWith('apps/desktop/electron/')).map((file) => readFileSync(file, 'utf8')).join('\n'));
  assert.doesNotMatch(code, /crashReporter\.start|submitURL|uploadToServer\s*:\s*true|netLog\.startLogging|session\.\w*\.?setProxy/u);
});

test('production dependencies include no HTTP client, socket library or updater', () => {
  const forbidden = /^(axios|got|node-fetch|undici|request|superagent|needle|ky|ws|socket\.io(-client)?|electron-updater|@sentry\/.*|electron-log|electron-store)$/u;
  for (const manifest of ['apps/desktop/package.json', 'apps/backend/package.json', 'packages/contracts/package.json', 'engines/combined/vendor/package.json']) {
    const { dependencies = {}, optionalDependencies = {} } = JSON.parse(read(...manifest.split('/')));
    const names = [...Object.keys(dependencies), ...Object.keys(optionalDependencies)];
    assert.deepEqual(names.filter((name) => forbidden.test(name)), [], manifest);
  }
});

test('the world-data module is local-only: nothing is fetched, no message sends the person to the Internet, and no legacy failure exists any more', () => {
  const worldData = stripComments(read('apps', 'backend', 'src', 'adapters', 'worldData.ts'));
  assert.doesNotMatch(worldData, FETCH_CALL);
  assert.doesNotMatch(worldData, /\bhttps?:|\bAbortSignal\.timeout|\bretry|\battempts\b/iu);
  for (const language of ['en', 'pl']) {
    const codes = JSON.parse(read('apps', 'desktop', 'src', 'locales', language, 'errors.json')).codes;
    assert.equal(codes.WORLD_DATA_OFFLINE, undefined, `${language}: no offline/retry message for a download that no longer exists`);
    assert.equal(codes.WORLD_DATA_DOWNLOAD_CORRUPT, undefined, language);
    assert.equal(codes.WORLD_DATA_LEGACY_UNAVAILABLE, undefined, `${language}: the legacy world-data failure was removed together with the profiles v1 and v2`);
    assert.ok(codes.RETIRED_PROFILE, `${language}: a Seed Code of a retired profile has its own message`);
    assert.doesNotMatch(Object.values(codes).join('\n'), /internet|GitHub build|połączenie z internetem/iu, `${language}: no message sends the person to the Internet`);
  }
});

test('1.0.0 has no legacy profile runtime: no registry entry, no legacy FogHost source or packaging, no external Fog data folder, no legacy request contract', () => {
  assert.equal(existsSync(path.join(repository, 'tools', 'fog-host-legacy')), false, 'the pinned legacy FogHost source is gone');
  const profiles = stripComments(read('apps', 'backend', 'src', 'core', 'generationProfiles.ts'));
  assert.doesNotMatch(profiles, /legacy-fogmod|(?<!compact-)fog-item-tracking-v1'|0\.5\.0/u, 'no profile names the legacy annotation source, tracking or host');
  for (const file of jsSources.backend) {
    const code = stripComments(readFileSync(file, 'utf8'));
    assert.doesNotMatch(code, /legacy-fogmod|DS1TR_FOG_DATA_ROOT|DS1TR_FOG_HOST_LEGACY/u, `${rel(file)} has no legacy runtime code`);
  }
  assert.doesNotMatch(stripComments(read('apps', 'backend', 'src', 'adapters', 'fogHostProcess.ts')), /schemaVersion:\s*2\b|2 \| 3/u, 'the FogHost wire contract is schema 3 only');
  assert.equal(existsSync(path.join(repository, 'apps', 'backend', 'src', 'adapters', 'legacyFogTrackedItems.ts')), false, 'the frozen legacy tracking snapshot is gone');
  const packager = stripComments(read('apps', 'desktop', 'scripts', 'package-win.mjs'));
  assert.doesNotMatch(packager, /fog-host-legacy|legacyFogHost|FogHost-legacy|source-pin\.json/u, 'the packager neither builds nor ships a legacy FogHost');
  const policy = JSON.parse(read('tools', 'release', 'release-policy.json'));
  assert.equal(JSON.stringify(policy).match(/legacy/giu), null, 'the release policy knows no legacy executable or notice');
  const workflow = read('.github', 'workflows', 'release.yml');
  assert.doesNotMatch(workflow, /fog-host-legacy|DS1TR_FOG_DATA_ROOT/u);
});

test('the packager no longer tells the person that any build downloads data', () => {
  const packager = stripComments(read('apps', 'desktop', 'scripts', 'package-win.mjs'));
  assert.doesNotMatch(packager, /can download FogMod|download FogMod static data over HTTPS/u);
  assert.match(packager, /No distribution downloads/u);
});

test('the pattern tables themselves detect what they are meant to detect', () => {
  assert.deepEqual(findJsOfflineViolations("await fetch('https://raw.githubusercontent.com/x')"), ['raw.githubusercontent.com', 'fetch(']);
  assert.deepEqual(findJsOfflineViolations("await fetch(`${apiBase}/health`)", { fetchAllowed: true }), []);
  assert.deepEqual(findJsOfflineViolations("import https from 'node:https'; https.request(url)"), ['http(s).request/get']);
  assert.deepEqual(findJsOfflineViolations("import net from 'node:net';"), ['raw sockets / dns / tls']);
  assert.deepEqual(findJsOfflineViolations('// fetch( raw.githubusercontent.com in a comment is not code'), []);
  assert.deepEqual(findDotnetOfflineViolations('using System.Net.Http; var c = new HttpClient();'), ['HttpClient / WebClient / WebRequest', 'System.Net']);
  assert.deepEqual(findJsOfflineViolations("const root = process.env.DS1TR_FOG_DATA_ROOT; code = 'WORLD_DATA_LEGACY_UNAVAILABLE'"), ['legacy world-data failure', 'external Fog data override']);
  assert.deepEqual(findJsOfflineViolations("path.join(root, 'tools', 'fog-host-legacy', 'FogHost.exe'); const id = 'f394fa536ba9b66d'"), ['legacy FogHost', 'retired upstream data cache']);
  assert.deepEqual(findJsOfflineViolations("const known = 'ds1tr-gen-v1'"), [], 'the id of a retired profile alone is not a violation: the Seed Code dictionary and the retired-profile list name it');
  assert.ok(JS_NETWORK_CLIENTS.length >= 8 && DOTNET_NETWORK_CLIENTS.length >= 3 && FORBIDDEN_EVERYWHERE.length >= 6);
  assert.ok(LOOPBACK_URL.test('http://127.0.0.1:43177/api') && LOOPBACK_URL.test('http://localhost:5173') && !LOOPBACK_URL.test('https://example.com'));
});
