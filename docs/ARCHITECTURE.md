# Architecture

The current architecture of DS1 Multi Randomizer. Why decisions were taken: `docs/DECISIONS.md`. What works today and what is pending: `docs/IMPLEMENTATION_STATUS.md`.

## Goal

One Windows desktop application for Dark Souls Remastered that randomizes items, enemies/bosses and the fog/world in one guided workflow, with:

- one master seed and one Seed Code per world;
- deterministic, reproducible output;
- generation in a separate workspace, activation only on request, one restore authority;
- automatic, bounded and recorded retries;
- no outbound network connection at runtime.

## The two core engines

The generated world is built by **two** engines (the legacy Item and Enemy randomizers are behaviour references only; nothing of them is run or copied; `docs/FEATURE_PARITY.md`):

| Engine | Role | How it is included |
|---|---|---|
| Combined DSR randomizer (fork of `kellernz1/ds-randomizer`, GPL-3.0-only) | items, enemies, bosses, starting equipment, shops | selectively vendored at a pinned commit with numbered local patches and its `DsrDataTool` (`engines/combined/vendor/UPSTREAM_PIN.md`) |
| FogMod (`thefifthmatt/FogMod`, Apache-2.0) | fog gates and world transitions | selected sources vendored at a pinned commit and compiled into our own `FogHost` helper, no GUI (`tools/fog-host/vendor/UPSTREAM_PIN.md`) |

Both are called as executables with fixed paths and JSON in/out. Boundaries, merge rules and invariants of FogHost: `docs/FOGHOST_INTEGRATION.md`.

## Layers

```text
Electron main  --- typed IPC/preload --->  React renderer (Vite)
     |                                          |
     | hosts, loopback API + per-session token  |
     v                                          v
Backend (Node, apps/backend)  <----  typed contracts (packages/contracts)
     |
     +--> Combined engine adapter  --> DsrDataTool.exe
     +--> Fog adapter              --> FogHost.exe
     +--> Validation, manifest, activation, restore, diagnostics
```

- **Renderer** (`apps/desktop/src`): settings, progress, history, hint sheet, diagnostics display. It does not edit game files, start processes, own backup/restore or contain randomization logic; its only network client is the loopback API client in `src/api.ts` (a test pins that `fetch` appears nowhere else).
- **Electron main** (`apps/desktop/electron`): window, language, the backend process, dialogs, the support-bundle save, the tray, the Challenge Overlay and its game-window tracker.
- **Backend** (`apps/backend/src`): DSR verification, pristine import, workspace, seed derivation, pipeline orchestration, adapters, validation, retries, activation, restore, logs, manifests, spoiler storage, Spoiler Integrity ledger. It listens on `127.0.0.1` on a **random port** (the main process starts it with `DS1TR_PORT=0`) and requires a per-session token.
- **Contracts** (`packages/contracts`): the typed DTOs and the settings registry shared by all of the above.
- **Tools** (`tools/`): FogHost, release scripts, i18n tools, diagnostics scripts, development-only analysis tools.

Process model and the privacy rules that follow from it: `docs/SECURITY_AND_PRIVACY.md`. UI structure: `docs/UI_ARCHITECTURE.md`.

### The backend process

On the branch `experiment/norton-compat` the packaged main process hosts the backend in an Electron **utility process** (`utilityProcess.fork`, service name `DS1TR backend`) instead of a Node child started with `spawn`: the request to start it returns at once and the process is created off the main thread, so a process creation that something on the machine holds back cannot block the main thread (`docs/DECISIONS.md`, "The backend runs in an Electron utility process"; experimental, not validated at runtime). The private channel is the utility process's parent port (`apps/backend/src/core/parentChannel.ts`): the installation key and the stop request travel over it, nothing else. The backend's own helpers (DsrDataTool, FogHost) are started by the backend exactly as before.

### Stopping the backend

The stop is a protocol with one correct outcome: **the backend ends by itself with exit code 0**.

1. **Order at quit.** The main process saves its settings, disposes the overlay and the tray and destroys its windows first (no page is left to send a request), then asks the backend to stop, then quits. A restart of the backend (a retried start) stops the previous one the same way before the next is created.
2. **The request** is the message `shutdown` on the private channel. The backend then (`apps/backend/src/core/gracefulShutdown.ts`): stops listening; answers every new request on a connection that is still open with `503` and `Connection: close`; closes idle kept-alive connections at once (Node's `server.close()` alone waits for them, which is what made earlier stops run into the limit); lets a request that is in flight finish and closes its connection after the response; after 1.5 seconds cuts what is still open and ends the helper processes it started (`childRegistry.ts`), which is recorded; removes its listener from the channel; exits with code 0.
3. **The limit and the emergency end.** The main process waits 3 seconds. A backend that has not ended by then is ended by force with its process tree. That path is kept because a process must not outlive the application, and it is **an incorrect stop**: it is logged as a failure (`BACKEND_STOP` with `forced`), and a QA cycle in which it happened fails. Raising the limit is not a fix and was not done.
4. **A start that is interrupted.** A stop that arrives while the backend's process does not exist yet abandons that launch (recorded); a process that appears afterwards is ended as soon as it exists. A start whose process does not appear within its limit is recorded and abandoned the same way.
5. **Nothing about a stop is hidden.** Every end of a child process that Chromium reports is logged with its type, reason and exit code, whether or not a stop had been requested (`CHILD_PROCESS_GONE`: information for a clean exit, a failure otherwise). Records: `docs/DIAGNOSTICS.md`, section 6.

## Generation lifecycle

```text
VERIFY INSTALLATION -> LOAD PRISTINE SOURCE -> CREATE RUN WORKSPACE -> DERIVE SEEDS
  -> GENERATE ITEMS + ENEMIES (combined engine) -> VALIDATE
  -> GENERATE FOG WORLD (FogHost) -> success? -- no --> classify, deterministic retry
  -> FINAL VALIDATION -> WRITE MANIFEST        (generation ends here)
  -> [user presses Apply] ACTIVATE PACKAGE     (separate step)
```

Activation is separate from generation. A generation never writes to the game folder.

### A generation is atomic

A generation ends in exactly one of two states and never in a mix of them:

| | SUCCESS | FAILURE |
|---|---|---|
| Result | a world: Seed Code, package folder, `run-manifest.json` | nothing |
| History entry | added (or refreshed) | none |
| Apply | possible | impossible (a failed run folder has no `run-manifest.json`, so activation refuses it with `PACKAGE_INVALID`) |
| Applied game | unchanged until the person presses Apply | unchanged |
| Error visible | none | one, after the last allowed attempt |

`generationPipeline.ts` writes `run-manifest.json` only in `finish()`; `fail()` is the only place that emits an error event. `server.ts` adds a history entry only for a success and keeps the manifest of a failed attempt as `failed-manifest.json` next to the run (for a support bundle). `GameStateAuthority.activate()` reads the package's `run-manifest.json` first and refuses a package without one.

### Retries are not errors

The engines may reject an attempt (Fog: `FOG_SEED_UNSOLVABLE`; combined: an infeasible placement or an unsatisfiable key placement). The pipeline re-seeds deterministically and tries again within fixed bounds (`defaultFogRetryBounds`: 3 combined x 5 fog attempts, part of the generation profile). A rejected attempt:

- is recorded in `manifest.attempts` and nowhere else;
- emits no error event, so it never counts as an error in the operation record or reaches the interface as one;
- when a later attempt is accepted, is logged once as information (`Fog generation succeeded after N attempts (N-1 rejected and retried).`).

`FOG_RETRIES_EXHAUSTED`, `FOG_KEY_CONFLICT` and `COMBINED_RETRIES_EXHAUSTED` exist only for a generation whose every allowed attempt failed.

### Active error and history

`diagnostics/last-run.json` keeps one record per kind of operation (generate, apply, restore) plus `lastFailure` (the **active** failure: the latest one no later success has made good, shown as "The last operation failed") and `resolvedFailure` (made good by a later success; history for the support bundle, never a current problem). A success makes good: a generation, an earlier failed generation; an Apply, an earlier failed Apply; a restore, an earlier failed restore **and** a failed Apply. Nothing else does. A running operation is not a result. The old error stays in the logs as it happened.

### What the person sees

- **Success after rejected attempts:** the same screen as any success; no error text.
- **Failure after every attempt** (`ui/GenerationFailedNotice.tsx`): a title, one sentence, a hint, and the primary action "Try again" (a new generation with a fresh seed); the code and the backend's own text only under technical details. Nothing is "ready to apply".
- **A world is applied and a new generation fails:** the notice says the applied game is unchanged, and the run area stays that of the applied game.
- **The next generation starts clean** (`startGeneration()` in `ui/generationState.ts`). **Apply** is offered only for `canApplyGeneration(generation)` and `activate()` repeats the check.

Pinned by `generationPipeline.test.mjs` ("state: ..."), `operations.test.mjs`, `diagnosticsText.test.mjs` and `apps/desktop/src/ui/generationState.test.mjs`.

## Seeds, Seed Codes and generation profiles

- **Master seed.** The combined engine receives the first 32 lowercase hex characters of `SHA-256("ds1-triple-randomizer:v1:<trimmed master seed>:combined")` (it satisfies upstream's `/^[\w.-]{1,64}$/`); the Fog seed is the first 32 bits of the `fog` stream. No `hash()` of Python or `GetHashCode()` of .NET is ever used. Retries use the named streams `combined-retry:<n>` and `fog-retry:<n>` (attempt 0 is the plain derivation; the two counters are independent). The code is in `apps/backend/src/core/seeds.ts`.
- **Seed Code** (`DS1TR1-...`) is the user-visible identity: generation profile id, the internal master seed and the complete canonical settings (`docs/SEED_FORMAT.md`). The application version and the language are not part of it.
- **Generation profile** (`ds1tr-gen-v7` is current; v1 and v2 are retired; `docs/GENERATION_COMPATIBILITY.md`, `apps/backend/src/core/generationProfiles.ts`) is an immutable compatibility contract naming the deterministic components (seed derivation, retry bounds, combined engine version, FogHost/FogMod commit and world data, item tracking rules). The pipeline stops with `GENERATION_PROFILE_MISMATCH` if an engine it ran is not on the profile's list. Permanent golden fixtures: `apps/backend/fixtures/golden/`.

## Run manifest

Written once per successful generation next to the package and read back by activation. It records the master seed, the derived seeds, the profile, the app version, engine and world-data versions, the options, every attempt (with its reason), validation results and the generated files with their hashes. The authoritative type is in `packages/contracts/src/generation.ts`.

## Combined engine bridge

(Design facts kept from the former integration log; the code is `apps/backend/src/adapters/combinedRandomizer*.ts`.) The backend loads the vendored JavaScript core in-process and runs `DsrDataTool` (`scan`, `patch-enemies`) as a subprocess on a **workspace**, never on the live game folder:

```text
<workspace>/dsr-catalog.json          written by `scan`
<workspace>/seed_<sanitized seed>/    randomizer.json, config.json, spoiler.txt, patch-manifest.json,
                                      mod/  (map/MapStudio/*.msb, event, param, ...)  written by `patch-enemies`
```

- **Forbidden by construction:** `DsrDataTool install` and `restore` (they write into the game and own a second backup authority) and upstream's `ui`/`server` modes. `combinedRandomizerWorkspace.ts` has no function that can build their argument vectors. The game directory is read-only for `scan` and `patch-enemies`.
- **Load-bearing order:** (1) normalize the config before planning the workspace (upstream trims the seed and derives the directory from the normalized value; the directory it reports must equal the planned one, else `OUTPUT_LAYOUT_MISMATCH`); (2) reject `dataStatus !== "extracted"` before writing or spawning anything, so a prototype package can never reach an installable directory; (3) check `schemaVersion` before `generate()` so an obsolete catalog is an actionable error; (4) load the core and validate the config before any filesystem or process work.
- The combined seed is a 32-hex token that satisfies upstream's seed charset (see Seeds above).

## Fog integration

FogMod's GUI is never automated. `FogHost.exe` takes a JSON request, forces DS1 Remastered, builds `RandomizerOptions`, calls the FogMod engine and returns structured success or failure; raw diagnostics go to the backend logs. For `ds1tr-gen-v7` the world model is the original FogMod's own annotation (`docs/V7_UPSTREAM_PARITY.md`); the Compact profiles v3 to v6 are frozen (`docs/COMPACT_FULL_FOG_V3.md`). Data provenance and licensing of the bundled annotation: `docs/FOG_DATA_PROVENANCE.md`.

## Backup and restore

One backup authority (how a snapshot earns trust: `docs/GAME_REFERENCE.md`): the pristine snapshot of the player's own game files (`<state>/installs/<id>/pristine`, `snapshot.json`, `activation.json`). Generated package -> activation (journal) -> Restore from the snapshot. Legacy tools' own `.bak` chains are never authoritative. The backend refuses destructive actions when the state is unknown. Run-history cleanup never touches this data (`docs/SEED_FORMAT.md`, "Run history").

## Features built on top

- **Language** (`docs/I18N.md`): 24 languages. The main process resolves the language (saved choice, else the operating system) before the first render; the renderer uses i18next with bundled `locales/<code>/*.json` (English canonical); the backend sends stable codes and structured keys, never sentences. The language is not part of the Seed Code, the settings or any hash.
- **Hint Sheet** (`docs/HINT_SHEET.md`): `hints.json` is written once next to the run (never into the package); `filterHints` in the contracts is the one pure spoiler filter used by the viewer and the exports.
- **Spoiler Integrity and spoiler storage** (`docs/HINT_SHEET.md`, `docs/SECURITY_AND_PRIVACY.md`): a ledger records whether a world's spoilers were opened; spoiler files are encrypted at rest with a per-installation key protected by Windows DPAPI.
- **Challenge Overlay and window tracker** (`docs/CHALLENGE_OVERLAY.md`): an optional card over the game window; the tracker reads the foreground window through Koffi inside the Electron main process.
- **Diagnostics and logging** (`docs/DIAGNOSTICS.md`), **support bundle** (`docs/SUPPORT_BUNDLE.md`), **Internal QA mode** (`docs/INTERNAL_QA.md`).
- **DLC switch** (`output.includeDlc`, default on): the adapter bridge filters the scanned catalog (`adapters/dlcExclusion.ts`) before the engine runs, so DLC files stay byte-identical to the clean game when it is off (`docs/DLC_AUDIT.md`).
- **Data ownership.** The manifest, the placements document, `hints.json`, `diagnostics/last-run.json` and the logs are written once by the backend; the interface only reads them through the API and never re-reads game files.
