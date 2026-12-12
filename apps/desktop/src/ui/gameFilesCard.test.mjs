import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// The "Original game files" card and its one new Electron call (docs/GAME_REFERENCE.md). Source pins: the renderer cannot choose the Steam URL,
// the click is never a confirmation, and the dead end "Restore recommended but refused" stays removed.
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const main = read('../../electron/main.ts');
const preload = read('../../electron/preload.cts');
const card = read('./GameFilesCard.tsx');
const app = read('../App.tsx');
const readiness = read('../Readiness.tsx');

test('Verify in Steam is one fixed IPC with a fixed URL and no argument from the renderer', () => {
  assert.match(main, /ipcMain\.handle\('game:verify-in-steam', async \(\) => \{/);
  assert.match(main, /shell\.openExternal\('steam:\/\/validate\/570940'\)/);
  assert.match(preload, /verifyGameInSteam: \(\): Promise<\{ ok: boolean \}> => ipcRenderer\.invoke\('game:verify-in-steam'\)/);
  assert.equal((main.match(/steam:\/\/validate/g) ?? []).length, 1, 'the URL exists in one place only');
});

test('clicking Verify in Steam never confirms anything: it only shows the note, the files are compared again on Check files', () => {
  const handler = card.slice(card.indexOf('const verifyInSteam'), card.indexOf('const openDialog'));
  assert.doesNotMatch(handler, /recreateSnapshot|importPristine|onChanged/);
  assert.match(handler, /setSteamNote/);
});

test('a restore point from unverifiable files needs the ticked confirmation; only then the request carries userConfirmed', () => {
  assert.match(card, /confirmDisabled=\{report\.recreate\.mode === 'confirmation' && !agree\}/);
  assert.match(card, /api\.recreateSnapshot\(gamePath, report\.recreate\.mode === 'confirmation'\)/);
  assert.match(readiness, /api\.importPristine\(path\)/, 'the automatic save never passes a confirmation');
});

test('Generate and Apply are closed by an unverified, mismatching or unsupported restore point, and the old dead end is gone', () => {
  assert.match(app, /snapshotTrust\?\.verdict === 'mismatch' \|\| snapshotTrust\?\.level === 'unverified' \|\| snapshotTrust\?\.generation === 'unsupported'/);
  assert.match(app, /deriveRunPhase\(\{[^}]*snapshotBlocked/);
  assert.doesNotMatch(app, /gameState\?\.state === 'version-changed' && <div className="run-actions">/);
  assert.doesNotMatch(app, /api\.importPristine/, 'Check again no longer asks for a second snapshot');
});

test('the card is placed in Your game and the Readiness status explains every blocked case', () => {
  assert.match(app, /<GameFilesCard[\s\S]*onRestore=\{\(\) => void restore\(\)\}/);
  for (const kind of ['needsRestorePoint', 'snapshotMismatch', 'snapshotUnverified', 'unsupportedVersion', 'snapshotProblem']) assert.match(readiness, new RegExp(kind));
});
