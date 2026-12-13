// Start / close cycles of a packaged build with the Challenge Overlay OFF (docs/RELEASE_GATE.md, stage 2). It needs no game files.
//
// Usage: node apps/desktop/scripts/startCloseCycles.mjs <the unpacked app folder, or the Portable executable> [--cycles=3] [--experiment=<id>]
// (the application is a REQUIRED argument: a default would be a build folder inside the repository, which is not what a runtime test is about)
//
// Each cycle: start the application DETACHED with a fresh throwaway --user-data-dir; follow its own startup log through the phases (process, first line, backend spawn, backend ready, window, renderer,
// interactive; limits in qaStartup.mjs); check the installation key file; ask the application to close itself (CDP Browser.close: the same path as closing the window); wait for the process to END; read what
// the application logged about its own end (a backend that had to be ended by force is a FAILED cycle); confirm that its backend and its other processes are gone, by their own ids. Nothing polls the
// process table.
//
// EVERY START GOES THROUGH THE LAUNCH GATE (qaLaunchGate.mjs; docs/RELEASE_GATE.md, "The launch gate"): at least 90 seconds after the complete end of the previous attempt, between the cycles of this run
// exactly as between two runs; no start while a STOP file exists, an incident is open or an earlier attempt has no confirmed end. This script has no option that shortens the gap. With `--experiment=<id>`
// the run is ONE start (an experiment has one start, and the gate refuses a second one under the same id).
//
// The result is ONE outcome class (qaStartClose.mjs). A start that stops (a phase timeout, a blocked close, a suspected stall) is written down, an INCIDENT is opened (the persistent STOP lock,
// qaIncidents.mjs), the application is LEFT RUNNING for inspection (never killed; its ids are in run.json and inspection.json), and this script ends BY ITSELF: it releases every handle and exits.
//
// Run hygiene is the one of packagedStorageQa.mjs (qaRun.mjs): one run at a time through the lock, one log folder per run under .workspace/qa-runs/, redacted copies of app.log and startup.log preserved,
// the user data folders kept when a run does not pass. Exit codes: 0 pass, 1 test failed, 2 usage, 3 refused (lock held, an unresolved incident, or the launch gate refused the start), 5 interrupted or
// crashed, 6 stopped (incident opened).
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openIncident } from './qaIncidents.mjs';
import { productionLaunchGate } from './qaLaunchGate.mjs';
import { acquireRunLock, appendResultLine, createRunRecord, finishRunRecord, newRunId, preserveLogs, refusalMessage } from './qaRun.mjs';
import { createRealIo, leaveRunning, runCycles } from './qaStartClose.mjs';
import { START_LIMITS } from './qaStartup.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..', '..');
const positional = process.argv.slice(2).filter((argument) => !argument.startsWith('--'));
const cyclesArgument = process.argv.slice(2).find((argument) => argument.startsWith('--cycles='));
const experimentArgument = process.argv.slice(2).find((argument) => argument.startsWith('--experiment='));
const experiment = experimentArgument ? experimentArgument.slice('--experiment='.length).trim() || null : null;
// An experiment is one start. Without an experiment id the cycles of a run are separate starts of the same build, each of them through the gate.
const cycles = experiment !== null ? 1 : cyclesArgument ? Math.max(1, Math.min(20, Number(cyclesArgument.slice('--cycles='.length)) || 3)) : 3;
/** Ends the process once the output is flushed. Every path of this script ends here, so no handle (a socket, a timer, a left-running child) can keep it alive. */
const exitNow = (code) => new Promise(() => { process.stdout.write('', () => process.exit(code)); });
if (positional.length === 0) { console.error('usage: startCloseCycles.mjs <the unpacked app folder, or the Portable executable> [--cycles=N] [--experiment=<id>]'); await exitNow(2); }
if (experiment !== null && cyclesArgument && Number(cyclesArgument.slice('--cycles='.length)) !== 1) { console.error('an experiment is ONE start: --experiment cannot be combined with --cycles above 1'); await exitNow(2); }
const target = positional[0];

const executable = path.resolve(/\.exe$/iu.test(target) ? target : path.join(target, (await readdir(target)).find((name) => /\.exe$/iu.test(name) && !/uninstall|elevate/iu.test(name))));

const qaRoot = path.join(repo, '.workspace', 'qa-runs');
const incidentsFolder = path.join(repo, '.workspace', 'final-qa', 'incidents');
const runId = newRunId();
const startedAt = new Date().toISOString();
const lock = await acquireRunLock(qaRoot, { runId, pid: process.pid, startedAt }, { incidentsFolder });
if (!lock.ok) { console.error(refusalMessage(lock)); await exitNow(3); }
const { folder: runFolder } = await createRunRecord(qaRoot, runId, { startedAt, kind: 'start-close-cycles', cycles, executable: path.basename(executable), node: process.version, qaProcess: process.pid });
console.log(`Start/close cycles ${runId}; logs: ${runFolder}`);
console.log(`Application under test: ${executable}`);

const report = (line) => { console.log(line); appendResultLine(runFolder, line); };
const incidentEvidence = () => ({ runFolder, runRecord: path.join(runFolder, 'run.json'), resultsLog: path.join(runFolder, 'results.log'), inspection: path.join(runFolder, 'inspection.json') });
const io = createRealIo({
  gate: productionLaunchGate(), tool: 'start-close-cycles', executable, userDataRoot: path.resolve(process.env.DS1TR_QA_USERDATA_ROOT ?? os.tmpdir()), logFolder: runFolder, experiment,
  incidentDetails: () => ({ stage: 'start-close-cycles', runId, evidence: incidentEvidence() }),
});
// Every application this run starts is written to results.log AT ONCE (a synchronous append), so that a crash of this driver still leaves its process id on the disk: the application is detached and
// outlives the driver.
const started = [];
const launchApplication = io.launch.bind(io);
io.launch = async (userData) => {
  const handle = await launchApplication(userData);
  const entry = { cycle: started.length + 1, pid: handle.pid, attempt: handle.id, userData, ended: false };
  started.push(entry);
  handle.exited.then(() => { entry.ended = true; });
  appendResultLine(runFolder, `LAUNCHED  cycle ${entry.cycle} application ${entry.pid} attempt ${handle.id} userData ${userData} chromiumLog ${handle.chromiumLog}`);
  return handle;
};
let userDataFolders = [];
let concluded = false;
async function conclude(status, detail = {}) {
  if (concluded) return;
  concluded = true;
  const preserved = [];
  for (const folder of userDataFolders) {
    const folderOfCycle = path.join(runFolder, `cycle-${preserved.length + 1}`);
    await mkdir(path.join(folderOfCycle, 'preserved'), { recursive: true }).catch(() => undefined);
    preserved.push(await preserveLogs(folder, folderOfCycle).catch(() => ({ saved: [], skipped: [] })));
  }
  await finishRunRecord(runFolder, { status, endedAt: new Date().toISOString(), preserved, userDataFolders: status === 'passed' ? undefined : userDataFolders, ...detail }).catch(() => undefined);
  await lock.release(status);
}
// An interrupted or crashed driver keeps the run lock (qaRun.mjs) and leaves anything it started running: it kills nothing. When an application it started is not known to have ended, it opens an incident
// that names the process ids, because nothing else would remember them.
async function endAbnormally(status, reason) {
  const running = started.filter((entry) => !entry.ended);
  if (running.length > 0) {
    await openIncident(incidentsFolder, {
      kind: 'driver-crashed', summary: `the QA driver ended abnormally (${reason}) while an application it started was not known to have ended`, stage: 'start-close-cycles', runId,
      processes: [{ role: 'qa-driver', pid: process.pid }, ...running.map((entry) => ({ role: `application (cycle ${entry.cycle})`, pid: entry.pid }))],
      // `launchIds` names the attempts on the launch gate's ledger: the owner's resolution of THIS incident is what releases them.
      evidence: { runFolder, resultsLog: path.join(runFolder, 'results.log'), userDataFolders: running.map((entry) => entry.userData), launchIds: running.map((entry) => entry.attempt) },
    }).catch(() => undefined);
  }
  await conclude(status, { reason, startedProcesses: started });
  await exitNow(5);
}
process.on('SIGINT', () => { void endAbnormally('interrupted', 'SIGINT'); });
process.on('uncaughtException', (error) => { void endAbnormally('crashed', String(error).slice(0, 300)); });
process.on('unhandledRejection', (error) => { void endAbnormally('crashed', String(error).slice(0, 300)); });

const result = await runCycles({ cycles, io, limits: START_LIMITS, report });
userDataFolders = result.userDataFolders;
const passed = result.outcome.class === 'PASSED';
const stopped = result.incident !== null;
// A start the gate refused started nothing: the run ends as a failed run (its lock is released), with its own exit code.
const refused = result.outcome.class === 'LAUNCH_REFUSED';
const status = passed ? 'passed' : stopped ? 'stopped' : 'failed';
for (const entry of result.refusals) report(`REFUSED  [${entry.code}] ${entry.text}`);
const summary = { outcome: result.outcome, checks: result.checks.length, failed: result.checks.filter((entry) => !entry.ok).length, metrics: result.cycles, observations: result.observations, leftRunning: result.leftRunning };
console.log(`Start times (ms): ${result.cycles.map((entry) => entry.readyMs ?? 'not ready').join(', ')}; close times (ms): ${result.cycles.map((entry) => entry.closeMs ?? 'not ended').join(', ')}`);
for (const line of result.observations) report(`OBSERVATION  ${line}`);
console.log(passed ? `RESULT: PASS (${result.checks.length} checks, ${cycles} cycles)` : `RESULT: ${stopped ? 'STOP' : 'FAIL'}  ${result.outcome.class}: ${result.outcome.summary}`);

if (stopped) {
  // The material for whoever investigates (docs/RELEASE_GATE.md, "Handing material to the crash analysis"): where everything is, and which processes THIS run started.
  const evidence = {
    runFolder,
    runRecord: path.join(runFolder, 'run.json'),
    resultsLog: path.join(runFolder, 'results.log'),
    inspection: path.join(runFolder, 'inspection.json'),
    userDataFolders,
    startupLogs: userDataFolders.map((folder) => path.join(folder, 'logs', 'startup.log')),
    appLogs: userDataFolders.map((folder) => path.join(folder, 'logs', 'app.log')),
    preservedCopies: userDataFolders.map((_, index) => path.join(runFolder, `cycle-${index + 1}`, 'preserved')),
  };
  const startedProcesses = [{ role: 'qa-driver', pid: process.pid }, ...result.leftRunning];
  // The launch gate opens the incident of an attempt whose end it recorded (it names the attempt, which is what later releases it). Only when it could not is one opened here.
  const incident = result.incidentId
    ? { id: result.incidentId, kind: result.incident.kind }
    : await openIncident(incidentsFolder, { ...result.incident, stage: 'start-close-cycles', runId, processes: startedProcesses, evidence: { ...evidence, launchId: result.attempts.at(-1)?.id ?? null }, observations: result.observations });
  await writeFile(path.join(runFolder, 'inspection.json'), `${JSON.stringify({ schema: 1, runId, incident: incident.id, outcome: result.outcome, startedProcesses, leftRunning: result.leftRunning, evidence, cycles: result.cycles, observations: result.observations, note: 'The application was left running on purpose. Nothing in this run stops, kills or lists processes.' }, null, 2)}\n`).catch(() => undefined);
  report(`INCIDENT  ${incident.id}  (${incident.kind}); QA is locked until the owner resolves it`);
  report(`LEFT RUNNING FOR INSPECTION  ${result.leftRunning.map((entry) => `${entry.role} ${entry.pid}`).join(', ') || 'nothing'}; this script is ending by itself and kills nothing`);
  if (result.leftHandle) leaveRunning(result.leftHandle);
}
await conclude(status, { outcome: result.outcome, startedProcesses: started, ...summary });
if (passed) for (const folder of userDataFolders) await rm(folder, { recursive: true, force: true }).catch(() => undefined);
else console.log(`The user data folders of this run were kept: ${userDataFolders.join(', ')}`);
await exitNow(passed ? 0 : stopped ? 6 : refused ? 3 : 1);
