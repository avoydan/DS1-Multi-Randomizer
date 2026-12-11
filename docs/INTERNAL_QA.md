# Internal QA mode

Status: 0.42.0. Decided after the owner's full V7 playthrough: **the solver route is internal QA material, not a product feature.**

## What is internal

The **Solver Route** (`docs/SOLVER_WITNESS.md`) is a complete route to Gwyn: the order of areas, gates, key items and boss completions the solver believes. It is a spoiler of the whole world and a debugging aid for us. A normal build of the application therefore has none of it:

| Surface | Normal (public) build | Internal QA build |
|---|---|---|
| "Solver route" menu items, the viewer, **Copy** | not rendered (not hidden by CSS: the backend reports no capability and the components are not mounted) | present |
| `/api/solver-route/get` | not routed | served |
| `solverRouteAvailable` in the history list | field absent | present |
| `solver-witness.json`, `solver-route.md` in the run folder | never written | written next to the run |
| FogHost sidecar `fog-N-M/solver-witness.json` | never written | written |
| FogMod's own route listing in `foghost.log` ("From X (gate) to Y" lines, the area/predecessor tree) | not printed | printed |
| `generation/solver-route.md`, `generation/solver-witness.json` in a support bundle | not on the allowlist: a bundle that is offered them is refused (`BUNDLE_INVALID_ENTRY`) | allowed |

What stays in every build: the **solvability check itself** (every area is reachable from the start, with FogMod's own search and the V7 GraphChecker; a layout that fails is retried with the next deterministic Fog seed exactly as before), the validation results and attempt records in the run manifest, and the summary numbers.

**The public Fog connection list is not the Solver Route.** The *World / Fog* tab of the Hint Sheet (`docs/HINT_SHEET.md`, section 7) lists the connections of the final accepted graph, gate to gate, in every build. It is written by FogHost from the graph object after the validators accepted it, carries no route, order, cost, predecessor, reachability or witness, and is **not** behind this switch. The Solver Route, the Solver Witness and FogMod's route listing stay internal exactly as in the table above; nothing in the Hint Sheet, Diagnostics or the support bundle can show them in a public build.

**Protected storage is not Internal QA.** Sealing the Hint Sheet data, the raw spoiler and the FogHost logs (`docs/HINT_SHEET.md`, section 11) applies to every build. The plaintext solver files of an internal QA build are the only readable route material and stay as described above; a public build never writes them.

## What does not change

The mode only decides whether route diagnostics are produced and shown. For one Seed Code a public and an internal build generate **the same world**: same Seed Code, same Fog topology, same package, same replay. The accepting search (`StartReachabilityValidator.Validate` with its observer) runs in both; only the writing of the witness and the console listing is conditional. This is checked by the golden fixtures (V1-V7 verify with and without the switch) and by `tools/fog-host/tests` (`internal QA: a host run writes no route listing unless enabled, and the same files either way`).

## How it is switched on

Both must hold:

1. the backend process is started with `DS1TR_INTERNAL_QA=1` (exactly `1`);
2. the build is not public: a packaged build whose `build-info.json` says `channel: "public"`, or whose build-info is missing, unreadable or malformed, **never** enables it whatever the environment says. A backend without a packaged runtime (development from source, the test suites) has nothing to ask and follows the variable.

So an internal QA build is an `internal`-channel package (`npm run package:win -w @ds1tr/desktop`) started with `DS1TR_INTERNAL_QA=1`. There is no Settings option, no checkbox, no URL parameter, and the renderer cannot turn it on: it only asks `GET /api/capabilities` (`{ internalQa }`) and renders what the backend reports.

FogHost never reads the player's environment for this: the backend sets (or removes) `DS1TR_INTERNAL_QA` in the host's environment from its own decision (`apps/backend/src/core/internalQa.ts`, `hostEnvironment`).

## Where the code is

- `apps/backend/src/core/internalQa.ts`: the decision (`internalQaEnabled`) and the host environment.
- `apps/backend/src/server.ts`: `INTERNAL_QA` gates the witness persistence, `/api/solver-route/get`, the history flag; `/api/capabilities` reports it.
- `apps/backend/src/core/support.ts`, `supportBundle.ts`: the two route entries live in `INTERNAL_QA_BUNDLE_ENTRIES`, outside `BUNDLE_ALLOWLIST`.
- `tools/fog-host/src/InternalQa.cs`: the host's switch. `HostRunner.cs` writes the sidecar only behind it; `vendor/FogMod/GraphConnector.cs` prints FogMod's predecessor listing only behind it (a marked change to the Apache-2.0 vendored file; no other behavior of the file is touched).
- `apps/desktop/src/App.tsx`, `RunHistoryPanel.tsx`: the entries are rendered only when the backend reports the capability.

Tests: `apps/backend/src/core/internalQa.test.mjs`, `solverWitness.test.mjs`, `apps/desktop/src/ui/solverRoute.test.mjs`, `tools/fog-host/tests/InternalQaTest.cs`.

## Old runs

A run folder written by an older application (0.41.x and earlier QA builds) may already hold a `solver-witness.json`/`solver-route.md` or a `foghost.log` with FogMod's listing. A public build does not read them (no route is served, no bundle carries them). "Clear history" removes the run folders.

## Packaged QA runs

`apps/desktop/scripts/packagedStorageQa.mjs` drives a real packaged build (an unpacked folder or the Portable executable) and, with it, a real Windows process tree. Its bookkeeping lives in `apps/desktop/scripts/qaRun.mjs` (tests: `qaRun.test.mjs`, light, no application started):

- **One run at a time.** The run takes a lock file (`.workspace/qa-runs/packaged-qa.lock`, created exclusively) before it creates or copies anything. A second run is refused (exit code 3) and nothing is started, deleted or stopped. A run that did not end normally (time limit, interruption, crash, a killed script) leaves the lock in place on purpose: the next run refuses until a person has read the previous run folder and deleted the lock by hand. The lock is never cleared automatically and no process is killed because of it (Windows may reuse a process id).
- **One folder per run**, `.workspace/qa-runs/<runId>/` (the id is `qa-<UTC time>-<4 hex>`): `run.json` (status `running`, `passed`, `failed`, `timeout`, `interrupted` or `crashed`, times, mode, what was preserved), `results.log` (a line per check, on the disk before the next step) and `preserved/`.
- **Logs survive.** Before the temporary user data folder is touched, `logs/app.log` and `logs/startup.log` are copied into `preserved/` (the last 2 MiB, tokens, keys and long hexadecimal or base64 values redacted; a copy that still carries spoiler markers is not written). The whole user data folder is never archived. This happens on PASS, FAIL, time limit (`DS1TR_QA_TIMEOUT_MS`, default 20 minutes), interruption and exception. A run that cannot reach its own code (the script process killed from outside) keeps `results.log` and the user data folder, which `run.json` names.
- **Nothing of an unsuccessful run is deleted.** Only a clean PASS removes its own temporary user data folder; the copy of the game is always removed (it is a copy of the clean game, not a diagnostic).
- **Nothing is ever ended by force.** The application is started detached and is asked to close itself (CDP `Browser.close`, `qaAppControl.mjs`); an application that does not end, or one still running when the run times out, is interrupted or crashes, is left running, an incident (the persistent STOP lock) names its process id, and the script ends by itself (exit code 6 for a stop).

Run it sequentially, from a simple process tree, and never while another Electron or packaged application of this project is starting.

**A kept `userData` folder is sensitive.** After an unsuccessful packaged QA run the temporary `userData` folder (`ds1tr-packaged-*` in the system temp folder, named in `run.json` and on the console) is kept on purpose. It can hold the protected installation key, sealed spoiler data and the application logs. Nothing in the repository publishes, bundles or commits it, but do not attach it to an issue, zip it for someone or copy it into the repository; look at it, then delete it by hand. Only the redacted `preserved/` copies in the run folder are meant to be shared.

**The installation key check says what it found.** The application writes `keys/installation-key.json` atomically and reads it back before it starts the backend, and the packaged QA reaches the check only after the backend is listening, so the file is not waited for. The result line distinguishes `N bytes` (present), `the file is MISSING (ENOENT)` (with the folder's contents, which would show a leftover temporary file), `EXISTS but is EMPTY` and `could not be read: <code>`; sharing violations (a scanner holding the file) are retried a bounded number of times and are listed in the line even when a retry succeeded. A FAIL here is a finding to look at, never a reason to add a wait.

