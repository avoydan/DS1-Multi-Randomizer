// ONE PLAIN START of the application, the way a person starts it (docs/RELEASE_GATE.md, "The plain start"). Build-time QA tooling only: nothing here ships in the application.
//
// Usage: node apps/desktop/scripts/plainStart.mjs <the installed application's executable, or the Portable executable> --experiment=<id> [--real-profile-accepted] [--user-data=<absolute folder>]
//
// What it does: checks that the executable is a file of the build of the present commit (the release manifest of that build); starts it ONCE through the launch gate with NO argument at all (no user
// data folder, no debugging port, no Chromium log: `plain` in qaLaunchGate.mjs); reads the application's own start-up log as text; tells the person at the machine that the application is open; waits
// until the person has closed it; reads what the application logged about its own end and confirms by their own ids that its processes are gone (qaPlainStart.mjs).
//
// What it does NOT do: it does not install anything (the person runs the Setup, as a person does), it passes no switch, it changes no file of the application, it asks nothing of the application,
// it closes, ends or lists no process, and it starts nothing a second time.
//
// THE USER DATA FOLDER IS THE REAL ONE. Without an argument the application uses its default folder (%APPDATA%\ds1-triple-randomizer-desktop), which on the owner's machine is the owner's own profile:
// settings, history, the installation key. The first start of a new version migrates it (docs/release-notes). The driver therefore refuses an existing folder unless `--real-profile-accepted` is given:
// that is the owner's decision, made at the command line, after the owner has secured a copy. `--user-data` only tells the driver where the default folder is (for reading the log and for the
// gate's own checks) when it is not the usual place; it is NOT passed to the application and cannot redirect it.
//
// Exit codes: 0 pass, 1 test failed, 2 usage, 3 refused (not the candidate, the profile not accepted, a held lock, an unresolved incident, or the launch gate refused), 5 interrupted or crashed,
// 6 stopped (an incident is open and the application may have been left running).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openIncident } from './qaIncidents.mjs';
import { productionLaunchGate, sha256File } from './qaLaunchGate.mjs';
import { DEFAULT_USER_DATA_NAME, candidateProblems, runPlainStart } from './qaPlainStart.mjs';
import { acquireRunLock, appendResultLine, createRunRecord, finishRunRecord, newRunId, preserveLogs, refusalMessage } from './qaRun.mjs';
import { leaveRunning, processEnded } from './qaStartClose.mjs';
import { START_LIMITS } from './qaStartup.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..', '..');
const argv = process.argv.slice(2);
const positional = argv.filter((argument) => !argument.startsWith('--'));
const option = (name) => argv.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3).trim() || null;
/** Ends the process once the output is flushed, so that no handle (a timer, the left-running application) can keep it alive. */
const exitNow = (code) => new Promise(() => { process.stdout.write('', () => process.exit(code)); });
const usage = 'usage: plainStart.mjs <the installed application\'s executable, or the Portable executable> --experiment=<id> [--real-profile-accepted] [--user-data=<absolute folder>]';

const experiment = option('experiment');
if (positional.length !== 1 || !experiment) { console.error(usage); await exitNow(2); }
const executable = path.resolve(positional[0]);
if (!/\.exe$/iu.test(executable) || !existsSync(executable)) { console.error(`not an existing executable: ${executable}\n${usage}`); await exitNow(2); }
const within = (folder, file) => { const relative = path.relative(folder, file); return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative); };
if (within(repo, executable)) { console.error('REFUSED: a plain start is about an installed or downloaded application, not a file inside the repository (build output and QA copies there are usually excluded from scanning).'); await exitNow(3); }
const userData = path.resolve(option('user-data') ?? path.join(process.env.APPDATA ?? '', DEFAULT_USER_DATA_NAME));
if (!process.env.APPDATA && !option('user-data')) { console.error('the default user data folder is not known (no APPDATA); name it with --user-data'); await exitNow(2); }
if (existsSync(userData) && !argv.includes('--real-profile-accepted')) {
  console.error(`REFUSED: ${userData} exists. A plain start uses the application's real user data folder and the first start of a new version migrates it.\nSecure a copy first; then the owner repeats the command with --real-profile-accepted.`);
  await exitNow(3);
}

// The executable must be a file of the build of the present commit: the release manifest that the packaging of this commit wrote names the commit and the hashes.
let manifest = null;
try { manifest = JSON.parse(await readFile(path.join(repo, 'apps', 'desktop', 'release', 'release-manifest.json'), 'utf8')); } catch { manifest = null; }
const git = (args) => execFileSync('git', args, { cwd: repo, windowsHide: true }).toString().trim();
const candidate = candidateProblems({ manifest, head: git(['rev-parse', 'HEAD']), clean: git(['status', '--porcelain']) === '', executableName: path.basename(executable), executableSha256: (await sha256File(executable)).sha256 });
if (candidate.problems.length > 0) { console.error(`REFUSED: this is not the candidate of the present commit:\n${candidate.problems.map((entry) => `  - ${entry}`).join('\n')}`); await exitNow(3); }

const qaRoot = path.join(repo, '.workspace', 'qa-runs');
const incidentsFolder = path.join(repo, '.workspace', 'final-qa', 'incidents');
const runId = newRunId();
const startedAt = new Date().toISOString();
const lock = await acquireRunLock(qaRoot, { runId, pid: process.pid, startedAt }, { incidentsFolder });
if (!lock.ok) { console.error(refusalMessage(lock)); await exitNow(3); }
const { folder: runFolder } = await createRunRecord(qaRoot, runId, { startedAt, kind: 'plain-start', experiment, executable: path.basename(executable), candidate: candidate.matched, commit: manifest.provenance.gitCommit, node: process.version, qaProcess: process.pid });
console.log(`Plain start ${runId} (${experiment}); logs: ${runFolder}`);
console.log(`Application under test: ${executable}  [${candidate.matched}]`);
console.log(`User data folder (the application's default; nothing is passed to the application): ${userData}`);

const report = (line) => { console.log(line); appendResultLine(runFolder, line); };
const gate = productionLaunchGate();
let handle = null;
let ended = false;
const io = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
  launch: async () => {
    handle = await gate.launch({ tool: 'plain-start', executable, userData, experiment, purpose: 'plain start: the candidate as a person starts it, no argument', plain: true, reuseUserData: true });
    handle.exited.then(() => { ended = true; });
    // On the disk AT ONCE: the application is detached and outlives this driver.
    appendResultLine(runFolder, `LAUNCHED  application ${handle.pid} attempt ${handle.id} userData ${userData} arguments none`);
    return handle;
  },
  conclude: (attempt, verdict) => gate.conclude(attempt, { ...verdict, incident: verdict.incident ? { ...verdict.incident, stage: 'plain-start', runId, evidence: { runFolder, resultsLog: path.join(runFolder, 'results.log') } } : null }),
  readStartupLog: () => readFile(path.join(userData, 'logs', 'startup.log'), 'utf8').catch(() => null),
  processEnded,
  userDataLocked: async () => existsSync(path.join(userData, 'lockfile')),
};

let concluded = false;
async function conclude(status, detail = {}) {
  if (concluded) return;
  concluded = true;
  // Redacted copies of the application's logs; the real profile itself is never copied, moved or removed by this tool.
  await mkdir(path.join(runFolder, 'preserved'), { recursive: true }).catch(() => undefined);
  const preserved = await preserveLogs(userData, runFolder).catch(() => ({ saved: [], skipped: [] }));
  await finishRunRecord(runFolder, { status, endedAt: new Date().toISOString(), preserved, ...detail }).catch(() => undefined);
  await lock.release(status);
}
// An interrupted or crashed driver keeps the run lock and leaves the application running: it ends nothing. It opens an incident that names the process, because nothing else would remember it.
async function endAbnormally(status, reason) {
  if (handle && !ended) {
    await openIncident(incidentsFolder, {
      kind: 'driver-crashed', summary: `the plain-start driver ended abnormally (${reason}) while the application it started was not known to have ended`, stage: 'plain-start', runId,
      processes: [{ role: 'qa-driver', pid: process.pid }, { role: 'application', pid: handle.pid }], evidence: { runFolder, resultsLog: path.join(runFolder, 'results.log'), launchIds: [handle.id] },
    }).catch(() => undefined);
  }
  await conclude(status, { reason });
  await exitNow(5);
}
process.on('SIGINT', () => { void endAbnormally('interrupted', 'SIGINT'); });
process.on('uncaughtException', (error) => { void endAbnormally('crashed', String(error).slice(0, 300)); });
process.on('unhandledRejection', (error) => { void endAbnormally('crashed', String(error).slice(0, 300)); });

const result = await runPlainStart({ io, limits: START_LIMITS, report });
const passed = result.outcome.class === 'PASSED';
const stopped = result.incident !== null || result.incidentId !== null;
const refused = result.outcome.class === 'LAUNCH_REFUSED';
for (const entry of result.refusals) report(`REFUSED  [${entry.code}] ${entry.text}`);
for (const line of result.observations) report(`OBSERVATION  ${line}`);
console.log(passed ? `RESULT: PASS (${result.checks.length} checks, one plain start)` : `RESULT: ${stopped ? 'STOP' : 'FAIL'}  ${result.outcome.class}: ${result.outcome.summary}`);
if (stopped) {
  const startedProcesses = [{ role: 'qa-driver', pid: process.pid }, ...result.leftRunning];
  await writeFile(path.join(runFolder, 'inspection.json'), `${JSON.stringify({ schema: 1, runId, experiment, incident: result.incidentId, outcome: result.outcome, startedProcesses, leftRunning: result.leftRunning, userData, phases: result.phases, observations: result.observations, note: 'Nothing in this run stops, kills or lists processes. An application that was left running was left on purpose.' }, null, 2)}\n`).catch(() => undefined);
  report(`INCIDENT  ${result.incidentId ?? '(not opened)'}; QA is locked until the owner resolves it`);
  report(`LEFT RUNNING FOR INSPECTION  ${result.leftRunning.map((entry) => `${entry.role} ${entry.pid}`).join(', ') || 'nothing'}; this script is ending by itself and kills nothing`);
  if (result.leftHandle) leaveRunning(result.leftHandle);
}
await conclude(passed ? 'passed' : stopped ? 'stopped' : 'failed', { outcome: result.outcome, attempt: result.attempt, checks: result.checks, phases: result.phases, observations: result.observations, leftRunning: result.leftRunning, details: result.details });
await exitNow(passed ? 0 : stopped ? 6 : refused ? 3 : 1);
