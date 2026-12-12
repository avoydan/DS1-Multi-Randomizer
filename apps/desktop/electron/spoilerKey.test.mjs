import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { describeKeyState, errnoToken, keyFileOf, keyMessage, prepareInstallationKey, KEY_MESSAGE_TYPE } from '../dist-electron/spoilerKey.js';

// The installation key (docs/HINT_SHEET.md, "Protected storage"): the logic around the wrapping, with a stand-in for `safeStorage`. The real DPAPI is tested in spoilerKeyDpapi.test.mjs.
const pad = Buffer.from('0123456789abcdef');
const fakeStorage = (available = true) => ({
  isEncryptionAvailable: () => available,
  encryptString: (text) => Buffer.concat([Buffer.from('v10'), Buffer.from(text, 'utf8').map((byte, index) => byte ^ pad[index % pad.length])]),
  decryptString: (data) => { if (data.subarray(0, 3).toString() !== 'v10') throw new Error('not ours'); return Buffer.from(data.subarray(3).map((byte, index) => byte ^ pad[index % pad.length])).toString('utf8'); },
});
const directory = async () => { const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-key-')); return { root, file: keyFileOf(root), cleanup: () => rm(root, { recursive: true, force: true }) }; };

test('first start makes a random 32-byte key, stores only its wrapped form and reads it back; the next start opens the same key', async () => {
  const d = await directory();
  try {
    const first = await prepareInstallationKey({ safeStorage: fakeStorage(), keyFile: d.file });
    assert.deepEqual([first.state, first.key.length], ['new', 32]);
    const text = await readFile(d.file, 'utf8');
    for (const form of [first.key.toString('base64'), first.key.toString('hex'), first.key.toString('latin1')]) assert.ok(!text.includes(form), 'the key itself is not in the file');
    assert.equal(JSON.parse(text).protection, 'electron-safeStorage');
    const second = await prepareInstallationKey({ safeStorage: fakeStorage(), keyFile: d.file });
    assert.deepEqual([second.state, second.key.equals(first.key)], ['ok', true]);
    assert.deepEqual(await readdir(path.dirname(d.file)), ['installation-key.json'], 'no temporary file is left');
    const other = await directory();
    const another = await prepareInstallationKey({ safeStorage: fakeStorage(), keyFile: other.file });
    assert.ok(!another.key.equals(first.key), 'every installation has its own random key');
    await other.cleanup();
  } finally { await d.cleanup(); }
});

test('a key that cannot be opened is kept aside and replaced LOUDLY (state "replaced"), never silently regenerated as if nothing were wrong', async () => {
  const d = await directory();
  try {
    const first = await prepareInstallationKey({ safeStorage: fakeStorage(), keyFile: d.file });
    const document = JSON.parse(await readFile(d.file, 'utf8'));
    for (const damage of [
      () => { const w = Buffer.from(document.wrapped, 'base64'); w[3] ^= 0xff; return JSON.stringify({ ...document, wrapped: w.toString('base64') }); },
      () => 'not json at all',
      () => JSON.stringify({ ...document, version: 2 }),
      () => JSON.stringify({ ...document, format: 'other' }),
      () => JSON.stringify({ format: document.format, version: 1, wrapped: fakeStorage().encryptString('short').toString('base64') }),
    ]) {
      await writeFile(d.file, damage());
      const result = await prepareInstallationKey({ safeStorage: fakeStorage(), keyFile: d.file });
      assert.equal(result.state, 'replaced');
      assert.ok(!result.key.equals(first.key));
    }
    assert.ok((await readdir(path.dirname(d.file))).filter((name) => name.includes('.unreadable-')).length >= 1, 'the old file is kept as evidence');
  } finally { await d.cleanup(); }
});

test('an EMPTY key file (a write that never completed, a damaged disk) is not a key: it is kept aside and replaced loudly, and a temporary file left by an interrupted write changes nothing', async () => {
  const d = await directory();
  try {
    await mkdir(path.dirname(d.file), { recursive: true });
    // An interrupted write: the temporary file is all that exists. The final name is only ever made by a rename AFTER the data was written and flushed, so there is no key yet.
    await writeFile(`${d.file}.4242.ab12cd34.tmp`, '{"format":"ds1tr-installation-key","vers');
    const afterInterrupted = await prepareInstallationKey({ safeStorage: fakeStorage(), keyFile: d.file });
    assert.equal(afterInterrupted.state, 'new');
    assert.ok(JSON.parse(await readFile(d.file, 'utf8')).wrapped, 'the final file is whole');
    // An empty final file (never produced by this code, but a disk can): not a key, and not silently "clean".
    await writeFile(d.file, '');
    const afterEmpty = await prepareInstallationKey({ safeStorage: fakeStorage(), keyFile: d.file });
    assert.equal(afterEmpty.state, 'replaced');
    assert.ok(!afterEmpty.key.equals(afterInterrupted.key));
    const names = await readdir(path.dirname(d.file));
    assert.ok(names.some((name) => name.includes('.unreadable-')), 'the empty file is kept as evidence');
    assert.ok(names.includes('installation-key.json.4242.ab12cd34.tmp'), 'the leftover of the interrupted write is not deleted either');
    // While a write is in progress the final name never shows partial content: a reader sees the old key or the new one, never half.
    await rm(d.file);
    const reads = [];
    const racing = prepareInstallationKey({ safeStorage: fakeStorage(), keyFile: d.file });
    for (let i = 0; i < 50; i += 1) reads.push(readFile(d.file, 'utf8').then((text) => text, () => null));
    await racing;
    for (const text of await Promise.all(reads)) if (text !== null) assert.ok(text.length > 100 && JSON.parse(text).format === 'ds1tr-installation-key', 'a reader never sees a partial file');
  } finally { await d.cleanup(); }
});

test('without DPAPI there is no key at all (and no file): nothing is sealed, and nothing falls back to a weaker protection', async () => {
  const d = await directory();
  try {
    assert.deepEqual(await prepareInstallationKey({ safeStorage: fakeStorage(false), keyFile: d.file }), { state: 'unavailable', key: null, reason: 'encryption-not-available' });
    assert.deepEqual(await readdir(d.root), []);
    const throwing = { isEncryptionAvailable: () => { throw new Error('boom'); }, encryptString: () => Buffer.alloc(0), decryptString: () => '' };
    assert.deepEqual(await prepareInstallationKey({ safeStorage: throwing, keyFile: d.file }), { state: 'unavailable', key: null, reason: 'encryption-check-failed' });
  } finally { await d.cleanup(); }
});

test('a key that cannot be kept is not used (data sealed with it could not be opened after a restart)', async () => {
  const d = await directory();
  try {
    // The key folder cannot be created: a file sits where the folder would go.
    await writeFile(path.join(d.root, 'keys'), 'in the way');
    assert.equal((await prepareInstallationKey({ safeStorage: fakeStorage(), keyFile: d.file })).state, 'unavailable');
    // Wrapping fails.
    const broken = { ...fakeStorage(), encryptString: () => { throw new Error('no space'); } };
    const e = await directory();
    assert.equal((await prepareInstallationKey({ safeStorage: broken, keyFile: e.file })).state, 'unavailable');
    await e.cleanup();
    // The wrapped key does not read back as the key that was made.
    const lossy = { ...fakeStorage(), decryptString: () => Buffer.alloc(32, 7).toString('base64') };
    const g = await directory();
    assert.equal((await prepareInstallationKey({ safeStorage: lossy, keyFile: g.file })).state, 'unavailable');
    await g.cleanup();
  } finally { await d.cleanup(); }
});

test('the message to the backend carries the key only when there is one, and says so in a fixed shape', () => {
  const key = Buffer.alloc(32, 9);
  assert.deepEqual(keyMessage({ state: 'new', key }), { type: KEY_MESSAGE_TYPE, state: 'new', key: key.toString('base64') });
  assert.deepEqual(keyMessage({ state: 'unavailable', key: null }), { type: KEY_MESSAGE_TYPE, state: 'unavailable' });
  assert.deepEqual(keyMessage({ state: 'ok', key: null }), { type: KEY_MESSAGE_TYPE, state: 'unavailable' }, 'a state without a key is "unavailable"');
});

test('main.ts hands the key over IPC only: not as an argument, not through the environment, not into a log, and a development key variable is not passed on', async () => {
  const main = await readFile(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/u, '$1')), 'main.ts'), 'utf8');
  assert.match(main, /child\.postMessage\(keyMessage\(key\)\)/u);
  assert.match(main, /delete inherited\.DS1TR_DEV_SPOILER_KEY;/u);
  assert.doesNotMatch(main, /DS1TR_SPOILER_KEY\b|key\.key\.toString|\.toString\('hex'\)/u);
  const spawnCall = main.slice(main.indexOf('const child = utilityProcess.fork('), main.indexOf('const forkReturnedMs'));
  assert.doesNotMatch(spawnCall, /key/iu.exec('') ? /x^/u : /\bkey\.key\b|spoilerKey\(/u, 'the spawn call does not take the key');
  assert.doesNotMatch(main.slice(main.indexOf("desktopLog.write('info', `spoiler storage key"), main.indexOf("desktopLog.write('info', `spoiler storage key") + 80), /\.key\b/u, 'only the state is logged');
});

test('when there is no key the reason is a safe code: the step and the error code, never the key, a path, a message or any file content', async () => {
  const d = await directory();
  try {
    // The key folder cannot be made: a file sits where it would go.
    await writeFile(path.join(d.root, 'keys'), 'in the way');
    const write = await prepareInstallationKey({ safeStorage: fakeStorage(), keyFile: d.file });
    assert.equal(write.state, 'unavailable');
    assert.match(write.reason, /^key-not-saved:write:[A-Z0-9_]+$/u);
    const e = await directory();
    const wrap = await prepareInstallationKey({ safeStorage: { ...fakeStorage(), encryptString: () => { throw Object.assign(new Error(`secret ${e.root}`), { code: 'EACCES' }); } }, keyFile: e.file });
    assert.equal(wrap.reason, 'key-not-saved:wrap:EACCES');
    const noMessage = await prepareInstallationKey({ safeStorage: { ...fakeStorage(), encryptString: () => { throw new Error(`secret ${e.root}`); } }, keyFile: e.file });
    assert.equal(noMessage.reason, 'key-not-saved:wrap:ERROR', 'an error without a code gives no text at all');
    const lossy = await prepareInstallationKey({ safeStorage: { ...fakeStorage(), decryptString: () => Buffer.alloc(32, 7).toString('base64') }, keyFile: e.file });
    assert.equal(lossy.reason, 'key-not-saved:verify:MISMATCH');
    await e.cleanup();
    // A key file that cannot be read for a reason other than "not there" (a directory in its place).
    const g = await directory();
    await mkdir(g.file, { recursive: true });
    const unreadable = await prepareInstallationKey({ safeStorage: fakeStorage(), keyFile: g.file });
    assert.match(unreadable.reason, /^key-file-unreadable:[A-Z0-9_]+$/u);
    await g.cleanup();
    // The log line: the state, plus the reason only when there is no key.
    assert.equal(describeKeyState({ state: 'unavailable', key: null, reason: 'key-not-saved:write:EPERM' }), 'unavailable (key-not-saved:write:EPERM)');
    assert.equal(describeKeyState({ state: 'unavailable', key: null }), 'unavailable');
    assert.equal(describeKeyState({ state: 'new', key: Buffer.alloc(32, 1), reason: 'ignored' }), 'new');
    assert.equal(errnoToken(Object.assign(new Error('x'), { code: 'EPERM' })), 'EPERM');
    assert.equal(errnoToken(Object.assign(new Error('x'), { code: 'C:\\secret\\path' })), 'ERROR');
    for (const result of [write, wrap, noMessage, lossy, unreadable]) assert.doesNotMatch(result.reason, /[\\/]|secret|=/u);
  } finally { await d.cleanup(); }
});

