# Release gate for 1.2.0

The one place that lists every check that must pass before the next release (1.2.0) is built and published. It replaces the scattered per-feature QA checklists. The release procedure itself is `docs/RELEASING.md`.

**Status: NOTHING IN THIS DOCUMENT HAS BEEN EXECUTED.** Everything here was implemented and checked only by unit tests, mocks and static checks; none of it was run on a real Windows machine against a packaged build, the real native library or the game. A box is ticked only when evidence exists, and the evidence (command, date, commit, result) goes into the release record, not into this file. Evidence from an earlier commit does not carry over: re-run on the final release commit. An unrun test is never reported as passed.

Rules for the run: use an isolated Windows machine or a clean user profile; never the live Steam game folder (a clean copy of Dark Souls Remastered); do not upload dumps, logs or support bundles anywhere; keep the application offline.

## Execution plan

Three environments, one order. The checks themselves are defined in sections A and B below; this section says where and when each one runs. Nothing has been run or set up yet (no VM, no workflow dispatch).

**Ground rules**

- **One candidate commit.** The version bump and `docs/release-notes/v1.2.0.md` are committed first (local, no tag, no push). Every stage below runs on that exact commit; a fix made later restarts the affected stages (rule at the end of this section).
- **Fresh build, never an old `dist/`.** In the VM: a fresh clone of the candidate commit (`git bundle`, so nothing needs to be pushed), no copied `node_modules`, `dist`, `bin` or `obj`, then `npm ci` and a full build.
- **"Golden 13/13" means real regeneration**: `node apps/backend/scripts/goldenCompatibility.mjs verify` regenerates each of the 13 worlds from its Seed Code (v3 1, v4 3, v5 2, v6 4, v7 3) and compares the package hashes; it must end with `RESULT: PASS` and 13 cases. The unit test `goldenCompatibility.test.mjs` only decodes and re-encodes the codes and does **not** count. No fixture file may differ from the commit (`git diff --stat -- apps/backend/fixtures` is empty); a disagreement is a regression to investigate, never a fixture to re-record.
- **Packaged QA runs on the exact files CI produced** (SHA-256 checked against `SHA256SUMS.txt`), except the Nexus archive, which is built locally (`docs/RELEASING.md`, section 5) and recorded with its own hashes.
- **Evidence leaves the VM only as text**: `results.log`, `run.json` and the redacted `preserved/` logs of each run (`.workspace/qa-runs/<runId>/`), test and verifier output saved with `tee`. No dumps, user-data folders, support bundles, game files or keys are copied out or uploaded, and none go to GitHub.
- **The owner's main computer** runs nothing except stage 5, as one ordered session.

**Environments**

| | CI (GitHub-hosted `windows-latest`) | VM (isolated Windows machine) | PC (the owner's computer with the game) |
|---|---|---|---|
| Used for | what needs no game files and no interactive desktop | everything that needs the game *files* but not the game *running* or a real GPU | what needs the game running, real graphics, several monitors |
| Requirements | the existing `Release (draft)` workflow, unchanged; no game, no secrets beyond the workflow token | Windows 11 x64 (a Windows 10 22H2 snapshot is optional, B); 4 to 6 vCPU, 8 to 12 GB RAM, 150 GB disk (game copy about 8 GB, repository and `node_modules` 2 to 3 GB, builds and golden workspaces the rest); an interactive desktop session; **no GPU needed**; Git, Node 24, .NET 8 SDK, PowerShell 5.1, Defender on; Sysinternals Process Explorer; a clean copy of the DSR files (not run in the VM) | Windows 10 or 11 x64 with Dark Souls Remastered installed, two monitors with different scaling (for example 100 % and 150 %), Process Explorer or `perfmon`; OBS only if available |
| Code in | the owner pushes the candidate commit (a decision outside this plan) | `git bundle` of the local repository on a read-only virtual disk or host-only share; no push needed | the CI-built Setup and Portable, hash-checked |
| Logs out | the Actions run page and its artifact | text files only, through a one-way export disk or share | the owner's notes plus `app.log` and `startup.log` of the run (redacted copies) |
| Antivirus | not applicable | two snapshots: **S-clean** (Defender only, the default) and **S-norton** (Norton installed with the owner's licence). Stage 3 on S-clean, stage 4 on S-norton. Nothing on the main computer is changed | whatever is installed (not changed) |
| Network | open | open only while setting up (clone, `npm ci`, CI artifact download); then host-only or blocked for the offline checks | not changed; the application runs offline by itself |

**Order and checks**

*Stage 0, candidate:* S0 version bump and release notes (local commit; owner approves). Mandatory.

*Stage 1, VM, S-clean, from source:*

| # | Check | Automatable | Owner | Blocker |
|---|---|---|---|---|
| 1.1 | Fresh clone, `npm ci` on Node 24 (Koffi install script must load the prebuilt, no CMake source build), full build of contracts, backend, desktop and the two .NET helpers (A1, A2) | yes | no | yes |
| 1.2 | `npm run typecheck` | yes | no | yes |
| 1.3 | `npm test -w @ds1tr/backend` with the game copy and helpers set (`DS1TR_GOLDEN_GAME_SOURCE` and the helper variables named in the header of `apps/backend/scripts/goldenCompatibility.mjs`); every remaining skip is listed and explained; includes `server.storageLeak.realworld.test.mjs` (A4) | yes | no | yes |
| 1.4 | `npm test -w @ds1tr/desktop` including the real-DPAPI test (A1, A4) | yes | no | yes |
| 1.5 | FogHost and DsrDataTool .NET tests with their environment variables (A1) | yes | no | yes |
| 1.6 | `node tools/i18n/validate.mjs all` (0 errors) and `sync-main-messages.mjs --check` (A1, A6) | yes | no | yes |
| 1.7 | **Golden 13/13 by real regeneration** (A1) | yes | no | yes |
| 1.8 | **Determinism scope check**: `git diff --stat v1.1.0..<candidate> -- apps/backend/src/adapters apps/backend/src/core/generationProfiles.ts apps/backend/src/core/seedCode.ts engines tools/fog-host/src tools/fog-host/upstream apps/backend/fixtures`. Known at this writing (against `5c0be22`): the FogHost Fog-connections sidecar (`FogConnections.cs`, `HostRunner.cs`, written after every validator, failure never fails generation), one added constant, comments. Anything else must be explained before continuing (A1) | yes (a person reads the diff) | reads the result | yes |
| 1.9 | The full 64-character `COMPACT_FOG_CATALOG_V2_SEMANTIC_FINGERPRINT` equals the value the retired document carried (`6c73ee8777629c43759403d0c156cd928107cfcc8d21439ca5f1eff09686e5f0`): **verified statically on 2026-12-11** against `git show 3a6f11b:docs/COMPACT_FULL_FOG_V2.md` (second value on the "semantic fingerprints" line, the one the old script used). `apps/backend/scripts/fogHostE2e.mjs` only writes the constant into its evidence record; it is a standalone end-to-end proof that needs a real installation and has not been run since the move. Run it once here so the record carries the value | yes | no | no (the golden run is the blocking evidence) |
| 1.10 | `release-tools.test.mjs` against a current package, and a Defender scan with `tools/release/defender-scan.mjs` of the built files (A1) | yes | no | yes |

*Stage 2, CI dry run:* the owner pushes the candidate commit and dispatches `Release (draft)` with `create_draft` **off** and `golden_attestation` set to the short hash of the commit that passed 1.7 (the workflow refuses anything else; never enter a hash that was not verified).

| # | Check | Automatable | Owner | Blocker |
|---|---|---|---|---|
| 2.1 | `npm ci` on `windows-latest` with Koffi, backend tests (game-dependent ones skip there, by design), typecheck, desktop tests including real DPAPI in a headless Electron (**never yet run on a hosted runner; if it cannot run there, the VM result of 1.4 stands and the CI skip is recorded**), packaging, `release-verify --publication` (Koffi wrapper and `koffi.node` against `koffi-pin.json`), artifact with Setup, Portable, manifest and `SHA256SUMS.txt` (A1, A2) | yes | pushes and dispatches | yes |
| 2.2 | Not covered by this workflow, so done in the VM: i18n validation, .NET tests, golden, the Nexus archive, any real load of Koffi | | | |

*Stage 3, VM, S-clean, packaged builds (the CI files; the Nexus archive built locally):*

| # | Check | Automatable | Owner | Blocker |
|---|---|---|---|---|
| 3.1 | SHA-256 of the CI files against `SHA256SUMS.txt`; build the Nexus archive and record its hashes | yes | no | yes |
| 3.2 | Setup, Portable and Nexus each: start, generate, Apply, Restore (hashes match the pristine snapshot); no administrator rights; documents still say unsigned (A3) | partly (`packagedStorageQa.mjs` for Setup and Portable) | no | yes |
| 3.3 | **Portable QA "installation key 0 bytes"**: repeat Portable and Setup with the key diagnostic and compare; the log must name the reason when there is no key (A4) | yes | reads the result | yes |
| 3.4 | Real migration: install the published 1.1.0 Setup from GitHub, generate worlds with spoiler files, upgrade to the candidate; plaintext worlds become UNKNOWN, SPOILED keeps its timestamps, plaintext is sealed and removed; settings and history kept (A4, B) | partly | no | yes |
| 3.5 | Ledger (UNSPOILED to SPOILED with timestamp, damaged ledger UNKNOWN, restart), manifest and package digest of an applied world (A4) | yes | no | yes |
| 3.6 | Offline runtime: outbound traffic blocked at the VM level, the whole run still works, and the connection table shows loopback only (A3) | yes | no | yes |
| 3.7 | Public/Internal QA isolation in the packaged public build (A3) | yes | no | yes |
| 3.8 | Challenge Overlay against a **fake game window**: a copy of any classic windowed Win32 program renamed `DarkSoulsRemastered.exe` and set as the configured game folder's executable (the tracker identifies the game by that image name only). Covers: real load of the packaged `koffi.node` and the 10 prototypes, the failure diagnostic when the load is made to fail, Koffi not loaded with the overlay off, tracking in windowed mode, move, resize, minimize, exit, ALT+TAB hide and return, PID/HWND reuse after a restart, click-through and focus (the fake window keeps input), live Spoiler Integrity (Apply, reveal, Restore, damaged ledger, backend killed gives "unavailable" within 90 s), tray with the window hidden, Quit, language change (A5) | partly (a person drives the windows; logs are captured) | no | yes |
| 3.9 | Antivirus with the unsigned `koffi.node`, Defender: Setup, Portable and the Nexus archive (A5) | yes | no | yes |

*Stage 4, VM, S-norton:* repeat 3.2 (start and Apply on Setup and Portable), 3.8 (overlay and `koffi.node` loading) and the install of Setup, and record every warning, block or quarantine by the product (A5, antivirus bullet). This is a compatibility observation: it does not reopen the Windows stall investigation (`docs/DIAGNOSTICS.md`, section 7). **Blocker only if the product blocks or deletes the application or `koffi.node`**; a warning is recorded and documented (`docs/ANTIVIRUS_FALSE_POSITIVES.md`). Owner supplies the Norton licence and installs it in that snapshot only.

*Stage 5, PC, one ordered session* (Setup from CI, overlay on, the application launches the game; end by Restore):

| # | Check | Automatable | Owner | Blocker |
|---|---|---|---|---|
| 5.1 | Real tracking over the real game in windowed, then borderless windowed: appears after the game starts, follows move and resize, hides on ALT+TAB, minimize and exit (A5) | no | yes | yes |
| 5.2 | Click-through and focus: the game keeps all input, the overlay never takes keyboard, mouse or focus (A5) | no | yes | yes |
| 5.3 | DPI and monitors: two monitors with different scaling, move the game between them, change scaling while running, change resolution, straddle both; check the DPI-unaware virtualization case (A5) | no | yes | yes |
| 5.4 | Live Spoiler Integrity on the real game: Apply (UNSPOILED), reveal (SPOILED without restart), Restore (unavailable) (A5) | no | yes | yes |
| 5.5 | Tray with a hidden main window while the game runs; language change on a visible overlay; Quit leaves no process, window or timer (A5) | no | yes | yes |
| 5.6 | Resources over a session of 30 to 60 minutes with the overlay on and, for comparison, off: process handle count flat, CPU of the polling (settles the 200 ms / 500 ms intervals), RAM visible and hidden (A5) | partly (counters logged) | yes | yes |
| 5.7 | Windows sign-out and shutdown with the tray active are not held up (last, because it ends the session) (A5) | no | yes | yes |
| 5.8 | Visual QA of the settings card and the overlay card in English, Polish, Finnish, Japanese, Thai (A6) | no | yes | yes |
| 5.9 | Optional (B): exclusive fullscreen, OBS Display, Window and Game Capture (each separately), watermark after compression, three-monitor layouts, HDR | no | yes | no |

*Stage 6:* collect the evidence into the release record (not into this file); decide the open items in section C; then `docs/RELEASING.md` (the owner tags, pushes and publishes).

**What a fix invalidates.** A fix that touches the generator paths of check 1.8 repeats stages 1 to 3 completely, golden included. A fix confined to the desktop application (overlay, interface, packaging) repeats 1.1 to 1.6 and 1.10, stage 2, and the stage 3 and 5 checks it touches; the golden run is repeated only if the generator paths of 1.8 changed.

## A. Blockers (every one must pass, or the affected feature is withheld and documented)

### A1. Automated gates on the final commit

- [ ] Working tree clean; versions bumped (desktop, backend, contracts) and release notes `docs/release-notes/v1.2.0.md` written.
- [ ] `npm run typecheck`.
- [ ] `npm test -w @ds1tr/backend` (the environment-dependent tests that need a game copy or helpers are run with them available, not skipped).
- [ ] `npm test -w @ds1tr/desktop`, **including the real-DPAPI test** `electron/spoilerKeyDpapi.test.mjs` (headless Electron, Windows only).
- [ ] FogHost and DsrDataTool tests (`DsrDataTool.Tests`, the FogHost self-tests with `DS1TR_FOG_DATA_ROOT`, `DS1TR_PRISTINE_DSR_ROOT`, `DS1TR_TEST_GAME_ROOT`, `FOGHOST_EXE` set).
- [ ] `tools/release/release-tools.test.mjs` with a **current** package present (the verifier test is skipped against a stale local build).
- [ ] `node tools/i18n/validate.mjs all` (0 errors) and `node tools/i18n/sync-main-messages.mjs --check`.
- [ ] Production build of the desktop application and the packaged runtime (`package:win:github`, public channel, unsigned) followed by `tools/release/release-verify.mjs --publication`, which also checks the Koffi wrapper and `resources/koffi/win32_x64/koffi.node` against `apps/desktop/scripts/koffi-pin.json`.
- [ ] **Golden compatibility `goldenCompatibility.mjs verify`: 13/13 PASS on the final commit** (v3 1, v4 3, v5 2, v6 4, v7 3) on a clean game copy and an empty state folder; no fixture edited or re-recorded.
- [ ] **Determinism:** the generator profile is still `ds1tr-gen-v7`, HostVersion `0.7.3`, and the same Seed Code gives the same world and the same file hashes as 1.1.0 (the golden run above is the evidence; a source-level reading is not).

### A2. CI

- [ ] `npm ci` on the `windows-latest` runner succeeds with Node 24, including Koffi's install script (`cnoke --prebuild`, which must only load the prebuilt binary), and the `Release (draft)` workflow is green end to end.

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

### A6. Localization

- [ ] Visual QA of the settings card and the overlay card in English, Polish, Finnish, Japanese and Thai (layout, no clipped text); the automated validators are in A1. Not every one of the 24 languages is clicked through by hand.

## B. Optional compatibility tests (record the result; none blocks the release, none may be claimed untested)

- **OBS capture** (only if OBS is available): Display Capture, Window Capture and Game Capture, each tested separately. Do not declare compatibility from one mode or from the absence of `setContentProtection`.
- **Watermark after video compression:** whether the faint changing pattern survives a typical recording. It is a visual hindrance, not a proof.
- **Exclusive fullscreen:** expected not to show the overlay; record what happens. Borderless windowed is the supported mode.
- Other monitor layouts (three monitors, vertical stacking, a monitor to the left of the primary), HDR, and a fake game window (a plain test window with a known client rectangle) to repeat A5 without the real game.
- Packaged QA of an older installation upgrade over 1.1.0 (settings and history kept).

## C. Not part of this gate

**Smoke world `quick-roaming-repeated` is not a release blocker.** It is one of the in-app test worlds (a QA aid shown only in internal builds or after a hidden shortcut), not part of generation. Its pinned master seed was chosen under the retired profile v1; under v7 the world the full pipeline generates has a Super Smough (12,500 souls) in slot `c2500_0006` where the scenario's text promises an Executioner Smough (5,000), so `smokeTestCatalog.mjs verify` fails for that one world (16 of 17 quick worlds pass). The generated world is valid; only the scenario's promise is wrong. The generator is not implicated: production determinism is what the golden run proves. What stays unexplained is why an engine-only seed search (`smokeWorldSearch.mjs`) disagreed with the full pipeline for this scenario; it is a question about the QA search tool. Not reproduced in this session (it needs the game files). The owner chooses before release: ship with the existing note (the in-app text and `docs/SMOKE_TESTS.md` already say the v7 test worlds were not played), hide the scenario, or re-pin it with a pipeline-level search in the VM (stage 1). Nothing is changed until then.

Windows system stalls around launching the application (`docs/DIAGNOSTICS.md`, section 7) are an open, unexplained limit, not a gate: nothing in 1.2.0 claims to fix them, and the release notes must keep saying so. Nexus Mods publication is a separate owner decision (`docs/RELEASING.md`, section 5).
