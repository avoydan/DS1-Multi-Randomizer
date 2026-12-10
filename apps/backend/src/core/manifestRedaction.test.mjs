import assert from 'node:assert/strict';
import test from 'node:test';
import { manifestTextWithoutPlacementAreas, withoutPlacementAreas } from '../../dist/core/manifestRedaction.js';

// The manifest is shown by Diagnostics, the manifest artifact and the support bundle without the spoiler confirmation (docs/HINT_SHEET.md), so the area of each key never reaches them.
const manifest = () => ({
  appVersion: '1.1.0', attempts: [{ combinedAttempt: 0, fogAttempt: 0, result: 'success' }],
  keyPlacement: { mode: 'shuffled', summary: { movableKeys: ['annex_key'], keysMoved: 16, completable: true, keyAreas: { annex_key: 'anorlondo_building' } } },
  options: { items: { enabled: true } },
});

test('the area of every key is taken out of a copy and everything else stays', () => {
  const original = manifest();
  const shown = withoutPlacementAreas(original);
  assert.equal(shown.keyPlacement.summary.keyAreas, undefined);
  assert.deepEqual(shown.keyPlacement.summary.movableKeys, ['annex_key']);
  assert.equal(shown.keyPlacement.summary.keysMoved, 16);
  assert.deepEqual(shown.attempts, original.attempts);
  assert.deepEqual(shown.options, original.options);
});

test('the original is never changed (the manifest on disk belongs to the world)', () => {
  const original = manifest();
  withoutPlacementAreas(original);
  assert.deepEqual(original, manifest());
});

test('the field is removed wherever it sits, in arrays and in nested objects', () => {
  const shown = withoutPlacementAreas({ a: [{ keyAreas: { x: 1 }, keep: 1 }], b: { c: { keyAreas: 2, keep: 3 } } });
  assert.deepEqual(shown, { a: [{ keep: 1 }], b: { c: { keep: 3 } } });
});

test('empty and non-object values pass through', () => {
  assert.equal(withoutPlacementAreas(null), null);
  assert.equal(withoutPlacementAreas(undefined), undefined);
  assert.equal(withoutPlacementAreas('text'), 'text');
  assert.equal(withoutPlacementAreas(3), 3);
});

test('a manifest text is shown re-serialized without the areas; a file that is not JSON is not shown', () => {
  const text = manifestTextWithoutPlacementAreas(JSON.stringify(manifest()));
  assert.ok(text !== null && !text.includes('keyAreas') && !text.includes('anorlondo_building') && text.includes('"keysMoved": 16'));
  assert.equal(manifestTextWithoutPlacementAreas('not json {'), null);
});
