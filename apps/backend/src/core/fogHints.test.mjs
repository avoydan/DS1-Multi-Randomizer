import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_FOG_FILTER, areaLabel, filterFogConnections, fogAreaHints, fogArrow, gateLabel, isFogConnectionsDocument, searchFogAreaHints, searchFogConnections, searchKey,
} from '@ds1tr/contracts';

// World / Fog hint helpers (docs/HINT_SHEET.md): filters, the area-level view, search that ignores spaces and underscores. Pure functions over the persisted records.
const gate = (area, id = null, text = null) => ({ area, id, text });
const record = (from, to, extra = {}) => ({ from, to, twoWay: true, fixed: false, ...extra });
const records = [
  record(gate('anorlondo_main', 'o2500_0000', 'To Ornstein'), gate('depths', 'o1400_0000', 'From Depths')),
  record(gate('blighttown', 'o1500_0000', null), gate('burg_start', 'o1000_0001', 'Back door'), { twoWay: false }),
  record(gate('asylum', 'o8900_0000', 'Fixed wall'), gate('asylum_f2west', 'o8900_0001'), { fixed: true }),
  record(gate('depths_gaping', 'o1420_0000', 'To Depths'), gate('burg_lower', 'o1010_0000', 'To Gaping Dragon')),
];

test('the default view is the randomized connections; the other scopes and the one-way filter are simple', () => {
  assert.equal(filterFogConnections(records, DEFAULT_FOG_FILTER).length, 3);
  assert.equal(filterFogConnections(records, { scope: 'fixed', oneWayOnly: false }).length, 1);
  assert.equal(filterFogConnections(records, { scope: 'all', oneWayOnly: false }).length, 4);
  assert.deepEqual(filterFogConnections(records, { scope: 'all', oneWayOnly: true }).map((r) => r.from.area), ['blighttown']);
  assert.equal(filterFogConnections([], DEFAULT_FOG_FILTER).length, 0);
});

test('search finds a connection by its source or its destination area, ignoring case, spaces and underscores', () => {
  assert.equal(searchKey('Anor Londo'), 'anorlondo');
  assert.deepEqual(searchFogConnections(records, 'Anor Londo').map((r) => r.from.area), ['anorlondo_main'], 'source side');
  assert.deepEqual(searchFogConnections(records, 'anorlondo main').length, 1);
  assert.equal(searchFogConnections(records, 'Depths').length, 2, 'depths is the destination of one connection and the start of the name of another');
  assert.deepEqual(searchFogConnections(records, 'Blighttown').map((r) => r.from.area), ['blighttown']);
  assert.deepEqual(searchFogConnections(records, 'o1500_0000').length, 1, 'a technical gate id is searchable too');
  assert.equal(searchFogConnections(records, 'Gaping').length, 1, 'area name and gate text of the same connection are one hit');
  assert.equal(searchFogConnections(records, '').length, 4);
  assert.equal(searchFogConnections(records, 'zzz nothing').length, 0);
});

test('areas are shown by their id read as words, never by an invented name; a gate by its text, else its id', () => {
  assert.equal(areaLabel('anorlondo_main'), 'Anorlondo Main');
  assert.equal(areaLabel('depths'), 'Depths');
  assert.equal(areaLabel(''), '');
  assert.equal(gateLabel(gate('a', 'o1_0', 'To Somewhere')), 'To Somewhere');
  assert.equal(gateLabel(gate('a', 'o1_0', 'After Artorias')), 'After Artorias');
  assert.equal(gateLabel(gate('a', 'o1_0', 'anorlondo-main-building-wall')), 'Anorlondo main building wall', 'a slug is read as words');
  assert.equal(gateLabel(gate('a', 'o1_0', 'The painting interaction relocates the player to pristine Painted World region 1102510; the Doll gate stays at its original source interaction.')), null, 'a maintainer note is not a name');
  assert.equal(gateLabel(gate('a', 'o1_0', 'The Catacombs coffin transport relocates the player to pristine Tomb of the Giants region 1312110.')), null);
  assert.equal(gateLabel(gate('a', 'o1_0', '  ')), null, 'the entrance id is never a name');
  assert.equal(gateLabel(gate('a', 'o1_0', null)), null);
  assert.equal(gateLabel(gate('a', null, null)), null);
  assert.equal(fogArrow(true), '↔');
  assert.equal(fogArrow(false), '→');
});

test('the area-level view lists each area pair once, without gates, in id order, and searches the same way', () => {
  const doubled = [...records, record(gate('anorlondo_main', 'other', 'x'), gate('depths', 'other2', 'y'))];
  const hints = fogAreaHints(filterFogConnections(doubled, { scope: 'all', oneWayOnly: false }));
  assert.equal(hints.length, 4, 'two gates between the same areas are one area hint');
  assert.deepEqual(hints.map((hint) => hint.from), [...hints.map((hint) => hint.from)].sort());
  assert.ok(hints.every((hint) => !('id' in hint) && !('text' in hint)));
  assert.deepEqual(searchFogAreaHints(hints, 'Blighttown').map((hint) => [hint.from, hint.to, hint.twoWay]), [['blighttown', 'burg_start', false]]);
  assert.equal(searchFogAreaHints(hints, 'anor londo').length, 1);
});

test('only a well-formed document is accepted', () => {
  const document = { format: 'ds1tr-fog-connections', schemaVersion: 1, seedCode: 'X', connections: records };
  assert.equal(isFogConnectionsDocument(document), true);
  assert.equal(isFogConnectionsDocument({ ...document, format: 'other' }), false);
  assert.equal(isFogConnectionsDocument({ ...document, schemaVersion: 2 }), false);
  assert.equal(isFogConnectionsDocument({ ...document, connections: [{ from: gate('a'), to: null, twoWay: true, fixed: false }] }), false);
  assert.equal(isFogConnectionsDocument({ ...document, connections: [{ ...records[0], twoWay: 'yes' }] }), false);
  assert.equal(isFogConnectionsDocument(null), false);
});
