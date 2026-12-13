// The one entry point of the final release QA on one computer (docs/RELEASE_GATE.md, "Execution plan"). A thin driver over the scripts that already exist; it adds no checks of its own.
//
//   node tools/release/final-qa.mjs status                       the table of stages for the current commit
//   node tools/release/final-qa.mjs run [--from=N] [--only=N]    run the stages in order, from the first one that has not passed, and stop at the first one that is not PASS
//   node tools/release/final-qa.mjs mark <N> PASS|FAIL --note "what was observed"    record the verdict of a stage that a person judges (4, the manual part of 6, 7)
//   node tools/release/final-qa.mjs diagnostic-cycle          ONE start/close cycle of win-unpacked from the QA copy, recorded as a diagnostic: it does NOT count as stage 2 (stage 2 stays NOT RUN until its three cycles pass)
//   node tools/release/final-qa.mjs incidents                  the persistent STOP lock: every incident and whether it is open (an open one refuses `run` and `prepare-runtime`, and the drivers)
//   node tools/release/final-qa.mjs register-incident --kind=<kind> --summary="..." [--stage=N] [--run=<run id>] [--ref="..."] [--evidence=<path>]    open an incident by hand (the owner's decision)
//   node tools/release/final-qa.mjs resolve-incident <id> --decision="why QA may resume" --reference="..." --owner-confirmed    end a diagnostic session; ONLY on the owner's instruction
//   node tools/release/final-qa.mjs record-external --kind=<what was started> --ended=<ISO 8601 time> [--started=<ISO 8601 time>] [--detail="..."]    write down a start made OUTSIDE the tools (the Setup, an uninstaller, a start by hand) so that the launch gate counts its 90 seconds from that end
//   node tools/release/final-qa.mjs verify-nexus               stage 6: confirm the Nexus package in the release folder was built from this commit (manifest commit, clean tree, file hashes)
//   node tools/release/final-qa.mjs prepare-runtime            copy the built artifacts of this commit to the isolated QA root and verify every file (needs stage 1 PASS)
//   Options: --variant=default (runtime stages without redirecting TEMP, user data and workspace), --allow-repo-runtime (run from the repository build folder; recorded as such), --game=<clean game copy> (or DS1TR_GOLDEN_GAME_SOURCE, or "gameSource" in .workspace/final-qa/config.json), --allow-dirty (the run is then marked dirty and never counts as release evidence)
//
// Statuses are exact: PASS (every step ended with exit code 0), FAIL (a step failed or timed out: the run stops, nothing is retried), SKIP (the stage cannot run here: no game copy configured, or it
// needs a person; the reason is printed and the run stops, because a stage that did not pass is never skipped over), NOT RUN. Stages run strictly one after the other, and so do the steps inside them.
//
// Everything is kept per commit under .workspace/final-qa/<commit>/ (git-ignored): state.json (rewritten after every step), one log file per step attempt (written as the output arrives, so a crash keeps
// it), and summary.md (statuses and durations only, no paths: the only file meant to be shared). A new commit starts a new record: a fix after a PASS is re-validated by running again, and the
// release record names the commit that really passed. Nothing is published, uploaded, pushed or tagged. The time limit of an ordinary step (build, tests) ends the step's process tree; the time limit of a driver
// that starts the APPLICATION ends only the driver (never a tree, never the application it left running for inspection) and opens an incident.
// STOP RULE: if the computer shows freeze symptoms, stop here by hand: do not run this script again until the system is healthy and the dump and logs have been secured. The persistent STOP lock
// (apps/desktop/scripts/qaIncidents.mjs) keeps it: an unresolved incident refuses every run, whatever the commit.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INCIDENT_KINDS, listIncidents, openIncident, openIncidents, refusalText, resolveIncident } from '../../apps/desktop/scripts/qaIncidents.mjs';
import { productionLaunchGate } from '../../apps/desktop/scripts/qaLaunchGate.mjs';
import { runnerMinutes } from '../../apps/desktop/scripts/qaStartup.mjs';
import { describeRuntimeContext, runtimeLayout, withSdkFirst } from './qa-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const command = argv[0] ?? 'status';
const option = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const flag = (name) => argv.includes(`--${name}`);
const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout.trim();
const commit = git('rev-parse', 'HEAD');
const dirty = git('status', '--porcelain').length > 0;
const base = path.join(root, '.workspace', 'final-qa');
/** The persistent STOP lock: outside the per-commit folder, so a new commit cannot clear it. */
const incidentsFolder = path.join(base, 'incidents');
const folder = path.join(base, commit.slice(0, 12));
const statePath = path.join(folder, 'state.json');
mkdirSync(folder, { recursive: true });

let config = {};
try { config = JSON.parse(readFileSync(path.join(base, 'config.json'), 'utf8')); } catch { /* optional */ }
const gameSource = option('game') ?? process.env.DS1TR_GOLDEN_GAME_SOURCE ?? config.gameSource;
const variant = option('variant') ?? 'isolated';
const layout = config.runtimeRoot ? runtimeLayout(config.runtimeRoot, commit.slice(0, 12)) : null;
const GAME_ENV = ['DS1TR_GOLDEN_GAME_SOURCE', 'DS1TR_FOG_HOST', 'DS1TR_DATA_TOOL_EXE', 'DS1TR_STATE_DIR', 'DS1TR_FOG_DATA_ROOT', 'DS1TR_PRISTINE_DSR_ROOT', 'DS1TR_TEST_GAME_ROOT', 'FOGHOST_EXE'];

const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : { commit, version: JSON.parse(readFileSync(path.join(root, 'apps/desktop/package.json'), 'utf8')).version, dirty: false, stages: {} };
const save = () => {
  writeFileSync(statePath, JSON.stringify(state, null, 2));
  const rows = STAGES.map((s) => { const r = state.stages[s.id]; return `| ${s.id} | ${s.title} | ${r?.status ?? 'NOT RUN'} | ${r?.seconds ?? ''} |`; });
  const runtimeRows = STAGES.filter((s) => state.stages[s.id]?.runtime).map((s) => { const r = state.stages[s.id].runtime; return `| ${s.id} | ${r.variant} | ${r.components.map((c) => `${c.component}: ${c.underKnownExclusion ? 'under a known exclusion' : 'not under a known exclusion'}`).join('; ')} | ${r.verdict} |`; });
  const note = 'Coverage means only that a pattern the owner listed matches the folder; it does not show what the security product scanned or skipped, and not being excluded does not show that it scanned.';
  writeFileSync(path.join(folder, 'summary.md'), `Final QA of commit ${commit.slice(0, 12)}, version ${state.version}${state.dirty ? ' (DIRTY TREE: not release evidence)' : ''}\n\n| Stage | What | Status | Seconds |\n|---|---|---|---|\n${rows.join('\n')}\n${runtimeRows.length ? `\nRuntime context (where the processes ran from)\n\n| Stage | Variant | Components | Verdict |\n|---|---|---|---|\n${runtimeRows.join('\n')}\n\n${note}\n` : ''}`);
};

const npm = 'npm';
const node = `"${process.execPath}"`;
const step = (name, cmd, opts = {}) => ({ name, cmd, ...opts });
/** The paths the packaged helpers have after packaging; found by name, so the layout may change. */
const find = (dir, file) => { try { for (const e of readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) { const r = find(f, file); if (r) return r; } else if (e.name.toLowerCase() === file.toLowerCase()) return f; } } catch { /* absent */ } return null; };
const repoRelease = path.join(root, 'apps', 'desktop', 'release');
/** Runtime stages run the copy under the QA root (outside every known exclusion); only --allow-repo-runtime falls back to the build folder, and the context then says so. */
const artifactRoot = () => (layout && !flag('allow-repo-runtime') ? layout.artifacts : repoRelease);
const unpacked = path.join(artifactRoot(), 'win-unpacked');
const portable = () => readdirSync(artifactRoot()).filter((n) => n.includes(`-${state.version}-Portable-x64.exe`)).map((n) => path.join(artifactRoot(), n))[0];
const helperEnv = () => ({ DS1TR_GOLDEN_GAME_SOURCE: gameSource, DS1TR_FOG_HOST: find(unpacked, 'FogHost.exe') ?? undefined, DS1TR_DATA_TOOL_EXE: find(unpacked, 'DsrDataTool.exe') ?? undefined, DS1TR_DOTNET_PATH: find(unpacked, 'DsrDataTool.exe') ?? undefined, FOGHOST_EXE: find(unpacked, 'FogHost.exe') ?? undefined, DS1TR_TEST_GAME_ROOT: gameSource, DS1TR_STATE_DIR: path.join(folder, 'golden-state'), ...config.env });
/** The processes of a runtime stage get their temp, user-data and workspace folders under the QA root (the supported --user-data-dir / TEMP routes; no production code is involved). variant=default leaves them as the system has them. */
const runtimeEnv = () => (layout && variant === 'isolated' ? { TEMP: layout.temp, TMP: layout.temp, DS1TR_QA_USERDATA_ROOT: layout.userdata, DS1TR_QA_WORKSPACE_ROOT: layout.workspace, DS1TR_STATE_DIR: path.join(layout.workspace, 'golden-state') } : {});
const cleanEnv = () => { const e = { ...process.env }; for (const k of GAME_ENV) delete e[k]; return e; };
const purge = `${node} -e "for (const d of ['packages/contracts/dist','apps/backend/dist','apps/desktop/dist','apps/desktop/dist-electron','apps/desktop/release/nexus']) require('fs').rmSync(d,{recursive:true,force:true})"`;
const desktopTests = `${node} -e "const s=require('./package.json').scripts.test.replace(/^node --test /,'').split(' ').filter(f=>!f.includes('spoilerKeyDpapi'));process.exit(require('child_process').spawnSync(process.execPath,['--test',...s],{stdio:'inherit'}).status??1)"`;

const tempFolder = () => runtimeEnv().TEMP ?? os.tmpdir();
const userDataFolder = () => runtimeEnv().DS1TR_QA_USERDATA_ROOT ?? os.tmpdir();
const workspaceFolder = () => runtimeEnv().DS1TR_QA_WORKSPACE_ROOT ?? os.tmpdir();
/** A new, empty state folder for one step, under the QA workspace (unique name; an earlier one is never reused or deleted). */
const freshStateFolder = (name) => { const dir = path.join(workspaceFolder(), `state-${name}-${new Date().toISOString().replace(/[:.]/gu, '-')}`); mkdirSync(dir, { recursive: true }); return dir; };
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
  { id: 2, title: 'win-unpacked, overlay OFF: sequential start/close cycles', needsGame: false, runtime: () => ({ 'application, backend, helpers and native library (win-unpacked)': unpacked, 'temp': tempFolder(), 'user data': userDataFolder() }), steps: [
    step('3 start/close cycles of win-unpacked', null, { argv: () => ['apps/desktop/scripts/startCloseCycles.mjs', unpacked, '--cycles=3'], inspectable: true, minutes: runnerMinutes(3) }),
  ] },
  { id: 3, title: 'Spoiler Storage Protection (real DPAPI, win-unpacked)', needsGame: true, runtime: () => ({ 'application, backend, helpers and native library (win-unpacked)': unpacked, 'temp': tempFolder(), 'user data': userDataFolder(), 'game copy and generated worlds': workspaceFolder(), 'headless Electron of the DPAPI test and test drivers (repository)': root }), steps: [
    // Through the launch gate (the headless Electron takes its turn like every start), and a run in which the test was skipped is a FAILURE (apps/desktop/scripts/dpapiGated.mjs).
    step('real-DPAPI test (headless Electron, through the launch gate; a skipped test fails)', null, { argv: () => ['apps/desktop/scripts/dpapiGated.mjs'], minutes: 10 }),
    step('packaged storage QA on win-unpacked', () => `${node} apps/desktop/scripts/packagedStorageQa.mjs "${unpacked}"`, { env: () => ({ DS1TR_GOLDEN_GAME_SOURCE: gameSource }), minutes: 25 }),
    step('storage leak test on real worlds', `${node} --test src/server.storageLeak.realworld.test.mjs`, { cwd: 'apps/backend', env: () => ({ DS1TR_GOLDEN_GAME_SOURCE: gameSource, ...helperEnv() }), minutes: 30 }),
  ] },
  { id: 4, title: 'Challenge Overlay (a person, with the real game)', manual: 'Run the A5 checks of docs/RELEASE_GATE.md with the packaged win-unpacked build (the Koffi load below passes first), then: final-qa.mjs mark 4 PASS|FAIL --note "..."', steps: [
    step('real Koffi load and the Win32 prototypes (Node, no game)', `${npm} run koffi:smoke -w @ds1tr/desktop`),
  ] },
  { id: 5, title: 'Engines: full backend tests, .NET tests, real Golden regeneration', needsGame: true, runtime: () => ({ 'FogHost and DsrDataTool (packaged copy)': unpacked, 'temp and game copies': tempFolder(), 'golden workspaces': workspaceFolder(), 'backend code and test drivers (repository)': root }), steps: [
    // Backend tests: the files run one after the other against an EMPTY state folder (a real cold start of the fog world data, nothing warmed beforehand; qa-backend-tests.mjs says why).
    step('full backend tests with the game environment (sequential files, empty state folder)', `${npm} run pretest -w @ds1tr/backend && ${node} tools/release/qa-backend-tests.mjs`, { env: helperEnv, freshState: 'backend-tests', minutes: 180 }),
    // The .NET test programs are executables: they are RUN and their own counts are checked (a build alone, or `dotnet test`, executes nothing; qa-dotnet-tests.mjs).
    step('DsrDataTool tests (executed, counted)', `${node} tools/release/qa-dotnet-tests.mjs dsrdatatool`, { env: helperEnv, minutes: 30 }),
    step('FogHost tests (executed, counted)', `${node} tools/release/qa-dotnet-tests.mjs foghost`, { env: helperEnv, minutes: 60 }),
    step('QA telemetry self-test (executed, counted)', `${node} tools/release/qa-dotnet-tests.mjs qa-telemetry`, { minutes: 15 }),
    // Golden also starts from an EMPTY state folder: the world data is prepared by this one process.
    step('Golden: regenerate every fixture world and compare (empty state folder)', `${node} apps/backend/scripts/goldenCompatibility.mjs verify`, { env: helperEnv, freshState: 'golden', minutes: 180 }),
    step('no fixture differs from the commit', 'git diff --exit-code --stat -- apps/backend/fixtures'),
  ] },
  { id: 6, title: 'Packages one at a time: Portable here; Setup and Nexus by a person', needsGame: true, runtime: () => ({ 'Portable executable': artifactRoot(), 'Portable extraction and temp': tempFolder(), 'user data': userDataFolder(), 'game copy and generated worlds': workspaceFolder() }), manual: 'Install and run the Setup build, and build and run the Nexus package (docs/RELEASING.md); before running it confirm it is this candidate\'s own build: final-qa.mjs verify-nexus; then: final-qa.mjs mark 6 PASS|FAIL --note "..."', steps: [
    step('Portable: 2 start/close cycles', null, { argv: () => ['apps/desktop/scripts/startCloseCycles.mjs', portable(), '--cycles=2'], inspectable: true, minutes: runnerMinutes(2) }),
    step('Portable: packaged storage QA', () => `${node} apps/desktop/scripts/packagedStorageQa.mjs "${portable()}"`, { env: () => ({ DS1TR_GOLDEN_GAME_SOURCE: gameSource }), minutes: 25 }),
  ] },
  { id: 7, title: 'A normal usage session (a person)', manual: 'Generate, Apply, launch the game, overlay, Restore, regenerate, restart; note the start times and the resource use; then: final-qa.mjs mark 7 PASS|FAIL --note "..."', steps: [] },
];

const runStep = (s, stage) => new Promise((resolve) => {
  const attempt = `${stage.id}-${String(stage.steps.indexOf(s) + 1).padStart(2, '0')}-${new Date().toISOString().replace(/[:.]/gu, '-')}.log`;
  const log = path.join(folder, attempt);
  // A driver step names its program and arguments (`argv`) and runs WITHOUT a shell: the process this script starts is the driver itself, never a shell around it.
  const direct = typeof s.argv === 'function' ? s.argv() : s.argv;
  const cmd = direct ? `"${process.execPath}" ${direct.map((a) => (/\s/u.test(a) ? `"${a}"` : a)).join(' ')}` : (typeof s.cmd === 'function' ? s.cmd() : s.cmd);
  const extra = { ...(typeof s.env === 'function' ? s.env() : s.env ?? {}), ...(stage.runtime ? runtimeEnv() : {}) };
  const sdk = path.join(root, '.workspace', 'sdk');
  // A step that names `freshState` gets a NEW EMPTY state folder of its own (never a reused one): nothing is warmed, and no other step shares it.
  const stateOverride = s.freshState ? { DS1TR_STATE_DIR: freshStateFolder(s.freshState) } : {};
  const merged = { DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', ...(s.env === cleanEnv ? cleanEnv() : process.env), ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined)), ...stateOverride };
  // The project's own SDK goes first on the search path AFTER everything else is merged, so the caller's variable (whatever its spelling) can never replace it.
  const env = existsSync(path.join(sdk, 'dotnet.exe')) ? withSdkFirst(merged, sdk) : merged;
  appendFileSync(log, `# ${s.name}\n# ${new Date().toISOString()}  commit ${commit}  cwd ${s.cwd ?? '.'}\n# ${cmd}\n${stateOverride.DS1TR_STATE_DIR ? `# state folder (new, empty): ${stateOverride.DS1TR_STATE_DIR}\n` : ''}\n`);
  console.log(`  ... ${s.name}`);
  const started = Date.now();
  const child = direct
    ? spawn(process.execPath, direct, { cwd: path.join(root, s.cwd ?? '.'), env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    : spawn(cmd, { cwd: path.join(root, s.cwd ?? '.'), env, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const write = (chunk) => appendFileSync(log, chunk);
  child.stdout.on('data', write); child.stderr.on('data', write);
  let driverTimedOut = false;
  const limit = setTimeout(() => {
    if (s.inspectable) {
      // The driver starts the APPLICATION and may leave it running for inspection: stop ONLY the driver, by its own id and without its process tree, and leave everything else alone.
      driverTimedOut = true;
      appendFileSync(log, `\n# TIME LIMIT REACHED (${s.minutes} min, longer than the driver's own worst case): the runner stops ONLY the QA driver it started (process ${child.pid}; no process tree) and leaves every other process alone\n`);
      try { process.kill(child.pid); } catch { /* already gone */ }
    } else {
      appendFileSync(log, '\n# TIME LIMIT REACHED: stopping this step (the process this script started)\n'); spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']);
    }
  }, (s.minutes ?? 10) * 60_000);
  child.on('exit', async (code) => {
    clearTimeout(limit);
    const seconds = Math.round((Date.now() - started) / 1000);
    appendFileSync(log, `\n# exit ${code} after ${seconds} s\n`);
    if (driverTimedOut) {
      const incident = await openIncident(incidentsFolder, { kind: 'driver-timeout', summary: `the driver of "${s.name}" did not end by itself within ${s.minutes} min (its own worst case is shorter); the runner stopped only the driver`, commit, stage: String(stage.id), processes: [{ role: 'qa-driver', pid: child.pid }], evidence: { stepLog: log }, observations: ['processes the driver started were NOT stopped by the runner'] }).catch(() => null);
      appendFileSync(log, `# incident ${incident ? incident.id : 'COULD NOT BE WRITTEN'}\n`);
      resolve({ name: s.name, code: code ?? 1, seconds, log: path.relative(folder, log) });
      return;
    }
    resolve({ name: s.name, code, seconds, log: path.relative(folder, log) });
  });
  child.on('error', (error) => { clearTimeout(limit); appendFileSync(log, `\n# spawn error: ${error}\n`); resolve({ name: s.name, code: 1, seconds: 0, log: path.relative(folder, log) }); });
});

function printStatus() {
  console.log(`Final QA, commit ${commit.slice(0, 12)}, version ${state.version}${state.dirty ? '  DIRTY TREE (not release evidence)' : ''}`);
  for (const s of STAGES) { const r = state.stages[s.id]; console.log(`  ${s.id}  ${(r?.status ?? 'NOT RUN').padEnd(8)} ${s.title}${r?.reason ? `  [${r.reason}]` : ''}${r?.note ? `  note: ${r.note}` : ''}`); }
  console.log(`Logs: ${folder}`);
}

/** What the launch gate would decide now (read only: nothing is started, waited for or written). */
const printGate = async () => {
  const now = await productionLaunchGate().status();
  if (now.refusals.length > 0) console.log(`Launch gate: REFUSES a start now:\n${now.refusals.map((entry) => `  [${entry.code}] ${entry.text}`).join('\n')}`);
  else console.log(`Launch gate: a start is allowed ${now.waitMs > 0 ? `in ${Math.ceil(now.waitMs / 1000)} s (at least ${now.minGapMs / 1000} s after the end of the previous start)` : 'now'}`);
  if (now.outsideStart && !now.outsideStart.known) console.log(`  a start of the application that no tool made is in its own log (started ${now.outsideStart.startedAt}${now.outsideStart.running ? ', still running' : `, last line ${now.outsideStart.endedAt}`}); the gate counts it`);
};

const printIncidents = async () => {
  const all = await listIncidents(incidentsFolder);
  if (all.length === 0) { console.log('Incidents: none'); return; }
  console.log(`Incidents (the persistent STOP lock; ${all.filter((i) => i.status === 'open').length} open):`);
  for (const i of all) console.log(`  ${i.status.toUpperCase().padEnd(8)} ${i.id}  ${i.classification ?? i.kind}: ${i.summary}${i.resolution ? `\n           resolved ${i.resolution.resolvedAt}: ${i.resolution.decision} [${i.resolution.reference}]` : ''}`);
};
if (command === 'status') { printStatus(); await printIncidents(); await printGate(); process.exit(0); }
if (command === 'record-external') {
  // A start that no tool made and that the gate cannot see by itself (the Setup, an uninstaller, a start of a build with another user data folder). Declared by the person who made it.
  try {
    const id = productionLaunchGate().recordExternal({ kind: option('kind'), startedAt: option('started') ?? null, endedAt: option('ended'), detail: option('detail') ?? null, tool: 'final-qa record-external' });
    console.log(`Recorded ${id}: the launch gate counts its 90 seconds from ${new Date(Date.parse(option('ended'))).toISOString()}.`); process.exit(0);
  } catch (error) { console.error(`${String(error.message ?? error)}\nusage: record-external --kind=<what was started> --ended=<ISO 8601 time> [--started=<ISO 8601 time>] [--detail="..."]`); process.exit(2); }
}
if (command === 'incidents') { await printIncidents(); process.exit(0); }
if (command === 'register-incident') {
  const kind = option('kind'); const summary = option('summary');
  if (!INCIDENT_KINDS.includes(kind) || !summary) { console.error(`usage: register-incident --kind=<${INCIDENT_KINDS.join('|')}> --summary="..." [--stage=N] [--run=<run id>] [--ref="..."] [--evidence=<path>]`); process.exit(2); }
  const incident = await openIncident(incidentsFolder, { kind, summary, commit, stage: option('stage') ?? null, runId: option('run') ?? null, references: option('ref') ? [option('ref')] : [], evidence: option('evidence') ? { note: option('evidence') } : {}, observations: ['registered by hand on the owner\'s decision'] });
  console.log(`Opened ${incident.id} (${incident.kind}). QA is locked until it is resolved on the owner's instruction.`); process.exit(0);
}
if (command === 'resolve-incident') {
  try {
    const record = await resolveIncident(incidentsFolder, argv[1], { decision: option('decision'), reference: option('reference'), ownerConfirmed: flag('owner-confirmed') });
    console.log(`Resolved ${record.id} at ${record.resolvedAt}: ${record.decision} [${record.reference}]`); process.exit(0);
  } catch (error) { console.error(String(error.message ?? error)); process.exit(2); }
}
if (command === 'mark') {
  const id = Number(argv[1]); const verdict = String(argv[2]).toUpperCase(); const note = option('note');
  const stage = STAGES.find((s) => s.id === id);
  if (!stage?.manual || !['PASS', 'FAIL'].includes(verdict) || !note) { console.error('usage: mark <4|6|7> PASS|FAIL --note "what was observed"  (only stages with a manual part; a note is required)'); process.exit(2); }
  const automatic = state.stages[id]?.automatic;
  if (verdict === 'PASS' && stage.steps.length > 0 && automatic !== 'PASS') { console.error(`Stage ${id}: its automatic part has not passed on this commit; run it first.`); process.exit(2); }
  state.stages[id] = { ...state.stages[id], status: verdict, note, markedAt: new Date().toISOString() };
  save(); printStatus(); process.exit(verdict === 'PASS' ? 0 : 1);
}
// The persistent STOP lock: nothing below this line runs while an incident is open, whatever the commit.
if (command === 'run' || command === 'prepare-runtime' || command === 'diagnostic-cycle') {
  const open = await openIncidents(incidentsFolder);
  if (open.length > 0) { console.error(refusalText(open)); process.exit(4); }
}
if (command === 'diagnostic-cycle') {
  // One cycle with the same driver, the same limits and the same lock as stage 2, recorded under `diagnostics` and NEVER as stage 2.
  if (state.stages[1]?.status !== 'PASS') { console.error('Stage 1 has not passed on this commit.'); process.exit(2); }
  if (!(layout && existsSync(path.join(layout.artifacts, 'ARTIFACTS.json')))) { console.error('The artifacts are not copied to the QA root yet: run "final-qa.mjs prepare-runtime".'); process.exit(2); }
  const pseudo = { id: 'diag', runtime: true, steps: [] };
  const diagnostic = { startedAt: new Date().toISOString(), kind: 'single start/close cycle of win-unpacked (not stage 2)', runtime: describeRuntimeContext({ components: { 'application, backend, helpers and native library (win-unpacked)': unpacked, temp: tempFolder(), 'user data': userDataFolder() }, antivirus: config.antivirus, variant }) };
  writeFileSync(path.join(folder, 'runtime-context-diagnostic.json'), `${JSON.stringify(diagnostic.runtime, null, 2)}\n`);
  console.log(`  runtime context: ${diagnostic.runtime.verdict}`);
  const result = await runStep(step('1 start/close cycle of win-unpacked (diagnostic)', null, { argv: () => ['apps/desktop/scripts/startCloseCycles.mjs', unpacked, '--cycles=1'], inspectable: true, minutes: runnerMinutes(1) }), pseudo);
  state.diagnostics = [...(state.diagnostics ?? []), { ...diagnostic, ...result, endedAt: new Date().toISOString(), runtime: undefined, countsAsStage2: false }];
  save();
  console.log(`  ${result.code === 0 ? 'PASS' : 'FAIL'}  ${result.name}  (${result.seconds} s, ${result.log})  [diagnostic: stage 2 is unchanged]`);
  printStatus(); await printIncidents();
  process.exit(result.code === 0 ? 0 : 1);
}
if (command === 'prepare-runtime') {
  if (state.stages[1]?.status !== 'PASS') { console.error('Stage 1 has not passed on this commit; the artifacts to copy do not exist yet.'); process.exit(2); }
  const child = spawnSync(process.execPath, [path.join(root, 'tools', 'release', 'qa-runtime.mjs'), 'prepare'], { cwd: root, encoding: 'utf8' });
  appendFileSync(path.join(folder, `prepare-runtime-${new Date().toISOString().replace(/[:.]/gu, '-')}.log`), `${child.stdout}\n${child.stderr}\nexit ${child.status}\n`);
  console.log(child.stdout.trim()); if (child.status !== 0) console.error(child.stderr.trim());
  process.exit(child.status ?? 1);
}
if (command === 'verify-nexus') {
  const child = spawnSync(process.execPath, [path.join(root, 'tools', 'release', 'qa-runtime.mjs'), 'verify-nexus'], { cwd: root, encoding: 'utf8' });
  console.log(`${child.stdout}${child.stderr}`.trim());
  process.exit(child.status ?? 1);
}
if (command !== 'run') { console.error('commands: status | run | mark | prepare-runtime | diagnostic-cycle | verify-nexus | record-external | incidents | register-incident | resolve-incident'); process.exit(2); }

if (dirty && !flag('allow-dirty')) { console.error('The working tree is not clean. Commit first so that the evidence names a commit, or pass --allow-dirty (the record is then marked as no release evidence).'); process.exit(2); }
if (dirty) state.dirty = true;
const from = Number(option('from') ?? 1); const only = option('only') ? Number(option('only')) : null;
for (const stage of STAGES) {
  if (stage.id < from || (only !== null && stage.id !== only)) continue;
  const have = state.stages[stage.id];
  if (have?.status === 'PASS') { console.log(`Stage ${stage.id}: already PASS on this commit.`); continue; }
  if (have?.status === 'FAIL' && have.note) { console.log(`Stage ${stage.id}: marked FAIL (${have.note}). Fix it, commit, and run again on the new commit.`); process.exit(1); }
  if (stage.runtime && !flag('allow-repo-runtime') && !(layout && existsSync(path.join(layout.artifacts, 'ARTIFACTS.json')))) {
    state.stages[stage.id] = { status: 'SKIP', reason: layout ? 'the artifacts are not copied to the QA root yet: run "final-qa.mjs prepare-runtime" (after stage 1)' : 'no runtimeRoot configured (.workspace/final-qa/config.json): runtime stages run outside the repository and its exclusions' };
    save(); printStatus(); process.exit(3);
  }
  if (stage.needsGame && !gameSource) { state.stages[stage.id] = { status: 'SKIP', reason: 'no game copy configured (--game, DS1TR_GOLDEN_GAME_SOURCE or gameSource in .workspace/final-qa/config.json)' }; save(); printStatus(); process.exit(3); }
  if (stage.manual && have?.automatic === 'PASS') { console.log(`Stage ${stage.id}: the automatic part already passed on this commit.\nSTAGE ${stage.id} NEEDS A PERSON: ${stage.manual}`); printStatus(); process.exit(3); }
  // THE GLOBAL GATE FIRST. A stage is not begun while the launch gate refuses a start (a STOP file, an open incident, an attempt whose end is not confirmed, a damaged ledger, the application
  // running outside the tools): whatever the stage does, the computer is then in a state in which QA does not continue. The 90 seconds themselves are waited inside the gate by each start.
  const gateNow = await productionLaunchGate().status();
  if (gateNow.refusals.length > 0) {
    console.error(`Stage ${stage.id} is NOT begun: the launch gate refuses a start now.\n${gateNow.refusals.map((entry) => `  [${entry.code}] ${entry.text}`).join('\n')}\nNothing was run. The stage keeps its earlier status.`);
    process.exit(4);
  }
  console.log(`Stage ${stage.id}: ${stage.title}`);
  const record = { status: 'FAIL', startedAt: new Date().toISOString(), steps: [] }; state.stages[stage.id] = record;
  if (stage.runtime) {
    record.runtime = describeRuntimeContext({ components: stage.runtime(), antivirus: config.antivirus, variant: flag('allow-repo-runtime') ? `${variant} (repository build folder)` : variant });
    writeFileSync(path.join(folder, `runtime-context-stage${stage.id}.json`), `${JSON.stringify(record.runtime, null, 2)}\n`);
    console.log(`  runtime context: ${record.runtime.verdict}`);
  }
  let failed = false; const began = Date.now();
  for (const s of stage.steps) {
    const result = await runStep(s, stage); record.steps.push(result); save();
    console.log(`  ${result.code === 0 ? 'PASS' : 'FAIL'}  ${s.name}  (${result.seconds} s, ${result.log})`);
    if (result.code !== 0) { failed = true; break; }
  }
  record.seconds = Math.round((Date.now() - began) / 1000);
  if (failed) { record.status = 'FAIL'; save(); printStatus(); console.error(`Stage ${stage.id} FAILED. Nothing is retried. ${(await openIncidents(incidentsFolder)).length > 0 ? 'An incident is OPEN (see above): the STOP lock refuses every run until the owner resolves it; do not run again before that.' : 'Read the log, fix, commit, run again.'}`); process.exit(1); }
  record.automatic = 'PASS';
  if (stage.manual) { record.status = 'SKIP'; record.reason = 'automatic part passed; needs a person'; save(); printStatus(); console.log(`\nSTAGE ${stage.id} NEEDS A PERSON: ${stage.manual}`); process.exit(3); }
  record.status = 'PASS'; save();
}
printStatus();
