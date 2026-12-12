import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { parentChannel } from '../../dist/core/parentChannel.js';
import { awaitKeyHandoff, KEY_MESSAGE_TYPE } from '../../dist/core/spoilerStorage.js';

/** The parent port of an Electron utility process, as far as the backend uses it: messages arrive wrapped in an event. */
function fakeParentPort() {
  const port = Object.assign(new EventEmitter(), { posted: [], postMessage(message) { port.posted.push(message); } });
  return port;
}

test('a process without a parent port is its own channel: Node IPC when it has one, no shell when it has none', () => {
  const plain = new EventEmitter();
  assert.equal(parentChannel(plain), plain);
  const withIpc = Object.assign(new EventEmitter(), { send: () => true });
  assert.equal(parentChannel(withIpc), withIpc);
  for (const notAPort of [null, 'port', {}, { on: () => undefined }]) {
    const proc = Object.assign(new EventEmitter(), { parentPort: notAPort });
    assert.equal(parentChannel(proc), proc, 'something that is not a parent port is ignored');
  }
});

test('in a utility process the channel is the parent port: the message is unwrapped from its event, and a removed listener is really removed', () => {
  const port = fakeParentPort();
  const channel = parentChannel(Object.assign(new EventEmitter(), { parentPort: port }));
  assert.equal(typeof channel.send, 'function', 'a shell is present');
  const seen = [];
  const listener = (message) => seen.push(message);
  channel.on('message', listener);
  port.emit('message', { data: 'shutdown' });
  port.emit('message', { data: { type: 'x', n: 1 } });
  assert.deepEqual(seen, ['shutdown', { type: 'x', n: 1 }]);
  channel.off('message', listener);
  assert.equal(port.listenerCount('message'), 0);
  port.emit('message', { data: 'late' });
  assert.equal(seen.length, 2);
  channel.send({ hello: 1 });
  assert.deepEqual(port.posted, [{ hello: 1 }]);
});

test('the installation key arrives over the parent port, and the shutdown listener keeps working after the key listener is gone', async () => {
  const port = fakeParentPort();
  const channel = parentChannel(Object.assign(new EventEmitter(), { parentPort: port }));
  const key = randomBytes(32);
  const waiting = awaitKeyHandoff(channel, {}, null, 5_000);
  let shutdown = 0;
  channel.on('message', (message) => { if (message === 'shutdown') shutdown += 1; });
  port.emit('message', { data: { type: KEY_MESSAGE_TYPE, state: 'ok', key: key.toString('base64') } });
  const handoff = await waiting;
  assert.deepEqual([handoff.state, handoff.key.equals(key)], ['ok', true]);
  assert.equal(port.listenerCount('message'), 1, 'only the shutdown listener is left');
  port.emit('message', { data: 'shutdown' });
  assert.equal(shutdown, 1);
});
