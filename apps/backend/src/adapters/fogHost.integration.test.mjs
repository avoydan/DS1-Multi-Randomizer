import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { FogHostProcess } from '../../dist/adapters/fogHostProcess.js';
import { defaultFogHostExecutable, resolveFogPrerequisites } from '../../dist/adapters/fogPrerequisites.js';
import { resolveGenerationProfile } from '../../dist/core/generationProfiles.js';

// These tests drive the real FogHost build (tools/fog-host). They are skipped when it is not built. Nothing here needs game data or any external
// data folder: generation against real data is proven by the golden compatibility run (apps/backend/scripts/goldenCompatibility.mjs).
const hostBuilt = await access(defaultFogHostExecutable).then(() => true, () => false);
const compactRuntime = { hostVersion: '0.7.3', schemaVersion: 3, annotationSource: 'compact-v2' };
const compactFingerprint = resolveGenerationProfile('ds1tr-gen-v5').fogEngine.compactCatalogFingerprint;
const context = { pristineDirectory: path.join(os.tmpdir(), 'pristine'), fogRuntime: compactRuntime };

const options = {
  traversableFogs: true, bossFogs: true, areaWarps: true, majorPvpFogs: false, minorPvpFogs: false,
  lordvesselGates: false, randomStart: false, disconnectedFogs: false, noFallBedOfChaos: false,
  scaling: true, glitchedLogic: false, requireLordSouls: true, pacifistMode: false,
};

async function temp(fn) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ds1tr-foghost-'));
  try { await fn(root); } finally { await rm(root, { recursive: true, force: true }); }
}

function execution(root, fogDataRoot, mode) {
  return {
    executablePath: defaultFogHostExecutable,
    requestPath: path.join(root, 'request.json'),
    responsePath: path.join(root, 'response.json'),
    timeoutMs: 120_000,
    request: {
      schemaVersion: 3, game: 'DS1R', mode, seed: 3141592653, options, language: 'ENGLISH',
      fogDataRoot, stagingDirectory: path.join(root, 'game'), logPath: path.join(root, 'foghost.log'),
      annotationSource: 'compact-v2', pristineGameDirectory: path.join(root, 'pristine'), expectedAnnotationFingerprint: compactFingerprint,
      compatibility: { baseDirectory: path.join(root, 'base'), combinedFiles: [], preservedNpcParams: [] },
    },
  };
}

test('prerequisites: nothing resolves without a preparation context and a missing host fails closed', async () => temp(async (root) => {
  assert.equal(await resolveFogPrerequisites('ENGLISH', {}), null);
  const failed = await resolveFogPrerequisites('ENGLISH', { DS1TR_FOG_HOST: path.join(root, 'missing.exe') }, {
    ...context, prepare: async () => { throw new Error('must not prepare without the host'); },
  });
  assert.equal(failed.failure.code, 'FOG_HOST_MISSING');
}));

test('backend adapter invokes the built FogHost and parses a typed data-root failure', { skip: !hostBuilt && 'FogHost is not built' }, async () => temp(async (root) => {
  await mkdir(path.join(root, 'game'));
  await mkdir(path.join(root, 'empty-fog-data'));
  const response = await new FogHostProcess().execute(execution(root, path.join(root, 'empty-fog-data'), 'dryRun'));
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'FOG_DATA_MISSING');
  assert.match(response.error.message, /6e6dc7886d0f8bcc53c1800d95c9e859d1f2f87f/);
}));
