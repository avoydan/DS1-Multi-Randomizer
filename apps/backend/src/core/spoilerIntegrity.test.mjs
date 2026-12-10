import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SpoilerIntegrity, worldKeyOf, LEGACY_SPOILER_LEDGER_FILE } from '../../dist/core/spoilerIntegrity.js';
import { SpoilerStorage } from '../../dist/core/spoilerStorage.js';
import { SpoilerVault } from '../../dist/core/spoilerVault.js';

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
  const key = options.key ?? randomBytes(32);
  const storage = options.storage ?? new SpoilerStorage({ state: options.state ?? 'ok', key });
  const make = (extra = {}) => new SpoilerIntegrity(stateRoot, { storage, knownSeedCodes: async () => known, onProblem: (message) => problems.push(message), ...options.extra, ...extra });
  const vault = new SpoilerVault(key);
  const file = make().file;
  return {
    stateRoot, problems, make, ledger: file, key, storage, vault,
    /** The ledger as the application sees it: decrypted with the installation key. */
    read: async () => { const opened = vault.open('ledger', '', await readFile(file)); assert.ok(opened.ok, 'the ledger authenticates'); return JSON.parse(opened.data.toString('utf8')); },
    /** Writes a ledger sealed with the installation key (a valid file with the content the test wants). */
    write: async (document) => { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, vault.seal('ledger', '', JSON.stringify(document))); },
    cleanup: () => rm(stateRoot, { recursive: true, force: true }),
  };
}

test('a new installation: the first world starts UNSPOILED, with no first-view time', async () => {
  const f = await fixture();
  try {
    const integrity = f.make();
    await integrity.recordGenerated(A, false);
    assert.deepEqual(await integrity.info(A), { status: 'UNSPOILED' });
    assert.equal((await f.read()).worlds[A].status, 'UNSPOILED');
  } finally { await f.cleanup(); }
});

test('worlds already in the history when the ledger is first created are UNKNOWN, never UNSPOILED (the legacy rule)', async () => {
  const f = await fixture([A, B], { state: 'new' });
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
    const stored = (await f.read()).worlds[A];
    assert.equal(stored.spoilerFirstViewedAt, '2026-12-10T20:00:01.000Z');
    assert.equal(stored.spoilerLastViewedAt, '2026-12-11T09:00:00.000Z');
    // The status survives a restart (a new instance reads the same file).
    assert.equal((await f.make().info(A)).status, 'SPOILED');
    assert.equal((await f.make().info(A)).firstViewedAt, '2026-12-10T20:00:01.000Z');
  } finally { await f.cleanup(); }
});

test('revealing an UNKNOWN world makes it SPOILED; revealing one world does not touch another', async () => {
  const f = await fixture([A], { state: 'new' });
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
    // The ledger cannot be sealed any more: the storage fails to write (a full disk, no permission).
    const original = f.storage.seal.bind(f.storage);
    f.storage.seal = async () => false;
    const result = await integrity.reveal(A, 'hints');
    f.storage.seal = original;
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
    const original = await readFile(f.ledger);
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
    await writeFile(f.ledger, 'this is not an envelope at all');
    const infos = await integrity.infoMany([A, B, C]);
    assert.deepEqual([infos.get(A).status, infos.get(B).status, infos.get(C).status], ['UNKNOWN', 'UNKNOWN', 'UNKNOWN']);
    const replacement = await f.read();
    assert.equal(replacement.degraded, true);
    assert.ok((await readdir(path.dirname(f.ledger))).some((name) => name.includes('.damaged-')), 'the damaged file is kept');
    await integrity.recordGenerated(C, false);
    assert.equal((await integrity.info(C)).status, 'UNKNOWN', 'a world generated while the ledger is degraded cannot be told apart from a lost record');
    // A schema it does not know is damaged as well, not silently accepted.
    await f.write({ format: 'ds1tr-spoiler-integrity', schemaVersion: 99, degraded: false, worlds: {} });
    assert.equal((await integrity.info(C)).status, 'UNKNOWN');
  } finally { await f.cleanup(); }
});

test('a record with an impossible shape makes the ledger damaged (a SPOILED world with no first-view time is not trusted)', async () => {
  const f = await fixture();
  try {
    const integrity = f.make();
    await integrity.recordGenerated(A, false);
    const document = await f.read();
    document.worlds[A] = { status: 'SPOILED', recordedAt: '2026-12-10T20:00:00.000Z' };
    await f.write(document);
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

// --- protected storage: the ledger is sealed and authenticated (docs/HINT_SHEET.md, "Protected storage") ---

test('the ledger on disk is an authenticated envelope, not text: no status, no Seed Code, no timestamp can be read from it', async () => {
  const f = await fixture();
  try {
    const integrity = f.make();
    await integrity.recordGenerated(A, false);
    await integrity.reveal(A, 'hints');
    const bytes = await readFile(f.ledger);
    const text = bytes.toString('latin1');
    for (const word of ['SPOILED', 'UNSPOILED', A, 'ds1tr-spoiler-integrity', 'worlds', 'spoilerFirstViewedAt']) assert.ok(!text.includes(word), `the ledger must not contain "${word}"`);
    assert.ok(!(await readdir(path.dirname(f.ledger))).includes('spoiler-integrity.json'), 'no plaintext ledger is kept next to it');
  } finally { await f.cleanup(); }
});

test('editing the ledger by hand cannot restore UNSPOILED: a flipped byte, a cut file, a plaintext ledger saying UNSPOILED and an unsealed copy are all damaged (UNKNOWN)', async () => {
  const f = await fixture();
  try {
    const integrity = f.make();
    await integrity.recordGenerated(A, false);
    await integrity.reveal(A, 'hints');
    const sealed = await readFile(f.ledger);
    for (const [name, damage] of [
      ['a flipped byte', () => { const copy = Buffer.from(sealed); copy[copy.length - 20] ^= 0x01; return copy; }],
      ['a flipped tag byte', () => { const copy = Buffer.from(sealed); copy[copy.length - 1] ^= 0xff; return copy; }],
      ['a cut file', () => sealed.subarray(0, sealed.length - 9)],
      ['a plaintext ledger that says UNSPOILED', () => Buffer.from(JSON.stringify({ format: 'ds1tr-spoiler-integrity', schemaVersion: 1, degraded: false, worlds: { [A]: { status: 'UNSPOILED', recordedAt: '2026-12-10T20:00:00.000Z' } } }))],
      ['an empty file', () => Buffer.alloc(0)],
    ]) {
      await writeFile(f.ledger, damage());
      const status = (await f.make().info(A)).status;
      assert.equal(status, 'UNKNOWN', `${name} must read UNKNOWN, never UNSPOILED`);
      assert.equal((await f.read()).degraded, true, `${name}: the replacement says it is degraded`);
      await writeFile(f.ledger, sealed);
    }
  } finally { await f.cleanup(); }
});

test('a ledger made by another installation (another key) is not trusted: UNKNOWN, evidence kept, degraded', async () => {
  const other = await fixture();
  const f = await fixture();
  try {
    await other.make().recordGenerated(A, false);
    await mkdir(path.dirname(f.ledger), { recursive: true });
    await writeFile(f.ledger, await readFile(other.ledger));
    assert.equal((await f.make().info(A)).status, 'UNKNOWN');
    assert.equal((await f.read()).degraded, true);
    assert.ok((await readdir(path.dirname(f.ledger))).some((name) => name.includes('.damaged-')));
  } finally { await f.cleanup(); await other.cleanup(); }
});

test('a deleted ledger: next to existing worlds it is a lost record (UNKNOWN, degraded, later worlds UNKNOWN too); on a fresh installation it is simply new', async () => {
  const withHistory = await fixture([A]);
  const fresh = await fixture([]);
  try {
    const integrity = withHistory.make();
    await integrity.recordGenerated(B, false);
    await integrity.reveal(B, 'hints');
    await rm(withHistory.ledger);
    const after = withHistory.make();
    assert.equal((await after.info(B)).status, 'UNKNOWN');
    await after.recordGenerated(C, false);
    assert.equal((await after.info(C)).status, 'UNKNOWN', 'deleting the ledger and a history entry must not launder a world into UNSPOILED');
    assert.equal(await after.degraded(), true);
    const first = fresh.make();
    await first.recordGenerated(A, false);
    assert.equal((await first.info(A)).status, 'UNSPOILED');
    assert.equal(await first.degraded(), false);
  } finally { await withHistory.cleanup(); await fresh.cleanup(); }
});

test('run folders count as prior state: a deleted ledger next to run folders is a lost record even when the history file is gone', async () => {
  const f = await fixture([], { extra: { priorState: async () => true } });
  try {
    const integrity = f.make();
    await integrity.recordGenerated(A, false);
    assert.equal((await integrity.info(A)).status, 'UNKNOWN');
  } finally { await f.cleanup(); }
});

test('without a key nothing is read or written: every world is UNKNOWN, no reveal is possible and no file appears', async () => {
  const storage = new SpoilerStorage({ state: 'unavailable', key: null });
  const f = await fixture([A], { storage });
  try {
    const integrity = f.make();
    assert.equal((await integrity.info(A)).status, 'UNKNOWN');
    await integrity.recordGenerated(B, false);
    assert.equal((await integrity.info(B)).status, 'UNKNOWN');
    const result = await integrity.reveal(B, 'hints');
    assert.deepEqual([result.ok, result.code], [false, 'LEDGER_UNREADABLE']);
    assert.equal(await integrity.degraded(), true);
    await assert.rejects(readFile(f.ledger), 'no ledger was written without a key');
  } finally { await f.cleanup(); }
});

test('the plaintext ledger of an earlier version is migrated once, when the installation key is first made: statuses and timestamps are kept, the plaintext is removed', async () => {
  const f = await fixture([A, B], { state: 'new' });
  try {
    const legacy = path.join(f.stateRoot, LEGACY_SPOILER_LEDGER_FILE);
    await mkdir(path.dirname(legacy), { recursive: true });
    await writeFile(legacy, JSON.stringify({
      format: 'ds1tr-spoiler-integrity', schemaVersion: 1, degraded: false,
      worlds: {
        [A]: { status: 'SPOILED', recordedAt: '2026-12-01T10:00:00.000Z', spoilerFirstViewedAt: '2026-12-02T11:00:00.000Z', spoilerLastViewedAt: '2026-12-03T12:00:00.000Z', firstSurface: 'hints' },
        [B]: { status: 'UNKNOWN', recordedAt: '2026-12-01T10:00:00.000Z' },
        [C]: { status: 'UNSPOILED', recordedAt: '2026-12-01T10:00:00.000Z' },
      },
    }));
    const integrity = f.make();
    const infos = await integrity.infoMany([A, B, C]);
    assert.deepEqual(infos.get(A), { status: 'SPOILED', firstViewedAt: '2026-12-02T11:00:00.000Z', lastViewedAt: '2026-12-03T12:00:00.000Z', firstSurface: 'hints' });
    assert.equal(infos.get(B).status, 'UNKNOWN');
    assert.equal(infos.get(C).status, 'UNSPOILED');
    await assert.rejects(readFile(legacy), 'the plaintext ledger is gone');
    assert.equal((await f.read()).worlds[A].spoilerFirstViewedAt, '2026-12-02T11:00:00.000Z');
  } finally { await f.cleanup(); }
});

test('a plaintext ledger found next to an existing key is not trusted (it could have been put there by hand): set aside, every world UNKNOWN, degraded', async () => {
  const f = await fixture([A], { state: 'ok' });
  try {
    const legacy = path.join(f.stateRoot, LEGACY_SPOILER_LEDGER_FILE);
    await mkdir(path.dirname(legacy), { recursive: true });
    await writeFile(legacy, JSON.stringify({ format: 'ds1tr-spoiler-integrity', schemaVersion: 1, degraded: false, worlds: { [A]: { status: 'UNSPOILED', recordedAt: '2026-12-01T10:00:00.000Z' } } }));
    const integrity = f.make();
    assert.equal((await integrity.info(A)).status, 'UNKNOWN');
    assert.equal(await integrity.degraded(), true);
    assert.ok((await readdir(path.dirname(legacy))).some((name) => name.includes('.untrusted-')));
    await assert.rejects(readFile(legacy));
  } finally { await f.cleanup(); }
});

test('a replaced key (the old one could not be opened) leaves the old ledger unreadable: degraded, UNKNOWN, never UNSPOILED', async () => {
  const f = await fixture([A], { state: 'ok' });
  const later = await fixture([A], { state: 'replaced', key: randomBytes(32) });
  try {
    await f.make().recordGenerated(B, false);
    await mkdir(path.dirname(later.ledger), { recursive: true });
    await writeFile(later.ledger, await readFile(f.ledger));
    const integrity = later.make();
    assert.equal((await integrity.info(B)).status, 'UNKNOWN');
    assert.equal(await integrity.degraded(), true);
  } finally { await f.cleanup(); await later.cleanup(); }
});

test('a world whose spoilers were stored as readable files becomes UNKNOWN before they are sealed: SPOILED keeps its times, UNKNOWN stays, a failed write blocks the sealing', async () => {
  const f = await fixture();
  try {
    const clock = settableClock('2026-12-01T10:00:00.000Z');
    const integrity = f.make({ now: clock });
    await integrity.recordGenerated(A, false);
    await integrity.recordGenerated(B, false);
    clock.at('2026-12-02T11:00:00.000Z');
    assert.equal((await integrity.reveal(B, 'hints')).ok, true);
    await integrity.recordGenerated(C, true);
    assert.deepEqual([(await integrity.info(A)).status, (await integrity.info(C)).status], ['UNSPOILED', 'UNKNOWN']);
    clock.at('2026-12-03T12:00:00.000Z');
    assert.equal(await integrity.markPlaintextExposed(A), true);
    assert.equal(await integrity.markPlaintextExposed(B), true);
    assert.equal(await integrity.markPlaintextExposed(C), true);
    assert.equal(await integrity.markPlaintextExposed('DS1TR1-NOTRECORDED'), true, 'a world with no record already reads UNKNOWN');
    assert.deepEqual(await integrity.info(A), { status: 'UNKNOWN' }, 'sealing the files does not show that nobody read them');
    const spoiled = await integrity.info(B);
    assert.deepEqual([spoiled.status, spoiled.firstViewedAt], ['SPOILED', '2026-12-02T11:00:00.000Z'], 'an existing SPOILED and its first-view time are kept');
    assert.equal((await integrity.info(C)).status, 'UNKNOWN');
    const record = (await f.read()).worlds[A];
    assert.deepEqual([record.status, record.exposedAt], ['UNKNOWN', '2026-12-03T12:00:00.000Z']);
    // Idempotent, and a regeneration of the same Seed Code does not bring UNSPOILED back.
    assert.equal(await integrity.markPlaintextExposed(A), true);
    await integrity.recordGenerated(A, true);
    assert.equal((await integrity.info(A)).status, 'UNKNOWN');
  } finally { await f.cleanup(); }
});

test('when the downgrade cannot be written, markPlaintextExposed says so (false) and the world still reads UNSPOILED, so the caller leaves its files alone; an unreadable ledger needs no downgrade', async () => {
  const key = randomBytes(32);
  const real = new SpoilerStorage({ state: 'ok', key });
  let failing = false;
  const storage = { state: () => real.state(), available: () => real.available(), vault: () => real.vault(), open: (...a) => real.open(...a), seal: async (...a) => (failing ? false : real.seal(...a)) };
  const f = await fixture([], { key, storage });
  try {
    const integrity = f.make();
    await integrity.recordGenerated(A, false);
    failing = true;
    assert.equal(await integrity.markPlaintextExposed(A), false);
    assert.equal((await integrity.info(A)).status, 'UNSPOILED', 'nothing was recorded, so the world is unchanged (and its files must not be sealed)');
    assert.ok(f.problems.some((message) => /could not be marked UNKNOWN/u.test(message)));
    failing = false;
    assert.equal(await integrity.markPlaintextExposed(A), true);
    assert.equal((await integrity.info(A)).status, 'UNKNOWN');
    // An unreadable ledger reads UNKNOWN for every world: nothing to downgrade.
    await rm(f.ledger, { force: true });
    await mkdir(f.ledger, { recursive: true });
    assert.equal(await f.make().markPlaintextExposed(A), true);
    assert.equal((await f.make().info(A)).status, 'UNKNOWN');
  } finally { await f.cleanup(); }
});
