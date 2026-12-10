import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SpoilerVault, ENVELOPE_MAGIC, looksSealed } from '../../dist/core/spoilerVault.js';
import { SpoilerStorage, awaitKeyHandoff, developmentKey, parseKeyMessage, KEY_MESSAGE_TYPE, DEV_KEY_VARIABLE } from '../../dist/core/spoilerStorage.js';

// The spoiler vault and the protected storage (docs/HINT_SHEET.md, "Protected storage"): AES-256-GCM envelopes bound to a kind and a world, a key that only the desktop shell makes.
const WORLD = 'DS1TR1-AAAAAAAA-BBBBBBBB';
const OTHER_WORLD = 'DS1TR1-CCCCCCCC-DDDDDDDD';
const SECRET = 'Basement Key: Depths / Undead Burg  (spoiler-marker-4f9c)';

test('a sealed text opens again, byte for byte, for every kind', () => {
  const vault = new SpoilerVault(randomBytes(32));
  for (const kind of ['hints', 'fog-connections', 'raw-spoiler', 'fog-host-log']) {
    const opened = vault.open(kind, WORLD, vault.seal(kind, WORLD, SECRET));
    assert.equal(opened.ok, true);
    assert.equal(opened.data.toString('utf8'), SECRET);
  }
  const ledger = vault.open('ledger', '', vault.seal('ledger', '', Buffer.from([0, 1, 2, 255])));
  assert.deepEqual([...ledger.data], [0, 1, 2, 255]);
  assert.equal(vault.open('hints', WORLD, vault.seal('hints', WORLD, '')).data.length, 0, 'an empty text is a valid text');
});

test('the envelope is not readable: no part of the text, the Seed Code or a key shows in it, and it is not base64 or a zip', () => {
  const key = randomBytes(32);
  const vault = new SpoilerVault(key);
  const envelope = vault.seal('hints', WORLD, SECRET.repeat(40));
  const latin = envelope.toString('latin1');
  assert.ok(!latin.includes('Basement') && !latin.includes('spoiler-marker') && !latin.includes(WORLD));
  assert.ok(!envelope.includes(key), 'the master key is not in the file');
  assert.ok(looksSealed(envelope));
  assert.ok(envelope.subarray(0, ENVELOPE_MAGIC.length).equals(ENVELOPE_MAGIC));
  assert.ok(!(envelope.subarray(0, 2).toString('latin1') === 'PK'), 'not a zip');
  // The ciphertext of a repeated text is not repetitive (a stream cipher, not an encoding).
  const body = envelope.subarray(40, envelope.length - 16);
  assert.ok(new Set(body).size > 128);
});

test('every envelope has its own nonce: the same text sealed twice gives different files', () => {
  const vault = new SpoilerVault(randomBytes(32));
  const nonces = new Set();
  const bodies = new Set();
  for (let i = 0; i < 200; i += 1) {
    const envelope = vault.seal('hints', WORLD, SECRET);
    nonces.add(envelope.subarray(14, 26).toString('hex'));
    bodies.add(envelope.toString('hex'));
  }
  assert.equal(nonces.size, 200);
  assert.equal(bodies.size, 200);
});

test('a changed ciphertext byte, a changed tag, a cut file or an appended byte is rejected', () => {
  const vault = new SpoilerVault(randomBytes(32));
  const envelope = vault.seal('hints', WORLD, SECRET);
  for (const index of [20, 30, envelope.length - 17, envelope.length - 16, envelope.length - 1]) {
    const copy = Buffer.from(envelope);
    copy[index] ^= 0x01;
    const result = vault.open('hints', WORLD, copy);
    assert.equal(result.ok, false, `byte ${index}`);
    assert.ok(['authentication', 'wrong-key', 'unsupported', 'malformed'].includes(result.reason));
  }
  assert.equal(vault.open('hints', WORLD, envelope.subarray(0, envelope.length - 1)).ok, false);
  assert.equal(vault.open('hints', WORLD, Buffer.concat([envelope, Buffer.from([0])])).ok, false);
  assert.equal(vault.open('hints', WORLD, Buffer.alloc(0)).reason, 'malformed');
  assert.equal(vault.open('hints', WORLD, Buffer.from('{"format":"plaintext"}')).reason, 'malformed');
});

test('another key cannot open it, and says so without trying to guess', () => {
  const sealed = new SpoilerVault(randomBytes(32)).seal('hints', WORLD, SECRET);
  const result = new SpoilerVault(randomBytes(32)).open('hints', WORLD, sealed);
  assert.deepEqual([result.ok, result.reason], [false, 'wrong-key']);
});

test('an envelope belongs to its kind and its world: swapping it into another world or another kind fails to authenticate', () => {
  const vault = new SpoilerVault(randomBytes(32));
  const hints = vault.seal('hints', WORLD, SECRET);
  assert.equal(vault.open('hints', OTHER_WORLD, hints).reason, 'authentication', 'the hints of another run');
  assert.equal(vault.open('raw-spoiler', WORLD, hints).reason, 'authentication', 'a hint file presented as the raw spoiler');
  assert.equal(vault.open('fog-connections', WORLD, hints).reason, 'authentication');
  assert.equal(vault.open('hints', WORLD.toLowerCase(), hints).ok, false, 'the identity is the canonical Seed Code');
});

test('the ledger has a key of its own: a ledger envelope does not open as a spoiler file and the other way round', () => {
  const vault = new SpoilerVault(randomBytes(32));
  const ledger = vault.seal('ledger', '', '{}');
  const hints = vault.seal('hints', WORLD, '{}');
  assert.equal(vault.open('hints', '', ledger).ok, false);
  assert.equal(vault.open('ledger', '', hints).ok, false);
  assert.notDeepEqual(ledger.subarray(10, 14), hints.subarray(10, 14), 'two key ids: the purposes are separated');
});

test('an unknown version or algorithm is not guessed at', () => {
  const vault = new SpoilerVault(randomBytes(32));
  const envelope = vault.seal('hints', WORLD, SECRET);
  const newer = Buffer.from(envelope); newer[8] = 2;
  const other = Buffer.from(envelope); other[9] = 9;
  assert.equal(vault.open('hints', WORLD, newer).reason, 'unsupported');
  assert.equal(vault.open('hints', WORLD, other).reason, 'unsupported');
});

test('a master key that is not 32 bytes is refused (nothing is derived from a short or empty secret)', () => {
  for (const bad of [Buffer.alloc(0), Buffer.alloc(16), Buffer.alloc(31), Buffer.alloc(33), 'x'.repeat(32), null]) assert.throws(() => new SpoilerVault(bad));
});

async function directory() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-vault-'));
  return { root, cleanup: () => rm(root, { recursive: true, force: true }) };
}

test('storage: a sealed file is written atomically, read back and opened in memory; nothing but the envelope is on disk', async () => {
  const d = await directory();
  try {
    const storage = new SpoilerStorage({ state: 'ok', key: randomBytes(32) });
    const file = path.join(d.root, 'run', 'hints.enc');
    assert.equal(await storage.seal(file, 'hints', WORLD, SECRET), true);
    assert.deepEqual(await readdir(path.join(d.root, 'run')), ['hints.enc'], 'no temporary file is left');
    const opened = await storage.open(file, 'hints', WORLD);
    assert.equal(opened.ok && opened.data.toString('utf8'), SECRET);
    assert.ok(!(await readFile(file)).toString('latin1').includes('Basement'));
    assert.deepEqual((await storage.open(path.join(d.root, 'nope.enc'), 'hints', WORLD)), { ok: false, reason: 'missing' });
    assert.equal((await storage.open(file, 'hints', OTHER_WORLD)).reason, 'authentication');
  } finally { await d.cleanup(); }
});

test('storage without a key: nothing is sealed, nothing is opened and NO file is written (there is no plaintext fallback)', async () => {
  const d = await directory();
  try {
    for (const storage of [new SpoilerStorage({ state: 'unavailable', key: null }), new SpoilerStorage({ state: 'ok', key: Buffer.alloc(5) })]) {
      const file = path.join(d.root, 'hints.enc');
      assert.equal(await storage.seal(file, 'hints', WORLD, SECRET), false);
      assert.deepEqual(await readdir(d.root), [], 'not even an empty file');
      assert.equal(await storage.available(), false);
      assert.equal(await storage.state(), 'unavailable');
      await writeFile(file, 'whatever');
      assert.equal((await storage.open(file, 'hints', WORLD)).reason, 'unavailable');
      await rm(file);
    }
  } finally { await d.cleanup(); }
});

test('storage: when writing fails (the target is a directory, the folder cannot be made) nothing readable is left behind and the answer is false', async () => {
  const d = await directory();
  try {
    const storage = new SpoilerStorage({ state: 'ok', key: randomBytes(32) });
    await mkdir(path.join(d.root, 'hints.enc'));
    assert.equal(await storage.seal(path.join(d.root, 'hints.enc'), 'hints', WORLD, SECRET), false);
    await writeFile(path.join(d.root, 'file'), 'x');
    assert.equal(await storage.seal(path.join(d.root, 'file', 'inside', 'hints.enc'), 'hints', WORLD, SECRET), false);
    for (const name of await readdir(d.root)) assert.ok(!(await readFile(path.join(d.root, name)).catch(() => Buffer.alloc(0))).toString('latin1').includes('Basement'));
    assert.ok(!(await readdir(d.root)).some((name) => name.endsWith('.tmp')), 'the temporary file is removed');
  } finally { await d.cleanup(); }
});

test('the key message of the shell: only a well-formed 32-byte key is accepted, everything else is "unavailable", never a guess', () => {
  const key = randomBytes(32);
  assert.deepEqual(parseKeyMessage({ type: KEY_MESSAGE_TYPE, state: 'new', key: key.toString('base64') }).key, key);
  assert.equal(parseKeyMessage({ type: 'other' }), null);
  assert.equal(parseKeyMessage('shutdown'), null);
  for (const bad of [{ state: 'ok', key: 'AAAA' }, { state: 'ok' }, { state: 'bogus', key: key.toString('base64') }, { state: 'unavailable', key: key.toString('base64') }, { state: 'ok', key: 42 }]) {
    const parsed = parseKeyMessage({ type: KEY_MESSAGE_TYPE, ...bad });
    assert.deepEqual([parsed.state, parsed.key], ['unavailable', null]);
  }
});

test('the key arrives over the IPC channel; a process without one has no shell, and a timeout means no key', async () => {
  const key = randomBytes(32);
  const channel = Object.assign(new EventEmitter(), { send: () => true });
  const waiting = awaitKeyHandoff(channel, {}, null, 5_000);
  channel.emit('message', 'shutdown');
  channel.emit('message', { type: KEY_MESSAGE_TYPE, state: 'ok', key: key.toString('base64') });
  const handoff = await waiting;
  assert.deepEqual([handoff.state, handoff.key.equals(key)], ['ok', true]);
  assert.equal(channel.listenerCount('message'), 0, 'the listener is removed');
  assert.deepEqual((await awaitKeyHandoff(Object.assign(new EventEmitter(), { send: () => true }), {}, null, 20)).state, 'unavailable');
  assert.deepEqual((await awaitKeyHandoff(new EventEmitter(), {}, null)).state, 'unavailable', 'no IPC channel and no development key');
});

test('the development key is honoured only by an unpackaged backend; a packaged build ignores the variable whatever it says', async () => {
  const hex = randomBytes(32).toString('hex');
  const env = { [DEV_KEY_VARIABLE]: hex };
  assert.equal(developmentKey(env, null).key.toString('hex'), hex);
  assert.equal(developmentKey({ [DEV_KEY_VARIABLE]: 'abc' }, null), null);
  assert.equal(developmentKey({ [DEV_KEY_VARIABLE]: hex.toUpperCase() }, undefined).state, 'ok');
  const packaged = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-runtime-'));
  try {
    assert.equal(developmentKey(env, packaged), null, 'a runtime root without build-info is a public build');
    await writeFile(path.join(packaged, 'build-info.json'), JSON.stringify({ schema: 'ds1tr-build-info-1', channel: 'internal' }));
    assert.equal(developmentKey(env, packaged), null, 'an internal packaged build has no development key either');
    assert.deepEqual((await awaitKeyHandoff(new EventEmitter(), env, packaged)).state, 'unavailable');
  } finally { await rm(packaged, { recursive: true, force: true }); }
});
