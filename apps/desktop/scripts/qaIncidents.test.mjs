import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { IncidentOpenError, assertNoOpenIncident, listIncidents, openIncident, openIncidents, resolveIncident } from './qaIncidents.mjs';
import { acquireRunLock, refusalMessage } from './qaRun.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(here, '..', '..', '..');
const temporary = () => mkdtemp(path.join(os.tmpdir(), 'ds1tr-incident-test-'));
const OWNER = { decision: 'the owner reviewed the analysis and allows one controlled run', reference: 'analysis note 2026-12-11', ownerConfirmed: true };
const sample = { kind: 'startup-phase-timeout', summary: 'phase "window-create" did not finish', commit: 'a'.repeat(40), stage: '2', processes: [{ role: 'application', pid: 4242 }] };

// Every function takes the folder it works in. These tests only ever use folders of their own; the check at the end proves the real one (if it exists) was not touched.
const realFolder = path.join(repository, '.workspace', 'final-qa', 'incidents');
const snapshot = async (folder) => {
  if (!existsSync(folder)) return null;
  const names = (await readdir(folder)).sort();
  return Promise.all(names.map(async (name) => [name, createHash('sha256').update(await readFile(path.join(folder, name))).digest('hex')]));
};
const realBefore = await snapshot(realFolder);

test('an incident is created once, listed as open, and is a file that is never edited', async () => {
  const folder = await temporary();
  try {
    const incident = await openIncident(folder, sample);
    assert.match(incident.id, /^INC-\d{8}T\d{6}Z-[0-9a-f]{4}$/u);
    const [listed] = await listIncidents(folder);
    assert.equal(listed.status, 'open');
    assert.deepEqual(listed.processes, [{ role: 'application', pid: 4242 }]);
    await assert.rejects(openIncident(folder, { ...sample, kind: 'made-up' }), /unknown incident kind/u);
    await assert.rejects(openIncident(folder, { ...sample, summary: ' ' }), /needs a summary/u);
    const again = await openIncident(folder, sample, new Date(), 'abcd');
    await assert.rejects(openIncident(folder, sample, new Date(again.openedAt), 'abcd'), /EEXIST/u, 'the same id is never overwritten');
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('an open incident refuses every start, and a new commit does not change that', async () => {
  const folder = await temporary();
  try {
    await assertNoOpenIncident(folder);
    await openIncident(folder, sample);
    for (const _commit of ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40)]) await assert.rejects(assertNoOpenIncident(folder), IncidentOpenError);
    await assert.rejects(assertNoOpenIncident(undefined), /no default/u, 'a lock that an omitted argument can bypass is no lock');
    assert.equal((await openIncidents(folder)).length, 1);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('the lock sits outside the per-commit folder and every entry point passes it to the lock', async () => {
  const entry = await readFile(path.join(repository, 'tools', 'release', 'final-qa.mjs'), 'utf8');
  assert.match(entry, /const incidentsFolder = path\.join\(base, 'incidents'\)/u, 'next to the per-commit folders, not inside one');
  assert.doesNotMatch(entry, /incidentsFolder = path\.join\(folder/u);
  for (const name of ['startCloseCycles.mjs', 'packagedStorageQa.mjs']) {
    const text = await readFile(path.join(here, name), 'utf8');
    assert.match(text, /incidentsFolder[^\n]*\.workspace[^\n]*final-qa[^\n]*incidents|path\.join\(repo, '\.workspace', 'final-qa', 'incidents'\)/u, `${name} gates on the same folder`);
    assert.match(text, /acquireRunLock\([^\n]*incidentsFolder/u, `${name} passes the folder to the run lock`);
  }
  assert.match(entry, /command === 'run' \|\| command === 'prepare-runtime' \|\| command === 'diagnostic-cycle'[\s\S]{0,200}openIncidents\(incidentsFolder\)/u);
});

test('the run lock of a driver refuses to start while an incident is open: nothing is created', async () => {
  const folder = await temporary();
  const incidents = path.join(folder, 'incidents');
  const runs = path.join(folder, 'runs');
  try {
    await openIncident(incidents, sample);
    const refusal = await acquireRunLock(runs, { runId: 'qa-1', pid: 1, startedAt: 'now' }, { incidentsFolder: incidents });
    assert.equal(refusal.ok, false);
    assert.match(refusalMessage(refusal), /UNRESOLVED incident/u);
    assert.match(refusalMessage(refusal), /--owner-confirmed/u);
    assert.equal(existsSync(runs), false, 'not even the run folder was created');
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('a run that was stopped keeps its run lock; a run that passed or failed releases it', async () => {
  const folder = await temporary();
  try {
    for (const [status, kept] of [['stopped', true], ['interrupted', true], ['crashed', true], ['passed', false], ['failed', false]]) {
      const runs = path.join(folder, status);
      const lock = await acquireRunLock(runs, { runId: `qa-${status}`, pid: 1, startedAt: 'now' }, { incidentsFolder: path.join(folder, 'none') });
      assert.equal(lock.ok, true);
      await lock.release(status);
      assert.equal(existsSync(path.join(runs, 'packaged-qa.lock')), kept, status);
    }
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('resolving needs the id, a decision, a reference and the owner\'s confirmation; the incident file itself never changes', async () => {
  const folder = await temporary();
  try {
    const incident = await openIncident(folder, sample);
    const file = path.join(folder, `${incident.id}.json`);
    const before = await readFile(file, 'utf8');
    await assert.rejects(resolveIncident(folder, 'nonsense', OWNER), /not an incident id/u);
    await assert.rejects(resolveIncident(folder, incident.id, { ...OWNER, ownerConfirmed: false }), /explicit confirmation/u);
    await assert.rejects(resolveIncident(folder, incident.id, { ...OWNER, decision: 'ok' }), /written decision/u);
    await assert.rejects(resolveIncident(folder, incident.id, { ...OWNER, reference: '' }), /reference/u);
    await assert.rejects(resolveIncident(folder, 'INC-20200101T000000Z-0000', OWNER), /no incident/u);
    assert.equal((await openIncidents(folder)).length, 1, 'every refused attempt left the lock closed');
    const record = await resolveIncident(folder, incident.id, OWNER);
    assert.equal(record.id, incident.id);
    await assertNoOpenIncident(folder);
    assert.equal(await readFile(file, 'utf8'), before, 'the history of the incident is append-only');
    const [listed] = await listIncidents(folder);
    assert.equal(listed.status, 'resolved');
    assert.equal(listed.resolution.reference, OWNER.reference);
    await assert.rejects(resolveIncident(folder, incident.id, OWNER), /already resolved/u);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('an unreadable incident file counts as open, and a resolution of another incident does not unlock it', async () => {
  const folder = await temporary();
  try {
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'INC-20260101T000000Z-dead.json'), '{ not json');
    await assert.rejects(assertNoOpenIncident(folder), IncidentOpenError);
    const other = await openIncident(folder, sample);
    await resolveIncident(folder, other.id, OWNER);
    assert.equal((await openIncidents(folder)).length, 1, 'only the damaged one is left, and it still locks');
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('the real STOP lock folder was not touched by these tests', async () => {
  assert.deepEqual(await snapshot(realFolder), realBefore);
});

test('the kinds of the launch gate exist: an attempt without a confirmed end, and the stop signal of the security product\'s log', async () => {
  const { INCIDENT_KINDS } = await import('./qaIncidents.mjs');
  assert.ok(INCIDENT_KINDS.includes('attempt-not-concluded'));
  assert.ok(INCIDENT_KINDS.includes('security-sandbox-signal'));
  const folder = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-incident-kinds-'));
  try {
    const opened = await openIncident(folder, { kind: 'attempt-not-concluded', summary: 'attempt L-1 has no end on record', evidence: { launchId: 'L-1' } });
    assert.equal((await listIncidents(folder))[0].evidence.launchId, 'L-1', 'the attempt it names is kept: that is what a resolution releases');
    assert.match(opened.id, /^INC-/u);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
