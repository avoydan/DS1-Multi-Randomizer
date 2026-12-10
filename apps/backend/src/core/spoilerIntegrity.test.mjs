import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SpoilerIntegrity, worldKeyOf } from '../../dist/core/spoilerIntegrity.js';

// Spoiler Integrity (docs/HINT_SHEET.md): an application-level record per Seed Code. It never reads as UNSPOILED by accident, the first-view time is written once, and a world is
// only revealed after the record was written.
const A = 'DS1TR1-AAAAAAAA-BBBBBBBB';
const B = 'DS1TR1-CCCCCCCC-DDDDDDDD';
const C = 'DS1TR1-EEEEEEEE-FFFFFFFF';

/** A clock the test sets: `at(iso)` changes what the next operations see, so the tests do not depend on how many times an operation reads the time. */
function settableClock(initial) {
  let current = initial;
  const now = () => new Date(current);
  now.at = (iso) => { current = iso; };
  return now;
}

async function fixture(known = [], options = {}) {
  const stateRoot = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-spoiler-'));
  const problems = [];
  const make = (extra = {}) => new SpoilerIntegrity(stateRoot, { knownSeedCodes: async () => known, onProblem: (message) => problems.push(message), ...options, ...extra });
  return { stateRoot, problems, make, ledger: make().file, cleanup: () => rm(stateRoot, { recursive: true, force: true }) };
}

test('a new installation: the first world starts UNSPOILED, with no first-view time', async () => {
  const f = await fixture();
  try {
    const integrity = f.make();
    await integrity.recordGenerated(A, false);
    assert.deepEqual(await integrity.info(A), { status: 'UNSPOILED' });
    assert.equal(JSON.parse(await readFile(f.ledger, 'utf8')).worlds[A].status, 'UNSPOILED');
  } finally { await f.cleanup(); }
});

test('worlds already in the history when the ledger is first created are UNKNOWN, never UNSPOILED (the legacy rule)', async () => {
  const f = await fixture([A, B]);
  try {
    const integrity = f.make();
    const infos = await integrity.infoMany([A, B, C]);
    assert.equal(infos.get(A).status, 'UNKNOWN');
    assert.equal(infos.get(B).status, 'UNKNOWN');
    assert.equal(infos.get(C).status, 'UNKNOWN', 'a world with no record at all reads UNKNOWN');
    // Regenerating a legacy world (the entry is in the history, the record says UNKNOWN) must not turn it UNSPOILED.
    await integrity.recordGenerated(A, true);
    assert.equal((await integrity.info(A)).status, 'UNKNOWN');
    // Even after the entry was deleted from the history (the record outlives it) and the same Seed Code is generated again.
    const later = f.make({ knownSeedCodes: async () => [] });
    await later.recordGenerated(A, false);
    assert.equal((await later.info(A)).status, 'UNKNOWN');
    // A Seed Code nobody has seen is new.
    await later.recordGenerated(C, false);
    assert.equal((await later.info(C)).status, 'UNSPOILED');
  } finally { await f.cleanup(); }
});

test('a world in the history that has no record yet (its record could not be written) is UNKNOWN when it is generated again', async () => {
  const f = await fixture();
  try {
    const integrity = f.make();
    await integrity.infoMany([]);
    await integrity.recordGenerated(A, true);
    assert.equal((await integrity.info(A)).status, 'UNKNOWN');
  } finally { await f.cleanup(); }
});

test('reveal writes SPOILED with a first-view time first, keeps that time forever and updates only the last view', async () => {
  const f = await fixture();
  try {
    const now = settableClock('2026-12-10T20:00:00.000Z');
    const integrity = f.make({ now });
    await integrity.recordGenerated(A, false);
    now.at('2026-12-10T20:00:01.000Z');
    const first = await integrity.reveal(A, 'hints');
    assert.equal(first.ok, true);
    assert.deepEqual(first.info, { status: 'SPOILED', firstViewedAt: '2026-12-10T20:00:01.000Z', lastViewedAt: '2026-12-10T20:00:01.000Z', firstSurface: 'hints' });
    now.at('2026-12-11T09:00:00.000Z');
    const again = await integrity.reveal(A, 'raw-spoiler');
    assert.equal(again.ok, true);
    assert.equal(again.info.firstViewedAt, '2026-12-10T20:00:01.000Z', 'the first time is immutable');
    assert.equal(again.info.firstSurface, 'hints', 'the first reveal stays the first reveal');
    const stored = JSON.parse(await readFile(f.ledger, 'utf8')).worlds[A];
    assert.equal(stored.spoilerFirstViewedAt, '2026-12-10T20:00:01.000Z');
    assert.equal(stored.spoilerLastViewedAt, '2026-12-11T09:00:00.000Z');
    // The status survives a restart (a new instance reads the same file).
    assert.equal((await f.make().info(A)).status, 'SPOILED');
    assert.equal((await f.make().info(A)).firstViewedAt, '2026-12-10T20:00:01.000Z');
  } finally { await f.cleanup(); }
});

test('revealing an UNKNOWN world makes it SPOILED; revealing one world does not touch another', async () => {
  const f = await fixture([A]);
  try {
    const integrity = f.make();
    await integrity.recordGenerated(B, false);
    assert.equal((await integrity.reveal(A, 'hints')).ok, true);
    assert.equal((await integrity.info(A)).status, 'SPOILED');
    assert.equal((await integrity.info(B)).status, 'UNSPOILED');
  } finally { await f.cleanup(); }
});

test('checking the status, recording a generation and reading never mark a world SPOILED', async () => {
  const f = await fixture();
  try {
    const integrity = f.make();
    await integrity.recordGenerated(A, false);
    for (let i = 0; i < 3; i += 1) await integrity.infoMany([A, B]);
    await integrity.recordGenerated(A, true);
    assert.equal((await integrity.info(A)).status, 'UNSPOILED');
  } finally { await f.cleanup(); }
});

test('when the record cannot be written nothing is revealed and the world stays as it was', async () => {
  const f = await fixture();
  try {
    const integrity = f.make();
    await integrity.recordGenerated(A, false);
    // The temporary file of the atomic write cannot be created: a directory sits where it would go.
    await mkdir(`${f.ledger}.${process.pid}.tmp`);
    const result = await integrity.reveal(A, 'hints');
    assert.equal(result.ok, false);
    assert.equal(result.code, 'LEDGER_WRITE_FAILED');
    assert.equal((await integrity.info(A)).status, 'UNSPOILED');
    assert.ok(f.problems.some((message) => message.includes('could not be recorded')));
  } finally { await f.cleanup(); }
});

test('a ledger that cannot be read (not a missing one) is never replaced and never reads UNSPOILED; nothing can be revealed through it', async () => {
  const f = await fixture();
  try {
    const integrity = f.make();
    await integrity.recordGenerated(A, false);
    const original = await readFile(f.ledger, 'utf8');
    // Replace the ledger by a directory: reading it fails with EISDIR, which is not "missing".
    await rm(f.ledger);
    await mkdir(f.ledger);
    assert.equal((await integrity.info(A)).status, 'UNKNOWN');
    const result = await integrity.reveal(A, 'hints');
    assert.deepEqual([result.ok, result.code], [false, 'LEDGER_UNREADABLE']);
    await integrity.recordGenerated(B, false);
    assert.deepEqual(await readdir(f.ledger), [], 'nothing was written over it');
    await rm(f.ledger, { recursive: true });
    await writeFile(f.ledger, original);
    assert.equal((await integrity.info(A)).status, 'UNSPOILED', 'the record is intact once it can be read again');
  } finally { await f.cleanup(); }
});

test('a damaged ledger reads UNKNOWN for everything, keeps the evidence, marks itself degraded and never yields UNSPOILED worlds afterwards', async () => {
  const f = await fixture([A]);
  try {
    const integrity = f.make();
    await integrity.recordGenerated(B, false);
    await integrity.reveal(B, 'hints');
    await writeFile(f.ledger, '{ this is not json');
    const infos = await integrity.infoMany([A, B, C]);
    assert.deepEqual([infos.get(A).status, infos.get(B).status, infos.get(C).status], ['UNKNOWN', 'UNKNOWN', 'UNKNOWN']);
    const replacement = JSON.parse(await readFile(f.ledger, 'utf8'));
    assert.equal(replacement.degraded, true);
    assert.ok((await readdir(path.dirname(f.ledger))).some((name) => name.includes('.damaged-')), 'the damaged file is kept');
    await integrity.recordGenerated(C, false);
    assert.equal((await integrity.info(C)).status, 'UNKNOWN', 'a world generated while the ledger is degraded cannot be told apart from a lost record');
    // A schema it does not know is damaged as well, not silently accepted.
    await writeFile(f.ledger, JSON.stringify({ format: 'ds1tr-spoiler-integrity', schemaVersion: 99, degraded: false, worlds: {} }));
    assert.equal((await integrity.info(C)).status, 'UNKNOWN');
  } finally { await f.cleanup(); }
});

test('a record with an impossible shape makes the ledger damaged (a SPOILED world with no first-view time is not trusted)', async () => {
  const f = await fixture();
  try {
    const integrity = f.make();
    await integrity.recordGenerated(A, false);
    const document = JSON.parse(await readFile(f.ledger, 'utf8'));
    document.worlds[A] = { status: 'SPOILED', recordedAt: '2026-12-10T20:00:00.000Z' };
    await writeFile(f.ledger, JSON.stringify(document));
    assert.equal((await integrity.info(A)).status, 'UNKNOWN');
  } finally { await f.cleanup(); }
});

test('the identity is the Seed Code: whitespace and case do not make another world', async () => {
  const f = await fixture();
  try {
    const integrity = f.make();
    await integrity.recordGenerated(A, false);
    await integrity.reveal(`  ${A.toLowerCase()}\n`, 'hints');
    assert.equal((await integrity.info(A)).status, 'SPOILED');
    assert.equal(worldKeyOf(' ds1tr1-aa bb '), 'DS1TR1-AABB');
  } finally { await f.cleanup(); }
});

test('concurrent reveals are serialized: both succeed and the first time is the first one', async () => {
  const f = await fixture();
  try {
    const now = settableClock('2026-12-10T20:00:00.000Z');
    const integrity = f.make({ now });
    await integrity.recordGenerated(A, false);
    now.at('2026-12-10T20:00:01.000Z');
    const first = integrity.reveal(A, 'hints');
    const second = integrity.reveal(A, 'export');
    now.at('2026-12-10T20:00:02.000Z');
    const [x, y] = await Promise.all([first, second]);
    assert.equal(x.ok && y.ok, true);
    assert.ok(['2026-12-10T20:00:01.000Z', '2026-12-10T20:00:02.000Z'].includes((await integrity.info(A)).firstViewedAt));
    assert.equal((await integrity.info(A)).firstViewedAt, x.info.firstViewedAt, 'both callers saw the same, single first time');
    assert.equal(y.info.firstViewedAt, x.info.firstViewedAt);
    assert.equal((await integrity.info(A)).firstSurface, 'hints');
  } finally { await f.cleanup(); }
});
