import assert from 'node:assert/strict';
import test from 'node:test';
import { migrateSettings, normalizeGamePath } from '../dist-electron/settings.js';

test('an old settings file with a Fog data folder is migrated: the folder is dropped, the file is marked for rewriting', () => {
  assert.deepEqual(migrateSettings({ fogDataRoot: 'C:\\Users\\x\\fog-data' }), { settings: {}, changed: true });
  assert.deepEqual(migrateSettings({ fogDataRoot: 'C:\\fog', gamePath: 'D:\\Games\\DSR' }), { settings: { gamePath: 'D:\\Games\\DSR' }, changed: true });
});

test('a current settings file is left alone; malformed content is discarded', () => {
  assert.deepEqual(migrateSettings({ gamePath: 'D:\\Games\\DSR' }), { settings: { gamePath: 'D:\\Games\\DSR' }, changed: false });
  assert.deepEqual(migrateSettings({}), { settings: {}, changed: false });
  assert.deepEqual(migrateSettings(null), { settings: {}, changed: false });
  assert.deepEqual(migrateSettings(['x']), { settings: {}, changed: false });
  assert.deepEqual(migrateSettings({ gamePath: 7, extra: true }), { settings: {}, changed: true });
});

test('Skill Issue Mode is the only local convenience: it defaults off, a saved boolean survives, anything else is discarded', () => {
  assert.deepEqual(migrateSettings({}), { settings: {}, changed: false });
  assert.deepEqual(migrateSettings({ skillIssueMode: true }), { settings: { skillIssueMode: true }, changed: false });
  assert.deepEqual(migrateSettings({ skillIssueMode: false }), { settings: { skillIssueMode: false }, changed: false });
  assert.deepEqual(migrateSettings({ skillIssueMode: 'yes' }), { settings: {}, changed: true });
});

test('the removed free-cursor settings of an old file are ignored without an error and without rewriting the file', () => {
  // An old settings.json (written by a build that still had the feature) is read normally: the keys are dropped from the result, nothing throws,
  // and they are NOT a reason to rewrite the person's file (changed stays false); they vanish whenever the file is saved for another reason.
  assert.deepEqual(migrateSettings({ freeCursorInMenus: true }), { settings: {}, changed: false });
  assert.deepEqual(migrateSettings({ freeCursorInMenus: true, freeCursorShortcut: 'Ctrl+Shift+F8' }), { settings: {}, changed: false });
  assert.deepEqual(migrateSettings({ freeCursorInMenus: 'garbage', freeCursorShortcut: 7 }), { settings: {}, changed: false });
  assert.deepEqual(
    migrateSettings({ gamePath: 'D:\\Games\\DSR', skillIssueMode: true, freeCursorInMenus: true, freeCursorShortcut: 'F10' }),
    { settings: { gamePath: 'D:\\Games\\DSR', skillIssueMode: true }, changed: false },
  );
  // Another unknown key still marks the file for rewriting, exactly as before.
  assert.deepEqual(migrateSettings({ freeCursorInMenus: true, somethingElse: 1 }), { settings: {}, changed: true });
});

test('a chosen game folder is stored in one canonical form; anything that is not an absolute folder is not remembered', () => {
  assert.equal(normalizeGamePath('D:/Games/Dark Souls Remastered/'), String.raw`D:\Games\Dark Souls Remastered`);
  assert.equal(normalizeGamePath(String.raw`  C:\Games\DSR\\ `), String.raw`C:\Games\DSR`);
  assert.equal(normalizeGamePath(String.raw`\\nas\games\DSR`), String.raw`\\nas\games\DSR`);
  for (const bad of ['', '   ', 'games/DSR', '.', 'C:', 'C:\\', 7, null, undefined, {}]) assert.equal(normalizeGamePath(bad), null, String(bad));
  // The remembered value survives a settings round trip untouched.
  assert.deepEqual(migrateSettings({ gamePath: normalizeGamePath('D:/Games/DSR') }), { settings: { gamePath: String.raw`D:\Games\DSR` }, changed: false });
});
