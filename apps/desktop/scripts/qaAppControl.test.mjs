// The controlled close that the QA drivers share (qaAppControl.mjs), on tiny synthetic Node processes (a sleeping `node -e`, never the application), on a fake WebSocket, and on the text of
// packagedStorageQa.mjs (a script with side effects at import time, so its rules are pinned the way qaRun.test.mjs pins its anchors).
// Every synthetic process is started by a test and ended by that test, by its own id, in `finally`.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CloseBlockedError, closeControlled } from './qaAppControl.mjs';
import { spawnDetachedProcess as launchDetached } from './qaLaunchGate.mjs';
import { cdpClose } from './qaStartClose.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const sleeper = () => launchDetached(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const end = (handle) => { try { process.kill(handle.pid); } catch { /* already gone */ } };

test('a controlled close that the application obeys: asked and closed, nothing was killed by the driver', async () => {
  const handle = sleeper();
  try {
    const result = await closeControlled({ handle, browserSocket: async () => 'ws://x', ask: async () => { setTimeout(() => end(handle), 100); return true; }, limitMs: 5_000 });
    assert.equal(result.asked, true);
    assert.equal(result.closed, true);
  } finally { end(handle); }
});

test('an application that does not end is NOT killed: closed is false, the process is still alive, the driver may leave it', async () => {
  const handle = sleeper();
  try {
    const result = await closeControlled({ handle, browserSocket: async () => 'ws://x', ask: async () => true, limitMs: 400 });
    assert.equal(result.asked, true);
    assert.equal(result.closed, false);
    assert.equal(alive(handle.pid), true, 'the library never kills');
    assert.equal(handle.exitCode(), null);
    assert.match(new CloseBlockedError(handle.pid, 400).message, new RegExp(`process ${handle.pid}`, 'u'));
  } finally { end(handle); }
});

test('a request that cannot be made is "not asked"; the process is still judged by its own end', async () => {
  const handle = sleeper();
  try {
    const failing = await closeControlled({ handle, browserSocket: async () => { throw new Error('no endpoint'); }, ask: async () => true, limitMs: 300 });
    assert.equal(failing.asked, false);
    assert.equal(failing.closed, false);
  } finally { end(handle); }
});

/** A WebSocket that does what a scripted browser does: events in order, after the constructor. */
const fakeSocket = (script) => class {
  constructor() { this.sent = []; queueMicrotask(() => script(this)); }
  send(data) { this.sent.push(data); }
  close() {}
};

test('cdpClose: a reset AFTER the request was sent is a delivered close (the real browser quits and resets the connection); an error BEFORE it is not', async () => {
  assert.equal(await cdpClose('ws://x', fakeSocket((s) => { s.onopen(); s.onerror(); s.onclose(); })), true, 'error after send (seen with the real application)');
  assert.equal(await cdpClose('ws://x', fakeSocket((s) => { s.onopen(); s.onclose(); })), true);
  assert.equal(await cdpClose('ws://x', fakeSocket((s) => { s.onopen(); s.onmessage({ data: '{}' }); })), true);
  assert.equal(await cdpClose('ws://x', fakeSocket((s) => { s.onerror(); s.onclose(); })), false, 'refused before the request');
  assert.equal(await cdpClose('ws://x', fakeSocket((s) => { s.onclose(); })), false, 'closed before the request');
});

test('packagedStorageQa.mjs starts the application through the launch gate only, never kills it, and leaves an unfinished application as it is with an incident of the gate', async () => {
  const text = await readFile(path.join(here, 'packagedStorageQa.mjs'), 'utf8');
  const code = text.split('\n').filter((line) => !line.trimStart().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /taskkill/u, 'no forced end of a process tree');
  assert.doesNotMatch(code, /detached:\s*false/u);
  assert.doesNotMatch(code, /\.kill\(/u);
  assert.match(code, /const gate = productionLaunchGate\(\);/u);
  assert.match(code, /await gate\.launch\(\{ tool: 'packaged-storage-qa', executable, userData, logFolder: runFolder, reuseUserData: true/u, 'the restart of the same data is a start through the gate too');
  assert.doesNotMatch(code, /node:child_process|remote-debugging-port|Math\.random/u, 'it creates no process and picks no debugging port');
  assert.match(code, /closeControlled\(/u);
  // every attempt is concluded on the gate's ledger: after a confirmed end, or as NOT complete with the incident that names it
  assert.match(code, /describeBackendStop\(facts\)/u, 'a backend that was ended by force is a failed check');
  assert.match(code, /await waitForEnd\(\{ io, userData, connection, pids \}\)/u);
  assert.match(code, /await gate\.conclude\(child, \{\s*complete,/u);
  assert.match(code, /await gate\.conclude\(running, \{\s*complete: false,/u);
  assert.doesNotMatch(code, /openIncident\(/u, 'the incident of an attempt is the gate\'s: it names the attempt, which is what later releases it');
  assert.match(code, /running\.unref\(\)/u);
  // abort (time limit, SIGINT, a crash) leaves the application for inspection before it concludes the run
  assert.match(code, /async function abort[\s\S]*?leaveForInspection\([\s\S]*?await conclude\(status/u);
  assert.match(code, /incidentsFolder\s*\}\)/u, 'the run lock still refuses while an incident is open');
});
