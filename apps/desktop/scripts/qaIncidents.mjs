// The persistent STOP lock of the final release QA (docs/RELEASE_GATE.md, "When a run must stop"). Build-time and QA tooling only: nothing here ships in the application.
//
// An INCIDENT is a file in one folder. While any incident has no resolution, NO QA run may start: neither the entry point (final-qa.mjs) nor a driver started by hand
// (startCloseCycles.mjs, packagedStorageQa.mjs) because both of them call `assertNoOpenIncident` before they create anything.
//
// Properties that matter:
//   * it is a folder of its own, outside the per-commit state of final-qa.mjs, so a new commit, a new run or a restart of the tool cannot clear it;
//   * it is append-only: an incident file is created once (exclusive create) and never edited; a resolution is a SECOND file next to it (`<id>.resolution.json`, also created once);
//   * resolving needs an incident id, a written decision and a reference, and is only ever done on the owner's instruction: nothing here resolves an incident by itself, by age, by commit or by a
//     later successful run;
//   * every function takes the folder, and no function has a default location, so a test can never touch (or clear) the real lock.
//
// The tool never starts, stops or looks for a process. The process ids in an incident are the ones the QA run itself started, recorded for the people who investigate.
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const INCIDENT_KINDS = [
  'suspected-process-start-stall', // a phase before the application's own code, or the backend spawn, did not finish in its limit
  'startup-phase-timeout', // a later phase (window, renderer, interaction) did not finish in its limit; the application was left running
  'close-blocked', // the application did not end after a controlled close request
  'suspected-system-stall', // the driver's own polling stopped for far longer than it should have
  'driver-crashed', // the QA driver itself was interrupted or crashed while it had started an application
  'driver-timeout', // the runner's limit was reached before the driver ended by itself
  'stage-failed-stop', // a stage that was stopped under the STOP procedure and registered afterwards by the owner's decision
  'confirmed-system-freeze', // a freeze that somebody CONFIRMED (a crash analysis); never set by an automatic classification
  'security-sandbox-signal', // an analysis of the executable under test by the security product ran into TIMEOUT (its log entry still reads "Sandboxing" without "no custody" 60 s after it appeared) (qaSecurityLog.mjs)
  'attempt-not-concluded', // a start whose complete end was not confirmed, or that its driver never concluded (qaLaunchGate.mjs); it blocks every later start until it is resolved
];

const pad = (value) => String(value).padStart(2, '0');
const stamp = (now) => `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
const ID_PATTERN = /^INC-\d{8}T\d{6}Z-[0-9a-f]{4}$/u;

export class IncidentOpenError extends Error {
  constructor(incidents) {
    super(refusalText(incidents));
    this.name = 'IncidentOpenError';
    this.incidents = incidents;
  }
}

async function writeOnce(file, value) {
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
}

/** Creates an incident (status open). Never overwrites: the file name carries a time stamp and random suffix and the write is exclusive. */
export async function openIncident(folder, details, now = new Date(), suffix = randomBytes(2).toString('hex')) {
  if (!folder) throw new Error('openIncident needs a folder');
  if (!INCIDENT_KINDS.includes(details.kind)) throw new Error(`unknown incident kind "${details.kind}"`);
  if (!details.summary || String(details.summary).trim().length === 0) throw new Error('an incident needs a summary');
  await mkdir(folder, { recursive: true });
  const id = `INC-${stamp(now)}-${suffix}`;
  const record = {
    schema: 1,
    id,
    openedAt: now.toISOString(),
    kind: details.kind,
    classification: details.classification ?? details.kind,
    summary: String(details.summary),
    commit: details.commit ?? null,
    stage: details.stage ?? null,
    runId: details.runId ?? null,
    // What the QA run started and what it left running (role + id only); the people who investigate decide what to do with them. Nothing here stops a process.
    processes: details.processes ?? [],
    // Where the evidence is (folders and files of this machine).
    evidence: details.evidence ?? {},
    // References to analyses that already exist (report names, run ids).
    references: details.references ?? [],
    observations: details.observations ?? [],
  };
  await writeOnce(path.join(folder, `${id}.json`), record);
  return record;
}

async function readIncidentFiles(folder) {
  let names;
  try { names = await readdir(folder); } catch (error) { if (error && error.code === 'ENOENT') return { incidents: [], resolutions: new Map() }; throw error; }
  const incidents = [];
  const resolutions = new Map();
  for (const name of names.sort()) {
    const file = path.join(folder, name);
    if (/^INC-.*\.resolution\.json$/u.test(name)) {
      try { const resolution = JSON.parse(await readFile(file, 'utf8')); resolutions.set(resolution.id, resolution); } catch { /* an unreadable resolution does not resolve anything */ }
    } else if (/^INC-.*\.json$/u.test(name)) {
      try { incidents.push(JSON.parse(await readFile(file, 'utf8'))); } catch { incidents.push({ id: name.replace(/\.json$/u, ''), unreadable: true, summary: 'the incident file could not be read: treated as OPEN', kind: 'unreadable' }); }
    }
  }
  return { incidents, resolutions };
}

/** Every incident with its status; an unreadable incident file counts as OPEN (a damaged record never unlocks anything). */
export async function listIncidents(folder) {
  const { incidents, resolutions } = await readIncidentFiles(folder);
  return incidents.map((incident) => ({ ...incident, status: resolutions.has(incident.id) ? 'resolved' : 'open', resolution: resolutions.get(incident.id) ?? null }));
}

export const openIncidents = async (folder) => (await listIncidents(folder)).filter((incident) => incident.status === 'open');

export function refusalText(incidents) {
  return [
    'QA refused to start: there is an UNRESOLVED incident (the STOP procedure of docs/RELEASE_GATE.md).',
    ...incidents.map((incident) => `  ${incident.id}  ${incident.classification ?? incident.kind}: ${incident.summary}`),
    '  A new commit, a new run or a restart does not clear it. Only the owner can end the diagnostic session:',
    '    node tools/release/final-qa.mjs resolve-incident <id> --decision "<why QA may resume>" --reference "<analysis or note>" --owner-confirmed',
    '  Nothing was started, nothing was deleted, and no process was stopped.',
  ].join('\n');
}

/** Throws IncidentOpenError when any incident is open. Called by every entry point before it creates anything. */
export async function assertNoOpenIncident(folder) {
  if (!folder) throw new Error('assertNoOpenIncident needs a folder (there is no default: a lock that can be bypassed by an omitted argument is no lock)');
  const open = await openIncidents(folder);
  if (open.length > 0) throw new IncidentOpenError(open);
}

/**
 * Records the owner's decision to end a diagnostic session. Requires the exact incident id, a decision of substance and a reference, and the explicit `ownerConfirmed` flag;
 * a second resolution of the same incident is refused (the first one stays as it is).
 */
export async function resolveIncident(folder, id, { decision, reference, ownerConfirmed } = {}, now = new Date()) {
  if (!ID_PATTERN.test(String(id))) throw new Error(`"${id}" is not an incident id (INC-<UTC time>-<4 hex>)`);
  if (ownerConfirmed !== true) throw new Error('resolving an incident needs the owner\'s explicit confirmation (--owner-confirmed); it is never done automatically');
  if (!decision || String(decision).trim().length < 20) throw new Error('a resolution needs a written decision (at least 20 characters): why may QA resume?');
  if (!reference || String(reference).trim().length < 3) throw new Error('a resolution needs a reference to the incident analysis or the owner\'s note');
  const known = (await listIncidents(folder)).find((incident) => incident.id === id);
  if (!known) throw new Error(`there is no incident ${id} in this folder`);
  if (known.status === 'resolved') throw new Error(`${id} is already resolved; the first resolution is kept as it is`);
  const record = { schema: 1, id, resolvedAt: now.toISOString(), decision: String(decision).trim(), reference: String(reference).trim(), by: 'owner (explicit instruction)' };
  await writeOnce(path.join(folder, `${id}.resolution.json`), record);
  return record;
}
