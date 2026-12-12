# Release gate for 1.2.0

The one place that lists every check that must pass before the next release (1.2.0) is built and published. It replaces the scattered per-feature QA checklists. The release procedure itself is `docs/RELEASING.md`.

**Status: the candidate commit exists (version 1.2.0, feature freeze); NOTHING IN THIS DOCUMENT HAS BEEN EXECUTED YET.** Everything was implemented and checked only by unit tests, mocks and static checks; none of it was run against a packaged build, the real native library or the game. A box is ticked only when evidence exists, and the evidence (command, date, commit, result) goes into the release record, not into this file. Evidence from an earlier commit does not carry over: re-run on the final release commit. An unrun test is never reported as passed.

## Execution plan

**Decision (owner):** all local QA, builds, packaged runs and real-game tests run on the owner's main computer, in the stages below, one after the other. There is no second computer and no virtual machine. Windows protections and the antivirus product stay as they are: no exception, no disabled protection, no system or dump configuration is changed by the QA. GitHub CI stays a part of the release process (dry run, then the draft) and does not replace any local runtime check.

**Rules for every run**

- **One candidate commit**, version 1.2.0 with `docs/release-notes/v1.2.0.md`. Every stage runs on that exact commit; a fix made later starts a new record for the new commit (rule at the end of this section). No tag, no push, no publication without the owner's consent.
- **Fresh build, never an old `dist/`**: stage 1 deletes the git-ignored build outputs, runs `npm ci` and builds everything again.
- **"Golden 13/13" means real regeneration**: `node apps/backend/scripts/goldenCompatibility.mjs verify` regenerates each of the 13 worlds from its Seed Code (v3 1, v4 3, v5 2, v6 4, v7 3) and compares the package hashes; it must end with `RESULT: PASS` and 13 cases. The unit test `goldenCompatibility.test.mjs` only decodes and re-encodes the codes and does **not** count. No fixture may differ from the commit; a disagreement is a regression to investigate, never a fixture to re-record, and nothing is changed to obtain a PASS.
- **Staged, sequential, no stress.** One stage at a time, one step at a time; no continuous process monitoring (no `tasklist` or WMI polling, no cyclic process creation), no mass process creation, no attempt to provoke the Windows stall. Only real user scenarios are tested. Resource use is read by hand (Task Manager) at the points the stage names.
- **Game copy and paths by configuration**: the clean game copy is given with `--game=<folder>`, `DS1TR_GOLDEN_GAME_SOURCE` or `.workspace/final-qa/config.json` (`{"gameSource": "<folder>", "env": {...}}`, git-ignored). Never the live Steam folder; no game file enters the repository.
- **Evidence stays local.** Logs go to `.workspace/` (git-ignored) and may hold paths or user names; nothing is uploaded automatically. What is shared is text the owner has looked at: `summary.md` (statuses and durations only), `results.log` and `run.json` of a run.

**Where runtime tests run (security-product exclusions)**

A security product can be configured with excluded folders, and the repository and its build output are usually among them. A test that starts the application, its backend, the helpers and the native library from an excluded folder says little about a user whose files are all scanned. So:

- **Building, `npm ci`, typecheck, unit tests and packaging stay in the repository** (stage 1). They start no application.
- **Runtime stages (2, 3, 5, 6) run a copy of the built artifacts under a separate QA root outside every known exclusion.** `final-qa.mjs prepare-runtime` (after a passing stage 1) copies `win-unpacked`, the Setup and the Portable of the current commit **unchanged** (never the Nexus package: stage 1 deletes the Nexus output of earlier builds, and the Nexus package is built and checked in stage 6) to `<QA root>/artifacts/<commit>/` and compares every file with its source by SHA-256. Backend, engines, FogHost, DsrDataTool and the native library are inside `win-unpacked/resources`, so they run from the copy. A QA build made only to get around a configuration is not tested: the candidate itself is.
- The QA root has `artifacts/`, `temp/`, `userdata/`, `workspace/` and `installed/`. The runtime steps get `TEMP` and `TMP` (`temp/`), the throw-away user-data folders of the packaged QA scripts (`userdata/`, through `--user-data-dir`), the game copy and the generated worlds (`workspace/`), and the Setup installation directory chosen by hand (`installed/`). Only supported routes are used (`--user-data-dir`, the temp variables, the installer's folder choice); no production code is changed for QA.
- **The variant `--variant=default` runs the same steps without redirecting temp, user data and workspace**, so that the default behaviour of the application, of Portable (it extracts to the temp folder) and of Setup (per-user installation folder) is also exercised. The real, default user-data folder of an installed application is **not** touched by automated steps (it would be the owner's real profile): it is used only in the manual parts of stage 6 and 7, with an installation the owner accepts to use.
- **Configuration is local and git-ignored** (`.workspace/final-qa/config.json`): `runtimeRoot` (a folder outside every exclusion; never inside the repository), `gameSource`, and `antivirus` with the product name, its attested state and the exclusion list **as the owner wrote it down**. The tool never reads or changes the product's own settings and the list is never copied into the repository, the documents or `summary.md`.
- **Every runtime result carries its context** (`runtime-context-stage<N>.json`, and a path-free table in `summary.md`): where the artifacts, temp, user data, workspace and drivers really are, whether a known exclusion covers each, whether the product is attested active, and a verdict. Test drivers and the headless Electron of the DPAPI test still run from the repository; the context then says **PARTLY NOT REPRESENTATIVE** and names them.
- **What the verdicts mean.** "Under a known exclusion" says only that a listed pattern matches the folder; it does not prove the product skipped the file. "Not under a known exclusion" does not prove the product scanned it: that is the product's decision and is not measured here. No result is called representative of users without exclusions unless this is checked; a result whose runtime components include an excluded one is not.
- **Known limits of the isolation.** The default user-data folder of an installed application and of a Portable build without `--user-data-dir` is in the roaming profile, which may be excluded; Setup's default installation folder and the Portable extraction folder are outside the QA root unless chosen or redirected. The checks that must run there are documented and recorded as default-variant results, with their coverage, not as isolated ones.

**When a run must stop: the persistent STOP lock, inspection and hand-over**

- **Outcome classes.** `startCloseCycles.mjs` ends every run in exactly one class: `PASSED`; `TEST_FAILED` (a functional check failed, or the application ended by itself before it was ready; nothing is left running); `STARTUP_PHASE_TIMEOUT` (a phase after the application's own first steps did not finish in its limit); `SUSPECTED_PROCESS_START_STALL` (the first line of the application's code, or its backend spawn, did not finish in its limit); `CLOSE_BLOCKED`; `SUSPECTED_SYSTEM_STALL` (the driver's own polling stood still for 60 s or more). A confirmed system freeze is **never** a class of the tool: only a crash analysis confirms one.
- **Phases and tool limits.** Read from the application's own `startup.log`: process created, first line, backend spawn, backend ready, window creation, renderer ready, interactive (the page answers `window.desktop.connection()` and the backend answers), controlled close. Tool limits (`START_LIMITS` in `apps/desktop/scripts/qaStartup.mjs`): first line 90 s, backend spawn 90 s, backend ready 15 s after the spawn returned, window and renderer 120 s, interactive 30 s after the renderer, total 300 s, close 45 s. They are limits of the **test tool**, chosen from logged delays of 27 to 42 s per process; they are not criteria of the product. Raising a limit never makes a start that does not reach "interactive" pass, and a start that does reach it passes only with its functional checks.
- **Slow is an observation, not a STOP.** A phase that finishes inside its limit but takes 20 s or more is written down ("slow phase ... consistent with an analysis of a new program by security software; not measured"). About 30 s per process on a fresh, unsigned build is expected on the owner's machine and is not, by itself, a symptom of the Windows stall. A STOP follows only from a phase that ends in the application's own code and does not finish in its limit, from a blocked close, or from the driver's own stall.
- **The application is left running, not killed.** The driver starts the application *detached*: Node puts an ordinary child in a job object that ends it when the driver exits, so nothing could be left for inspection otherwise. This is a different topology from earlier runs (the driver no longer assigns the application to its own job object, which is closer to starting it from Explorer; the application's own backend spawn is unchanged). A run that stops writes its result, opens an incident, records the ids of the processes it started (`inspection.json`, the incident, `run.json`), releases its handles and **ends by itself**. The runner, at its own limit (longer than the driver's worst case), stops only the driver by its own id, never a process tree, and opens an incident of its own. Nothing lists or searches processes.
- **The persistent STOP lock** (`.workspace/final-qa/incidents/`, outside the per-commit folder). While any incident has no resolution, `final-qa.mjs run`, `final-qa.mjs prepare-runtime` and both drivers started by hand refuse to start, whatever the commit. Incidents are append-only files; a resolution is a second file. `final-qa.mjs incidents` lists them; `register-incident` opens one by hand (for example for a stage stopped by the STOP procedure before this lock existed); `resolve-incident <id> --decision "..." --reference "..." --owner-confirmed` ends a diagnostic session and is **only run on the owner's instruction**, with a written reason and a reference to the analysis. A new commit, a passing run or a restart never resolves anything, and the recorded stage result (for example a FAIL) is not changed by resolving. **Ending a stop takes three manual steps, none of them done by the tool:** the owner closes the application that was left running, resolves the incident, and (because a stopped run also keeps its run lock, `.workspace/qa-runs/packaged-qa.lock`) deletes that lock file by hand after looking at the run folder.
- **Handing material to the crash analysis** (the separate crash-analysis project owns Windows crashes and dump archiving; this project owns its own logs and its test tool). Give it, from `inspection.json` and the incident: the outcome class and the reason; the ids of the processes the run started and left; the application's `startup.log` and `app.log` (redacted copies are in the run folder, the originals in the kept user-data folder) and the backend's lines in them; `results.log`, `run.json` and the phase times (per cycle, in `run.json`); the folder of the kept user data; the log of the step in `.workspace/final-qa/<commit>/`; the time of the run in UTC. The security product's own logs and the Windows event logs rotate: they are secured by the owner or the crash analysis right after the run, whatever its result.
- **If the application hangs while Windows still responds** (manual, owner's decision; the tool starts none of this): leave the application running; do not start other programs; (1) create a user-mode dump of the hung application from Task Manager ("Create dump file"); (2) if the option exists on this Windows build, create a live kernel dump from Task Manager (details of the "System" process) without crashing the system; (3) save the security product's own activity logs; (4) optionally, a short WPR/ETW trace of one run, only if the owner decides to add that tracing; (5) hand it all over as above. A hung process listing, or a system that does not respond, is **not** a case for these steps: the absolute STOP procedure applies (start nothing, run no diagnostics, wait for the crash analysis).
- **Detached launch** is the owner's decision of 2026-12-11 (`docs/DECISIONS.md`): QA tooling only, with the representativeness limits stated there. **A single diagnostic cycle** (`final-qa.mjs diagnostic-cycle`) uses the same driver, limits and lock, needs a passing stage 1 and the copied artifacts, records itself under `diagnostics` in the state and never as stage 2. The DevTools snapshot is taken only for a phase after the application's own first steps, never for a suspected process-start stall.
- **The absolute STOP is unchanged.** At the first symptoms of a Windows process freeze: stop QA at once, start no further process, run no extra diagnostics, retry nothing, resume nothing automatically; after a new freeze the crash analysis secures and analyses the new dump first.

**The entry point**

```
node tools/release/final-qa.mjs status
node tools/release/final-qa.mjs run [--from=N] [--only=N] [--game=<clean game copy>] [--variant=default] [--allow-repo-runtime]
node tools/release/final-qa.mjs prepare-runtime
node tools/release/final-qa.mjs verify-nexus   # stage 6: the Nexus package belongs to this commit (manifest commit, clean tree, file hashes)
node tools/release/final-qa.mjs mark <4|6|7> PASS|FAIL --note "what was observed"
node tools/release/final-qa.mjs diagnostic-cycle   # ONE start/close cycle of win-unpacked from the QA copy; a diagnostic, never counted as stage 2 (which needs its three cycles)
node tools/release/final-qa.mjs incidents
node tools/release/final-qa.mjs register-incident --kind=<kind> --summary="..." [--stage=N] [--run=<run id>] [--ref="..."]
node tools/release/final-qa.mjs resolve-incident <id> --decision="why QA may resume" --reference="..." --owner-confirmed   # only on the owner's instruction
```

It runs the stages below in order, from the first one that has not passed on the current commit, and stops at the first one that is not PASS. Records live in `.workspace/final-qa/<commit>/` (`state.json`, one log per step attempt written as the output arrives so a crash keeps it, `summary.md`). Statuses are exact: **PASS**, **FAIL** (a step failed or hit its time limit; nothing is retried), **SKIP** (the stage cannot run here: no game copy configured, or a person has to judge it; the reason is printed), **NOT RUN**. A stage never passes by being skipped. A tree with uncommitted changes is refused unless `--allow-dirty`, and such a record is marked as no release evidence. The packaged runs also use the existing lock (`.workspace/qa-runs/`), one run at a time.

**Before the first run (once)**

1. Existing dumps and diagnostic reports are preserved first: the kernel dump and the minidumps of the system (readable by an Administrator only) are copied by the owner to a folder of their choice, and the copy is listed. A new crash dump would otherwise overwrite the existing one (`Overwrite` is set). The QA changes no dump setting.
2. `tools/diagnostics/check-manual-kernel-dump.ps1` (read-only) tells whether the manual dump method is configured and active; it is the owner's decision whether to change that.
3. No leftover application, FogHost, DsrDataTool or Electron process from earlier tests is running, and `.workspace/qa-runs/` has no lock from an earlier run (a lock left by an unfinished run is looked at by a person first).

**If the system shows freeze symptoms** (new processes start slowly or not at all, growing latency, Task Manager unresponsive, closing the application is unusually blocked, a full freeze): **stop all further tests.** Start no diagnostic process, do not retry, restart or recover anything automatically, and do not resume the QA by itself. If the system still responds, keep the logs. On a hard freeze, a manual dump is the owner's decision. After recovery, first secure the new dump and the logs before anything can overwrite them, then decide with the owner whether and where to continue.

**Stages**

| Stage | Content | Runs as | Checks |
|---|---|---|---|
| 1 | Fresh build of the candidate: purge outputs, `npm ci`, build contracts, backend and desktop, typecheck, locale validation, backend tests with the game environment removed (engine tests skip), desktop tests except the real-DPAPI test, packaging (public channel, unsigned: win-unpacked, Setup, Portable) with the release verification | automatic | A1 (without golden, DPAPI, .NET), A6 validators |
| 2 | win-unpacked with the overlay **off**: three start/close cycles (`startCloseCycles.mjs`): start, backend answers (time recorded), DPAPI key file, close request, the process ends, the backend is gone; each cycle starts only after the previous one ended; a start or close that does not finish in its phase limit is a STOP with the application left running (see the STOP lock above) | automatic | A3 (start), A4 key, A5 "off means nothing runs" |
| 3 | Spoiler Storage Protection: the real-DPAPI test, `packagedStorageQa.mjs` on win-unpacked (encryption, ledger, reveal, restart, regenerate, Apply/Restore, support bundle, no plaintext), the real-world storage-leak test. Migration of an installed 1.1.0 is checked by hand with the Setup build | automatic + person for migration | A4 |
| 4 | Challenge Overlay, only after stages 1 to 3 passed: the real Koffi load and the ten prototypes (`npm run koffi:smoke -w @ds1tr/desktop`) automatically, then by a person with the game on win-unpacked: tracking, monitors and DPI, ALT+TAB, click-through, tray, live Spoiler Integrity, and that tracker and timers stop when the overlay is off | person (`mark 4`) | A5, A6 visual |
| 5 | Engines: full backend tests with the game environment (the files one after the other, from a **new empty state folder**: a real cold start, nothing warmed; parallel files sharing one state folder race on the first preparation of the fog world data), `DsrDataTool.Tests`, `FogHost.Tests` and the QA-telemetry self-test (executable programs: the gate **runs** them with `dotnet run -c Release` and checks their own counts, a non-zero exit, any failure and a floor on the passed count; `dotnet test` would execute nothing), then the **real Golden regeneration** (also from a new empty state folder), and `git diff` of the fixtures must be empty. The helpers are the ones packaged in stage 1 | automatic | A1 (rest), determinism (check D below) |
| 6 | Packages, one at a time: Portable (start/close cycles and the packaged storage QA; **especially important**, because two Windows stalls happened during earlier Portable QA), then Setup (install, run, uninstall) and the Nexus package (`package:win:nexus`, built, `verify-nexus` confirms it is this candidate's own build, then run) by a person | automatic for Portable, person for Setup and Nexus (`mark 6`) | A3, A4 "key 0 bytes" |
| 7 | A normal usage session: generate, Apply, launch the game, overlay, a spoiler status change, close the game, Restore, regenerate, restart the application. CPU, RAM, handles and start times are read by hand; delays and system responsiveness are noted | person (`mark 7`) | A3, A5 resources |

Checks that are not part of the seven stages: the Defender on-demand scan of the built files (`tools/release/defender-scan.mjs`, optional, and it changes no setting), `release-tools.test.mjs` against the fresh package, and the B items.

*Determinism scope check (D), done once on the candidate:* `git diff --stat v1.1.0..<candidate> -- apps/backend/src/adapters apps/backend/src/core/generationProfiles.ts apps/backend/src/core/seedCode.ts engines tools/fog-host/src tools/fog-host/upstream apps/backend/fixtures`. Known at this writing (against `5c0be22`): the FogHost Fog-connections sidecar (`FogConnections.cs`, `HostRunner.cs`, written after every validator, failure never fails generation), one added constant, comments. Anything else must be explained. Only the golden run proves determinism; a source reading does not. The full 64-character `COMPACT_FOG_CATALOG_V2_SEMANTIC_FINGERPRINT` equals the value the retired document carried (`6c73ee8777629c43759403d0c156cd928107cfcc8d21439ca5f1eff09686e5f0`), verified statically on 2026-12-11.

**CI** (a separate part of the release process, never a substitute): the owner pushes a **candidate branch** and starts `Release (draft)` from it with `create_draft` **off** and `golden_attestation` empty. The workflow then installs, builds, tests (backend, typecheck, locales, desktop), loads Koffi for real, packages, verifies and keeps the files as a 14-day artifact; it creates no draft, no attestation and no tag. A real draft needs `create_draft` on and the first 7 characters of the commit that passed stage 5 (the workflow refuses anything else; never enter a hash that was not verified). What CI does not cover: the .NET tests, the golden run, real DPAPI against the packaged build, any game file, the Nexus archive. CI must be green on the final commit before the draft.

**What a fix invalidates.** A fix is a new commit and gets a new record; the owner decides the re-validation scope. A fix that touches the generator paths of check D repeats stages 1 to 6 completely, golden included. A fix confined to the desktop application (overlay, interface, packaging) repeats stages 1 to 3 and the stages it touches; stage 5 is repeated only if the generator paths of D changed. The final golden attestation must name the commit that really passed stage 5.

**Stability report.** The final QA report states: the number of application starts per distribution variant, the number of generated worlds, the run time, the backend start times, the behaviour with the overlay off and on, resource use, observed delays, the number of Windows stalls, and exactly one of the labels **SYSTEM FREEZE OBSERVED**, **NO SYSTEM FREEZE OBSERVED**, **ROOT CAUSE FIX VERIFIED**. The last label needs evidence of the cause, which does not exist: the Chromium network-service and libuv paths were not removed, the earlier changes (removal of the cursor helper and window manipulation, the QA lifecycle fixes, the parallel-run lock, lazy Koffi, sequential component creation, no helper EXE, the passive overlay) are not proven to be the cause, and a run without a stall does not show that the cause is gone. No experiments with Job Objects, detached processes, UtilityProcess or the network-service sandbox are made in this QA.

## A. Blockers (every one must pass, or the affected feature is withheld and documented)

### A1. Automated gates on the final commit

- [ ] Working tree clean; versions bumped (desktop, backend, contracts) and release notes `docs/release-notes/v1.2.0.md` written.
- [ ] `npm run typecheck`.
- [ ] `npm test -w @ds1tr/backend` (the environment-dependent tests that need a game copy or helpers are run with them available, not skipped).
- [ ] `npm test -w @ds1tr/desktop`, **including the real-DPAPI test** `electron/spoilerKeyDpapi.test.mjs` (headless Electron, Windows only).
- [ ] FogHost, DsrDataTool and QA-telemetry tests, executed and counted (`node tools/release/qa-dotnet-tests.mjs <dsrdatatool|foghost|qa-telemetry>`; the FogHost tests with `DS1TR_PRISTINE_DSR_ROOT`, `DS1TR_TEST_GAME_ROOT` and `FOGHOST_EXE` set; `DS1TR_FOG_DATA_ROOT` belongs to the retired legacy data and stays unset, so its 17 data tests are reported as skipped, as in 1.0.0).
- [ ] `tools/release/release-tools.test.mjs` with a **current** package present (the verifier test is skipped against a stale local build).
- [ ] `node tools/i18n/validate.mjs all` (0 errors) and `node tools/i18n/sync-main-messages.mjs --check`.
- [ ] Production build of the desktop application and the packaged runtime (`package:win:github`, public channel, unsigned) followed by `tools/release/release-verify.mjs --publication`, which also checks the Koffi wrapper and `resources/koffi/win32_x64/koffi.node` against `apps/desktop/scripts/koffi-pin.json`.
- [ ] **Golden compatibility `goldenCompatibility.mjs verify`: 13/13 PASS on the final commit** (v3 1, v4 3, v5 2, v6 4, v7 3) on a clean game copy and an empty state folder; no fixture edited or re-recorded.
- [ ] **Determinism:** the generator profile is still `ds1tr-gen-v7`, HostVersion `0.7.3`, and the same Seed Code gives the same world and the same file hashes as 1.1.0 (the golden run above is the evidence; a source-level reading is not).

### A2. CI

- [ ] `npm ci` on the `windows-latest` runner succeeds with Node 24, including Koffi's install script (`cnoke --prebuild`, which must only load the prebuilt binary); the `Release (draft)` workflow is green end to end as a dry run (`create_draft` off) on the candidate branch, including the real Koffi load step. CI never replaces the local stages.

### A3. Packaged builds (Setup, Portable, Nexus archive)

- [ ] Each of the three starts, generates a world, Applies it, and Restores the original files (hashes match the pristine snapshot).
- [ ] **Offline runtime:** no outbound connection in normal use (loopback only); the offline-runtime suite passes against the package.
- [ ] **Public/Internal QA isolation:** a public build contains and writes none of the Internal QA material (solver route, QA telemetry, smoke tools beyond what the public channel shows).
- [ ] Windows installers/Portable start without administrator rights; the application is still unsigned and the documents say so.

### A4. Spoiler Storage Protection and Spoiler Integrity

- [ ] **Real DPAPI** (see A1) and `server.storageLeak.realworld.test.mjs`: no spoiler data readable in the run folder, package, logs, exports or support bundle.
- [ ] **Portable QA "installation key 0 bytes" FAIL:** repeat the Portable packaged run with the key diagnostic; the log line `spoiler storage key: ...` must name the reason if there is no key. Compare Setup and Portable. Cause is currently **unknown** and the failure was not reproduced by analysis.
- [ ] **Real migration** of an older installation: worlds whose spoiler files were readable plaintext become UNKNOWN (never UNSPOILED), SPOILED keeps its timestamps, the plaintext is sealed and removed.
- [ ] **Ledger:** UNSPOILED to SPOILED on reveal with a timestamp; a damaged ledger shows UNKNOWN; restart keeps the state.
- [ ] **Manifest and package digest:** the manifest and the package digest of an applied world match the files.

### A5. Challenge Overlay and the window tracker (an optional feature, off by default)

If any of these fails, the overlay is withheld from 1.2.0 or documented as experimental; it must not break the randomizer.

- [ ] **Real load of Koffi** from the packaged `resources/koffi/win32_x64/koffi.node` (and from `node_modules` in development): all 10 Win32 prototypes declare and run; a deliberate load failure shows the diagnostic in the settings card and the randomizer keeps working. With the overlay off, Koffi is not loaded and no extra window, tracker or timer exists.
- [ ] **Real tracking** of the game in windowed and borderless windowed mode: the overlay appears after the game starts and is activated, follows a move and a resize, hides on ALT+TAB to another application, on minimize and on game exit, and returns when the game is foreground again.
- [ ] **Click-through and focus:** the overlay never takes the keyboard, the mouse or the focus; the game keeps all input.
- [ ] **Foreground tracking** is passive: the overlay does not appear over another program; HWND/PID reuse after a game restart does not leave a stale overlay.
- [ ] **DPI and several monitors:** at least two monitors with different scaling (for example 100 % and 150 %): move the game between them, change the scaling while running, change the resolution, and a window straddling both; the card stays inside the client area at the right size. **Check DPI-unaware virtualization** (`docs/CHALLENGE_OVERLAY.md`, section 3.4); if coordinates disagree, the limit is documented and fixed or the feature withheld.
- [ ] **Live Spoiler Integrity on the overlay:** Apply a world (UNSPOILED), reveal (SPOILED and the date appear without a restart), Restore vanilla (unavailable), a damaged ledger (UNKNOWN). **Loss of the backend** (kill it) shows "unavailable" within the 90 s TTL, never a stale UNSPOILED.
- [ ] **Tray and a hidden main window:** Reveal/Apply still reach the overlay while the window is hidden to the tray (renderer throttling); Quit ends the application and the backend; turning the tray off returns the window; **Windows sign-out and shutdown with the tray active** are not held up.
- [ ] **Language change** updates a visible overlay without switching it off and on.
- [ ] **Resources:** process handle count stays flat over a long run; CPU of polling in the foreground (200 ms) and background (500 ms) is acceptable (this also settles the final intervals); RAM visible and hidden; no orphaned overlay window, timer or handle after quit or after the game exits.
- [ ] **Antivirus** behaviour (at least Windows Defender, and the vendor of any product that reacted before) with the unsigned `koffi.node`, in Setup, Portable and the Nexus archive.

### A5b. Original game files (the reference-verified restore point)

Runs on the candidate build with the player's own installation. Close Dark Souls Remastered and every randomizer first; never experiment on the only copy of a world you care about.

- [ ] **Clean install, known build:** the card shows "Reference verified", the installed game "Known original", counts with 0 differing, missing and extra, Randomizers "Supported".
- [ ] **A restore point made by 1.0.0 or 1.1.0** is recognized as reference verified with no question asked.
- [ ] **Modified install without `.bak` files** (for example a changed parameter file): Generate and Apply are closed, the card names the changed files and offers Verify in Steam; no restore point is made silently.
- [ ] **Extra file of another tool:** listed under "Extra", never deleted by the application; after the person deletes it and verifies in Steam, Check files and Save original files again work.
- [ ] **Verify in Steam** opens Steam's verification (Steam running or not: the failure text and the manual steps appear); clicking it changes nothing in the application until Check files is pressed.
- [ ] **Applied world, then Steam verification:** the card reads the stale journal as retired, the history marks the world restored, and the next Generate works; a world still applied blocks Save again.
- [ ] **Restore** still returns the original game from an applied world.
- [ ] **Game update** (when one is available, or a copy of the install with the executable replaced): "version changed" points to the card, Restore is refused with an explanation, Save again after a Steam verification works.
- [ ] **Unknown version** (a copy with other data): the card asks for the confirmation checkbox; confirmed, Restore works, Generate stays closed.
- [ ] **Lost application data** (state folder moved away on a copy): modded files are not accepted as original.
- [ ] **Interrupted save** (close the application during the save): on the next start the state is consistent or a clear instruction is shown.

### A6. Localization

- [ ] Visual QA of the settings card and the overlay card in English, Polish, Finnish, Japanese and Thai (layout, no clipped text); the automated validators are in A1. Not every one of the 24 languages is clicked through by hand.

## B. Optional compatibility tests (record the result; none blocks the release, none may be claimed untested)

- **OBS capture** (only if OBS is available): Display Capture, Window Capture and Game Capture, each tested separately. Do not declare compatibility from one mode or from the absence of `setContentProtection`.
- **Exclusive fullscreen:** expected not to show the overlay; record what happens. Borderless windowed is the supported mode.
- Other monitor layouts (three monitors, vertical stacking, a monitor to the left of the primary), HDR, and a fake game window (a plain test window with a known client rectangle) to repeat A5 without the real game.
- Packaged QA of an older installation upgrade over 1.1.0 (settings and history kept).

## C. Not part of this gate

**Smoke world `quick-roaming-repeated` is not a release blocker, and is marked as requiring re-validation.** It is one of the in-app test worlds (a QA aid shown only in internal builds or after a hidden shortcut), not part of generation. Its pinned master seed was chosen under the retired profile v1; under v7 the world the full pipeline generates has a Super Smough (12,500 souls) in slot `c2500_0006`, where the scenario's text promised an Executioner Smough (5,000). `smokeTestCatalog.mjs verify` therefore fails for that one world (16 of 17 quick worlds pass). The generated world is valid and the generator is not implicated (production determinism is what the golden run proves). Only that one slot was observed, so the rest of the scenario text could not be corrected unambiguously: the scenario text and the in-app note now say that it **requires re-validation**, and no seed search was made. Re-validating it (a pipeline-level search, or hiding the scenario) is later work, not 1.2.0 work.

Windows system stalls around launching the application (`docs/DIAGNOSTICS.md`, section 7) are an open, unexplained limit, not a gate: nothing in 1.2.0 claims to fix them, and the release notes must keep saying so. Nexus Mods publication is a separate owner decision (`docs/RELEASING.md`, section 5).
