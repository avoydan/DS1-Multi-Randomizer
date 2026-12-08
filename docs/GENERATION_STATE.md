# Generation state (1.0.0)

What a world generation is, from the engines to the screen, and what the person is allowed to see. The rules are pinned by tests (see the end).

## A generation is atomic

A generation ends in exactly one of two states and never in a mix of them:

| | SUCCESS | FAILURE |
|---|---|---|
| Result | a world: Seed Code, package folder, `run-manifest.json` | nothing |
| History entry | added (or refreshed) | none |
| Apply | possible | impossible (no package; a failed run folder has no `run-manifest.json`, so activation refuses it with `PACKAGE_INVALID`) |
| Applied game | unchanged until the person presses Apply | unchanged (a generation never writes to the game folder) |
| Error visible | none | one, after the last allowed attempt |

`generationPipeline.ts` writes `run-manifest.json` only in `finish()`; `fail()` is the only place that emits an error event. `server.ts` adds a history entry only for a success and keeps the manifest of a failed attempt as `failed-manifest.json` next to the run (for a support bundle). `GameStateAuthority.activate()` reads the package's `run-manifest.json` first and refuses a package without one.

## Retries are not errors

The engines may reject an attempt (Fog: `FOG_SEED_UNSOLVABLE`, the combined engine: an infeasible placement or an unsatisfiable key placement). The pipeline then re-seeds deterministically and tries again, within fixed bounds (`defaultFogRetryBounds`: 3 combined x 5 fog attempts). A rejected attempt:

- is recorded in `manifest.attempts` (so the run stays reproducible and diagnosable) and nowhere else;
- emits no error event, so it never counts as an error in the operation record and never reaches the interface as one;
- when a later attempt is accepted, the success is logged once as information: `Fog generation succeeded after N attempts (N-1 rejected and retried).` (the diagnostics text says the same in the reader's language: "Fog generation succeeded after N attempts ...").

`FOG_RETRIES_EXHAUSTED` (and `FOG_KEY_CONFLICT`, `COMBINED_RETRIES_EXHAUSTED`) exist only for a generation whose every allowed attempt failed.

## Active error and history

`diagnostics/last-run.json` keeps one record per kind of operation (generate, apply, restore) and, apart from them:

- `lastFailure`: the **active** failure, the most recent failure that no later success has made good. This is what the diagnostics screen shows as "The last operation failed".
- `resolvedFailure`: the failure a later success made good. History for a support bundle (`generation/generation-summary.json`) and the diagnostics text ("Earlier failure (resolved by a later success)"); never shown as a current problem.

A success makes good: a generation, an earlier failed generation; an Apply, an earlier failed Apply; a restore, an earlier failed restore **and** a failed Apply (the game is the original again). Nothing else does (a generated world does not make a failed Apply good). An operation that is still running is not a result.

The old error stays in the logs (`backend.log`, the run's `generation.log`) as it happened.

## What the person sees

- **Success after rejected attempts**: the same screen as any success (`Gotowe do zastosowania`, the Seed Code, Apply). No red text, no error code.
- **Failure after every attempt** (`ui/GenerationFailedNotice.tsx`): the title "Nie udało się utworzyć świata" / "Could not create the world", the sentence "Randomizer przejść i mgieł nie znalazł poprawnego układu po wszystkich próbach." / "The item, enemy and fog randomizer did not find a working layout after all attempts.", a hint, and the primary action **Spróbuj ponownie** / **Try again** (a new generation with a fresh seed). The code and the backend's own text are only in "Szczegóły techniczne". The run area is not "ready to apply": there is nothing to apply.
- **A world is applied and the new generation fails**: the notice adds "Nie udało się utworzyć nowego świata. Obecnie zastosowana gra pozostała bez zmian." and the run area stays that of the applied game (Launch / Restore). The interface starts a generation only from the original game (the Randomize button, history "Regenerate", the shared-seed flow after a restore), and the backend never touches the game during one, so the applied game cannot change.
- **The next generation starts clean**: starting a generation clears the previous result and the previous error (`startGeneration()` in `ui/generationState.ts`); a success carries no error (`finishGeneration()`).
- **Apply** is offered only for `canApplyGeneration(generation)`: a success with a package. `deriveRunPhase` receives that value, so no failed result can produce the "generated" phase, and `activate()` repeats the check.

## Tests

- `apps/backend/src/core/generationPipeline.test.mjs` ("state: ..."): retry then success (no error event, one information line, one manifest); every attempt fails (one error, no manifest anywhere, no package); a failure while a world is applied (game bytes and active package unchanged, the failed run refused by activation before and after a restore); failure then success through the operation tracker (the active error disappears, the failure becomes history, and back).
- `apps/backend/src/core/operations.test.mjs`: which success makes which failure good.
- `apps/backend/src/core/diagnosticsText.test.mjs`: "succeeded after N attempts", resolved failure as history.
- `apps/desktop/src/ui/generationState.test.mjs`: the same four scenarios for the interface, the Apply invariant over every combination of result and game state, the wiring in `App.tsx`, the texts.
- Real-browser check against the preview stub (`?generate=fail`, `?generate=retry-fail`): the failure notice, no Apply, the retry action, then a success with no error left.
