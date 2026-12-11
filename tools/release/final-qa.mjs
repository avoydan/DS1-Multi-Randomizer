// The one entry point of the final release QA on one computer (docs/RELEASE_GATE.md, "Execution plan"). A thin driver over the scripts that already exist; it adds no checks of its own.
//
//   node tools/release/final-qa.mjs status                       the table of stages for the current commit
//   node tools/release/final-qa.mjs run [--from=N] [--only=N]    run the stages in order, from the first one that has not passed, and stop at the first one that is not PASS
//   node tools/release/final-qa.mjs mark <N> PASS|FAIL --note "what was observed"    record the verdict of a stage that a person judges (4, the manual part of 6, 7)
//   Options: --game=<clean game copy> (or DS1TR_GOLDEN_GAME_SOURCE, or "gameSource" in .workspace/final-qa/config.json), --allow-dirty (the run is then marked dirty and never counts as release evidence)
//
// Statuses are exact: PASS (every step ended with exit code 0), FAIL (a step failed or timed out: the run stops, nothing is retried), SKIP (the stage cannot run here: no game copy configured, or it
// needs a person; the reason is printed and the run stops, because a stage that did not pass is never skipped over), NOT RUN. Stages run strictly one after the other, and so do the steps inside them.
//
// Everything is kept per commit under .workspace/final-qa/<commit>/ (git-ignored): state.json (rewritten after every step), one log file per step attempt (written as the output arrives, so a crash keeps
// it), and summary.md (statuses and durations only, no paths: the only file meant to be shared). A new commit starts a new record: a fix after a PASS is re-validated by running again, and the
// release record names the commit that really passed. Nothing is published, uploaded, pushed or tagged, and no process is killed except the step this script itself started when its time limit ends.
// STOP RULE: if the computer shows freeze symptoms, stop here by hand: do not run this script again until the system is healthy and the dump and logs have been secured.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const command = argv[0] ?? 'status';
const option = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const flag = (name) => argv.includes(`--${name}`);
const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout.trim();
const commit = git('rev-parse', 'HEAD');
const dirty = git('status', '--porcelain').length > 0;
const base = path.join(root, '.workspace', 'final-qa');
const folder = path.join(base, commit.slice(0, 12));
const statePath = path.join(folder, 'state.json');
mkdirSync(folder, { recursive: true });

let config = {};
try { config = JSON.parse(readFileSync(path.join(base, 'config.json'), 'utf8')); } catch { /* optional */ }
const gameSource = option('game') ?? process.env.DS1TR_GOLDEN_GAME_SOURCE ?? config.gameSource;
const GAME_ENV = ['DS1TR_GOLDEN_GAME_SOURCE', 'DS1TR_FOG_HOST', 'DS1TR_DATA_TOOL_EXE', 'DS1TR_STATE_DIR', 'DS1TR_FOG_DATA_ROOT', 'DS1TR_PRISTINE_DSR_ROOT', 'DS1TR_TEST_GAME_ROOT', 'FOGHOST_EXE'];

const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : { commit, version: JSON.parse(readFileSync(path.join(root, 'apps/desktop/package.json'), 'utf8')).version, dirty: false, stages: {} };
const save = () => {
  writeFileSync(statePath, JSON.stringify(state, null, 2));
  const rows = STAGES.map((s) => { const r = state.stages[s.id]; return `| ${s.id} | ${s.title} | ${r?.status ?? 'NOT RUN'} | ${r?.seconds ?? ''} |`; });
  writeFileSync(path.join(folder, 'summary.md'), `Final QA of commit ${commit.slice(0, 12)}, version ${state.version}${state.dirty ? ' (DIRTY TREE: not release evidence)' : ''}\n\n| Stage | What | Status | Seconds |\n|---|---|---|---|\n${rows.join('\n')}\n`);
};

const npm = 'npm';
const node = `"${process.execPath}"`;
const step = (name, cmd, opts = {}) => ({ name, cmd, ...opts });
/** The paths the packaged helpers have after packaging; found by name, so the layout may change. */
const find = (dir, file) => { try { for (const e of readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) { const r = find(f, file); if (r) return r; } else if (e.name.toLowerCase() === file.toLowerCase()) return f; } } catch { /* absent */ } return null; };
const unpacked = path.join(root, 'apps', 'desktop', 'release', 'win-unpacked');
const portable = () => readdirSync(path.join(root, 'apps', 'desktop', 'release')).filter((n) => n.includes(`-${state.version}-Portable-x64.exe`)).map((n) => path.join(root, 'apps', 'desktop', 'release', n))[0];
const helperEnv = () => ({ DS1TR_GOLDEN_GAME_SOURCE: gameSource, DS1TR_FOG_HOST: find(unpacked, 'FogHost.exe') ?? undefined, DS1TR_DATA_TOOL_EXE: find(unpacked, 'DsrDataTool.exe') ?? undefined, FOGHOST_EXE: find(unpacked, 'FogHost.exe') ?? undefined, DS1TR_TEST_GAME_ROOT: gameSource, DS1TR_STATE_DIR: path.join(folder, 'golden-state'), ...config.env });
const cleanEnv = () => { const e = { ...process.env }; for (const k of GAME_ENV) delete e[k]; return e; };
const purge = `${node} -e "for (const d of ['packages/contracts/dist','apps/backend/dist','apps/desktop/dist','apps/desktop/dist-electron']) require('fs').rmSync(d,{recursive:true,force:true})"`;
const desktopTests = `${node} -e "const s=require('./package.json').scripts.test.replace(/^node --test /,'').split(' ').filter(f=>!f.includes('spoilerKeyDpapi'));process.exit(require('child_process').spawnSync(process.execPath,['--test',...s],{stdio:'inherit'}).status??1)"`;

const STAGES = [
  { id: 1, title: 'Fresh build, typecheck, unit tests (no engines), locales, packages', needsGame: false, steps: [
    step('purge build outputs (git-ignored)', purge),
    step('npm ci', `${npm} ci`, { minutes: 30 }),
    step('build contracts', `${npm} run build -w @ds1tr/contracts`),
    step('build backend', `${npm} run build -w @ds1tr/backend`),
    step('build desktop', `${npm} run build -w @ds1tr/desktop`),
    step('typecheck', `${npm} run typecheck`),
    step('locale validation', `${node} tools/i18n/validate.mjs all`),
    step('main-process messages in sync', `${node} tools/i18n/sync-main-messages.mjs --check`),
    step('backend tests (game environment removed: engine tests skip)', `${npm} test -w @ds1tr/backend`, { env: cleanEnv, minutes: 40 }),
    step('desktop tests (real-DPAPI test is stage 3)', desktopTests, { cwd: 'apps/desktop', env: cleanEnv }),
    step('package: public channel, unsigned (win-unpacked, Setup, Portable) and release verification', `${npm} run package:win:github -w @ds1tr/desktop -- --channel=public --unsigned-release`, { minutes: 60 }),
  ] },
  { id: 2, title: 'win-unpacked, overlay OFF: sequential start/close cycles', needsGame: false, steps: [
    step('3 start/close cycles of win-unpacked', `${node} apps/desktop/scripts/startCloseCycles.mjs --cycles=3`, { minutes: 20 }),
  ] },
  { id: 3, title: 'Spoiler Storage Protection (real DPAPI, win-unpacked)', needsGame: true, steps: [
    step('real-DPAPI test (headless Electron)', `${node} --test electron/spoilerKeyDpapi.test.mjs`, { cwd: 'apps/desktop' }),
    step('packaged storage QA on win-unpacked', () => `${node} apps/desktop/scripts/packagedStorageQa.mjs "${unpacked}"`, { env: () => ({ DS1TR_GOLDEN_GAME_SOURCE: gameSource }), minutes: 25 }),
    step('storage leak test on real worlds', `${node} --test src/server.storageLeak.realworld.test.mjs`, { cwd: 'apps/backend', env: () => ({ DS1TR_GOLDEN_GAME_SOURCE: gameSource, ...helperEnv() }), minutes: 30 }),
  ] },
  { id: 4, title: 'Challenge Overlay (a person, with the real game)', manual: 'Run the A5 checks of docs/RELEASE_GATE.md with the packaged win-unpacked build (the Koffi load below passes first), then: final-qa.mjs mark 4 PASS|FAIL --note "..."', steps: [
    step('real Koffi load and the Win32 prototypes (Node, no game)', `${npm} run koffi:smoke -w @ds1tr/desktop`),
  ] },
  { id: 5, title: 'Engines: full backend tests, .NET tests, real Golden regeneration', needsGame: true, steps: [
    step('full backend tests with the game environment', `${npm} test -w @ds1tr/backend`, { env: helperEnv, minutes: 120 }),
    step('DsrDataTool tests', 'dotnet test engines/combined/tests/DsrDataTool.Tests/DsrDataTool.Tests.csproj', { env: helperEnv, minutes: 30 }),
    step('FogHost tests', 'dotnet test tools/fog-host/tests/FogHost.Tests.csproj', { env: helperEnv, minutes: 60 }),
    step('QA telemetry self-test', 'dotnet test tools/qa-telemetry/tests/QaTelemetry.SelfTest.csproj', { minutes: 15 }),
    step('Golden: regenerate every fixture world and compare', `${node} apps/backend/scripts/goldenCompatibility.mjs verify`, { env: helperEnv, minutes: 180 }),
    step('no fixture differs from the commit', 'git diff --exit-code --stat -- apps/backend/fixtures'),
  ] },
  { id: 6, title: 'Packages one at a time: Portable here; Setup and Nexus by a person', needsGame: true, manual: 'Install and run the Setup build, and build and run the Nexus package (docs/RELEASING.md), then: final-qa.mjs mark 6 PASS|FAIL --note "..."', steps: [
    step('Portable: 2 start/close cycles', () => `${node} apps/desktop/scripts/startCloseCycles.mjs "${portable()}" --cycles=2`, { minutes: 15 }),
    step('Portable: packaged storage QA', () => `${node} apps/desktop/scripts/packagedStorageQa.mjs "${portable()}"`, { env: () => ({ DS1TR_GOLDEN_GAME_SOURCE: gameSource }), minutes: 25 }),
  ] },
  { id: 7, title: 'A normal usage session (a person)', manual: 'Generate, Apply, launch the game, overlay, Restore, regenerate, restart; note the start times and the resource use; then: final-qa.mjs mark 7 PASS|FAIL --note "..."', steps: [] },
];

const runStep = (s, stage) => new Promise((resolve) => {
  const attempt = `${stage.id}-${String(stage.steps.indexOf(s) + 1).padStart(2, '0')}-${new Date().toISOString().replace(/[:.]/gu, '-')}.log`;
  const log = path.join(folder, attempt);
  const cmd = typeof s.cmd === 'function' ? s.cmd() : s.cmd;
  const extra = typeof s.env === 'function' ? s.env() : s.env ?? {};
  const sdk = path.join(root, '.workspace', 'sdk');
  const sdkEnv = existsSync(path.join(sdk, 'dotnet.exe')) ? { PATH: `${sdk}${path.delimiter}${process.env.PATH}`, DOTNET_ROOT: sdk } : {};
  const env = { ...sdkEnv, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', ...(s.env === cleanEnv ? cleanEnv() : process.env), ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined)) };
  appendFileSync(log, `# ${s.name}\n# ${new Date().toISOString()}  commit ${commit}  cwd ${s.cwd ?? '.'}\n# ${cmd}\n\n`);
  console.log(`  ... ${s.name}`);
  const started = Date.now();
  const child = spawn(cmd, { cwd: path.join(root, s.cwd ?? '.'), env, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const write = (chunk) => appendFileSync(log, chunk);
  child.stdout.on('data', write); child.stderr.on('data', write);
  const limit = setTimeout(() => { appendFileSync(log, '\n# TIME LIMIT REACHED: stopping this step (the process this script started)\n'); spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']); }, (s.minutes ?? 10) * 60_000);
  child.on('exit', (code) => { clearTimeout(limit); const seconds = Math.round((Date.now() - started) / 1000); appendFileSync(log, `\n# exit ${code} after ${seconds} s\n`); resolve({ name: s.name, code, seconds, log: path.relative(folder, log) }); });
  child.on('error', (error) => { clearTimeout(limit); appendFileSync(log, `\n# spawn error: ${error}\n`); resolve({ name: s.name, code: 1, seconds: 0, log: path.relative(folder, log) }); });
});

function printStatus() {
  console.log(`Final QA, commit ${commit.slice(0, 12)}, version ${state.version}${state.dirty ? '  DIRTY TREE (not release evidence)' : ''}`);
  for (const s of STAGES) { const r = state.stages[s.id]; console.log(`  ${s.id}  ${(r?.status ?? 'NOT RUN').padEnd(8)} ${s.title}${r?.reason ? `  [${r.reason}]` : ''}${r?.note ? `  note: ${r.note}` : ''}`); }
  console.log(`Logs: ${folder}`);
}

if (command === 'status') { printStatus(); process.exit(0); }
if (command === 'mark') {
  const id = Number(argv[1]); const verdict = String(argv[2]).toUpperCase(); const note = option('note');
  const stage = STAGES.find((s) => s.id === id);
  if (!stage?.manual || !['PASS', 'FAIL'].includes(verdict) || !note) { console.error('usage: mark <4|6|7> PASS|FAIL --note "what was observed"  (only stages with a manual part; a note is required)'); process.exit(2); }
  const automatic = state.stages[id]?.automatic;
  if (verdict === 'PASS' && stage.steps.length > 0 && automatic !== 'PASS') { console.error(`Stage ${id}: its automatic part has not passed on this commit; run it first.`); process.exit(2); }
  state.stages[id] = { ...state.stages[id], status: verdict, note, markedAt: new Date().toISOString() };
  save(); printStatus(); process.exit(verdict === 'PASS' ? 0 : 1);
}
if (command !== 'run') { console.error('commands: status | run | mark'); process.exit(2); }

if (dirty && !flag('allow-dirty')) { console.error('The working tree is not clean. Commit first so that the evidence names a commit, or pass --allow-dirty (the record is then marked as no release evidence).'); process.exit(2); }
if (dirty) state.dirty = true;
const from = Number(option('from') ?? 1); const only = option('only') ? Number(option('only')) : null;
for (const stage of STAGES) {
  if (stage.id < from || (only !== null && stage.id !== only)) continue;
  const have = state.stages[stage.id];
  if (have?.status === 'PASS') { console.log(`Stage ${stage.id}: already PASS on this commit.`); continue; }
  if (have?.status === 'FAIL' && have.note) { console.log(`Stage ${stage.id}: marked FAIL (${have.note}). Fix it, commit, and run again on the new commit.`); process.exit(1); }
  if (stage.needsGame && !gameSource) { state.stages[stage.id] = { status: 'SKIP', reason: 'no game copy configured (--game, DS1TR_GOLDEN_GAME_SOURCE or gameSource in .workspace/final-qa/config.json)' }; save(); printStatus(); process.exit(3); }
  if (stage.manual && have?.automatic === 'PASS') { console.log(`Stage ${stage.id}: the automatic part already passed on this commit.\nSTAGE ${stage.id} NEEDS A PERSON: ${stage.manual}`); printStatus(); process.exit(3); }
  console.log(`Stage ${stage.id}: ${stage.title}`);
  const record = { status: 'FAIL', startedAt: new Date().toISOString(), steps: [] }; state.stages[stage.id] = record;
  let failed = false; const began = Date.now();
  for (const s of stage.steps) {
    const result = await runStep(s, stage); record.steps.push(result); save();
    console.log(`  ${result.code === 0 ? 'PASS' : 'FAIL'}  ${s.name}  (${result.seconds} s, ${result.log})`);
    if (result.code !== 0) { failed = true; break; }
  }
  record.seconds = Math.round((Date.now() - began) / 1000);
  if (failed) { record.status = 'FAIL'; save(); printStatus(); console.error(`Stage ${stage.id} FAILED. Nothing is retried. Read the log, fix, commit, run again.`); process.exit(1); }
  record.automatic = 'PASS';
  if (stage.manual) { record.status = 'SKIP'; record.reason = 'automatic part passed; needs a person'; save(); printStatus(); console.log(`\nSTAGE ${stage.id} NEEDS A PERSON: ${stage.manual}`); process.exit(3); }
  record.status = 'PASS'; save();
}
printStatus();
