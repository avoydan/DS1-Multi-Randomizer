import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_GENERATION_SETTINGS } from '@ds1tr/contracts';
import { acceptedFogAttempt, fogConnectionsForEntry, fogHintsStateFor, fogHostLogFor, persistFogConnections, readSealedFogConnections } from '../../dist/core/fogConnectionsStore.js';
import { testStorage } from './storageForTests.mjs';

// World / Fog hint data (docs/HINT_SHEET.md): the connection list of the ACCEPTED Fog attempt is sealed next to the run (encrypted, bound to the world), never in the package; a rejected attempt is never read.
const storage = testStorage();
const open = async (folder) => readSealedFogConnections(path.join(folder, 'fog-connections.enc'), storage, 'DS1TR1-AAAA-BBBB');
const gate = (area, id, text = null) => ({ area, id, text });
const host = (connections) => JSON.stringify({ format: 'ds1tr-fog-connections', schemaVersion: 1, connections });
const connection = (from, to, extra = {}) => ({ from, to, twoWay: true, fixed: false, ...extra });
const source = (attempts) => ({ seedCode: 'DS1TR1-AAAA-BBBB', profile: 'ds1tr-gen-v7', appVersion: '1.1.0', attempts });

async function runFolder(root) {
  const folder = await mkdtemp(path.join(root, 'run-'));
  await mkdir(path.join(folder, 'combined-0', 'seed_x'), { recursive: true });
  return folder;
}
async function attempt(folder, combined, fog, connections) {
  const directory = path.join(folder, `fog-${combined}-${fog}`);
  await mkdir(path.join(directory, 'game'), { recursive: true });
  await writeFile(path.join(directory, 'foghost.log'), `log ${combined}-${fog}\n`);
  if (connections) await writeFile(path.join(directory, 'fog-connections.json'), connections);
  return directory;
}
const entryFor = (folder, overrides = {}) => ({
  id: 'e1', createdAt: '2026-12-01T10:00:00.000Z', seedCode: 'DS1TR1-AAAA-BBBB', profile: 'ds1tr-gen-v7', masterSeed: 'm', settings: structuredClone(DEFAULT_GENERATION_SETTINGS),
  status: 'generated', packagePath: path.join(folder, 'fog-0-2', 'game'), manifestPath: path.join(folder, 'fog-0-2', 'game', 'run-manifest.json'), spoilerPath: null, ...overrides,
});

test('the accepted attempt is the last one that succeeded', () => {
  assert.deepEqual(acceptedFogAttempt([{ combinedAttempt: 0, fogAttempt: 0, result: 'FOG_SEED_UNSOLVABLE' }, { combinedAttempt: 0, fogAttempt: 1, result: 'success' }]), { combinedAttempt: 0, fogAttempt: 1, result: 'success' });
  assert.equal(acceptedFogAttempt([{ combinedAttempt: 0, fogAttempt: 0, result: 'FOG_SEED_UNSOLVABLE' }]), null);
  assert.equal(acceptedFogAttempt([]), null);
});

test('rejected attempts 0 and 1 and accepted attempt 2: the stored list is that of attempt 2 and nothing of the rejected ones', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-fogstore-'));
  try {
    const folder = await runFolder(root);
    await attempt(folder, 0, 0, host([connection(gate('rejected_zero', 'o0_0'), gate('rejected_zero_b', 'o0_1'))]));
    await attempt(folder, 0, 1, host([connection(gate('rejected_one', 'o1_0'), gate('rejected_one_b', 'o1_1'))]));
    await attempt(folder, 0, 2, host([connection(gate('depths', 'o1400_0000', 'To Gaping Dragon'), gate('depths_gaping', 'o1400_0001', 'From Depths'), { fixed: false })]));
    const attempts = [
      { combinedAttempt: 0, fogAttempt: 0, result: 'FOG_SEED_UNSOLVABLE' }, { combinedAttempt: 0, fogAttempt: 1, result: 'FOG_SEED_UNSOLVABLE' }, { combinedAttempt: 0, fogAttempt: 2, result: 'success' },
    ];
    const target = await persistFogConnections(folder, source(attempts), storage);
    assert.equal(target, path.join(folder, 'fog-connections.enc'));
    const bytes = (await readFile(target)).toString('latin1');
    assert.ok(!bytes.includes('depths') && !bytes.includes('ds1tr-fog-connections'), 'the stored list is sealed, not text');
    const stored = await open(folder);
    assert.equal(stored.kind, 'ok');
    const document = stored.value;
    assert.ok(!JSON.stringify(document).includes('rejected_zero') && !JSON.stringify(document).includes('rejected_one'), 'a rejected attempt must not leak into the stored list');
    assert.equal(document.format, 'ds1tr-fog-connections');
    assert.deepEqual(document.acceptedAttempt, { combinedAttempt: 0, fogAttempt: 2 });
    assert.equal(document.connections.length, 1);
    assert.equal(document.connections[0].from.area, 'depths');
    assert.equal(document.seedCode, 'DS1TR1-AAAA-BBBB');
    // The stored list is what a history entry reads back.
    const read = await fogConnectionsForEntry(entryFor(folder), root, storage);
    assert.deepEqual(read, { kind: 'ok', value: document });
    assert.ok(!(await readdir(folder)).includes('fog-connections.json'), 'no plaintext copy at run level');
    assert.equal(await fogHintsStateFor(entryFor(folder), root), 'available');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the same inputs give the same list, sealed under a fresh nonce each time, and the file is the run folder, not the package', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-fogstore-'));
  try {
    const folder = await runFolder(root);
    await attempt(folder, 0, 0, host([connection(gate('a', 'g1'), gate('b', 'g2'))]));
    const attempts = [{ combinedAttempt: 0, fogAttempt: 0, result: 'success' }];
    const target = await persistFogConnections(folder, source(attempts), storage);
    const firstFile = await readFile(target);
    const first = await open(folder);
    await persistFogConnections(folder, source(attempts), storage);
    const secondFile = await readFile(target);
    const second = await open(folder);
    assert.deepEqual(first, second, 'the same list');
    assert.notEqual(firstFile.toString('hex'), secondFile.toString('hex'), 'a new nonce: the ciphertext is not repeatable (it does not take part in any digest)');
    assert.deepEqual(await readdir(path.join(folder, 'fog-0-0', 'game')), [], 'nothing is written into the staging folder that becomes the package');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('no accepted attempt, a missing list or a list that is not the format give nothing (generation is unaffected)', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-fogstore-'));
  try {
    const folder = await runFolder(root);
    await attempt(folder, 0, 0, null);
    assert.equal(await persistFogConnections(folder, source([{ combinedAttempt: 0, fogAttempt: 0, result: 'success' }]), storage), null, 'host from before the list existed');
    await attempt(folder, 0, 1, '{"format":"something-else","schemaVersion":1,"connections":[]}');
    assert.equal(await persistFogConnections(folder, source([{ combinedAttempt: 0, fogAttempt: 1, result: 'success' }]), storage), null);
    await attempt(folder, 0, 2, '{"format":"ds1tr-fog-connections","schemaVersion":1,"connections":[{"from":1}]}');
    assert.equal(await persistFogConnections(folder, source([{ combinedAttempt: 0, fogAttempt: 2, result: 'success' }]), storage), null, 'malformed records are not trusted');
    await attempt(folder, 0, 3, '{not json');
    assert.equal(await persistFogConnections(folder, source([{ combinedAttempt: 0, fogAttempt: 3, result: 'success' }]), storage), null);
    assert.equal(await persistFogConnections(folder, source([{ combinedAttempt: 0, fogAttempt: 3, result: 'FOG_SEED_UNSOLVABLE' }]), storage), null, 'no accepted attempt');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('an older world has no Fog connection data: unavailable, nothing is made up; a world without Fog is disabled', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-fogstore-'));
  try {
    const folder = await runFolder(root);
    await attempt(folder, 0, 2, null);
    const older = entryFor(folder);
    assert.deepEqual(await fogConnectionsForEntry(older, root, storage), { kind: 'none' });
    assert.equal(await fogHintsStateFor(older, root), 'unavailable');
    const settings = structuredClone(DEFAULT_GENERATION_SETTINGS);
    settings.fog.enabled = false;
    const noFog = entryFor(folder, { settings });
    assert.equal(await fogHintsStateFor(noFog, root), 'disabled');
    assert.deepEqual(await fogConnectionsForEntry(noFog, root, storage), { kind: 'none' });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the plaintext list of the host (or of an earlier version) is never served: only the sealed file is, and a damaged, swapped or key-less one is unreadable', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-fogstore-'));
  try {
    const folder = await runFolder(root);
    await attempt(folder, 0, 2, host([connection(gate('a', 'g1'), gate('b', 'g2'), { twoWay: false })]));
    await writeFile(path.join(folder, 'fog-connections.json'), '{}');
    assert.deepEqual(await fogConnectionsForEntry(entryFor(folder), root, storage), { kind: 'none' }, 'the transient host file is not a hint source');
    assert.equal(await fogHintsStateFor(entryFor(folder), root), 'unavailable');
    await persistFogConnections(folder, source([{ combinedAttempt: 0, fogAttempt: 2, result: 'success' }]), storage);
    const found = await fogConnectionsForEntry(entryFor(folder), root, storage);
    assert.equal(found.value.connections.length, 1);
    assert.deepEqual(found.value.acceptedAttempt, { combinedAttempt: 0, fogAttempt: 2 });
    assert.equal(await fogHintsStateFor(entryFor(folder), root), 'available');
    assert.equal((await fogConnectionsForEntry(entryFor(folder, { seedCode: 'DS1TR1-OTHER-WORLD' }), root, storage)).kind, 'unreadable', 'the list of another world');
    assert.equal((await fogConnectionsForEntry(entryFor(folder), root, testStorage())).kind, 'unreadable', 'another key');
    assert.equal((await fogConnectionsForEntry(entryFor(folder), root, testStorage({ state: 'unavailable', key: null }))).kind, 'unreadable', 'no key');
    const sealed = await readFile(path.join(folder, 'fog-connections.enc'));
    await writeFile(path.join(folder, 'fog-connections.enc'), Buffer.from(sealed.subarray(0, sealed.length - 4)));
    assert.equal((await fogConnectionsForEntry(entryFor(folder), root, storage)).kind, 'unreadable', 'a cut file');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the sealed FogHost log is found only in the attempt folder of the package and only while it exists', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-fogstore-'));
  try {
    const folder = await runFolder(root);
    await attempt(folder, 0, 2, null);
    assert.equal(await fogHostLogFor(entryFor(folder), root), null, 'the plaintext log is not an artifact');
    await writeFile(path.join(folder, 'fog-0-2', 'foghost.log.enc'), 'sealed');
    assert.equal(await fogHostLogFor(entryFor(folder), root), path.join(folder, 'fog-0-2', 'foghost.log.enc'));
    await rm(path.join(folder, 'fog-0-2', 'foghost.log.enc'));
    assert.equal(await fogHostLogFor(entryFor(folder), root), null);
    assert.equal(await fogHostLogFor(entryFor(folder, { packagePath: path.join(folder, 'combined-0', 'seed_x') }), root), null, 'a package that is not a Fog attempt has no host log');
  } finally { await rm(root, { recursive: true, force: true }); }
});
