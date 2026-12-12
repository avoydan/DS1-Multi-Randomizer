import assert from 'node:assert/strict';
import test from 'node:test';
import { activeRandomizers, appliedWorld, reliableGeneratedAt, resolveAppliedEntry } from '../../dist/core/appliedWorld.js';

// The applied world of the Challenge Overlay (docs/CHALLENGE_OVERLAY.md): never the last generated or the selected one, only the one the activation journal vouches for.
const entry = (id, status, packagePath, extra = {}) => ({ id, status, packagePath, seedCode: `DS1TR1-${id}`, masterSeed: `seed-${id}`, profile: 'ds1tr-gen-v7', createdAt: '2026-12-10T10:00:00Z', appVersion: '1.1.0', ...extra });
const active = (packagePath) => ({ status: 'active', packagePath });

test('only a finished activation that names the applied entry counts; everything else is unavailable with a reason', () => {
  const a = entry('AAA', 'applied', 'C:\\runs\\a\\package');
  assert.deepEqual(resolveAppliedEntry([a], active('c:\\runs\\a\\package\\')).entry?.id, 'AAA', 'the same package, whatever the case and a trailing separator');
  assert.deepEqual(resolveAppliedEntry([a], { status: 'activating', packagePath: a.packagePath }), { ok: false, reason: 'not-active' });
  assert.deepEqual(resolveAppliedEntry([a], null), { ok: false, reason: 'not-active' });
  assert.deepEqual(resolveAppliedEntry([a], active('C:\\runs\\b\\package')), { ok: false, reason: 'unreliable' });
  assert.deepEqual(resolveAppliedEntry([entry('B', 'generated', 'x'), entry('C', 'restored', 'y')], null), { ok: false, reason: 'none' });
  assert.deepEqual(resolveAppliedEntry([entry('B', 'generated', 'x')], active('x')), { ok: false, reason: 'unreliable' }, 'a journal with no applied entry cannot be matched to a world');
  assert.deepEqual(resolveAppliedEntry([a, entry('D', 'applied', 'C:\\runs\\a\\package')], active(a.packagePath)), { ok: false, reason: 'unreliable' }, 'two applied entries: nothing is vouched for');
});

test('a generated or restored world is never shown, even when it is the latest or the only one', async () => {
  const integrity = async () => { throw new Error('must not be asked'); };
  for (const status of ['generated', 'restored', 'failed']) {
    const result = await appliedWorld({ entries: [entry('Z', status, 'p')], activation: active('p'), integrity });
    assert.equal(result.ok, false, status);
  }
});

test('the status comes from the ledger: UNSPOILED, SPOILED with the first view, UNKNOWN; a failing ledger is an error, not UNSPOILED', async () => {
  const a = entry('AAA', 'applied', 'p');
  const base = { entries: [a], activation: active('p') };
  const unspoiled = await appliedWorld({ ...base, integrity: async () => ({ status: 'UNSPOILED' }) });
  assert.deepEqual(unspoiled.world, { seedCode: 'DS1TR1-AAA', masterSeed: 'seed-AAA', profile: 'ds1tr-gen-v7', status: 'UNSPOILED', firstViewedAt: null, generatedAt: '2026-12-10T10:00:00.000Z', appVersion: '1.1.0' });
  const spoiled = await appliedWorld({ ...base, integrity: async () => ({ status: 'SPOILED', firstViewedAt: '2026-12-10T12:00:00.000Z', lastViewedAt: '2026-12-11T12:00:00.000Z' }) });
  assert.deepEqual([spoiled.world.status, spoiled.world.firstViewedAt], ['SPOILED', '2026-12-10T12:00:00.000Z']);
  const unknown = await appliedWorld({ ...base, integrity: async () => ({ status: 'UNKNOWN', firstViewedAt: '2026-01-01T00:00:00Z' }) });
  assert.deepEqual([unknown.world.status, unknown.world.firstViewedAt], ['UNKNOWN', null], 'a first-view time is only shown for SPOILED');
  assert.deepEqual(await appliedWorld({ ...base, integrity: async () => { throw new Error('ledger'); } }), { ok: false, reason: 'error' });
});

test('the tags come from the settings recorded with the applied world, not from anything edited later', async () => {
  const settings = { items: { enabled: true }, enemies: { enabled: true, randomizeRegularEnemies: false, randomizeBosses: true }, fog: { enabled: false }, output: { includeDlc: true } };
  const a = entry('AAA', 'applied', 'p', { settings });
  const result = await appliedWorld({ entries: [a], activation: active('p'), integrity: async () => ({ status: 'UNSPOILED' }) });
  assert.deepEqual(result.world.activeRandomizers, { items: true, enemies: false, bosses: true, fog: false });
  assert.equal(activeRandomizers({ ...settings, enemies: { enabled: false, randomizeRegularEnemies: true, randomizeBosses: true } }).bosses, false, 'enemies off switches both enemy tags off');
  assert.equal(activeRandomizers(undefined), undefined, 'a record without settings has no tags');
});

test('the route is wired to the journal reader and the ledger, read only', async () => {
  const { readFile } = await import('node:fs/promises');
  const server = await readFile(new URL('../server.ts', import.meta.url), 'utf8');
  const route = server.slice(server.indexOf("'/api/overlay/applied-world'"), server.indexOf("'/api/seed/decode'"));
  assert.match(route, /authority\.readActivation\(body\.gamePath\)/u);
  assert.match(route, /spoilerIntegrity\.info\(seedCode\)/u);
  assert.doesNotMatch(route, /reveal\(|recordGenerated|markApplied|detectState/u, 'it reads; it does not mark, record or hash the game');
  const state = await readFile(new URL('./gameState.ts', import.meta.url), 'utf8');
  const reader = state.slice(state.indexOf('async readActivation'), state.indexOf('async detectState'));
  assert.doesNotMatch(reader, /hash|spawn|execFile|tasklist|withLock/iu, 'one small file read');
});

test('the activation journal belongs to the installation folder: a subfolder of the game (an old remembered path) has none, so the overlay needs the real folder', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { GameStateAuthority } = await import('../../dist/core/gameState.js');
  const base = await mkdtemp(path.join(tmpdir(), 'ds1tr-journal-'));
  try {
    const authority = new GameStateAuthority({ stateRoot: path.join(base, 'state'), isGameRunning: async () => false });
    const game = path.join(base, 'DARK SOULS REMASTERED');
    const journal = authority.installDirectory(game);
    await mkdir(journal, { recursive: true });
    await writeFile(path.join(journal, 'activation.json'), JSON.stringify({ schemaVersion: 1, status: 'active', snapshotId: 's', packagePath: 'C:\\runs\\a', masterSeed: 'm', startedAt: 'x', completedAt: 'y', files: [] }));
    assert.deepEqual(await authority.readActivation(game), { status: 'active', packagePath: 'C:\\runs\\a' });
    assert.equal(await authority.readActivation(path.join(game, 'facegen')), null, 'regression: the folder remembered by an old pick (a subfolder) finds no journal, which is why the card never appeared after a restart');
    assert.deepEqual(await authority.readActivation(game.toUpperCase()), { status: 'active', packagePath: 'C:\\runs\\a' }, 'the key ignores the case of the path');
  } finally { await rm(base, { recursive: true, force: true }); }
});

test('the generation time is the creation time of the record of the world itself: the same on every Apply, never the Apply time, the clock or the game start', async () => {
  const clock = { value: Date.parse('2026-12-12T12:00:00Z') };
  const run = async (createdAt) => appliedWorld({ entries: [entry('AAA', 'applied', 'p', { createdAt })], activation: active('p'), integrity: async () => ({ status: 'UNSPOILED' }), now: () => clock.value });
  assert.equal((await run('2026-12-10T10:00:00Z')).world.generatedAt, '2026-12-10T10:00:00.000Z', 'canonical ISO UTC');
  clock.value = Date.parse('2027-03-01T08:00:00Z');
  assert.equal((await run('2026-12-10T10:00:00Z')).world.generatedAt, '2026-12-10T10:00:00.000Z', 'a later Apply (a later clock) does not change it');
  assert.equal((await run('2026-12-10T12:00:00+02:00')).world.generatedAt, '2026-12-10T10:00:00.000Z', 'an offset is normalized to UTC');
});

test('a record without a reliable generation time has none: null, never an invented date', () => {
  const now = Date.parse('2026-12-12T12:00:00Z');
  for (const value of [undefined, null, '', 'yesterday', '2026-12-10', 12345, '2026-13-45T10:00:00Z', '2017-12-31T23:59:59Z', '2026-12-14T12:00:01Z']) assert.equal(reliableGeneratedAt(value, now), null, String(value));
  assert.equal(reliableGeneratedAt('2018-01-01T00:00:00Z', now), '2018-01-01T00:00:00.000Z');
  assert.equal(reliableGeneratedAt('2026-12-13T11:00:00Z', now), '2026-12-13T11:00:00.000Z', 'a little ahead of the clock (a few hours) is tolerated');
});
