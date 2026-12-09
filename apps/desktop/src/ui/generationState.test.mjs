// 1.0.0 UI gate: the state of a world generation (docs/GENERATION_STATE.md). A generation is atomic - a complete success or a failure, never both, never a half of either - and
// the interface follows that: Apply only after a complete success, a failure shown once after every attempt failed, the applied game untouched, and a later generation starting clean.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { deriveRunPhase } from '@ds1tr/contracts';
import { EXHAUSTED_CODES, canApplyGeneration, describeGenerationFailure, finishGeneration, startGeneration } from './generationState.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '..');
const read = (...parts) => readFileSync(path.join(src, ...parts), 'utf8').replace(/\r\n/gu, '\n');
const locale = (language, area) => JSON.parse(read('locales', language, `${area}.json`));

const success = { ok: true, packagePath: 'C:/runs/a/package', seedCode: 'DS1TR7-AAAA', historyId: 'h1' };
const exhausted = { ok: false, code: 'FOG_RETRIES_EXHAUSTED', message: 'Fog retries exhausted (5)', stage: 'fog' };
const toProblem = (failure) => ({ code: failure.code, detail: failure.message });
const phaseOf = (view, gameState, busy = false) => deriveRunPhase({ busy, gameState, hasGeneratedWorld: canApplyGeneration(view.generation) });

test('retry then success: the interface sees one result, a success - no error, no failure notice, Apply available', () => {
  // The backend reports one result per generation: the rejected attempts before the accepted one never reach the interface.
  let view = startGeneration();
  assert.deepEqual(view, { generation: null, problem: null });
  view = finishGeneration(success, toProblem);
  assert.equal(view.problem, null);
  assert.equal(describeGenerationFailure({ ...view, gameState: 'vanilla' }), null);
  assert.equal(canApplyGeneration(view.generation), true);
  assert.equal(phaseOf(view, 'vanilla'), 'generated');
});

test('all retries fail: a failure after every attempt - no world, not ready, Apply impossible, the failure described once', () => {
  const view = finishGeneration(exhausted, toProblem);
  assert.equal(canApplyGeneration(view.generation), false);
  assert.equal(phaseOf(view, 'vanilla'), 'ready', 'back to the start, never "generated"');
  const failure = describeGenerationFailure({ ...view, gameState: 'vanilla' });
  assert.deepEqual(failure, { code: 'FOG_RETRIES_EXHAUSTED', exhausted: true, worldKept: false });
  for (const code of EXHAUSTED_CODES) assert.equal(describeGenerationFailure({ ...finishGeneration({ ...exhausted, code }, toProblem), gameState: 'vanilla' }).exhausted, true, code);
  // Another failure (the game is running, an invalid installation) is a failure of the generation, but not "no layout after all attempts".
  const other = describeGenerationFailure({ ...finishGeneration({ ok: false, code: 'GAME_RUNNING', message: 'x', stage: 'verify' }, toProblem), gameState: 'vanilla' });
  assert.deepEqual(other, { code: 'GAME_RUNNING', exhausted: false, worldKept: false });
});

test('a world is applied and the new generation fails: the notice says the applied game is unchanged, and the run area stays that of the applied game', () => {
  const view = finishGeneration(exhausted, toProblem);
  const failure = describeGenerationFailure({ ...view, gameState: 'active' });
  assert.equal(failure.worldKept, true);
  assert.equal(phaseOf(view, 'active'), 'applied', 'Launch / Restore remain; there is nothing to apply');
  assert.equal(canApplyGeneration(view.generation), false);
  // The interrupted and blocked states are not "applied": the message about the applied game is not made up.
  assert.equal(describeGenerationFailure({ ...view, gameState: 'interrupted' }).worldKept, false);
});

test('failure then success: the next generation starts clean, so the old error is gone from the state and the interface', () => {
  let view = finishGeneration(exhausted, toProblem);
  assert.ok(describeGenerationFailure({ ...view, gameState: 'vanilla' }));
  view = startGeneration();
  assert.equal(view.problem, null, 'the error disappears the moment the new generation starts');
  assert.equal(describeGenerationFailure({ ...view, gameState: 'vanilla' }), null);
  assert.equal(phaseOf(view, 'vanilla', true), 'working');
  view = finishGeneration(success, toProblem);
  assert.equal(view.problem, null);
  assert.equal(describeGenerationFailure({ ...view, gameState: 'vanilla' }), null);
  assert.equal(phaseOf(view, 'vanilla'), 'generated');
  // And the other way round: a failure after a success replaces it, it does not stack on it.
  view = finishGeneration(exhausted, toProblem);
  assert.equal(canApplyGeneration(view.generation), false);
  assert.equal(view.generation.ok, false);
});

test('the failure notice belongs to the generation: another operation\'s error is never presented as one, and an unexpected error is not a generation failure', () => {
  const view = finishGeneration(exhausted, toProblem);
  assert.equal(describeGenerationFailure({ generation: view.generation, problem: { code: 'GAME_RUNNING' }, gameState: 'vanilla' }), null, 'a later restore error replaced the problem');
  assert.equal(describeGenerationFailure({ generation: view.generation, problem: null, gameState: 'vanilla' }), null);
  assert.equal(describeGenerationFailure({ generation: view.generation, problem: { kind: 'unexpected', detail: 'x' }, gameState: 'vanilla' }), null);
  assert.equal(describeGenerationFailure({ generation: null, problem: { code: 'FOG_RETRIES_EXHAUSTED' }, gameState: 'vanilla' }), null);
});

test('the hard invariant: no combination of generation result and game state offers Apply for anything but a complete success', () => {
  const results = [null, success, exhausted, { ok: true }, { ok: true, packagePath: '' }, { ok: false, code: 'COMBINED_RETRIES_EXHAUSTED', packagePath: 'C:/runs/x' }, { ok: false }];
  for (const generation of results) {
    for (const gameState of ['vanilla', 'active', 'interrupted', 'version-changed', null]) {
      for (const busy of [false, true]) {
        const phase = deriveRunPhase({ busy, gameState, hasGeneratedWorld: canApplyGeneration(generation) });
        if (phase === 'generated') {
          assert.equal(generation?.ok, true, `phase "generated" for ${JSON.stringify(generation)}`);
          assert.ok(generation.packagePath, 'with a package');
        }
      }
    }
  }
  assert.equal(canApplyGeneration(success), true);
});

test('structure: the run area uses these rules - Apply only in the "generated" phase, the failure notice with its retry action, and no code path applies a failed result', () => {
  const app = read('App.tsx');
  assert.match(app, /hasGeneratedWorld: canApplyGeneration\(generation\)/u, 'the phase is derived from the invariant');
  assert.match(app, /startGeneration<GenerationResult, ErrorInfo>\(\)/u, 'a generation starts from a clean slate');
  assert.match(app, /finishGeneration<GenerationResult, ErrorInfo>\(/u, 'the result is turned into state by the pure rule');
  assert.match(app, /if \(generation\?\.ok && canApplyGeneration\(generation\)\) await applyPackage\(generation\.packagePath\)/u, 'Apply refuses anything but a complete success');
  assert.match(app, /<GenerationFailedNotice failure=\{generationFailure\}/u);
  // The only Apply button of the run panel sits inside the "generated" phase block.
  const applyButtons = [...app.matchAll(/onClick=\{\(\) => void activate\(\)\}/gu)];
  assert.equal(applyButtons.length, 1);
  const generatedBlock = app.slice(app.indexOf("{phase === 'generated' && generation?.ok && ("), app.indexOf("{phase === 'applied' && ("));
  assert.ok(generatedBlock.includes('void activate()'), 'inside the generated block');
  // No other Apply of a freshly generated result: the history applies saved worlds by their own manifest, which exists only after a success.
  assert.ok(!/setGeneration\(\{/u.test(app), 'the generation state is only set from the pure rules');
});

test('texts: the failure notice reads as specified in Polish and English, with the retry action', () => {
  const pl = locale('pl', 'app').generationFailed;
  assert.equal(pl.title, 'Nie udało się utworzyć świata');
  assert.equal(pl.exhausted, 'Randomizer przedmiotów, wrogów i mgieł nie znalazł poprawnego układu po wszystkich próbach.');
  assert.equal(pl.retry, 'Spróbuj ponownie');
  assert.equal(pl.worldKept, 'Nie udało się utworzyć nowego świata. Obecnie zastosowana gra pozostała bez zmian.');
  const en = locale('en', 'app').generationFailed;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(pl).sort());
  for (const value of [...Object.values(en), ...Object.values(pl)]) assert.ok(typeof value === 'string' && value.length > 5);
  // The notice never shows the internal code as its text (only in the technical details).
  const notice = read('ui', 'GenerationFailedNotice.tsx');
  assert.match(notice, /<summary>\{t\('errors\.technicalDetails'\)\}<\/summary>/u);
  assert.ok(!/RETRIES_EXHAUSTED/u.test(notice.replace(/\/\*[\s\S]*?\*\//gu, '')), 'no code in the component text');
  // The generic error texts keep their meaning for the codes the notice does not cover.
  assert.match(locale('pl', 'errors').codes.FOG_RETRIES_EXHAUSTED, /nie znalazł działającego układu/u);
});

test('the diagnostics screen shows only an active failure; a resolved one is history', () => {
  const panel = read('DiagnosticsPanel.tsx');
  assert.match(panel, /const failure = diagnostics\?\.generation\.lastFailure \?\? null;/u, 'the panel reads the active failure only');
  assert.ok(!/resolvedFailure/u.test(panel), 'and never the resolved one');
  const files = readdirSync(src).filter((name) => /\.tsx$/u.test(name));
  assert.ok(files.length > 3);
});
