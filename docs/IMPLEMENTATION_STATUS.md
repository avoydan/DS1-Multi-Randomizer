## Challenge Overlay: passive game-window tracker implemented (Koffi 2.16.4), runtime QA pending (2026-12-11; branch `main`; local commits, no version bump, no tag, no push; generator stays `ds1tr-gen-v7`, HostVersion stays 0.7.3)

Spec: the owner's "CHALLENGE OVERLAY - WINDOW TRACKER IMPLEMENTATION". Details, the Koffi review, packaging and the updated runtime-QA plan: `docs/CHALLENGE_OVERLAY.md` (sections 3, 11, 12). This resolves the tracker blocker recorded below.

- **Tracker:** a passive foreground-window poll (200 ms game active, 500 ms otherwise, no overlap, emits on change only) over exactly 10 Windows API functions through Koffi in the main process; the game is identified by its process image path, `OpenProcess` only with `PROCESS_QUERY_LIMITED_INFORMATION`, handles closed in `finally`. No helper EXE, no spawn, no hooks, no `SetWinEventHook`, no memory reads, no admin.
- **Lazy:** Koffi loads only when the backend is ready, the main window is shown and the overlay is on. A load failure shows a diagnostic in the settings card and never affects the randomizer.
- **Packaging:** Koffi 2.16.4 pinned exactly; the wrapper is vendored into the asar, `koffi.node` ships through `extraResources`; bytes are checked against `apps/desktop/scripts/koffi-pin.json` and by `release-verify`. The binary is unsigned. No package was built.
- **Fixes:** stale UNSPOILED (TTL 3 min to 90 s, immediate refresh and in-flight-answer discard on Reveal/Apply/Restore); a language change updates an existing overlay; the overlay settings are documented as application settings in the settings inventory (not generator settings, not in the Seed Code).
- **Verified (mocks and static checks only):** `windowsTracker.test.mjs` 28, `challengeOverlay.test.mjs` 40, `challengeOverlayWiring.test.mjs` 11, `stageKoffi.test.mjs` 7; desktop suite without the real-DPAPI test 329 pass, 1 skipped (the release verifier test skips against a stale pre-Koffi local build), 0 fail; typecheck clean; locale validation 0 errors.
- **NOT run:** the real native tracker, real Koffi prototypes, Electron, the game, Setup, Portable, packaged QA, `package:win`, OBS, Golden 13/13. OBS Display/Window/Game Capture behaviour is not tested.

## Challenge Overlay 1.0: implemented, game-window tracker BLOCKED, runtime QA pending (2026-12-10; branch `main`; local commits, no version bump, no tag, no push; generator stays `ds1tr-gen-v7`, HostVersion stays 0.7.3)

Spec: the owner's "CHALLENGE OVERLAY 1.0 - START IMPLEMENTATION". Full description, the tracker analysis and the combined runtime-QA plan: `docs/CHALLENGE_OVERLAY.md`. No Electron, packaged build, game, engine process or real world was started.

- **Encryption closure (first).** A safe diagnostic says why the installation key is unavailable (`spoilerKey.ts`, logged at startup). An UNSPOILED world whose spoiler files were readable plaintext becomes UNKNOWN on migration (`markPlaintextExposed`), never UNSPOILED; SPOILED and its timestamps stay.
- **Implemented:** settings (off by default; position, size, opacity, World ID or Seed Code, watermark, tray), the placement geometry from the client area with a DPI scale, the applied-world endpoint (activation journal plus the existing ledger, read-only), the view model with a keyless public watermark and a 3-minute staleness limit, the lifecycle controller (nothing exists while off), the click-through non-focusable overlay window, the optional tray, the settings card with a preview, 24-language strings.
- **BLOCKED:** following the real game window. The repository has no FFI or native module and a helper process is forbidden; the overlay is built behind a `GameWindowTracker` interface with a null implementation, so it cannot be switched on in this build. The owner chooses between an in-process FFI binding and an in-repo N-API addon (`docs/CHALLENGE_OVERLAY.md`, section 3); no binary dependency was added.
- **Verified (synthetic only):** `challengeOverlay.test.mjs` 28, `challengeOverlayWiring.test.mjs` 8, `appliedWorld.test.mjs` 4; desktop suite without the real-DPAPI test 280/280; typecheck clean; locale validation 0 errors and the main messages in sync. These say nothing about a real game window, DPI, OBS or Windows.
- **NOT run (pending an isolated Windows environment):** everything in the runtime-QA plan (`docs/CHALLENGE_OVERLAY.md`, section 12), the real-DPAPI test, packaged QA, Golden 13/13, a production build.

## Spoiler storage protection: resumed after the Windows investigation (2026-12-10; branch `main`; local commits, no version bump, no tag, no release; generator stays `ds1tr-gen-v7`, HostVersion stays 0.7.3)

Spec: the owner's "RESUME SPOILER STORAGE PROTECTION". No Electron, packaged build, engine process or real world was started; runtime QA is pending and is to be done in an isolated Windows environment.

- **Portable QA "installation key 0 bytes" FAIL: not a production defect, not a short race, cause UNKNOWN.** Static analysis: the key file is written atomically (temporary file, flush, rename), read back and verified, and this happens in the Electron main process BEFORE the backend is spawned (`main.ts`, `spawnBackendOnce`); the QA only reaches the check after the backend is listening. In the Portable run of 2026-12-10 20:11 the application log says `spoiler storage key: new`, the file was 257 bytes and valid from 20:11:09, 28 s before the backend was listening, and the QA (which already waited 10 x 500 ms) still printed "0 bytes". So the file was there and complete; the QA's read failed, and the QA swallowed the error (`readFile(...).catch(() => '')`), printing "0 bytes" for a missing, an empty and a locked file alike. The reason the read failed (a scanner holding the new file open is the most plausible, not shown) can only be found by a runtime run.
- **Fixed (test infrastructure, no production change):** `inspectKeyFile` / `describeKeyInspection` in `apps/desktop/scripts/qaRun.mjs`: a missing file (with the folder's contents) or an empty one fails at once with its own message, only a sharing violation (EBUSY, EPERM, EACCES) is retried (bounded) and every error seen is reported even after a recovery, any other error is a verdict. The assertion is unchanged (a present, DPAPI-wrapped key); no wait or timeout was added. The lock, the unique run id, the preserved redacted logs and the lifecycle of the child are untouched.
- **Tests added (no Electron):** `qaRun.test.mjs` 13 (3 new), `electron/spoilerKey.test.mjs` 7 (1 new: an empty key file is replaced loudly and kept as evidence, a leftover temporary file of an interrupted write changes nothing and is not deleted, a reader never sees a partial file).
- **A stale generated file found and regenerated:** `docs/settings-inventory.json` and `docs/SETTINGS_INVENTORY.md` ("Implemented in" lists found by search) were out of date since the storage commit added `spoilerVault.ts` and `runSpoilerFiles.ts`; `settingsCoverage.test.mjs` failed. Regenerated with `apps/desktop/scripts/settings-inventory.mjs` (4 + 4 lines).
- **Checks run (sequentially, light):** typecheck (contracts, backend, desktop, electron) clean; 24 backend core test files that start no process: 195/195; `spoilerVault` 15, `runSpoilerFiles` 12, `spoilerIntegrity` 21; desktop tests without the real-Electron DPAPI test: 243/243 after the inventory fix; `tools/i18n/validate.mjs all` 0 errors (23 translations + the English source) and `sync-main-messages --check` in sync.
- **NOT run (forbidden here, pending an isolated Windows environment):** the real DPAPI test (`spoilerKeyDpapi.test.mjs`), `server.storageLeak.realworld.test.mjs`, the whole backend suite with the engine tests, FogHost tests, Golden 13/13 and `spoilerIndependence` on the final commit, a production build, every packaged run (win-unpacked re-run, Setup, Portable, Nexus variant, offline runtime), the targeted visual QA.

## Windows process-lifecycle audit follow-up and packaged-QA hardening (2026-12-10; branch `main`; local commit, no version bump, no tag, no release; generator stays `ds1tr-gen-v7`, HostVersion stays 0.7.3)

Spec: the owner's "WINDOWS DEADLOCK - FOLLOW-UP INVESTIGATION & OWNER DECISIONS". The findings (kernel dump of the 10 Dec freeze, upstream sources) are in the owner's CrashDump Doctor folder and in the audit reports, not in this repository.

- **Done in the repository:** packaged-QA hardening only (`apps/desktop/scripts/qaRun.mjs`, `qaRun.test.mjs`, `packagedStorageQa.mjs`, `docs/INTERNAL_QA.md`, "Packaged QA runs"): a lock against parallel runs that a run which did not end normally keeps, one log folder per run, `app.log` and `startup.log` preserved redacted before any cleanup, a time limit, nothing deleted from an unsuccessful run, no kill by name or remembered process id. Not run against a packaged build (owner's restriction); checked by `node --check` and 10 light unit tests.
- **Deliberately NOT changed (owner decisions):** the backend is still started by Electron main with Node `spawn` (not `detached`, so libuv's kill-on-close job and its lifecycle guarantee stay), not migrated to `utilityProcess`, no new flags, no Portable change, no dependency update. Reasons: the audit shows the Chromium Network Service launch (a separate path) is the suspected deadlocking side; those changes would only remove the libuv half.
- **Spoiler storage:** unchanged (`2b8f02e`, `d5e207c`).
- **Check at every future Electron update (owner decision, 2026-12-10):** libuv PR #5458 ("win: assign each spawned process to its own job", merged into libuv `v1.x` on 2026-12-01, not in any release at that date). When a new Electron brings a Node whose `deps/uv` contains it (`src/win/process.c`: a per-process job, the child created suspended, no self-assignment), note it in the release audit. It only removes the libuv half of the suspected race; the Chromium Network Service launch is a separate path and the deadlock itself is in a security driver plus the Windows kernel. Also re-check then whether Electron still lists `kNetworkServiceSandbox` in `disable_features` (`shell/browser/feature_list.cc`). Decisions in force: `detached`, `utilityProcess` and the network sandbox are DEFERRED, `NetworkServiceInProcess`, a custom Electron/Chromium build and any weakening of the sandbox are REJECTED, Portable stays.
- **Kept `userData` folders of a failed packaged QA run (static check):** they live in the system temp folder (`ds1tr-packaged-*`), outside the repository; nothing in the repository, the installer (`electron-builder.yml` packages only `dist`, `dist-electron`, `package.json`, the runtime and the icon), the release workflow (uploads only `apps/desktop/release/assets/*`) or the support bundle (built by the running application from its own diagnostics) reads, publishes or commits them. The run folder (`.workspace/qa-runs/`) is git-ignored and holds only redacted copies of two logs plus `run.json`/`results.log`. They can still contain the installation key envelope, sealed spoiler data and logs, so a person must not zip, attach or upload them by hand; delete them only after looking.

## Spoiler storage protection and integrity hardening (2026-12-10; branch `main` after `e59fd15`; local commits, no version bump, no tag, no release; generator stays `ds1tr-gen-v7`, HostVersion stays 0.7.3)

Spec: the owner's "SPOILER STORAGE PROTECTION & INTEGRITY HARDENING" task. Contract and threat model: `docs/HINT_SHEET.md` section 11, `docs/SECURITY_AND_PRIVACY.md`, `docs/DIAGNOSTICS.md`.

- **Audit (real worlds through the real server, v7 items / enemies / bosses / Fog / all, v5, spoiler log on and off).** Plaintext found in every run folder: `spoiler.txt`, `randomizer.json` (every placement, 0.4-2 MB), `cheat-locations.txt` (written even with the spoiler log off), `hints.json`, two copies of `fog-connections.json`, `foghost.log` (v5: a post-boss route line), `request.json` (an enemy parameter clone map) and `run-manifest.json` (`keyAreas`). In a combined-only world the package IS the engine's seed folder, so the three engine reports were in the package, listed in its manifest and hash-verified by Apply.
- **Protection.** AES-256-GCM envelopes (`spoilerVault.ts`) bound to the kind of file and the Seed Code; one random master key per installation, wrapped with Windows DPAPI by the Electron main process (`safeStorage`, `electron/spoilerKey.ts`) and handed to the backend over IPC only; no plaintext fallback. Sealed: hints, Fog connections, raw spoiler, FogHost logs, the ledger. Removed after every generation: the engine reports of every attempt and the plaintext Fog files; the package manifest is rewritten first (atomically) without them and without the key areas, then the files are deleted. A failed generation is purged the same way. Startup migrates earlier plaintext (sealed, read back, then deleted; interruption safe; an UNSPOILED world that had readable files is first marked UNKNOWN, 2026-12-10 follow-up `3b7cb54`) and purges run folders no history entry knows.
- **Ledger.** Authenticated: an edited, cut, plaintext, swapped or other-installation file is damaged (UNKNOWN, degraded); a ledger lost next to existing worlds is a lost record; no key means no reads, no writes, no reveals. The old plaintext ledger is migrated once, when the key is first made.
- **Contract decision.** The in-app package of a combined-only world no longer holds `randomizer.json`, `spoiler.txt` and `cheat-locations.txt` (not game files; Apply and Restore do not read them; `sealedAuxiliary` in the manifest keeps path, size and hash). Done after `generateRun`, in the server, so the generator, the golden harness and the golden digest are unchanged; Apply and Restore were run on a sealed combined-only world on a real game copy.
- **Tests (new).** `spoilerVault` 15, `runSpoilerFiles` 12, ledger tests extended to 21, `electron/spoilerKey` 6 and **the real DPAPI** (`spoilerKeyDpapi.test.mjs`, a real headless Electron, no mock), `server.storageLeak.realworld.test.mjs` (real worlds with seed-specific controls taken from the world's own sealed artifacts, scanned before and after the reveal, plus a negative control for the scanner, plus Apply/Restore): 8 of 8 on a clean game copy. Packaged public build (GitHub channel, `win-unpacked`, real Electron, real DPAPI, real backend): 25 of 25 (`apps/desktop/scripts/packagedStorageQa.mjs`): key file wrapped, sealed artifacts, no plaintext before or after the reveal, restart keeps the key, status and data, Regenerate, Apply, Restore, support bundle, delete and Clear history.
- **Localization.** Three new texts in 24 languages; unused `history.viewSpoiler`, `history.detailsTitle.spoiler`, `app.spoiler.*` removed from all 24; validator 0 errors. Layout checked on the changed surfaces only (preview, EN/PL/FI/JA/TH), not a full sweep (intentionally skipped).
- **Limits.** Not secure erase; not protection against a modified application, memory inspection, the same Windows user running code, rollback of the whole application state, or another installation. Data copied to another computer or Windows account cannot be decrypted (Portable moved with its data: worlds read UNKNOWN, Regenerate recreates the data). Technical metadata that stays in the clear and is not a report of where things are: enemy parameter clone map in `request.json`, counts and movable/fixed key names in the manifest, FogHost failure details in the generation log of a failed run (the world does not exist).

## Fog hints and Spoiler Integrity (2026-12-10; branch `main` after the published 1.1.0; local commits, no version bump, no tag, no release; generator stays `ds1tr-gen-v7`, HostVersion stays 0.7.3)

Spec: the owner's "FOG HINTS / SPOILER INTEGRITY" task. Details and the contract: `docs/HINT_SHEET.md` (sections 7-10), `docs/DIAGNOSTICS.md`, `docs/INTERNAL_QA.md`.

- **Existing state found.** The combined engine's `spoiler.txt` (a raw spoiler of the items) was one click away in the Run history menu (*View spoiler file*); `foghost.log` (host messages; the v5 profile prints connection lines such as the post-boss route event, a public v7 log does not) was only on disk and in the bundle's relevant log; FogMod's own connectivity listing and the Solver Route / Solver Witness were already internal QA only (`docs/INTERNAL_QA.md`) and are **unchanged**. There was no public list of the Fog connections and no record of who had read what.
- **World / Fog connections.** FogHost writes `fog-connections.json` from the **final accepted graph** (after the validators, before the game data; never parsed from `foghost.log`, rejected attempts never leak); the backend copies the accepted attempt's file next to the run, outside the package. Old worlds say "Fog connection data is not available for this older world." (nothing regenerated automatically). The Hint Sheet has the tabs *Items | World / Fog*, a *Connections* and an *Area hints* view, a scope filter, a one-way filter, search on either side, technical ids behind an expander, and HTML / TXT / JSON export (export schema 2 adds `fogConnections`; version 1 fields unchanged). Real data checked: a v7 world has 107 connections (47 fixed, 5 one-way, 109 areas, 214 gate texts, all readable); gate texts that are maintainer notes (v5-era) are not shown as names.
- **Spoiler Integrity.** An application-level indicator, per full Seed Code, in its own atomic ledger (`spoiler-integrity/spoiler-integrity.json`): `UNSPOILED` / `SPOILED` (permanent, first-view time kept) / `UNKNOWN` (every pre-existing world on first start, an unreadable or damaged ledger; never promoted to UNSPOILED by an error, a regeneration or a deleted entry). A confirmation precedes the first reveal, SPOILED is written **before** the data is asked for, a failed write reveals nothing, and the backend refuses the data endpoints (`SPOILER_NOT_REVEALED`) until the record exists, so skipping the dialog gets nothing. Hints, Fog connections, the raw spoiler, the FogHost log and any hint export reveal; Run history, settings, Generate / Apply / Restore / Regenerate, Diagnostics, the manifest and the support bundle do not. *View spoiler file* is gone from the Run history menu; the raw spoiler and the FogHost log are in *Diagnostics -> Generation artifacts* behind the same confirmation. Run history shows a text badge; *View settings* has a *Spoiler integrity* block. Challenge receipt: **DEFERRED** (see HINT_SHEET.md section 8).
- **A leak found and closed.** The run manifest names the area of every key item and Lord Soul (`keyPlacement.summary.keyAreas`) and was shown without confirmation by the manifest artifact, Diagnostics and the support bundle. All three, and the manifest in the generate response to the interface, now use a copy without that field (`core/manifestRedaction.ts`); the generator's manifest in the run folder and the package is untouched. Files on the person's own disk stay readable: this is an indicator, not a lock.
- **The generation log is clean (checked on real runs).** A v7 world (shuffled keys, all three engines) and a v5 world were generated with every `log` event printed: FogHost's console output never becomes a generation event (it stays in `foghost.log`, which is behind the confirmation), and the only events are the data tool's counts. So the live log, `generation.log`, `backend.log` and the support bundle's `relevant-generation.log` carry no connection, route or placement line.
- **Localization.** All new texts in all 24 languages (`hints.tabs/items/fog/integrity`, `diagnostics.artifacts`): `tools/i18n/validate.mjs all` 0 errors, `sync-main-messages --check` in sync; the English and Polish texts were written first and the other 22 translated by parallel agents against each language's own terminology.
- **Determinism and package: unchanged, shown.** `goldenCompatibility.mjs verify` on a clean game copy and an empty state folder with the rebuilt FogHost: **13/13 PASS**, run on the rebuilt FogHost before and again on the final commit `c5dd8fd` (v3 1, v4 3, v5 2, v6 4, v7 3; no fixture edited or re-recorded), so every package digest equals the recorded one; a v7 probe run twice gave identical file hashes. No change to the generator, the profile, the Seed Code, the seed derivation, the Fog topology, the retries or any game file.
- **Tests.** `FogHost.Tests` 127 passed / 0 failed / 16 skipped; backend suite 712 tests (705 passed, 0 failed, 7 skipped) including `fogConnectionsStore`, `fogHints`, `spoilerIntegrity`, `manifestRedaction`, `server.spoiler.integration` and the extended `hintSheet`; desktop 223/223 including `src/ui/spoilerIntegrity.test.mjs`; typecheck clean. UI checked in the preview (`apps/desktop/dev-preview`, canned data; the stub now answers the new endpoints): the confirmation, the badge in every state, the World / Fog tab, the Diagnostics artifacts and the reveal flow end to end, with no horizontal overflow of the page, the history row, the dialog or the sheet at 900, 967, 1100, 1266, 1280, 1366, 1447, 1600 and 1920 px in en, pl, de and fi, at 900, 1100, 1266 and 1920 px in vi, th, ja, ko, hu and fr, and the longest SPOILED badge with its date at 900 and 967 px in uk, cs, fi and th.
- **Limits / next.** Per installation only (another computer, a copied file or deleted application data are not seen). Unused texts `history.viewSpoiler`, `history.detailsTitle.spoiler` remain in the locale files (harmless). Gameplay verification of the connection list against a played world is **GAMEPLAY UNVERIFIED** (it is the generator's own graph).

## 1.1.0 PUBLISHED ON GITHUB (2026-12-10; DS1 Multi Randomizer 1.1.0, 24-language localization; documentation only, no code change)

DS1 Multi Randomizer 1.1.0 is a public GitHub Release: <https://github.com/avoydan/DS1-Multi-Randomizer/releases/tag/v1.1.0> (published 2026-12-10T03:57:48Z; stable, not a prerelease, not a draft, Latest). `v1.0.0` stays public as the earlier release. **Nexus Mods is NOT published.**

- **Source and tag:** release commit `5c0be22221826b1e753c2ad0456e8261d02839b7` (`main`, pushed as a fast-forward, `bb31958..5c0be22`). Annotated tag `v1.1.0` (message `DS1 Multi Randomizer 1.1.0`, tag object `4561dd9efd2581eec7e8f89eb54b0cec0a6dd4bf`) resolves to that commit; the local tag, the remote tag, the GitHub API tag and the release `target_commitish` agree.
- **Built by CI, not locally:** workflow `Release (draft)`, run 48467304627 (`workflow_dispatch`, `version=1.1.0`, `golden_attestation=5c0be22`), every step green: backend tests, typecheck, desktop tests, packaging (public channel, unsigned), `release-verify --publication` = OK for unsigned-release mode, build provenance attestation for the 6 staged files. The golden fixtures cannot run in CI: **13/13 PASS on `5c0be22`** were run locally on a clean game copy and an empty state folder (`goldenCompatibility.mjs verify`; v3 1, v4 3, v5 2, v6 4, v7 3; no fixture was edited or re-recorded).
- **Assets (6, exactly the staged files):** `DS1-Multi-Randomizer-1.1.0-Setup-x64.exe` 160,993,356 bytes, SHA-256 `621f997459683f563d32d00105b6fb4074ecb38825e70156a59bda53ae662644`; `DS1-Multi-Randomizer-1.1.0-Portable-x64.exe` 160,356,626 bytes, SHA-256 `3da0d0769c7b9f0864dbbbfa431d682a4a6a7af0307b25ac4c1a496b707320c1`; the `.blockmap` (167,933), `latest.yml` (377; inert electron-builder metadata, the application has no updater that reads it), `release-manifest-1.1.0.json` (4,739; commit `5c0be22…`, `workingTreeClean: true`, `UNSIGNED`, `ds1tr-gen-v7`) and `SHA256SUMS.txt` (504). Only the CI bytes were published; the local rehearsal bytes of the same commit differ (builds are not claimed to be reproducible).
- **Verified after publication (anonymous):** `/releases/latest` redirects to `v1.1.0` (web and API); every asset downloads without authentication at its expected size; `sha256sum -c SHA256SUMS.txt` passes; `gh attestation verify` passes for all 6 files (source digest `5c0be22…`, signer workflow `release.yml@refs/heads/main`, that run); the release body equals `docs/release-notes/v1.1.0.md` and renders (headings, lists, the quoted translation note); the README on `main` shows 1.1.0 and the 24 languages. Content of the CI-built Setup (`app.asar` extracted from the installer): version 1.1.0, all 24 languages in the renderer bundle, the 24 main-process message tables, no pseudo-locale, no updater library, no SignPath, no analytics or telemetry SDK, no `api.github.com` or `raw.githubusercontent.com` reference. No executable was run.
- **Gates on the release commit:** typecheck clean; desktop 215 tests, 215 pass (settings inventory, offline-runtime suite and release-tools tests included; two release-tools tests skip until a package of the version exists); backend 674 tests, 667 pass, 0 fail, 7 skipped (unchanged); `validate.mjs all` 24 of 24 languages 0 errors, 0 missing keys, 0 placeholder errors; `sync-main-messages.mjs --check` in sync; final layout sweep with the final detector, 24 languages × 9 widths, **0 issues and 0 missing glyphs both before the bump (HEAD `354b97d`) and after it (HEAD `5c0be22`)**; local rehearsal packages of both distributions built and verified (GitHub: `RESULT: OK for unsigned-release mode`; Nexus: `RESULT: OK for development mode`, no `app-update.yml`, `build-info.json` `distribution: nexus`, version 1.1.0).
- **Nexus rehearsal (local, not uploaded, not signed):** `DS1-Multi-Randomizer-1.1.0-Nexus-Setup-x64.exe` 160,979,660 bytes, SHA-256 `b84516dc28f1e3b4a489413c72ff82019262a5f66411af6462458cd0d7efbfde`; `DS1-Multi-Randomizer-1.1.0-Nexus-Portable-x64.exe` 160,342,941 bytes, SHA-256 `dcf8a5b2dc304b475cc2da6849ab7e282b643f1153999d335ed0243308fd2ef5`. Nexus is **NOT PUBLISHED**; the Nexus edition has no provenance attestation (CI builds only the GitHub edition).
- **Localization wording:** AI-assisted translations with semantic, terminology and UI validation; not all reviewed by native speakers (stated in the release notes and the README). Known minor risks: `docs/I18N.md` sections 12 to 14.
- **Untouched:** generator profile `ds1tr-gen-v7`, seed derivation, RNG, fog topology, golden fixtures (no re-recording), determinism.

## 1.1.0 release preparation: 24-language localization (2026-12-10; desktop, backend and contracts 1.1.0; branch `main`; at the time of writing the release commit was local; the publication is recorded in the entry above)

Owner decision: the 24-language localization is accepted for public release as **1.1.0**, a feature release. Scope frozen: no language added, no further semantic review, no new feature; the generator profile stays `ds1tr-gen-v7` (no v8) and the language never enters a Seed Code, so every 1.0.0 Seed Code generates the same world.

- **Version:** `package.json`, `apps/desktop`, `apps/backend`, `packages/contracts` and the five matching `package-lock.json` entries are 1.1.0. Artifact names: `DS1-Multi-Randomizer-1.1.0-Setup-x64.exe`, `DS1-Multi-Randomizer-1.1.0-Portable-x64.exe`.
- **Final layout sweep before the bump, one coherent run on the final detector:** all 24 languages × 9 widths (900, 967, 1100, 1266, 1280, 1366, 1447, 1600, 1920 px), every tab and view, run history (Regenerate files, Apply to game, Launch game, retired-profile pill), the generation-failure notice, the three readiness problem states, every popup, the seed pill, compact and wide header: **0 issues, 0 missing glyphs in every language** (`.workspace/qa/i18n-rc/final1`; HEAD `354b97d`). The seed pill truncates by design (full code in the tooltip and the copy button); see `docs/I18N.md` section 14 for what each language shows.
- **Documentation:** `docs/release-notes/v1.1.0.md` (new), README (1.1.0, 24 languages, automatic language detection, link to the latest release; offline, unsigned and verification sections unchanged).
- **Quality wording:** *AI-translated with semantic and UI QA*; not all translations were reviewed by native speakers. Known minor risks (sv, fi, vi, es, pt-PT, nl, no) are listed in `docs/I18N.md` sections 12 to 14 and do not block the release.
- **Package hashes, the CI run, the tag and the publication check are recorded in a later commit** (recording them here would change the commit the packages are built from).

## 1.1.0 localization release-candidate pass (2026-12-10; branch `main` after the published 1.0.0; local commits only, nothing pushed, tagged or published; no version bump, 1.1.0 is a separate decision of the owner)

The last localization cleanup before 1.1.0; scope is frozen afterwards. No language added, no key added or removed (1048 base keys per language), no new translation round. Details, method and open risks: `docs/I18N.md` section 14.

- **Objective UI fixes.** Ukrainian seed pill: the contradiction of the previous report resolved (the pill truncates by design and is exempt from the clipping check; the long *label* hid the `DS1TR1-` prefix in uk; labels shortened in uk, zh-CN, zh-TW, hu, sv. Result at 1266 px: uk, hu, sv and vi show the whole `DS1TR1-` prefix; zh-CN, zh-TW, es and fi show `DS1TR…` and pt-PT `DS1T…`, truncated by design, full code in the tooltip and the copy button). Japanese: *Remastered* is no longer cut in the middle (`.readiness-row` text column floor of 78 px; `:root:lang(ja) button { word-break: auto-phrase }`). Norwegian *Prøv på nytt* is one line again (107 × 42 px at 1266 px).
- **Polish review.** All 195 differences between the published base and the current `pl` locale read and classified: of the 61 changes of meaning 46 correct fixes, 14 style changes only, 1 uncertain (*Seed Fog*), 0 regressions, 0 reverted; the other 90 follow an English source change (20) or apply the official Polish names (70, all read, all correct). Owner-owned choices left alone (*Mimiki*, *Tryb wyścigu*, *Usuń stare runy*, *Losowanie*, *Seed Fog*).
- **"Randomizer" terminology.** The recognisable loanword in sv, fi, es, pt-PT, vi and no (they had native coinages that stood next to the product name); hu *randomizáló* and cs *randomizér* kept; nl already used it. Decision recorded in `docs/DECISIONS.md` and `docs/I18N_STYLE_GUIDE.md` section 4.
- **Focused review of sv, fi, vi, es, pt-PT, nl, no:** 420 texts changed in 56 locale files (es 84, vi 77, sv 68, pt-PT 67, fi 59, no 58, nl 3, one seed-pill label each in uk, zh-CN, zh-TW, hu); evident AI calques only, no meaning, placeholder or key changed.
- **QA tools** (`tools/i18n/qa`): new `name-split` and `stacked-button` checks and the three readiness problem states; negative controls (old CSS → 12 broken names in ja; Norwegian button squeezed to 64 px flagged). A first version of `stacked-button` raised 131 false alarms on one-line buttons (icon and text boxes of different heights); fixed and re-verified. The sweep widths are client widths about 15 px wider than a real window (documented in `docs/I18N.md` section 8).
- **Verification.** Sweep 24 of 24 languages × 8 widths: 0 issues, 0 missing glyphs (23 languages with the intermediate version of the `stacked-button` detector, uk re-run with the final one; the final one was spot-checked on zh-CN, zh-TW, ja, ko and uk, the other 22 languages were not re-swept with it). `validate.mjs all`: 24 of 24 languages 0 errors, 0 missing keys, 0 placeholder errors; `sync-main-messages.mjs --check` in sync; typecheck clean; desktop 215 tests, 215 pass; names-check 2,599 occurrences / 7 places to judge and quotes-check 1,765 quotations / 10 leads (unchanged, all legitimate). Backend untouched and not re-run.
- **Quality wording.** *AI-translated with semantic and UI QA*; **not** reviewed by native speakers (this pass is another AI review). Terms a native speaker should still confirm are listed in `docs/I18N.md` sections 12 to 14 as minor localization risk.
- **Untouched.** Generator, seed derivation, RNG, fog topology, golden fixtures, profile `ds1tr-gen-v7`, the 1.0.0 release and the application version.

## 24-language semantic QA pass (2026-12-09; branch `main` after the published 1.0.0; local commits only, nothing pushed, tagged or published; no version bump, to be decided by the owner)

A review of meaning in the 24 interface languages (no language added, no translation redone, no key added or removed; 1048 base keys per language). Details, method and the open questions: `docs/I18N.md` section 13 and `docs/I18N_STYLE_GUIDE.md` section 7.

- **Review.** One independent AI reviewer per language read all 1048 base keys in context (screen, control, state, parameters) plus the 20 screen-context screenshots; the English source was reviewed in the main session (its reviewer was stopped by an API rate limit before it changed anything). 589 texts changed in 138 locale files (6 English, 583 in the 23 translations). Findings: 28 WRONG (23 in the reviewer reports, 39 keys, plus 5 Steam-label findings of 17 keys each) and 324 AWKWARD (about 363 keys). **AI review only: no native speaker was involved.**
- **Systematic defects fixed.** Quoted labels that were not the real label (`app.run.stale` named "Generate world" instead of "Generate again" in 7 languages; four wrong option names in ko, pl, zh-TW, th); the Steam "verify integrity of game files" label, which Steam localizes per client (11 languages now name the label of that client); history button "Apply / Play" (it only applies the world) is now the same text as **Apply to game** in all 24 languages; "Restore" no longer names the settings reset (*Reset to recommended settings*; en, pl, th, zh-TW, zh-CN); "your language" in the Seed Code description (the fog message language *is* in the Seed Code; the app language is not; en + 17 languages); retired-profile wording (ko, de, vi); `app.generationFailed.exhausted` in Polish named the wrong engines; hu *világkód* → *seedkód*; fr *randomiseur* → *randomizer*; da/pl/ro/fi/th/cs smaller term and `{{owner}}` fixes. English: one punctuation fix in a help text.
- **New mechanical checks** (`tools/i18n/`): `core-matrix.mjs` (core vocabulary per language), `names-check.mjs` (2,599 official-name occurrences, 7 places to judge, all legitimate), `quotes-check.mjs` (1,765 quotations, 10 leads, all Polish case forms), `qa/semantic-shots.mjs` (20 screens × 24 languages). The layout sweep now also covers the history rows (preview states `?retired=1`, `?history=files`: the Apply row had never been rendered by the sweep before).
- **Verification.** `validate.mjs all`: 24 of 24 languages 0 errors, 0 missing keys, 0 placeholder errors; `sync-main-messages.mjs --check` in sync; typecheck clean; desktop 215 tests, 215 pass; backend 674 tests, 667 pass, 0 fail, 7 skipped (unchanged); settings inventory in sync. Layout sweep on the final texts: 24 of 24 languages, 0 issues, 0 missing glyphs (9 widths; the history rows at 5 widths). Final screenshots of all 24 languages were viewed as contact sheets (stale note and apply button, generation failure, retired-profile row, saved settings, Seed Code description, popup menu, both readiness states): no clipping, no overflow, no technical text in the interface; the remaining wraps are listed in `docs/I18N.md` section 13 and accepted.
- **Test and generated-file updates.** `generationState.test.mjs` (new Polish `exhausted` text); `docs/settings-inventory.json` regenerated (it embeds the English and Polish labels and help). `historyCleanup.test.mjs` still pins the Polish *Usuń stare runy* (owner decision, not changed).
- **Not done / owner decisions.** Native review of every language except English and Polish, in the order sv, fi, vi, es, pt-PT, nl, no (needs native review) and then the rest; the term questions listed in `docs/I18N.md` section 13 (loanword versus native word for randomizer in sv, fi, es, pt-PT, vi; pl *runy*/*Losowanie*; de register; ko register; hyphenation of Romanian loanwords; Danish and Brazilian gender of *seed*). Installer languages beyond English and Polish remain deferred.
- **Untouched.** Generator, seed derivation, RNG, fog topology, golden fixtures, generation profile `ds1tr-gen-v7`, the 1.0.0 release and the application version.

## 24-language localization (2026-12-09; branch `main` after the published 1.0.0; local commits only, nothing pushed, tagged or published; no version bump, to be decided by the owner)

The interface is available in 24 languages: en, es, zh-CN, pt-BR, tr, de, ko, pl, fr, zh-TW, it, uk, ja, cs, th, pt-PT, sv, fi, hu, no, nl, vi, ro, da (no Russian, no Arabic). Details: `docs/I18N.md`, `docs/I18N_AUDIT.md`, `docs/I18N_STYLE_GUIDE.md`, `docs/I18N_GLOSSARY.md`, `docs/DECISIONS.md` (first entry).

- **What changed.** Language registry with endonyms in the product order (`src/i18n/languages.ts`), language selector listing *Automatic* then every language by its own name, region- and script-aware system-language resolution (zh Hant/Hans, pt-PT/pt-BR, nb/nn/no), all languages bundled statically, per-script font stacks and line heights (`styles.css`), `document.documentElement.lang` follows the language, Electron main-process texts as the `main` locale area compiled into `electron/mainMessages.generated.ts`, hint-sheet export names its own language (works for every language), `userMessages.ts` English wording only (no logic). 15 areas per language (the developer-only `smoke` panel text is English and Polish only: documented exemption). Polish now uses the official Polish Dark Souls Remastered names.
- **Coverage.** 24 of 24 languages cover 100 % of the active interface (1048 base keys each, plural forms by the language's own rules), no missing, extra or empty key, no placeholder error (`node tools/i18n/validate.mjs all`); every language has its main-process table. A locale test asserts the 24 folders and the coverage, another the 24 main-process tables.
- **Layout and fonts (Chromium over the loopback preview server).** Sweep of all 24 languages at 900, 967, 1100, 1266, 1280, 1366, 1447, 1600 and 1920 px, with all six tabs, all five views, the generation-failure notice and every popup (run menu and help tooltips at the left, right and bottom edges, page at top and bottom) plus a per-character glyph check in each language's font stack: **0 issues and 0 missing glyphs in every language** (`.workspace/qa/i18n/final1.json`..`final3.json`). The 1.0.0 responsive-header invariant (compact below 1400 px, wide above, constant brand column, no overlap or hidden tab) holds in every language. Screenshots for en, de, pl, zh-CN, ja, ko, th, fi, pt-BR (main at 1266 and 1600, a tab, settings, Generate, the failure state, popups) are in `.workspace/qa/i18n/screens` (git-ignored).
- **Tests.** Typecheck clean. Desktop 215 tests, 215 pass. Backend 674 tests, 667 pass, 0 fail, 7 skipped (the heavy real-generation tests are off by default; the Seed Code golden decode/encode test is on). Settings inventory regenerated and in sync.
- **Generator, seeds and goldens untouched.** `git diff bb31958..HEAD` over the generator, seed derivation, fog, RNG, golden-fixture and contract-serialization paths is empty; the only backend/contracts changes are the hint-export language name field, the support-bundle language type and the English wording of user messages. `ds1tr-gen-v7` and every golden fixture are unchanged. The heavy golden package-hash regeneration was not re-run in this session because no file it depends on changed.
- **Process.** Translations were written by one AI translator per language from the English source, the official game texts (extracted from the local game message files) and the style guide, then validated mechanically, read back through a literal English back-translation of the failure, retired-profile, readiness, Preset-versus-Seed-Code and Apply/Restore texts, and swept for layout. **They have not been reviewed by native speakers**; the terms the translators themselves flagged for a native check are listed in `docs/I18N.md` section 12. Four defects found on review and fixed: the Czech and Finnish hint texts treated the item parameter as the boss or enemy; the English and Polish problem texts named options that do not exist.
- **Not done:** installer (NSIS) languages beyond English and Polish; a localized lookup for runtime game names (they stay English, framed in quotation marks); a developer-only pseudo-locale (`en-XA`).

## 1.0.0 PUBLISHED ON GITHUB (2026-12-09; DS1 Multi Randomizer 1.0.0; documentation only, no code change)

DS1 Multi Randomizer 1.0.0 is the first public GitHub Release of the project: <https://github.com/avoydan/DS1-Multi-Randomizer/releases/tag/v1.0.0> (published 2026-12-09T05:13:09Z; stable, not a prerelease, not a draft, Latest). It is the only release on the repository; Nexus Mods is NOT published.

- **Source and tag:** release commit `3a70df8df1001685e73e230ae3a3fe08d73ba46b` (branch `feature/ui-redesign-mockup`, pushed as a fast-forward, `632ffaa..3a70df8`). Annotated tag `v1.0.0` (message `DS1 Multi Randomizer 1.0.0`, tag object `e092325fb9124999cd84dc9bad1bc8ebc612f7b8`) resolves to that commit; the local tag, the remote tag, the GitHub API tag and the release `target_commitish` agree.
- **Built by CI, not locally:** workflow `Release (draft)`, run 48233422851 (`workflow_dispatch`, `version=1.0.0`, `golden_attestation=3a70df8`), every step green with no rerun: backend tests 673 / 665 pass / 0 fail / 8 skipped (the hosted runner has no game copy), desktop tests 182 / 180 pass / 0 fail / 2 skipped (including the offline-runtime suite), typecheck, packaging (public channel, unsigned), `release-verify --publication` = `RESULT: OK for unsigned-release mode`, build provenance attestation for the 6 staged files (Public Good Sigstore, Rekor). Golden fixtures cannot run in CI: 13/13 PASS on `3a70df8` were run locally before the release (`goldenCompatibility.mjs verify`; v3 1, v4 3, v5 2, v6 4, v7 3). The FogHost C# tests (123 pass, 0 fail, 17 skipped) and the release-tools tests (19) are local gates, not workflow steps.
- **Assets (6, exactly the staged files):** `DS1-Multi-Randomizer-1.0.0-Setup-x64.exe` 160,551,838 bytes, SHA-256 `30cbeec1b263614b2a57ae0268f29ac31f4212c967555e9a2cd774e1beba5085`; `DS1-Multi-Randomizer-1.0.0-Portable-x64.exe` 159,915,124 bytes, SHA-256 `2f63b4ede5dc1c770850f021b4749f0d8838a53d5d93222d9050c31a1775005a`; the `.blockmap` (167,684), `latest.yml` (377; inert electron-builder metadata, the application has no updater that reads it), `release-manifest-1.0.0.json` (4,739) and `SHA256SUMS.txt` (504). The CI bytes differ from the local rehearsal bytes of the same commit (builds are not claimed to be reproducible); only the CI bytes were published.
- **Verified after publication:** `/releases/latest` redirects to `v1.0.0` (web and API); every asset downloads without authentication at its expected size; `sha256sum -c SHA256SUMS.txt` passes on the downloaded files; `gh attestation verify` passes for all 6 files (source `3a70df8`, signer workflow `release.yml`, that run); the release body equals `docs/release-notes/v1.0.0.md`. No executable was run.
- **Previous public releases:** the old GitHub Releases (v0.42.0, v0.43.0) and every `v0.x.x` tag were deleted before this publication (hashes and assets recorded in the 1.0.0 prep entry below); history was not rewritten and no force push was used. Remaining: 0 old releases, 0 old tags.
- **Default branch:** `main` was fast-forwarded `44612fb..3a70df8` (no merge commit, no force push) so the repository front page shows the 1.0.0 README (download link `/releases/latest`, "first stable public release") instead of the old v0.39.2 prerelease text. The tag `v1.0.0`, the release, its assets, `SHA256SUMS.txt`, the manifest and the attestations were not touched. This documentation commit is the first commit on `main` after the tag, so `main` is one commit ahead of `v1.0.0`; the published release stays exactly as built.
- **Known and unchanged:** the application is unsigned; the Windows system-stall root cause is unproven and nothing claims a fix; v1/v2 Seed Codes are retired (documented break); smoke scenario `quick-roaming-repeated` is an open owner decision. The release notes still say "What changed since 0.43.0" and "The same limits as 0.42.0 apply" (releases that no longer exist): historical wording, deliberately left in the published notes, to be tidied in documentation later without touching the release.

## 1.0.0 STABLE OFFLINE RELEASE PREP (2026-12-09; desktop, backend and contracts 1.0.0; branch `feature/ui-redesign-mockup`; at the time of writing: local commits only, nothing pushed, tagged or published; the publication is recorded in the entry above)

First stable release line. Owner decisions executed: (1) the application runs locally and makes no automatic outbound Internet connection; (2) generation profiles `ds1tr-gen-v1` / `ds1tr-gen-v2` and the frozen FogHost 0.5.0 are retired together with everything that needed external FogMod data (docs/DECISIONS.md, first entry; docs/GENERATION_COMPATIBILITY.md, "Retired profiles"); (3) the code-signing programme mentioned earlier is withdrawn from the documentation (docs/CODE_SIGNING.md: not signed, options only); (4) 1.0.0 is to be the first and only public GitHub Release (old releases and `v0.x.x` tags are removed only after the 1.0.0 packages pass the release gate, in the same mission, and publication of 1.0.0 itself is a later, separate step).

- **Version:** `apps/desktop`, `apps/backend`, `packages/contracts` and the private root package are 1.0.0 (`package-lock.json` workspace entries edited by hand). Artifact names: `DS1-Multi-Randomizer-1.0.0-Setup-x64.exe`, `DS1-Multi-Randomizer-1.0.0-Portable-x64.exe`. Generator profile stays `ds1tr-gen-v7` (no v8). Vendored combined engine `0.5.66` and FogHost `0.7.3` are unchanged.
- **Removed:** profiles v1/v2 and their fixtures (12 files) and parity harness; legacy FogHost (`tools/fog-host-legacy/`, packaging, self-check, release inventory, allowlists, tests, docs); `DS1TR_FOG_DATA_ROOT` (application/backend), `WORLD_DATA_LEGACY_UNAVAILABLE`, the world-data cache read, `legacyFogTrackedItems.ts`, the legacy branches of the progression model, prerequisites, `worldData.ts` (manifest and id are now required options) and the FogHost wire contract (schema 3 only). **Not touched:** the C# FogHost sources (its `legacy-fogmod` annotation-source handling and its test harness that reads `DS1TR_FOG_DATA_ROOT`), the data needed by v3 to v7, the generator, seeds, RNG, `SEED_DICTIONARY`.
- **Seed Code compatibility break (intentional, documented):** a v1/v2 code is refused with `RETIRED_PROFILE` (English/Polish message), never generated under another profile, nothing is downloaded; run-history entries of those profiles show a "retired" badge, Regenerate is disabled, Apply/Restore of an existing world work. v3 to v7 codes are unaffected.
- **Golden (v3 to v7 only, empty state folder, no legacy cache, `DS1TR_FOG_DATA_ROOT` unset):** `goldenCompatibility.mjs verify` = **13/13 PASS** (v3 1, v4 3, v5 2, v6 4, v7 3), the per-case lines identical to the baseline recorded before the removal; the count is now printed dynamically instead of a hard-coded total. No fixture of a supported profile was edited or re-recorded; deleting the twelve v1/v2 files is the only fixture change. An invariants snapshot (profile objects with their functions, FogHost runtime contracts, world-data manifests and ids, a fixed Seed Code, SHA-256 of every v3 to v7 fixture) taken before and after differs only in the list of the deleted v1/v2 file names. This run also is the fresh-machine path (world data prepared from scratch on an empty state folder).
- **Coverage reduced, not replaced:** the v1 fixtures were the only goldens for several combined-engine option sets (item modes, soul items, hostile NPCs, DLC off, event window, encounter bodies, key placement). The engine is unchanged and shared by v3 to v7, but those option sets no longer have a golden; nothing was re-recorded to fill the gap.
- **Tests:** typecheck clean. Backend (heavy real-generation tests on, `DS1TR_STATE_DIR` on an empty folder, every outbound Node socket/DNS/fetch to a non-loopback target trapped): **673 tests, 671 pass, 0 fail, 2 skipped** (baseline before the cleanup: 664 tests, 661 pass, 3 skipped; the difference is the removed legacy tests and the added retired-profile, offline and fixture tests); 85 processes ran with the trap loaded and **0 outbound attempts** were recorded. The first full run had 7 failures, none in the generator: four tests of `progressionModel.test.mjs` and one structure test of `upstreamV7.test.mjs` still described the removed legacy branches (updated to the remaining sources), and two `solverWitness` real-generation tests hit the already known `WORLD_DATA_WRITE_FAILED` race when several test files prepare the same world-data folder in one empty state folder at once (inside one backend process concurrent preparations of the same world-data id are already deduplicated by the `pending` map in `worldData.ts`, and the application runs a single instance, so this is a cross-process test race; the first run used an empty folder, the second run reused the folder that run had prepared and was green, so only the single-process golden run above is an empty-folder success). Desktop: 182 tests, 180 pass, 0 fail, 2 skipped (they need a built package and run after packaging); one stale assertion (the release policy now lists three executables) was updated. Release tooling: 19 tests, 17 pass, 2 skipped (the same two). FogHost C# self-tests: **123 passed, 0 failed, 17 skipped**; all 17 skips are data tests that need `DS1TR_FOG_DATA_ROOT` (a developer-supplied copy of FogMod's `dist`, not available to the application any more) and are reported as skips, not passes. `offlineRuntime.test.mjs` 14/14 (new checks: no legacy profile, host, cache, override or schema-2 path in the shipped sources).
- **UI release gates (Chromium, loopback preview server; screenshots show "Wersja 1.0.0"):** responsive header 20/20 (10 widths x PL/EN: brand column 328 px, no overlap, clipping, covering, hidden tab or horizontal scroll; compact below 1400 px, wide from 1400 px); popup containment 120 rows, 0 failures (117 of the 120 cells opened a popup and every one stayed inside the window; the 3 tooltip cells at top scroll for 900/967/1100 px were NOT exercised, because no tooltip opened there, while the mid and bottom scroll cells at the same widths passed); generation state 9/9 in PL and EN. Evidence: `.workspace/qa/ui-header`, `ui-menu`, `ui-generation` (git-ignored).
- **Smoke-test catalog (QA aid shown in the app under Advanced, "Test worlds for playtesting"; not a release gate):** pinned to `ds1tr-gen-v7` since the v1 profile is gone; `smokeTestCatalog.mjs verify` = 16 of 17 quick worlds PASS. **`quick-roaming-repeated` FAILS the static check under v7 and is an open OWNER DECISION:** slot `c2500_0006` carries a Super Smough (souls 12500) where the scenario expects an Executioner Smough (5000), so the in-app target text and the "Each gives 5000 souls" line are wrong for that one world. Its master seed was chosen under v1. An engine-only search for a v7 seed (`smokeWorldSearch.mjs`, current profile's derivation and the same default roaming policies the v7 profile uses) found 0 matches in 20,000 candidates and rejects the pinned seed, while the full pipeline produces the world above; the reason for that discrepancy was not established (the catalog used by the harness came from an older package run), so no seed could be re-pinned. Expectations were not edited to force a pass. The old "played in the real game" results belong to the earlier v1 worlds: the in-app text and the generated `docs/SMOKE_TESTS.md` now say so and that the v7 worlds are not played. Options for the owner: ship it with this note, hide the scenario, or re-pin it with a pipeline-level search.
- **Documentation:** README (first stable release, the offline sentence, no hashes, no signing-programme claim), `docs/release-notes/v1.0.0.md`, earlier release notes moved unchanged to `docs/history/release-notes/` (no dead links), `docs/CODE_SIGNING.md` rewritten, `RELEASE_TRUST`, `NETWORK_AUDIT`, `FOG_DATA_PROVENANCE`, `SEED_FORMAT`, `GENERATION_COMPATIBILITY`, `DESKTOP_PACKAGING`, `NEXUS_MODS`, `NEXUS_RELEASE_DRAFT`, `SECURITY_AND_PRIVACY`, `PUBLICATION_CHECKLIST`, `tools/fog-host/README.md`, `engines/fog/README.md` updated; historical audits that cite the retired profile carry a 1.0.0 note; `docs/SETTINGS_INVENTORY.md` and `settings-inventory.json` regenerated. Earlier entries below that mention v1/v2, FogHost 0.5.0 or the download are historical and are not rewritten.
- **Known and unchanged:** the system-stall root cause is unproven and nothing claims a fix; the owner's Norton N2 result is still pending; the "applied game unchanged" message after a failed generation is not clickable in a browser preview (verified by structure and the generation QA, not by an in-game run); no live application launch, packet capture or in-game test was done (static audit, trap tests and package verification only).
- **Package hashes, the golden attestation commit and the previous-release cleanup are in the final report of this mission, not here:** recording them in the repository would require another commit after the build, which would change the commit the packages were built from.

## 1.0.0 UI release gate, part 2: popups stay inside the window; generation state is atomic (2026-12-08; branch `feature/ui-redesign-mockup`; version bump to 1.0.0 is a later step of the same release preparation)

- **Popups (docs/UI_ARCHITECTURE.md, "Popups and menus"):** root cause of the reported overflow - the Seed "..." menu was `position: absolute; left: 0; min-width: 190px` under a trigger 6px from the window edge, so it extended the document. Replaced by one model for every popup: pure collision geometry `ui/overlay.ts` (flip, shift, clamp, max-width / max-height) + a `position: fixed` portal (`ui/PopupMenu.tsx`, the help tooltip in `ui/HelpPanel.tsx`). `PopupMenu` is the only place that renders `role="menu"` (run panel in both states, every history entry). No `overflow-x` masking. Tests: `ui/overlay.test.mjs` (right edge, left edge, bottom edge, a window narrower than the popup, the reported 1297px case, an exhaustive sweep, structure and CSS). Real Chromium 158 matrix against the preview stub: 120 situations (900, 967, 1100, 1266, 1280, 1296, 1366, 1447, 1600, 1920px x run menu in both states / history menu / help tooltip x top, middle, bottom), 0 outside the window, 0 wider documents, 0 shifts.
- **Generation state (docs/GENERATION_STATE.md):** a generation is atomic - SUCCESS (world, Seed Code, Apply) or FAILURE (nothing, no `run-manifest.json`, no Apply). Retries inside the generator were never errors (no error event, only `manifest.attempts`); they now log one information line, `Fog generation succeeded after N attempts (N-1 rejected and retried).`, and the diagnostics text says the same. The stale red `FOG_RETRIES_EXHAUSTED`: `OperationTracker.save()` kept `lastFailure` forever, so the diagnostics screen showed an old failure after a later success; now a later success of the same kind moves it to `resolvedFailure` (history for support bundles) and `lastFailure` is only the active failure (a successful restore also ends a failed Apply). Interface: `ui/generationState.ts` (start clears result and error, `canApplyGeneration` is the one Apply invariant, `describeGenerationFailure`), `ui/GenerationFailedNotice.tsx` ("Nie udało się utworzyć świata", "Randomizer przejść i mgieł nie znalazł poprawnego układu po wszystkich próbach.", primary action "Spróbuj ponownie", and "Obecnie zastosowana gra pozostała bez zmian." when a world is applied). Tests: backend "state: ..." (retry then success, every attempt fails, failure while a world is applied - game bytes and active package unchanged, the failed run refused by activation - and failure then success), operations (which success makes which failure good), diagnostics text; desktop `generationState.test.mjs`. Browser check (`?generate=fail`, `?generate=retry-fail`): failure notice, no Apply, retry action, then a success with no error left.
- **Generator, seeds, RNG, golden fixtures: not touched.** The pipeline change only emits one log event after a successful run (not part of any artifact or manifest).
- **Gate at this point:** typecheck clean; desktop tests 181 (180 pass, 1 skipped); affected backend files (generationPipeline, operations, diagnosticsText, supportBundle, gameState, userMessages) 68/68. The full backend suite and the golden verification run at the end of the 1.0.0 preparation.

## Offline runtime cleanup: the legacy Fog data download is removed (2026-12-08; version stays 0.43.0, unreleased change after the published v0.43.0)

Owner request: the application must run fully locally; no runtime download from `raw.githubusercontent.com` or any other host; no dormant path (docs/DECISIONS.md, first entry; docs/NETWORK_AUDIT.md). Statement now true and enforced: **DS1 Multi Randomizer does not make automatic outbound Internet connections during normal runtime.**

- **Path found and removed:** the only runtime download in the product was `apps/backend/src/adapters/worldData.ts` (`defaultFetchBytes` to `https://raw.githubusercontent.com/thefifthmatt/FogMod/6e6dc78.../<path>`, 4 workers, 3 attempts, 30 s timeout, SHA-256 per file, cache `<state>/world-data/f394fa536ba9b66d`), used for the 40 'upstream' files of generation profiles v1/v2 only, and only in the GitHub edition (`DS1TR_DISTRIBUTION=github` gate; Nexus already refused). Gone now: `worldDataBaseUrl`, `defaultFetchBytes`, `download()`, the worker pool, the options `baseUrl`/`fetchBytes`/`allowUpstreamDownloads`/`attempts`, the `downloaded` counter, the codes `WORLD_DATA_OFFLINE` and `WORLD_DATA_DOWNLOAD_CORRUPT` (en/pl texts included), the `DS1TR_DISTRIBUTION` variable passed to the backend, and the package notice that said GitHub builds download data. The post-assembly verification failure now reports `WORLD_DATA_RECONSTRUCTION_FAILED` (added to en/pl locales). `worldDataSourceCommit`, manifest paths, hashes and world-data ids are untouched.
- **Legacy v1/v2 (owner decision pending):** runtime support still exists (registered profiles, frozen FogHost 0.5.0, goldens). The 40 files cannot be added to the package (39 are FromSoftware-derived or lack a redistribution statement, `docs/FOG_DATA_PROVENANCE.md`; only `fog.txt` ships, for v7). So a v1/v2 Seed Code now generates only when a complete, SHA-256-verified local copy exists (the cache earlier GitHub builds filled, or `DS1TR_FOG_DATA_ROOT`); otherwise `WORLD_DATA_LEGACY_UNAVAILABLE` with a new plain message in en/pl ("older Fog data that is not part of this application and is never downloaded; use a newer Seed Code"), nothing created, nothing fetched. The owner's cache `f394fa536ba9b66d` verifies against the manifest. Removing the v1/v2 profiles and the legacy host entirely is a compatibility break and was not done.
- **Outbound audit (static, whole shipped runtime):** Electron main/preload, renderer, backend, contracts, vendored Node engine, DsrDataTool, FogHost (+ linked reconstruction sources), production dependencies. Result: 0 automatic requests to the Internet. Allowed and present: renderer `fetch` to the loopback API only (`src/api.ts`), the backend's loopback listener, `shell.openExternal` for the GPL page and `steam://` after a click. **One real source found beyond the app's own code and fixed:** Electron's built-in spellchecker (on by default; on Windows it downloads hunspell dictionaries from the Chromium CDN) is now off (`spellcheck: false`, and `session.defaultSession.setSpellCheckerEnabled(false)` as the first call in `whenReady`, before any window exists) in `main.ts`; a dictionary request on the very first start was not ruled out by a live capture, so the owner check is: on a fresh `userData`, watch for `*.gvt1.com` connections during the first start.
- **Regression machinery:** `apps/desktop/electron/offlineRuntime.test.mjs` (13 tests: source scan with `tools/release/offline-lib.mjs`, URL allowlist with reasons, loopback-only fetch client, no .NET network client, no external page resources, spellchecker off, no crash reporter, no network dependency, world-data module local-only); `worldData.test.mjs` rewritten without any download (network primitives trapped while preparing, legacy cache reuse/refusal, local assembly); `fogPrerequisites`/`upstreamV7`/`generationPipeline`/`userMessages`/`locales` tests adapted; `tools/release/release-verify.mjs` now applies the same rules to the built package (packaged `main.js`, renderer bundle, backend and engine JavaScript), requires the bundled V7 `fog.txt` with its pinned SHA-256 and no upstream entry in the Compact and V7 data sets, and checks `worldData.js` equals the built one. Mutation check: the old 0.43.0 package fails the new verifier with 11 findings.
- **Gate:** typecheck clean; backend 664 tests, 661 pass / 0 fail / 3 skipped, run with the heavy real-generation tests enabled, an isolated copy of the world-data cache, and every outbound Node network primitive (socket connect, DNS lookup, `fetch`) trapped for non-loopback targets: 0 attempts recorded across 86 Node processes; golden verification 68/68 PASS (55 of them v1/v2, which pass only because a copy of the owner's `f394fa536ba9b66d` cache was present; on a fresh machine or CI they would be refused with `WORLD_DATA_LEGACY_UNAVAILABLE`), no fixture re-recorded. The goldens ran on the tree of `0ba9057`; later commits changed docs and `main.ts` only, but the next release needs its own `golden_attestation` for the commit it builds (the workflow text still says 51/51; it is 68 now). The trap covers the Node side only; the .NET helpers were checked statically.
- **Package (local, nothing launched, nothing published):** built from commit `c57bbed` (clean tree) with `npm run package:win:github -w @ds1tr/desktop -- --channel=public --unsigned-release` (the workflow's command); `release-verify` RESULT OK (unsigned-release) including the new `[offline]` check; independent grep of `win-unpacked` finds no `api.github.com`, no `allowUpstreamDownloads`/`defaultFetchBytes`/`WORLD_DATA_OFFLINE` and `raw.githubusercontent.com` only as history text in the shipped `world-randomizer-data-provenance.md`; the bundled `tools/fog-host/upstream/fog.txt` (147,516 bytes) is present with its pinned SHA-256. Setup `DS1-Multi-Randomizer-0.43.0-Setup-x64.exe` 183,747,423 bytes SHA-256 `4f362f4fc54510604ef56494bd7636300297dfcb86292f9b76f98084f210c8d7`; Portable 183,110,691 bytes SHA-256 `7fc3b97438809f4e8175afd6cb035676becb605a538b84f9fb6d1c4dde2ac919`. These are local rehearsal files under the same name as the published v0.43.0 assets and are **not** those bytes. Desktop tests against this build: 155 tests, 154 pass, 0 fail, 1 skipped.
- **Not claimed:** no packet capture of the finished package (the application was not launched); Chromium internals beyond the spellchecker are not audited; the published v0.43.0 release, its notes and its README text still describe the removed download (historical, not edited). A product change after v0.43.0 normally needs a new version number: not bumped, the choice is the owner's.

## 0.43.0 PUBLISHED on GitHub (2026-12-08; commit 4d8f7da, tag v0.43.0, GitHub latest, stable)

Built by the official `Release (draft)` workflow (run 48139542555, branch `feature/ui-redesign-mockup`, golden attestation `4d8f7da`), published from its draft as a stable release by the owner's decision. Tag `v0.43.0` is annotated ("DS1 Multi Randomizer 0.43.0") and its peeled commit is `4d8f7da2f343a3586df192a0f1ed1f8bcfbc2d63`. **Nexus Mods: NOT published** (a separate step).

- **Gate:** typecheck clean; backend 664 tests, 661 pass / 0 fail / 3 skipped (the first full run had one failure, `solverWitness` real generation, `WORLD_DATA_WRITE_FAILED` on a directory rename in the shared world-data cache; that file passes 11/11 alone and the full suite passed on the rerun, so it is a flaky file-system race under parallel test files, not fixed); desktop 142 tests, 141 pass / 0 fail / 1 skipped; release tools 19 tests, 18 pass / 1 skipped; golden 68/68 PASS (V1 to V7, public build, game copy `.workspace/qa/game-inst`); FogHost self-tests 123 passed / 0 failed / 17 skipped (the 17 need `DS1TR_FOG_DATA_ROOT`, FogMod data that was not available; the golden fixtures and the backend real-generation tests exercised the real FogHost). The golden run was on `4972d3b`; `4d8f7da` only changes one test assertion. A local rehearsal with the workflow's own command (`package:win:github -- --channel=public --unsigned-release`) passed the verifier before the push.
- **First CI run failed, no draft was created:** run 48138915416 stopped at "Desktop tests" because `startupLog.test.mjs` matched a `\n` sequence in `startupBoot.ts` and the Windows runner's checkout has CRLF. Fixed in the test only (`4d8f7da`), then the second run passed every step including the attestation.
- **Assets (CI build, 6 files by github-actions[bot], `sha256sum -c SHA256SUMS.txt` OK, attestations verified for Setup and Portable with `--source-digest 4d8f7da…`):** `DS1-Multi-Randomizer-0.43.0-Setup-x64.exe` 183,763,901 bytes SHA-256 `271429bb6c372cfbea9148c6ac488e54cdc73dee1294e31357220c7365b33229`; `DS1-Multi-Randomizer-0.43.0-Portable-x64.exe` 183,127,175 bytes SHA-256 `d683e032b00f20238d32c4ebd9196aeb2efeeba17cf84cbdd61ca196ba18e0ef`; the `.blockmap` (193,062), `latest.yml` (380; its sha512 equals the Setup's), `release-manifest-0.43.0.json` (5,100; `workingTreeClean: true`, UNSIGNED, `ds1tr-gen-v7`) and `SHA256SUMS.txt` (508). The public download URLs return the same sizes and hashes. Nothing downloaded was run. UNSIGNED, as stated in the release notes.
- **Not uploaded:** `win-unpacked`, `ab-test`, dumps, evidence, local reports. The local rehearsal files in `apps/desktop/release/` are NOT the published bytes (the published hashes above are).
- **README** now points at v0.43.0 with these hashes (this commit; the tag was not moved).
- **Known and unchanged:** the system-stall root cause is unproven and the release does not claim a fix; the owner's Norton N2 result is still pending.

## 0.43.0 GitHub release decision, licence packaging fix, release notes (2026-12-08)

**Owner decision (2026-12-08): publish 0.43.0 on GitHub (stable, not a prerelease); not on Nexus Mods.** This overrides the earlier "NOT SAFE TO RELEASE" label of the stall investigation: the recurring Windows system stalls are still **unexplained** (root cause unproven; the owner's manual Norton Auto-Protect OFF test N2 has not been reported), nothing in this release claims to fix them, and the release notes say so under "Known limits". The investigation artifacts (`apps/desktop/release/ab-test/`, evidence folders) are not part of any release.

- **Licence packaging gap closed (docs/PRE_NEXUS_AUDIT.md gaps G1 to G4; G5/G6 are Nexus-only).** The package now carries, in `resources/runtime/licenses`: `LICENSE-GPL-3.0.txt` (the project's full GPL-3.0 text, the root `LICENSE`), `THIRD_PARTY_NOTICES.md`, `dotnet-runtime-LICENSE.txt` and `dotnet-runtime-THIRD-PARTY-NOTICES.txt` (from the Microsoft.NETCore.App.Runtime.win-x64 8.0.31 pack; committed under `apps/desktop/licenses/`), and the MIT notices of i18next, react-i18next, html-parse-stringify, use-sync-external-store and @babel/runtime. `package-win.mjs` copies them, `release-policy.json` makes all nine files required (the verifier fails a package without them), and the licences `README.txt` no longer says the corresponding-source fork is "required before publication" (it points at the repository and the release tag). `THIRD_PARTY_NOTICES.md` lost its "not yet copied" notes and its dependency closure was recomputed from the lockfile (11 packages: 8 MIT third-party, 3 first-party), since the updater removal dropped the ISC, BlueOak and Python-2.0 packages. Version stays 0.43.0 (never published).
- **README:** the privacy paragraph no longer says the GitHub edition checks for updates.
- **`latest.yml`, `.blockmap` and `app-update.yml` are kept and published on purpose.** The 0.43.0 application reads none of them, but the Release (draft) workflow stages and attests exactly these six files, `update-source.mjs` reads the `publish` block, and copies of 0.42.0 that are already installed still run their own updater against `releases/latest`, which needs `latest.yml` to find 0.43.0. The release notes say this. Dropping the `publish` block would be a release-process change for a later, owner-approved step.
- **Release path:** the official Release (draft) workflow (CI build, attestations), not a hand upload; push of `feature/ui-redesign-mockup`, annotated tag `v0.43.0` on the commit the workflow built, then publish as stable. `docs/release-notes/v0.43.0.md` is the release text.

## In-app update check removed (2026-12-08; commit `db6d17b`; version stays 0.43.0, unreleased)

The application is offline-only for updates: **no built-in mechanism for checking for or installing updates** (docs/DECISIONS.md, first entry; docs/AUTO_UPDATE.md rewritten). New versions are downloaded by hand from the official distribution page.

- **UI gone:** the whole "Updates" card of Application settings (title, GitHub note, "last checked", "Check for updates", the automatic-check switch and its note), the update card in About, and the update notice line; the settings view is now Language, then Tools. No empty card, no "unavailable" message.
- **Settings gone:** `StoredSettings.updates` (`autoCheck`, `lastCheckAt`, `lastCheckOk`), `StoredUpdateSettings`, `normalizeUpdateSettings`. An old `settings.json` that still has `updates` is read without error; the key is added to `REMOVED_SETTING_KEYS` (next to the two free-cursor keys), ignored, and is not a reason to rewrite the file.
- **Runtime gone:** `updater.ts`, `updateRuntime.ts`, `githubReleaseApi.ts`, `updateSource.ts`, `UpdatePanel.tsx`, `useUpdates.ts` and their tests; in `main.ts` the updater creation, the 20 s start check, the 6 h `setInterval`, `backendHasActivity` (used only to refuse an update restart) and the `UPDATER_INIT` stage; the `electron-updater` dependency (package.json, lockfile pruned offline and aligned with the committed one, `stage-dependencies.mjs` and the staging step of `package-win.mjs`); the `.update-card`/`.update-notice` styles (the `.update-auto` switch row stays, Skill Issue Mode uses it); the `app.update` locale block in both languages.
- **IPC gone:** `updates:get/check/download/install/open-release/open-nexus-page/set-auto-check`, the `updates:state` event, the preload `updates` object, the typings and the preview stub. The only IPC left: dialog, language, save file, remember path, dev tools, runtime connection, Skill Issue Mode get/set, game launch.
- **Release tooling (minimum):** `update-lib.mjs` loses `parseUpdateSourceTs`, `checkUpdateConfiguration` and `checkAsarRuntimeDependencies` and gains `findUpdaterTraces`; `release-verify.mjs` now FAILS a package whose `main.js`, main source or `app.asar` has a trace of an update mechanism or contains the updater library, keeps checking `latest.yml` against the installer, and reads the release repository from the `publish` block of `electron-builder.yml`; `update-source.mjs` does the same (the workflow is unchanged). **Not changed on purpose:** `release.yml`, `release-assets.mjs`, the `publish` block, so `latest.yml`, the blockmap and `resources/app-update.yml` are still produced; nothing in the application reads them (inert). Whether to drop them is left to the owner.
- **Outbound network audit of the shipped runtime (static):** no outbound request of the application's own remains except one, reported separately and NOT removed: the backend's FogMod static-data download for the legacy generation profiles v1/v2 (`apps/backend/src/adapters/worldData.ts`, `defaultFetchBytes`, `https://raw.githubusercontent.com/thefifthmatt/FogMod/<pinned commit>/`, hash-verified, only when `DS1TR_DISTRIBUTION` is `github` and the files are missing; never in the Nexus edition). The renderer calls only the local backend (`127.0.0.1`, token); the other external actions are user clicks that open the default browser or Steam (GPL license page, the Steam launch URL); no telemetry, crash reporting, analytics, remote config. The `nexusPageUrl` field of `build-info.json` is now vestigial (nothing shows a Nexus link).
- **Tests:** new `electron/updateCheckerRemoved.test.mjs` (6 cases: no update-checker identifier in any product source, the modules and the dependency are gone, no Updates UI or strings in both languages, no update IPC/timer/GitHub lookup in main and preload, the renderer calls only the local backend, old update settings are tolerated and do not trigger a rewrite); `update-lib.test.mjs` rewritten for the release-metadata scope; locale, release-tool and free-cursor tests adapted. Desktop suite 142 tests: 141 pass, 0 fail, 1 skipped (the packaged-Nexus-only test); typecheck passes; seedUx 10/10; settings inventory up to date.
- **Package (official `package-win.mjs`, development mode, unsigned, public channel, built from the clean commit `db6d17b`):** `DS1-Multi-Randomizer-0.43.0-Setup-x64.exe` 183,716,802 bytes, SHA-256 `87CE5A3112E88D3491FE300293D40D8D14518FE956C822D29DA46E37038B80FC`; `DS1-Multi-Randomizer-0.43.0-Portable-x64.exe` 183,080,075 bytes, SHA-256 `7236A8771683E458D063DD691459D8931204123D810475CB8EC78B5DD38CF18B`; `win-unpacked/` (182 files). Static check: no update-checker identifier or string in `app.asar`, no `electron-updater` or `dist-electron/node_modules`, the packaged `package.json` has no dependencies, no update IPC or preload API, no `setInterval`, `github.com`, `fetch(` or `https.request` in `main.js`, ten IPC handlers none of them about updates, no `app.update` strings; `resources/app-update.yml` and `latest.yml` are present as inert metadata. The packaging self-check started the three helper probes once each; nothing else was started.

## Free cursor feature removed (2026-12-05; commit `d746f6d`; version stays 0.43.0, unreleased)

**Feature removed as unnecessary process-management complexity during the system-stall investigation.** It is not claimed to have caused the stall; the root cause is unproven (docs/incidents/2026-11-08-system-stall.md, docs/DECISIONS.md first entry).

- **Product surface gone:** the "Free cursor" switch and the "Cursor release shortcut" field of the "Game conveniences" card (the card keeps Skill Issue Mode), their PL/EN strings, the `.cursor-shortcut-*` styles, the two IPC calls pairs and the preload/typing/preview-stub members. Generation is still allowed for a launcher-only run only with Skill Issue Mode.
- **Settings:** `freeCursorInMenus` and `freeCursorShortcut` are no longer in `StoredSettings`, the reader, the normalizer (`normalizeFreeCursorShortcut` deleted) or the tests. An old `settings.json` that still has them is read without error, the keys are ignored and are NOT a reason to rewrite the file (`REMOVED_SETTING_KEYS` in `electron/settings.ts`); they vanish when the file is saved for another reason. Any other unknown key still marks the file for rewriting, as before.
- **Runtime gone:** `electron/cursorHelper.ts` (the `CursorHelper` watcher, `createGameProcessProbe`, the 10 s poll, the `tasklist.exe` probe), `armCursorHelperAfterStart`, the `GAME_CURSOR_HELPER` breadcrumb, the diagnostic guard `DIAGNOSTIC_CURSOR_PROBE_DISABLED`, and the test file `cursorHelper.test.mjs`.
- **GameCursorHelper: REMOVED** (`tools/game-cursor-helper/` deleted). It was used only by the free-cursor feature: no other reference in the source, the build, the package or the backend. Removed from `package-win.mjs` (publish and `--self-test` probe), `release-policy.json` (now four DS1TR executables), `release-verify.mjs` (version and metadata checks), `release-tools.test.mjs`, `.gitignore` and the `repeated-launch-test.ps1` seed.
- **Still creating or listing processes:** backend spawn (Electron main), `taskkill` (only when the backend does not stop by itself), backend `reg query` x3 (game discovery, every start), backend `tasklist` before Apply and Restore (`gameState.ts`, E2, untouched, no timeout), the generation helpers DsrDataTool and FogHost (current and legacy, only on Generate), the game launch the person asks for, and Chromium's own processes.
- **Tests:** new `electron/freeCursorRemoved.test.mjs` (6 cases: no removed identifier in any product source except the one ignore-list line, watcher and helper project gone, no `tasklist` in the main process and only two `spawn` sites, bridge and IPC carry only Skill Issue Mode, an old settings file is read without error, build/policy/verifier/.gitignore do not know the helper); settings, locale, startup, game-convenience and release-tool tests rewritten. Desktop suite 177 tests: 176 pass, 0 fail, 1 skipped (the packaged-Nexus-only test); typecheck passes; seedUx 10/10; settings inventory up to date.
- **Package (official `package-win.mjs`, development mode, unsigned, public channel, built from the clean commit `d746f6d`):** `DS1-Multi-Randomizer-0.43.0-Setup-x64.exe` 184,073,813 bytes, SHA-256 `39F47CAD25DD1E5F93A33DC16175F9594FFED84AA9C0533CB00A5480F8D0661A`; `DS1-Multi-Randomizer-0.43.0-Portable-x64.exe` 183,437,088 bytes, SHA-256 `1C34215DA04112B9B52A642DB486B38A2FD73A2BFBF39609BA5EBBF9F9A6F1AA`; `win-unpacked/` (182 files). Static check of `app.asar` and the tree: no removed identifier or string except the ignore-list line in `settings.js`, no `cursorHelper.js`, no `tasklist` in `dist-electron`, no `game-cursor-helper` folder, runtime executables are DsrDataTool and FogHost (current, legacy) only, 24/24 art slots. The packaging self-check started the three remaining helper probes once each; nothing else was started.
- **Forensic material kept:** `apps/desktop/release/ab-test/` (A1-A3, B1-B3, N1-N3 and their manifests) is historical, forensic-only evidence from the system-stall investigation: not rebuilt, not changed, not part of any release. Those artifacts still contain the removed feature (A with the probe, B/N with the guard).

## Norton protection ON/OFF test plan and artifacts (2026-11-10; plan only, nothing launched, Norton untouched; version stays 0.43.0)

Prepared after the B2 report (tasklist is not a required trigger; the dumps show WrPushLock / job object / process creation / process enumeration with `nllVmm`, `nllSnx`, `nllSP` on the blocked stacks; root cause UNKNOWN). One variable: Norton protection ENABLED vs DISABLED, with the probe-DISABLED code (`d50e995`). Three fresh Portable artifacts in `apps/desktop/release/ab-test/{N1,N2,N3}/` (git-ignored) with `NORTON-ONOFF-MANIFEST.txt`: N1 (ON) `BC53C3BC…AA6B8`, N2 (OFF) `16311F5C…E59DA`, N3 (reserve) `C14993A7…CED2F9`; they differ only by one byte of the main exe (the nonce `ABTEST-Nx` in its version resource); everything else is byte-identical to each other and to the earlier d50e995 build except `build-info.json` builtAt. Built like the A/B set (official `package-win.mjs` at the detached commit `d50e995`, then electron-builder per variant; regular artifacts moved aside and restored, hashes re-verified). Local facts used by the plan (read-only): Norton 360 26.10.11201.2729 (Gen Digital); `nllVmm.sys` = "Gen VM Monitor" (boot start), `nllSnx.sys` = "Gen Virtualization Driver", `nllSP.sys` = "Gen Self Protection", `nllMonFlt.sys` = "Gen File System Filter"; Windows Security Center baseline for Norton `productState` 266240 (0x041000, ON). The Norton settings to toggle are NOT confirmed for this product version (the official support page fetched describes the features but not what "Disable Auto-Protect" turns off).

**Owner-approved procedure (2026-11-10):** N1 is NOT run (Norton ON is already represented by B1 = PASS on the second start and B2 = STALL with a dump of the class WrPushLock / job object / process creation / `nll*`). Trial 1 = N2: Internet disconnected, every DS1 instance closed, ONLY Norton Auto-Protect off for the shortest available time (Firewall and everything else unchanged), state confirmed in the Norton UI (`productState` is telemetry only, not proof that `nllVmm`/`nllSnx`/`nllSP` are inactive), N2 copied to a non-excluded location, first run and the usual possible second start. N2 STALL: manual dump 0xE2, evidence preservation and ZIP, CrashDump Doctor, STOP, N3 not run until analysed. Trial 2 = N3 only if N2 = PASS, with the same condition (Auto-Protect OFF, Exploit Prevention stays ON). Reading: Auto-Protect OFF + STALL = Auto-Protect is not a necessary condition (Norton is NOT excluded: the drivers stay loaded); N2 PASS + N3 PASS = consistent with the hypothesis that the active protection layer changes the probability, NOT a causal proof (the stall is probabilistic and Norton ON gave both PASS and STALL).

## Norton first-run A/B artifact set (2026-11-10; local, unreleased, never published, not started by the agent; version stays 0.43.0)

Six standalone Portable artifacts for a manual first-run-only test, in `apps/desktop/release/ab-test/{A1,A2,A3,B1,B2,B3}/` (git-ignored) with `AB-TEST-MANIFEST.txt` (hashes, sizes, nonce, probe state, test order). A = control from `9178d69` (CursorHelper tasklist probe ENABLED), B = `d50e995` (probe DISABLED); nonce `ABTEST-<variant>` is a string in the exe's version resource (the last character differs: ONE byte of `DS1 Multi Randomizer.exe`; the other 182 files of the 183-file application are byte-identical inside a group). A vs B differ only in `app.asar` (the diagnostic guard), `build-info.json` (commit, builtAt) and the exe bytes that follow (embedded asar digest, nonce). The helper exes in A are byte copies of B's (sources unchanged between the two commits; independent rebuilds differ by about 160 bytes of build noise). Packed with electron-builder (both targets, exactly as `package-win.mjs`, only the Portable kept) from `release/package-app` + `release/runtime`; the A base was built with the official `package-win.mjs` at the detached commit `9178d69` (its four helper self-checks ran as always), then the branch was restored. The regular 0.43.0 `d50e995` artifacts in `release/` were moved aside and restored (hashes re-verified). All six SHA-256 differ. Hashes: A1 `CDD2F3AD…F7E9`, A2 `B1448B4F…F9C6`, A3 `08EA0EB7…FCE6`, B1 `FBBDF44C…785F`, B2 `8DC58AB6…23AB6`, B3 `7CCB461A…0475` (full values in the manifest). Limits: Portable extracts the app to `%TEMP%` at every start (fresh file writes each time), and only the main exe and the outer wrapper are new hashes (the rest of the payload was seen by Norton before).

## DIAGNOSTIC A/B build: startup cursor process probe disabled (2026-11-09; commit `d50e995`; version stays 0.43.0; NOT a product fix, NOT for release)

Purpose: test whether the periodic `tasklist.exe` probe of the CursorHelper (`createGameProcessProbe`, armed after `STARTUP_COMPLETE`, then every 10 s while the option is on) is what provokes the Windows stall seen in the kernel dump (docs/incidents/2026-11-08-system-stall.md; forensic audit in the session report). One variable: `DIAGNOSTIC_CURSOR_PROBE_DISABLED = true` in `apps/desktop/electron/main.ts` with two guards (`armCursorHelperAfterStart` returns before `cursorHelper.setEnabled(true, ...)`, and the settings toggle does not call `setEnabled`). The saved `freeCursorInMenus` stays saved and shown; the helper and the game watcher are off; startup writes `GAME_CURSOR_HELPER {armed:false, diagnosticProbeDisabled:true}`. Not touched: `createGameProcessProbe`, E2 (`tasklist` in Apply/Restore), E3 (`taskkill`), backend spawn, `reg.exe`, updater, UI, generator, Seed Code, settings schema. Revert: set the constant to `false` (or revert the commit). Tests: two new static tests in `electron/cursorHelper.test.mjs` (17/17), typecheck, settings/startupLog/channel/windowSecurity/gameConvenience tests, settingsCoverage/layout/locales/branding 55/55, seedUx 10/10. Build (official path, development mode, unsigned, public channel; the packaging self-check started its four helper probes as always; nothing else was started): `DS1-Multi-Randomizer-0.43.0-Setup-x64.exe` 206,602,715 bytes, SHA-256 `8428576C7339D65C1F6958FB61EA1DE052B3F70BA67F6B174972AF5E40F991C6`; `...Portable-x64.exe` 205,965,990 bytes, SHA-256 `4B22C78A286A5D76E1B3F25F7F4BC99E6930C3C343F73504B682D832BF91BDB6`; `win-unpacked/`. The packaged `main.js` has the switch `true` and both guards; `build-info.json` commit `d50e995`. The 0.43.0 QA builds recorded below (commits `4065d74`, `9178d69`) are superseded for this experiment.

## Chance sliders: names, tooltips and the complement display (2026-11-09; branch `feature/ui-redesign-mockup`; part of the unreleased 0.43.0, no version bump, owner's instruction)

**Browser QA (dev-preview only, no Electron/EXE/game):** both sliders checked in PL and EN at 1600, 1100, 900 and 600 px (iframes of exact width). Conditional reveal: both absent by default, the first slider appears with "Zwykłych wrogów zastępuj" = both, the second with "Zamiana bossów" = both. Defaults show 10% / 10%; the arena slider at UI 0% / 100% shows 0% / 100%. At the serialization boundary (the body of the generate request) stored `bossChanceInBossSlots` was 90 for the default (UI 10), 100 for UI 0, 0 for UI 100, 50 for UI 50, in PL and EN; `bossChanceInNormalSlots` stayed 10. Tooltips (short) and the help panel (with "Ważne" / "Important" only for the arena slider) were inside the viewport, not clipped by an overflow ancestor, not text-clipped, no horizontal page scroll at any width; the flip to the left at the window edge works (tested by pushing the `?` to the right edge). No layout change was needed.

**TODO (separate, owner's decision, not changed here):** the global "Replacement chance" (`enemies.replacementChance`) also decides whether a boss arena takes part in the replacement (`planSampledBosses`, first draw), but its control is disabled while regular-enemy randomization is off, so with regular enemies off the participation of boss arenas is governed by a value the player cannot change (default 100). Decide whether to give it a boss-side control, to enable it with boss randomization, or to document it.


The two enemy/boss chance sliders are renamed by the direction of the replacement (PL/EN): `enemies.bossChanceNormal` = "Chance to replace a normal enemy with a boss", `enemies.bossChanceBoss` = "Chance to replace a boss with a normal enemy". The second slider now **shows the complement** of the stored value: control `10%` = stored `bossChanceInBossSlots` `90` (a boss in 90% of the supported arenas). It is a presentation only: `SettingDef.complementDisplay` in `packages/contracts/src/settingsRegistry.ts`, with `displayedValue` (stored to shown) and `storedValueFromControl` (shown to stored; `SettingRow` writes through it, `applySetting` and everything else only ever see stored values), so there is no double inversion. The generator, `bossChanceInBossSlots`, the neutral value 90, validation, presets, Seed Codes, history and import/export are untouched (the golden fixtures and the backend never see the displayed value). Tooltips (short / what / affects / limits / example, plus a new optional "Important" part in `HelpPanel` for the arena slider) rewritten in both languages and checked against the code (`planRoamingBosses`, `planSampledBosses`); the inventory (`docs/SETTINGS_INVENTORY.md`, `settings-inventory.json`) is regenerated and notes the complement display. Tests: `settingsCoverage.test.mjs` (+2: conversion table 10/0/50/100, all 101 round trips, save/reload, default not counted as changed, other settings pass through, names and wording in both languages) 52/52 with the layout and locale tests; backend `seedUx.test.mjs` 10/10; typecheck passes. Not run: full desktop/backend suites, browser rendering of the new tooltip text, any generation. Open observation (text, not changed): "Replacement chance" also gates whether a boss arena takes part (`planSampledBosses`), but its control is disabled while regular enemies are off.

## Main view redesign: category tabs (2026-11-08; branch `feature/ui-redesign-mockup`; desktop version 0.43.0, not tagged, not published)

**0.43.0 manual-QA build, REFRESHED (2026-11-09; UNRELEASED QA CANDIDATE, not published, not started by the agent):** rebuilt from commit `9178d69` (clean tree; the chance-slider UX fix below is in it; version still 0.43.0), same command and mode as the first build. `DS1-Multi-Randomizer-0.43.0-Setup-x64.exe` 206,602,589 bytes, SHA-256 `5ABB909F80AB4ECFAF13C48D0B30C798DC2D84E9AE8982C62BB4CFDDD3C72F39`; `DS1-Multi-Randomizer-0.43.0-Portable-x64.exe` 205,965,856 bytes, SHA-256 `2B78DD591E324BCAB429F301B22C0610ADBEDF65107B4671C1799ABD88432B5B`. Static checks as before (24/24 art, no preview or developer path, build-info 0.43.0 / commit `9178d69` / channel public, `release-verify` OK for development mode) plus: the new slider labels and the "Important" text are in the packaged renderer and the old labels are gone. The build script again started its four helper self-check probes once each; no Electron, installer or application was started. **The hashes of the first build below (commit `4065d74`) are superseded: that build is stale and must not be tested.**

*First build (superseded):* built from commit `4065d74` (clean tree) with `node apps/desktop/scripts/package-win.mjs --distribution=github --channel=public` (development mode, UNSIGNED, public channel: internal QA / solver route can never be enabled; the public-signed modes need credentials that are not available). Output in `apps/desktop/release/`: `DS1-Multi-Randomizer-0.43.0-Setup-x64.exe` (206,601,543 bytes, SHA-256 `81D88CC65654BB15A3805F4481D840AF82F3E8E1505A0795D8799910F31211F5`), `DS1-Multi-Randomizer-0.43.0-Portable-x64.exe` (205,964,810 bytes, SHA-256 `E02799ECE45B27C5BCCD6D6F5B42EFF7B65D8DCFF8BF4E99444CDD6144A1EFF2`), `win-unpacked/`, `latest.yml`, `release-manifest.json`. Static checks: 24/24 art slots in `app.asar`, no mockup or preview file, no developer path, `build-info.json` version 0.43.0 / channel public, `release-verify` OK for development mode, desktop tests 183 pass / 1 skipped (a packaged-nexus-only test), backend UI-source tests 27/27. Known gaps carried from the pre-Nexus audit (not blockers of a QA candidate): the package still ships neither the project's full GPL text nor `THIRD_PARTY_NOTICES.md` (docs/PRE_NEXUS_AUDIT.md section 5). The build script itself starts four freshly published helper tools once each as a start-up self-check (DsrDataTool --help, FogHost, GameCursorHelper --self-test, the legacy FogHost): no Electron, no installer, no application.

**Night finalization (2026-11-08/09, branch `feature/ui-redesign-mockup`, desktop 0.43.0, Electron NOT launched):** the 24 delivered production assets are integrated (`scripts/optimize-ui-art.py`: 38 MB of PNG -> 0.9 MB of WebP, 24/24 slots, no mockup crop left in the product; generation notes in `apps/desktop/assets/ui/GENERATION_NOTES.md`; provenance unchanged: OpenAI / ChatGPT, generated for this project). CSS adapted to the transparent illustrations and full-width backdrops; responsive fixes found by DOM measurements across widths 600-1600 in PL and EN (banner text overflow, breakpoint order, shrinkable grid tracks, container queries for the category panel, laptop widths); generated-state card restyled like the applied card; help tooltips flip at the window edge; the browser-only preview plays generated / working / error / repair / blocked. Conditional reveal re-verified through real clicks (master switches, algorithm change, items/fog off, link to the unlocking tab): zero disabled controls in any category. Checked without Electron: typecheck, renderer build (24 art files, no preview code, no icon source in `dist`), desktop tests (184, 182 pass, 2 skipped because they need a packaged build), backend tests that read the UI sources (27/27). Known: the browser screenshot tool stalled for a while (display asleep), so the late checks of some views rest on DOM measurements; the first manual run of 0.43.0 in Electron is the owner's.

**Asset finalization pass (same day):** provenance corrected everywhere (AI-GENERATED PROJECT ASSETS, OpenAI / ChatGPT, generated for this project at the owner's request: icon, mark and all interface art); art reorganized into 24 named slots (`apps/desktop/assets/ui/{category-headers,tab-icons,decor}`, `assets/branding/brand-bonfire-sword`, manifest `assets/ui/ASSETS.md`; a production asset replaces a placeholder by taking its name, any of png/webp/jpg); one common `ui/CategoryBanner.tsx` for every category header; the current-world card has its own ruins slot; the crops of the mockup remain as PLACEHOLDERS until the individual production assets are supplied; version bumped to 0.43.0 (project rule: every app change carries the version). No change to layout, navigation, reveal logic, runtime or backend; Electron not launched.

**Implemented** (docs/UI_ARCHITECTURE.md): the mockup's shell (brand header with six category tabs, left navigation, banner + panel cards, right "Randomized game" card with Launch game / Restore original files / seed pill / copy / menu, hint card), the *Enemies and bosses* pattern (master bar, ordinary enemies and bosses side by side, collapsible advanced block), **conditional reveal** (an option that cannot do anything is not drawn; a hidden group names what unlocks it; custom values in a collapsed block are counted and open it), simplified navigation (Your game, Saved settings, Settings transfer with the Seed Code, App settings, About), interface art cropped from the tracked mockup and banner sheet as PLACEHOLDERS (`scripts/make-ui-art.ps1`; 24 named slots in `apps/desktop/assets/ui/ASSETS.md`; provenance in `apps/desktop/assets/branding/PROVENANCE.md`: AI-generated project assets, OpenAI / ChatGPT, generated for this project at the owner's request). **Unchanged**: the settings registry, rules, Seed Codes, generation, backend, Electron main process, packaging; the solver route is still internal-QA only. **Checked without starting the application**: typecheck, renderer build (no preview code in `dist`), desktop tests (182 including the new `ui/layout.test.mjs`), the backend tests that read the interface sources, and the interface in a browser with canned data (`dev-preview/`, English and Polish, applied and ready phases, five tabs, transfer view, one-column layout). **Not done / limits**: native window frame (no custom title bar), art resolution, `generated`-phase and busy-state screens were not visually inspected (their code is unchanged), no run on a real installation (the release gate of the system-stall incident still applies).

## Fog runtime parity and run history cleanup (2026-11-05, overnight; desktop 0.42.0 unchanged)

**Fog runtime parity** (`docs/V7_UPSTREAM_PARITY.md`, "Fog runtime parity"): FogMod's writer is the only producer of the Fog runtime and V7 already ran it unchanged; its `dist` inputs (events, talk scripts, layouts) are the author's edited game data and are rebuilt locally. A harness (`apps/backend/scripts/fogRuntimeParity.mjs`) runs the frozen original generator (profile v2, FogHost 0.5.0 on the real dist) and V7 on the same Fog seed and options and compares every written file. After `reconstruct-compact-data --upstream-layout` (V7 only: 21 event anchors, canonical parameter order, no script name, constant-true condition kept compact, unshared entries): events 90/90, maps 90/90, params 5/5 and messages 5/5 byte-identical, talk 85/85 identical after the DCX layer (the encoder is the only difference), **0 differences in 275 files** over 5 seeds (2 with PvP/Lordvessel options); on the owner QA world's Fog seed the same, and the `o2920_0000` initializer is byte-identical to the original. V7 world data id is now `bb35e3e0b8feeb75`; the three V7 goldens were re-recorded once (V7 unpublished; V1-V6 untouched, 65 cases pass). The `15000281` prompt is FogMod's own "Sealed in New Londo Ruins" entry-blocked message (written only into the Seed Code's Fog language); the gate wiring itself is original FogMod's; the broken run was not available and no gameplay is claimed.

**Workspace canonicalization** (`docs/WORKSPACE.md`, 2026-11-08): the project is a standalone Git repository (real `.git`, no linked worktrees; all branches, tags, remote and history preserved, verified by ref-for-ref comparison and `git fsck`); the former main checkout, the two dated backup folders and the user-profile QA/tooling folders were audited, their uncommitted state and small evidence archived under `.workspace/archive`, tooling (`sdk`, `nuget`, `tooling`) and QA data (`qa/game-inst`, attestations) moved into the git-ignored `.workspace/`, the rest deleted. Scripts point at `.workspace/sdk`; `tools/devenv/dev-env.ps1` sets a shell up.

**SYSTEM-STALL INCIDENT 2026-11-08 ~18:23 CET (docs/incidents/2026-11-08-system-stall.md): PARTIALLY CAPTURED.** The installed 0.42.2 (completed start, `loaderDelayMs` 516 ms, lock acquired) stopped heartbeating 29 s after STARTUP_COMPLETE at 17:23:09 UTC while a 0.42.3 candidate Portable, started by a harness at 17:22:53, had a 122 s pre-code hold and then stalled at its backend `spawn()` (17:24:59.633); Task Manager showed 0 processes/threads/handles. No bugcheck (Kernel-Power 41, code 0), no Display/disk/WHEA/resource events, no application dump; WER queue and LiveKernelReports are administrator-only. The suspend harness is excluded (resumed and cleaned up 2 minutes earlier); the sampling loop (WMI performance classes, process enumeration) is POSSIBLE and is not to be used again. Leading hypotheses: a system-wide stall of process creation/queries, or of a file-system filter; root cause NOT proven. 0.42.3 is not cleared; no further builds or tests until the owner enables kernel-dump capture (one-time, administrator). Evidence preserved in `.workspace/qa/incidents/2026-11-08-system-stall/`.

**Manual kernel-dump preparation (2026-11-08; tooling and docs only, no product code or version change)** (`docs/incidents/MANUAL_KERNEL_DUMP.md`): `tools/diagnostics/enable-manual-kernel-dump.ps1` / `disable-manual-kernel-dump.ps1` / `check-manual-kernel-dump.ps1` (+ shared `manual-kernel-dump.common.ps1`) and the read-only post-reboot collector `collect-stall-evidence.ps1` (dump metadata only, the dump is never copied). Active keyboard path on this PC: `kbdhid` (three USB HID keyboards; `i8042prt`/`hyperkbd` stopped). The enable script sets `CrashOnCtrlScroll`=1 for `kbdhid` and `i8042prt` and `CrashDumpEnabled`=2 (currently 3), records the originals first, verifies every write, never reboots or crashes the machine and does not resize the pagefile (32 GB fixed on C:, sufficient; expected kernel dump about 1.5-6 GB). Tested without Administrator against a throw-away HKCU hive and read-only against the real system; **the enable script has not been run on the real HKLM and the PC has not been restarted: the owner runs it, then restarts.** No reproduction attempted, no process sampling, no application run. Remaining: owner enables + restarts; if the stall recurs naturally, right Ctrl + Scroll Lock twice (cannot work if the keyboard stack is frozen), then collect and analyse (not before).

**Pre-Nexus licensing/provenance audit and Kernel_117 forensics (2026-11-08; documentation only, no product code or version change)** (`docs/PRE_NEXUS_AUDIT.md`, `docs/incidents/2026-11-08-system-stall.md` section 8): upstream licences and pins re-verified (kellernz1 GPL-3.0-only via a short SPDX notice, FogMod/SoulsIds Apache-2.0, SoulsFormats GPL-3.0; HotPocketRemix and everKalle repositories carry no licence, no code from them found); README now has a "Credits and upstream projects" section and `THIRD_PARTY_NOTICES.md` is rewritten. Three packaging gaps are REPORTED, not fixed (the package ships neither the project's full GPL text nor `THIRD_PARTY_NOTICES.md`, no .NET runtime notices, no MIT notices for renderer-bundled i18next packages). Nexus rules re-read (new AI Policy page 2026-11-05); recommended tags AI-Generated Content + AI Media; do not opt into Donation Points. Administrator read of LiveKernelReports/WER: the two `Kernel_117` reports are from 20 Sep and 12 Oct (NVIDIA `nvlddmkm`), not from the 8 Nov stall; nothing from 8 Nov exists. Nothing built, published or run; the installed 0.42.2 and the preserved incident folder are untouched.

**SEVERITY AND RELEASE STATUS (owner correction, 2026-11-08; documentation only):** the stall is a **REPEATED / RECURRING CRITICAL SYSTEM STALL** (about 4-6 hard-reset-requiring stalls in the last month, only a subset documented). The eight Kernel-Power 41 resets in Windows history were correlated with the project (`docs/incidents/2026-11-08-system-stall.md` section 9): 3 strongly, 2 likely, 1 possibly correlated, 1 unrelated (bugcheck 0x50, IOMap64.sys), 1 pre-dates the project. **NOT SAFE TO RELEASE** until a kernel dump identifies the blocking subsystem or a reproducible root cause is found and fixed; no Nexus upload, no promotion of a candidate. The packaging fixes of `docs/PRE_NEXUS_AUDIT.md` section 5 and the final Nexus candidate are deferred behind this gate. The application icon is recorded as an AI-generated project asset (`apps/desktop/assets/branding/PROVENANCE.md`).

**Physical qa.2 / 0.42.2 runs (2026-11-08, PASS)**: two first starts of new builds on the owner's PC (qa.2 Portable, 0.42.2 Setup, the latter with a visible Norton scan) each had a ~27 s pre-code hold (`loaderDelayMs` 26 965 and 27 226 ms) with 8-9 GB free and commit 52-55 %; neither froze the PC; starts of already-seen files held 0.5-0.6 s. Ranking: a protection-software hold on the first start of a new build's files is real (3 observations), the multiplying launch it could have caused is closed by the single-instance lock, memory pressure is not needed for the hold, the AV scan alone causing the freeze is WEAK. Backend `spawn()` is a constant 442-477 ms on the owner's PC. Safe hardening candidates listed in docs/STARTUP_DIAGNOSTICS.md (defer the cursor-helper probe, no exe hashing / shorter heartbeat in release, no run-after-finish); nothing changed in code. Not claimed fixed.

**Fresh-hash / memory-pressure round** (docs/STARTUP_DIAGNOSTICS.md, desktop 0.42.1-qa.2, diagnostic, unpublished): telemetry added (commit / pagefile figures, executable path + SHA-256 + kind on every record, backend spawn stages, backend boot time; `loaderDelayMs` defined precisely). Five never-seen Portable hashes, first vs second start: loader delay median 592 ms vs 97 ms (5/5 larger, +434 to +732 ms), no hold above 1 s; one 35.7 s hold remains a single observation in seven never-seen starts. No correlation with physical-free memory or commit % (narrow band, no pressure created; pagefile 1.1 GB of 32 GB used). Classification: fresh-hash effect WEAKLY SUPPORTED (small), memory pressure INCONCLUSIVE. World data on a clean state: import 0.5-0.7 s / 145 MB / 200 files, preparation 1.3 s / 5 MB / 59 files, both after the window is usable. Code signing assessed, not started.

**First-launch freeze investigation (docs/STARTUP_DIAGNOSTICS.md, 2026-11-08; desktop 0.42.1-qa.1, internal diagnostic build, not published): NARROWED, not explained.** Two full-Windows freezes right after a fresh Setup install (never with Portable). Measured: a never-run executable is held ~35.7 s by the OS/protection software before our first line runs (`loaderDelayMs`), then the app starts in ~1.4 s (5 processes, ~520 MB); the Windows logs show no resource, storage or driver fault before either reset; the app log has no line for either incident's first launch. Changed: crash-resistant `startup.log` breadcrumbs with first-run marker and `loaderDelayMs`, one application instance per user data folder (three launches were 15 processes / 1.6 GB), bounded sequential backend start retry for file-access holds, startup buffers capped, diagnostic scripts, verifier accepts a prerelease identity. No VM matrix (no administrator rights). One controlled owner test is specified in the document.

**0.42.0 PUBLISHED (2026-11-08; commit 74bc582, tag v0.42.0, GitHub latest, stable).** Built by the official `Release (draft)` workflow (run 42486156648) from the commit whose goldens (V1-V7, 67 PASS public and 67 PASS internal QA), FogHost (198/198 with real data), backend (658 passed, 0 failed, 3 skipped), desktop (156/156) and typecheck had passed; attestations verified for all six assets. Setup SHA-256 `c41171bc...b411`, Portable `28963370...f7d`. The ten earlier GitHub Release entries (0.37.0 to 0.41.0) were removed after v0.42.0 was verified publicly (record: `docs/RELEASE_HISTORY.md`); their Git tags remain. The Nexus 0.42.0 package (`apps/desktop/release/nexus`) was built from the same commit; its upload needs the owner's Nexus login and Terms acceptance and is not done.

**Solver Route is internal QA only** (`docs/INTERNAL_QA.md`, 2026-11-08): normal builds no longer show, serve, write or bundle the route (UI entries not rendered, `/api/solver-route/get` not routed, `solverRouteAvailable` absent, no `solver-witness.json`/`solver-route.md`, no FogHost sidecar, FogMod's route listing in `foghost.log` not printed, route entries outside the support-bundle allowlist). Internal QA = `DS1TR_INTERNAL_QA=1` on a non-public build, decided by the backend (`GET /api/capabilities`, host environment set by the backend). Generation, Seed Code, world and replay identical; the solvability check is retained. Tests: backend `internalQa.test.mjs` (4), updated `solverWitness`/`fogHostProcess` tests, desktop wiring test, FogHost `InternalQaTest`.

**History cleanup** (`docs/RUN_HISTORY_CLEANUP.md`): "Wyczyść historię" (confirmation with counts), "Usuń z historii" (one run, confirmation, run folder removed), optional "Usuń stare runy"; the applied run (status, or named by the activation journal) is kept and its folder never removed; run-owned files only, shared data (pristine snapshot, journal, world data, settings, support bundles, saves) untouched; every row shows the app version (recorded since this build) and the profile, with a quiet "Starszy profil" label for older profiles. Backend 13 new tests on real folders, desktop 5 new wiring tests. Solver route: the "first be in" line now reads "RETURN FIRST TO".

## Generation profile ds1tr-gen-v7: the upstream FogMod world model (2026-11-05; desktop 0.42.0 unchanged, HostVersion 0.7.3 unchanged)

`docs/V7_UPSTREAM_PARITY.md`. Measured: of the 289 transitions of Compact v3 (V6) only 50 are identical to the pinned FogMod `fog.txt`, 64 adapted, 175 project reconstruction (37 `ConnectCollision`-only). V7 registers `ds1tr-gen-v7` (current for new worlds): FogHost source `upstream-v7` reads the original `fog.txt` unchanged (hash-pinned, bundled in `tools/fog-host/upstream/` after its Apache-2.0 provenance was verified against GitHub's tree API), runs FogMod's own graph/connector/checker, skips every Compact event reconstruction, and the 58 other inputs are rebuilt from the installed game (events agree with upstream instruction for instruction in all 1281 events), so V7 works offline in the GitHub and Nexus builds with no cache and no download. Item model: every upstream KeyItem (27/25 required) and LotLocations entry (440), read by `FogHost upstream-projection`; the Items randomizer moves items, the physical route stays upstream. World data id `82f7a04c33a2e42c`. The solver witness marks every transition `upstream-fogmod` (62 of 62 in the owner QA world, 0 overlay, 0 project-specific). Priscilla's exit is the upstream unique warp 1512500 with WarpFlag 5302 and no in-map link. Gate: typecheck clean; backend 646 (645 passed, 1 skipped); FogHost 194/194; goldens 68/68 (65 unchanged V1-V6, 3 new V7); raw Fog 299/300 (seed 180 exhausted); **Triple 100/100 accepted on the first attempt, 0 retries**. Open: 73 rebuilt talk scripts not proven equivalent, V7 witness shows no lot ids, no comparison with the `0.5.0` executable, nothing played in the game.

## Solver witness route (2026-11-04; desktop 0.42.0, backend 0.48.0, contracts 0.35.0, FogHost project 0.9.0, HostVersion 0.7.3 unchanged)

Every V6 world now keeps a human-readable proof of why the solver accepted it (`docs/SOLVER_WITNESS.md`). `WitnessObserver` records, inside the accepting `GraphChecker.Check` call of `StartReachabilityValidator`, the edge that first reached each Area (condition, satisfied terms, key items gained); FogHost writes it next to the attempt log (outside the package and the response), the backend copies the accepted attempt's witness to the run folder with the run context (`solver-witness.json`, `solver-route.md`), and the desktop shows it as **Solver route** (generated state, applied state, history; Copy route). The support bundle carries both files. The main route is the dependency closure of the Gwyn arena (`kiln_gwyn`) ordered by the solver's own sequence; both sides of every gate, one-way/two-way, conditions and where each key item is obtained are shown; glitched-logic edges carry a warning. No solver semantics, Seed Code or generated file changed (regenerated packages of both suspect worlds are file-identical to the stored ones apart from `run-manifest.json` and, for the older smoke world, `GameParam`). Historical defects are visible in the witness (Asylum/Ceaseless, Quelaag reverse fog, Gaping wall). The routes of the two suspect worlds are in `docs/SOLVER_WITNESS_SUSPECT_ROUTES.md`: not fixed, to be attempted in the game. Direction is read from the graph (an in-map link has no pair, but its way back is a separate edge, so \`reverse\` is none / unconditional / conditional) and the route is walked greedily so a "First be in X" line is a real return assumption. Gate: typecheck clean; backend 638 total (637 passed, 0 failed, 1 skipped; 10 new witness tests including a real double generation); desktop 150 total (148 passed, 0 failed, 2 skipped; 4 new); goldens 65 of 65 (V1 to V5 61 unchanged, V6 4); FogHost 182 of 182 (13 new, with the Asylum/Ceaseless, Quelaag and Gaping regressions replayed through the witness). The backend, desktop and golden runs preceded the last two witness refinements (way back, walk order, wording); after them FogHost 182 of 182, the witness and support-bundle backend tests with the game copy 18 of 18, the desktop UI and locale tests 22 of 22 and the typecheck were rerun clean. The Solver route panel was checked by source tests only, not on screen, and nothing was played in the game; not pushed, tagged or released. 0.41.0 is already published, so this is a MINOR bump (project policy).

## Skill Issue Mode one-time grant (2026-11-03; desktop 0.41.0 unchanged)

With Skill Issue Mode on, a dedicated common event (8990, flag 6931, item lots 90010 to 90090) grants once, behind the flag, the Sunlight Maggot, the Pinwheel masks of the Mother, Father and Child, the Dark Wood Grain Ring, Havel's Ring, the Rusted Iron Ring, the Slumbering Dragoncrest Ring and Prism Stone x99 (the items the start kit cannot carry). Nothing is equipped, no progression item or existing flag is touched, and with the mode off nothing of it exists. Seed Code and every randomized decision are identical on and off (checked on the combined output tree, item locations and Fog's graph log). The overlay also records its changed files in `patch-manifest.json`, which fixes a defect: Skill Issue Mode with Fog off could not be activated. Not played in the game: run-once, timing and flag persistence are structural, not executed. Details and the flag/ID evidence: `docs/DECISIONS.md`. The 0.41.0 artifacts built before this change are stale.

## Skill Issue Mode final QA loadout, partial (2026-11-03; desktop 0.41.0 unchanged)

Skill Issue Mode (local, off by default, outside the Seed Code) now also gives a Skull Lantern (second left-hand slot) and nine consumables at 99 (Humanity, Twin Humanities, Divine Blessing, Homeward Bone, Green Blossom, Purging Stone, Blooming Purple Moss Clump, Transient Curse, Repair Powder; 99 is each item's own `maxNum`). The start-kit table holds ten goods and no extra head, ring or weapon inventory, so Prism Stone, the Sunlight Maggot, the three Pinwheel masks and the four requested rings are not delivered (see `docs/DECISIONS.md`, "Skill Issue Mode final QA loadout"). No progression item, flag, event or item lot is touched; the overlay verifies that every other `CharaInitParam` row and field is unchanged. Real-data tests: the tool output, and the same Seed Code with the mode off and on (only the GameParam binder and the manifest's overlay line differ). Generation, goldens and Seed Codes are unchanged.

## V6 release gate and local 0.41.0 owner QA candidate (2026-11-02; desktop 0.41.0, backend 0.47.0, contracts 0.34.0, FogHost 0.8.0, HostVersion 0.7.3)

Gate on a clean tree (catalog `f2775c4a...`, world data id `de58b0aaa51c8ce9`): typecheck clean; backend 615 of 616 (1 skipped); desktop 146 of 146; FogHost 169 of 169; release tools 21 of 21; goldens V1 to V5 61 of 61 unchanged and V6 4 of 4; package verifier OK (development mode, unsigned) for the standard and the Nexus build; QA leakage scan clean apart from the known false positives (a base64 string in the Electron binary, generic substrings such as `Hadamard` and a dictionary word that contain "adam", a third-party author's name in Chromium's licence page, a public handle in updater code, Chromium's `icudtl.dat`); a byte search of every exe and dll (UTF-8 and UTF-16) found no `Users\Adam`, `VisualStudioProjects` or owner surname. Bounded acceptance: 300 of 300 raw Fog seeds (graph, connector, validator) and 100 of 100 Triple masters through the real pipeline, every one on its first Fog attempt. Local, unsigned, unpublished: Setup, Portable, Nexus Setup, Nexus Portable. The Nexus build has no update metadata (`publish: null`), the GitHub updater and the upstream-data downloader are gated by the build distribution (covered by desktop and backend tests), and no telemetry. Nothing has been played in the game; owner QA is the next step.

## V6 Gaping Dragon arena entry (2026-11-02; desktop 0.41.0 unchanged)

The residual of the boss-arena rule is fixed in `compact-v3` only: the Depths wall `o1420_0000` no longer leads into the Gaping Dragon arena (both sides `depths`, as upstream; the wall is about 25 m from the arena on another collision). 131 of 300 accepted layouts had needed that false entry for progression (the Depths key and the arena's boss-side exit). V1-V5 unchanged, retries and the Ceaseless history untouched, V6 goldens re-recorded (V6 unreleased). The boss-arena bug class (Quelaag, twelve back-entries, Gaping) is closed for this release. Details: `docs/COMPACT_FULL_FOG_V3.md` ("Gaping Dragon arena"), `docs/DECISIONS.md`.

## V6 boss arenas: no free way back in (2026-11-02; desktop 0.41.0 unchanged)

The owner's real Quelaag trap (Fog seed 4038375671: Demon Ruins to the bell room by a fixed route, the bell room back into Quelaag's arena, the arena's boss-side fog onward, Quelaag alive) is fixed in `compact-v3` only: the twelve post-encounter links back into boss arenas now need the arena to have been reached first. V1-V5 verify unchanged, retries and the Ceaseless history untouched, V6 goldens re-recorded (V6 is unreleased). Owner's layout replayed: accepted before, rejected after; 300 of 300 raw Fog seeds accepted with the rule (290 of 300 leaned on a back-entry without it). The 0.41.0 QA candidate built at d933bcd is stale and must be rebuilt before further owner QA. Evidence, decisions and limits: `docs/COMPACT_FULL_FOG_V3.md` ("Boss arena entry"), `docs/DECISIONS.md`. Only Quelaag is confirmed in the game; not played.

## V6 conditional routes: Lost Izalith lava and Sen's cage corrected in place (2026-11-02; desktop 0.41.0 unchanged)

The 11-route audit's two blocking defects are fixed in `compact-v3` only: both lava entries need the Orange Charred Ring (found in `demonruins_centipede`, lot 2670), the Sen's cage door needs the Cage Key (found in `sens_upper`, lot 1500150) and the cage no longer joins `sens_mid` to `sens_upper`. V1-V5 verify unchanged, the Ceaseless history and the retry budget are untouched, and the V6 fixtures were re-recorded (V6 is unreleased). 300 of 300 raw Fog seeds still generate (the connector repairs layouts that relied on the free routes). Evidence, decisions and limits: `docs/COMPACT_FULL_FOG_V3.md` ("Lava crossing and Sen's cage"), `docs/DECISIONS.md`. Not played in the game.

## ds1tr-gen-v6: start-reachability Fog (2026-11-01; desktop 0.41.0, backend 0.47.0, contracts 0.34.0, FogHost 0.8.0)

New worlds use `ds1tr-gen-v6`. It fixes the root cause of the original Fog hard-lock (an Asylum start hallway whose only randomized exit paired with a dead-end pocket, hidden from the solver by two unconditional fixed hallway exits in the v1/v2 catalog) and replaces the Ceaseless post-boss route check with a general start-reachability postcondition. V1-V5 are byte-compatible (all earlier golden fixtures verify unchanged) and Fog retry limits are unchanged. Details, evidence, acceptance numbers, regression cases and residual risk: `docs/COMPACT_FULL_FOG_V3.md`; decision: `docs/DECISIONS.md`. Not played in the game; owner gameplay QA is still required, starting with the V6 smoke code and the one-minute check of the V5 smoke code.

## Nexus Mods readiness and trust presentation (2026-11-01; documentation only, no code or generation change)

Added `docs/NEXUS_RELEASE_DRAFT.md` (page text with **[OWNER]** markers), rewrote `docs/NEXUS_MODS.md` as the readiness dossier (policy matrix from the official Nexus pages, production network audit, content audit, Files layout, AI-tag assessment, screenshot plan), added `docs/PUBLICATION_CHECKLIST.md`, `SECURITY.md`, a trust table in `docs/SECURITY_AND_PRIVACY.md`, signing and SBOM briefs (`CODE_SIGNING.md`, `RELEASE_TRUST.md`), and corrected README, SECURITY_AND_PRIVACY and THIRD_PARTY_NOTICES where they said Fog data is downloaded when needed. Findings: the Nexus distribution makes no network requests (code review, a local Nexus package at 48bc9fe, no non-loopback connection in a 42 s observation); the packaged tree has no game files, secrets or developer paths; the GitHub attestations do not cover the locally built Nexus package; private vulnerability reporting is disabled on the repository. Nothing was uploaded, published, pushed or tagged. Decisions: `docs/DECISIONS.md`.

## Release completion check at `48bc9fe` (2026-11-01; no product code changed since `170b1c7`)

The attestation work was reviewed and committed as `48bc9fe` (workflow, its test and docs only; not pushed; its attest step has still never run on a real release). The three earlier golden failures do not reproduce: they were resolved in `6e4b759` (V3/V4 host allow-list; V5 goldens refreshed; see `docs/GENERATION_COMPATIBILITY.md`). Gate on `48bc9fe`: root typecheck PASS; backend 615 total (614 passed, 1 skipped, 0 failed); desktop 146 total (145 passed, 1 skipped, 0 failed); release tools 21 total (20 passed, 1 skipped); `goldenCompatibility.mjs verify` 61 PASS / 0 FAIL; FogHost 155/155 with `DS1TR_FOG_DATA_ROOT`, `DS1TR_PRISTINE_DSR_ROOT`, `DS1TR_TEST_GAME_ROOT` and `FOGHOST_EXE` all set (without the last three 13 data tests fail with a missing `dist/DS1R/msg`: a harness environment requirement, not a product defect). Local unsigned internal package built from the clean tree (`workingTreeClean: true`): Setup 205,576,974 bytes SHA-256 `ce64db87221ef9051c043d846ad996e1b792b3be4eef8d58b95b532ce0561f51`, Portable 204,940,111 bytes `750b45043011bc1c4b0fb3d3684ca58e779c8d7da70f641def977092723b660b`; verifier `RESULT: OK for development mode`; QA-tool scan clean (347 `app.asar` entries, 100 resource files). These local files are not the published v0.40.0 assets (those are listed in the v0.40.0 entry below) and are not for distribution. Nothing was pushed, published or tagged.

## Release attestations prepared for the next release (2026-11-01; workflow and docs only, uncommitted, no version bump)

`.github/workflows/release.yml` now attests the six staged release files (Setup, blockmap, Portable, `latest.yml`, `release-manifest-X.Y.Z.json`, `SHA256SUMS.txt`) with `actions/attest` v4.2.2 (SHA `1e69f48acb82d1966a394da916b4c1698aa569d6`) after `release-assets.mjs` and before the draft is created, only when `create_draft` is true. Job permissions are `contents: write`, `id-token: write`, `attestations: write`; workflow-level stays `contents: read`. The workflow was **not run**, no release, tag or draft was created or changed, and nothing was pushed; v0.40.0 and earlier have no attestation and the updater is unchanged. User and maintainer verification commands are in `README.md`, `docs/RELEASE_TRUST.md` ("Build provenance attestations") and `docs/RELEASE_CHECKLIST.md`; the decision and the accepted limitation (attestation shares the build job) are in `docs/DECISIONS.md`. Checks: `tools/release/update-lib.test.mjs` and `release-tools.test.mjs` pass (the workflow test now pins permissions, SHA pinning of every action, attest step order, explicit subjects). Not verified until the first real run: the attestation step itself, and `gh attestation verify` on a real asset. Attestation is not a signature, antivirus verdict or SmartScreen reputation.

## GitHub prerelease v0.40.0 and free-cursor watcher fix (2026-10-31; desktop 0.40.0)

*Superseded on 2026-12-05: the free-cursor feature and its helper were removed (see the first entry of this file and docs/DECISIONS.md). The text below is history.*

Fog logic, retry limits, the Ceaseless validator and V1-V4 behavior were not touched.

- **Release audit (before).** Latest release was `v0.39.2` (prerelease, unsigned, built from `8ab421c`, profile v4); all eight releases are prereleases, so public clients see "no stable release". `v0.39.0` was created by the `Release (draft)` workflow (uploader `github-actions[bot]`); `v0.39.2` was **uploaded by hand** from another account, outside the documented flow. The v0.39.2 `latest.yml` sha512 matches its Setup; both executables are Authenticode `NotSigned`. The remote branch `release/v0.40.0` (10-12, "free cursor" feature, no tag) is an old side branch that is not an ancestor of this branch; it was left untouched.
- **Updater model (verified).** Baked source `avoydan/DS1-Multi-Randomizer` (`updateSource.ts`, `electron-builder.yml`, workflow target agree). Public clients are stable-only: a packaged 0.40.0 run logged `no stable GitHub release is available; public prereleases remain disabled`. Prereleases therefore never auto-update public clients; promoting a release to stable (owner decision) is what enables that.
- **Signing.** No signing identity exists (no repository secrets or variables, no signing environment variables, no code-signing certificate in the Windows stores), so the release is **unsigned** and says so. Not claimed: signed, trusted, antivirus-cleared. Next step (separate): `docs/CODE_SIGNING.md` (the options considered; none is assumed available).
- **Watcher fix** (`170b1c7`, tests `cursorHelper.test.mjs`, 15 cases): enabling the option, or starting the app with it saved on, no longer starts `GameCursorHelper.exe`. Electron makes one `tasklist` query every 10 s while the option is on, spawns at most one helper per game session when `DarkSoulsRemastered.exe` exists (app Steam button or direct Steam), stops it when the game is gone or the option is off, never respawns a helper that ended during the same session, and restarts it on a shortcut change. The helper exits without installing its hook when the game is not running and is single-instance per Windows session. Verified: unit tests; the built helper's `--self-test`; its no-game exit; the packaged app (local build of the release commit) ran 32 s with the preference saved on and DSR not running and started no helper. Not verified: a real DSR session (helper start on game launch, F10 behavior, helper stop on game exit) by the owner.
- **Release.** Desktop 0.39.2 -> 0.40.0 (new worlds default to `ds1tr-gen-v5`: minor). Workflow run 41208198770 on `170b1c74f63ea33c9afc85940c763d18f579ad7e` (golden attestation `170b1c7`, 61/61 verified locally) passed every step in 4m14s and created the draft, which was verified and published as a **pre-release**; tag `v0.40.0` points at that commit. Manifest: `ds1tr-gen-v5`, backend 0.46.5, FogHost 0.7.4, `workingTreeClean: true`, `unsigned-release`, `UNSIGNED`.
- **Assets** (all uploaded by `github-actions[bot]`; `SHA256SUMS.txt` verified): Setup `DS1-Multi-Randomizer-0.40.0-Setup-x64.exe` 205,637,211 bytes SHA-256 `2fee532ed249d345b7e57bbc9eee7c1ce2cc59b39a2d9f74f535650a7d7a7ebc`; Portable 205,000,347 bytes `54a0f42b8ce17426012d535982809cbab42464c781766df8fe7ec79034899382`; blockmap `b47b9f19f07994dcc414ec0712ea17cdadf98e8a833f988810b510fe0ebc29d6`; `latest.yml` `bdb9effca504bc0598bc58bf0c4a81cc0808c1fcdab2f82988fb930af1c779da`; `release-manifest-0.40.0.json` `1bdb18832ad6d64576a8a492bd6960cad4f0984be9e4900df78fc1be6d77cca0`; `SHA256SUMS.txt` `c6acee954dee33838522fac7e977fa4bd5f38988393ff98640d56749695804fe`.
- **Not done.** The draft's installer was not installed and the draft's Portable was not launched: Windows answered "access denied" to the freshly downloaded unsigned Portable (the same behavior recorded earlier on this machine; no bypass was attempted). Owner gameplay QA of V5 Fog is still pending. Nexus: `--distribution=nexus` rejects `--release`; Nexus signing and onboarding are out of scope and unchanged.
- The repeatable flow is in `docs/RELEASE_CHECKLIST.md`.

## Release gate: V3/V4 Fog host allow-list and V5 golden refresh (2026-10-31; backend 0.46.5)

Scope: the three golden failures left by the previous local QA handoff. The Ceaseless validator, the five-attempt Fog budget, V1-V4 fixtures and desktop 0.39.2 were not changed. Details and proof: `docs/GENERATION_COMPATIBILITY.md` ("V3/V4 Fog host allow-list", "Pre-release V5 golden refresh").

| Failure | Classification | Resolution |
|---|---|---|
| V3 `v3-compact-full-triple`: `GENERATION_PROFILE_MISMATCH` | REAL_PRODUCTION_REGRESSION (compatibility refusal; output unchanged) | `7766d69` replaced the only Compact host (0.6.0) with 0.7.x; v3/v4 allowed only 0.6.0. Added `0.7.3` to the v3 list (v4 shares it) after the frozen v3 golden and an 11-world 0.6.0-vs-0.7.x differential (9 v3, 2 v4) were byte-identical. |
| V5 `v5-support-reproduction`: digest mismatch | STALE_GOLDEN | Recorded at `daed190`; `15e58e9`, `0992b8e`, `abc6a52` changed the graph afterwards. Same Fog seed `4009337993` now gives a different layout accepted on attempt 0 (Asylum no longer leads into Ceaseless; 11410410 fixed-route check passed). Re-recorded: `f43eb1df…` -> `427e847ec48aa665a88e4ae635b33cd309bfeeca62f181ed76ffc1db1663e5ec`. |
| V5 `v5-compact-full-triple`: `FOG_RETRIES_EXHAUSTED` | EXPECTED_POLICY_CHANGE | All five attempts rejected by the 11410410 rule on the changed graph. Replaced by accepted master `golden-v5-route-search-7` (four rejections, success on the last attempt, digest `d701bfd3…`). |

The previous Portable's `release-manifest.json` says `workingTreeClean: false` although its provenance commit is `bf9b3af`; it was not treated as current.

Verification (packaged helpers from `apps/desktop/release/runtime` for the golden run, QA DSR source read-only): `goldenCompatibility.mjs verify` 61/61 PASS; root typecheck passes; backend 615 total (613 passed, 2 skipped, 0 failed); desktop 137 total (136 passed, 1 skipped, 0 failed); FogHost Release build 0 warnings/errors and 155/155 tests with data; settings inventory regenerated (source-reference lines only).

**Fresh local Portable (supersedes the one below; unsigned, internal channel, local owner QA only).** Built by `npm run package:win -w @ds1tr/desktop` from clean source commit `6e4b759ae90d198e0a7e441096a5c2150bcaa61c` (`workingTreeClean: true` in `release-manifest.json`; this docs-only entry was committed afterwards, so the build commit differs from the final HEAD by documentation only). `apps/desktop/release/DS1-Multi-Randomizer-0.39.2-Portable-x64.exe`, 204,936,170 bytes, SHA-256 `b686171efe988b3c05f0e32230b537de9017cd4457a7a45c596e8356804da2e8`. Versions: desktop 0.39.2, backend 0.46.5, contracts 0.33.0, FogHost project 0.7.4 / protocol 0.7.3, legacy FogHost 0.5.0, combined engine 0.5.66, generation profile `ds1tr-gen-v5` (Compact V2 fingerprint `73f3c842d51490d45a836a489105b37f57d702eaa2ffda084f42781e5aaef00f`, world data `ef625777d6aa5abf`; v3/v4 fingerprint `8c03fd3d…`). Packaged helper SHA-256: FogHost `4cbe8c07f36da5ccf4042f13694e6307c42adac520d65d789e9507d1f048e81e`, DsrDataTool `f24848b398e288b438a691c5b3ce37941f1ee7bdc0b801d3eef39aa5f4c3fe42`. Release verifier: RESULT OK for development mode (unsigned). Package scan: 0 QA-telemetry / physical-witness / fog-reconstruction matches in 347 `app.asar` entries and 98 runtime files. Full golden verification against these exact helpers: 61/61 PASS. The accepted owner smoke world (`DS1TR1-06NWCQQ3-K1HD8E66-…-F0`, master `13825956`) regenerates twice byte-identically: combined seed `4350ff75872e7612c0096293f9441d17`, Fog attempts 0 and 1 rejected (`FOG_SEED_UNSOLVABLE`), attempt 2 / seed `6843` accepted, 73 files, golden-style package digest `626e0dc5185441d2d67277d70145ed983cf5d9cdf70b0786d7f8921072a07bf6`. The game was not launched. The previous Portable (SHA-256 `e245db0b…`, built from `bf9b3af` with a dirty working tree) is not current.

Known limitations (accepted by the owner): the conservative Ceaseless post-boss fixed-route validator rejects many otherwise generated Fog layouts; a master seed can exhaust the five Fog attempts with `FOG_RETRIES_EXHAUSTED` and the user must reroll or change Fog options (about 25% of masters accepted under Triple defaults). Nothing here proves any V5 world safe in game. Owner gameplay QA of the V5 Compact V2 changes after `daed190` has not been done.

## Local V5 QA Portable and conservative rerolls (2026-10-31)

This was a local gameplay-QA preparation task, not a release. No further
ExperimentalPhysicalWitness or QA telemetry work was performed. Production
V5 generation, the Ceaseless validator, retry limits, and V1-V4 behavior were
not changed.

- A fresh unsigned internal Portable was built from clean source HEAD
  `bf9b3afc40d6b823b207e09b94c6d46a2de561ce`, app version `0.39.2`, backend
  `0.46.4`, FogHost project `0.7.4` / protocol `0.7.3`. Artifact:
  `apps/desktop/release/DS1-Multi-Randomizer-0.39.2-Portable-x64.exe`,
  204,934,498 bytes, SHA-256
  `e245db0baff87bd1781fc9be3afcc32a7b09576e0fe6d18724fb7e83ffc2f994`.
  The development-mode release verifier passed. No tag or public release was
  created.
- Packaging inspection found no QA telemetry, physical-witness, or
  Fog-reconstruction paths in 347 `app.asar` entries or 98 packaged runtime
  files. The shipped runtime contains only the allowlisted application and
  engine tools.
- The existing accepted owner world was regenerated through the exact
  packaged FogHost and DsrDataTool against the read-only QA source
  `C:\Users\Adam\ds1tr-qa\game-inst\DARK SOULS REMASTERED`:
  `DS1TR1-06NWCQQ3-K1HD8E66-2S3AD5N6-CTHZBKB8-FMSNNQWC-TRVW78NY-040F30XX-F0`.
  It is `ds1tr-gen-v5`, master seed `13825956`, combined seed
  `4350ff75872e7612c0096293f9441d17`, Fog attempt 2 / Fog seed `6843`.
  Fog attempts 0 and 1 were rejected as `FOG_SEED_UNSOLVABLE`; attempt 2
  succeeded. The generated package contains 73 manifest-listed files; both
  combined and Fog output hashes verified. Package tree SHA-256:
  `677e9180d25045da7c826ea11647b5a86c474d0d8563972a5cf0fad83ac5f4e0`;
  run-manifest SHA-256:
  `c79a7c0d2c6f3e0a6379e4efd523fc9701a6de9aa78967e8c44a8497fd9c8241`.
  A deterministic rerun was byte-identical. Activation and restore were
  exercised only on the temporary reconstruction. The source read set
  (199 files) was unchanged. No game executable was launched.
  FogHost and DsrDataTool were invoked from the Portable runtime (SHA-256
  `1f031f6595181c058dab5f87660d7ef37bc2f8aea4e8855e95909e30cf09cef6` and
  `a08799c63ebdacb1ff2994db90aeaa8055d387f471d09b0642c19291c7268a8d`).
  The existing pinned-hash data preparation used a Temp-only cache: 58 files,
  tree SHA-256
  `3e660284e7ee941f535597b0e35ba26e9ff5951f96f297bbd3dedda76a37cce2`;
  neither that cache nor game-derived inputs were bundled into the Portable.
- **Accepted limitation:** the fixed, conservative V5 post-boss route policy
  rejects some otherwise generated Fog layouts. A seed can exhaust the
  existing five Fog attempts with `FOG_RETRIES_EXHAUSTED`; users may need to
  reroll a master seed or adjust Fog options. This is an intentional
  false-negative tradeoff, not evidence that the rejected world is safe.
  The existing `1..1000` study remains 248 accepted / 752 rejected under its
  specific Triple settings; retry limits and validator were left unchanged.
- Verification after synchronizing the generated settings inventory:
  root typecheck passed; desktop tests 137 total (136 passed, 1 skipped); backend
  tests 615 total (613 passed, 2 skipped); settings-inventory check and the
  local release verifier passed. QA-tool path scans were empty.
- Golden compatibility against the exact packaged helper binaries passed 58
  cases and failed 3. The V3 compact full-triple fixture returns
  `GENERATION_PROFILE_MISMATCH`; V5 support reproduction still generates but
  its package digest is `427e847ec48aa665a88e4ae635b33cd309bfeeca62f181ed76ffc1db1663e5ec`
  instead of the frozen
  `f43eb1df06649f2ba9df12f720a53767fc06a1f54a49a0fe4b0caad41d2f6a3c`, with
  differences in `event/common.emevd.dcx`, 17 MapStudio files, and
  `param/GameParam/GameParam.parambnd.dcx`; the V5 route-search full-triple
  fixture exhausts Fog retries. Fixtures were not re-recorded. These
  compatibility failures remain release blockers; the Portable is for local
  owner QA only.

## Separate vanilla telemetry calibration and Ceaseless session identity (2026-10-29; QaTelemetry 0.5.0)

- `tools/qa-telemetry` remains standalone .NET 8 and outside product packaging. Its version is **0.5.0**. Production validator, V1-V5 semantics, retries, generation, public version, baseline tag, and certified package are unchanged.
- Verified clean calibration root: `C:\Users\Adam\ds1tr-qa\runtime\DARK SOULS REMASTERED`. The existing clean manifest SHA-256 is `89a9dc2a0fa7dbf990521e7adb9f27586c140334676639a88edeb1bd4b2d3729`, canonical tree digest is `44abebc1a8363015871fc2fc20c06165c0a7d18f1684d02ff5ef79fc2c16905f`, and executable SHA-256 is `a45aaa36dd2f6cc151670a639ea5547043cf38ea79ff4178b963c6ed71f98d7b`. Required runtime DLLs were present. The clean root currently has no AppID sidecar; the new launcher provisions it there only when run.
- Marker profile schema v2 is executable-scoped: exact EXE SHA, stable executable-profile ID, tool version, combined signature/candidate-pointer/structure/flag-definition SHA, vanilla calibration evidence, and calibration process evidence. It contains no Ceaseless runtime digest, package tree, run-manifest hash, or Seed Code binding. The owner guide verifies vanilla Asylum and Firelink, stable and moving XYZ, the vanilla Asylum-to-Firelink map transition, and independently known false/true flags; it does not require randomized Fog, enemy placement, Demon Ruins, or Ceaseless.
- `VALIDATE-TELEMETRY-MARKERS.cmd` verifies the clean runtime and executable, checks same-user Steam, verifies/provisions the root AppID sidecar, launches only the clean isolated executable with the correct working directory, verifies its process path, then begins calibration. It never accepts a case descriptor or package.
- `START-CEASELESS-QA.cmd <profile-path>` now refuses to run without a compatible VERIFIED executable profile. Ceaseless traces remain bound to case ID, exact Seed Code, executable profile ID and SHA, package tree and run-manifest hashes, package-applied runtime digest and runtime-manifest hash, process image path/hash/PID/start time, and read-only rights. Import rejects identity mismatches.
- `steam_appid.txt` is treated as a separately hashed launch-only sidecar on either exact approved QA runtime. It is excluded from that runtime's immutable manifest inventory only after exact path, bytes, hash, non-reparse, and single-link checks. No sidecar was provisioned during implementation. Package tree identity remains `32f0c2afeff25c9341405989b80ba7dc6a72da1f3e90ecdf90cf37ca2b5f79a9`.
- Process launch uses `PROCESS_QUERY_LIMITED_INFORMATION`; live reading uses only that plus `PROCESS_VM_READ` (`0x1010`). No PROCESS_VM_WRITE, PROCESS_VM_OPERATION, WriteProcessMemory, injection, or input automation was added. The former package marker-validation game and helper processes were stopped; no DSR process is currently running.
- Verification: .NET 8 Release builds passed with 0 warnings/errors; telemetry self-tests passed 59/59. `verify-calibration-runtime` confirmed the pinned clean manifest SHA-256 `89a9dc2a0fa7dbf990521e7adb9f27586c140334676639a88edeb1bd4b2d3729`, canonical digest `44abebc1a8363015871fc2fc20c06165c0a7d18f1684d02ff5ef79fc2c16905f`, 6,013 files / 7,366,427,395 bytes, and EXE SHA-256 `a45aaa36dd2f6cc151670a639ea5547043cf38ea79ff4178b963c6ed71f98d7b`. `audit-build --target clean` found all three signatures uniquely and their targets in `.data`; all remain `CANDIDATE_UNVERIFIED` pending owner calibration. The clean runtime still has no AppID sidecar. No DSR gameplay/calibration ran, no runtime file was created, and neither the certified package nor live Steam DSR was modified.

## Ceaseless lifecycle and fresh V5 attestation shift (2026-10-29; shadow-only)

The source state was branch `fix/compact-fog-v5-progression`, HEAD `c7440e685221ec04b7856a317aa8037c7142ce8d`. The pre-existing local change was only `apps/backend/scripts/fogHostE2e.mjs`, which adds a contemporaneous V2 hash attestation for fresh runs. The safe tag `v5-safe-ceaseless-baseline` still resolves to `abc6a5286353618a1087b8363bf9438236b8fb10`; it was not moved. V5 fingerprints and component versions remain the values recorded below.

The harness generated 30 fresh real-format cases (five each for baseline, Major PvP, Minor PvP, both PvP options, disconnected fogs, and Lord Souls disabled). Seven cases produced packages; 23 exhausted all five Fog attempts with `FOG_RETRIES_EXHAUSTED`. Across the 139 attempts, all 132 rejected attempts logged the exact event-11410410 post-boss fixed-route rejection; the other seven attempts were accepted. Per-profile accepted/failed counts were baseline 0/5, Major PvP 0/5, Minor PvP 2/3, both PvP 2/3, disconnected 1/4, and Lord Souls disabled 2/3. Each accepted package had zero merge conflicts, zero combined/Fog event mismatches, zero combined or Fog SKIP mismatches, passed post-write checks, and passed package/manifest verification. An independent rehash checked all 518 package files, all seven package tree digests, and all seven run-manifest hashes with no mismatch. The 23 unsuccessful cases had no Fog output writes.

The differential resolves the earlier Ceaseless alarm. The three vanilla defeated-state barrier cleanup blocks are present in the combined-only workspaces of all 23 final rejected cases. In the seven accepted Fog packages, the cleanup blocks are removed by FogHost's pinned M14 DLC event reconstruction and the resulting cleanup state matches the corresponding pinned FogMod transformation. The two barrier objects remain in the MSB, while randomized gate dispatch is installed. Controller events 11415371, 11410400, and 11410402, and the `event0` initializer to 11410410, remain consistent with the verified source. Therefore, the earlier 331/331 staging observation was real, but it did not by itself prove an unintended generator defect: those staging trees represented Fog-transformed output, not a uniform combined-only intermediate. Historical bytes remain unauthenticated. No code correction is justified by the cleanup omission alone.

This still does not prove that the accepted randomized gates are physically actionable after Ceaseless dies or that the player can walk from a generated landing through main Demon Ruins to the lower lava route. The current shadow evaluator checked the seven accepted packages and found 28 UNKNOWN edges (four per package), zero proven actionable/non-actionable edges for this itinerary, and seven `UNRESOLVED_MODEL_GAP` verdicts. No positive physical witness was produced and no evidence rule was promoted. The minimum missing fact is a verified continuous collision-backed player route and post-defeat gate actionability/landing state for one contemporaneously hashed package. The clean QA tree has no collision/NVM/HKX assets; no game process or memory was accessed and no telemetry helper was implemented.

One owner manual-QA candidate was prepared from the accepted `lord-souls-off` case. Its V5 Seed Code round-trips and regenerates the attested derivations: `DS1TR1-06NWCQQ3-K2HDEE69-N52JB6B9-K6MJKEN0-EJM0PAGA-HDTZ7MYJ-EG6METX0-J590788Q-2PHNBM38-2MTF0N8G-5K6N1A8E-08042ASS-WW`; master seed `certified-lord-souls-off-1`; combined seed `8a3d20e4760831c1eccf67c75a417193`; accepted Fog attempt 4, seed `3695053466`; package tree SHA-256 `32f0c2afeff25c9341405989b80ba7dc6a72da1f3e90ecdf90cf37ca2b5f79a9`. This is a candidate for owner gameplay evidence, not a physical certification.

The V2 attestations are local contemporaneous hash records, not externally trusted signatures. They record HEAD, dirty status, harness/profile/engine identities, QA input tree hash `2d056b2adfda65372f3115c98afd6f9366961f73d2392694969ab025151931a0`, and Compact Fog data tree hash `d6fd8aeca8c07c1f1ddb3cd77d8a5543a0b8ffd2c31bb081aa371331313627ba`. Reports and generated data remain in Temp. The read-only FogMod Git checkout at `C:\Users\Adam\AppData\Local\Temp\FogMod-pvp-audit-6e6dc7886d0f8bcc53c1800d95c9e859d1f2f87f` was re-verified with a command-scoped safe-directory setting: HEAD is the exact pin and its worktree is clean. A separate data-only reference directory remains; no upstream data was copied into the repository.

Verification for this shift: FogHost suite 124 passed, 0 failed, 0 skipped; backend `node --test` 621 total, 618 passed, 0 failed, 3 skipped; contracts, backend, and desktop no-emit typechecks passed; FogReconstruction's existing Release binary self-test passed. The aggregate root typecheck was not completed because its contracts build attempts to write `packages/contracts/dist` outside the writable worktree. `dotnet run` likewise could not read the protected user NuGet.Config, so the already-built self-test binary was run directly. No production generator, validator, retry limit, profile, V1-V4 semantics, app version, FogHost version, safe tag, QA DSR, live Steam DSR, or game process was changed. `docs/DECISIONS.md` remains unchanged.

## High-confidence physical edge certification (2026-10-28; dev tool 0.3.0)

Extended only the development-only `tools/fog-reconstruction` shadow audit. For every candidate row it now re-parses current staged MSB/EMEVD bytes and resolves source/destination Areas through project-owned Area-to-Map policy. The dataset is a locator and fail-closed consistency check; its structure claims do not promote edges. Event 5700 body semantics are verified independently of whether each individual package happens to call all four modes. Added proof-specific Seath Mode 2 validation and exact Firelink CustomWarp landing regressions.

Final audit reused the exact 331 STRICT cases and staging trees; no worlds were regenerated and the production validator was not rerun. Results: 483 `PROVEN_ACTIONABLE`, 0 `PROVEN_NON_ACTIONABLE`, 4,639 `UNKNOWN`; all 331 remain `UNRESOLVED_MODEL_GAP` (0 solvable, 0 unsolvable). Certified classes: ordinary Mode 0 132/178 rows; PvP Mode 0 105/130; project CustomWarp 6/7; Seath p0=5308 240/331. Boss-boundary crossings remain UNKNOWN (787 rows across 241 worlds) because boss encounter/lifecycle semantics are not fully proven. All 331 packages contain a Seath candidate; 91 fail the player/map binding or prison landing checks. No positive witness class or manual QA candidate emerged. Package bytes remain historically unauthenticated because the canonical dataset has no per-package expected hashes; this certifies only the current observed staging bytes.

The Ceaseless candidate route remains UNKNOWN: 1,459 trigger-approach/identity edges, 122 arrival-to-main-side edges, and 122 main-to-lower-lava edges lack physical traversal evidence. The 331 SAFE REJECT dispositions are inherited from the dataset, not revalidated. Complete findings, evidence rules, per-class blocker counts, and report hashes are in `docs/EXPERIMENTAL_PHYSICAL_WITNESS.md`.

Verification: .NET 8 Release build passed (0 errors, 14 existing SoulsFormats obsolete-API warnings); tool self-tests passed, including 7 physical-witness groups, 7 generated-edge certification groups, and two exact Firelink CustomWarp anchors with four rejection checks. The final 331-case audit completed with 0 input errors. Production validator, retry limits, generation semantics/profiles, V1-V5 outputs, app/backend/FogHost versions, QA DSR, live Steam DSR, and game memory were untouched. The development-only tool was bumped to 0.3.0; the safe baseline tag was not modified.

## Night Shift FogHost harness and differential sweep (2026-10-26)

The FogHost test launcher now refuses FOGHOST_EXE paths that resolve to the test runner, limits owned FogHost children to 4, drains stdout/stderr concurrently, kills and reaps the full process tree on timeout (3 minutes), disposes process handles, and checks for new same-path orphans after the suite.

The earlier run reported approximately 1,136 FogHost processes. The exact historical trigger cannot be proven: the aborted run's environment snapshot and process tree were not retained. Source inspection found no intentional full-suite fan-out, retry-driven child spawning, or fire-and-forget launch. Before this correction, however, the launcher had no shared concurrency cap, timeout/tree-kill policy, or self-runner path rejection. A recursive FOGHOST_EXE override is now explicitly rejected; whether it caused the earlier count remains unverified.

The final full FogHost suite passed 155/155 with 0 skipped. It spawned 47 FogHost processes, peaked at 4/4, and left 0 owned or newly detected same-path processes. Per-process path reads had 0 failures. The live Steam installation was not accessed; the QA DSR root and both Fog data roots were read-only.

A deterministic in-process differential compared Compact V2 with pinned FogMod 6e6dc7886d0f8bcc53c1800d95c9e859d1f2f87f, using the same raw Fog seeds and options on each side:

| Core profile | MATCH_ACCEPT | MATCH_REJECT | COMPACT_ONLY_ACCEPT | UPSTREAM_ONLY_ACCEPT (expected V5 safety) |
|---|---:|---:|---:|---:|
| A: disconnected off, require Lord Souls on | 560 | 2 | 0 | 9,438 |
| B: disconnected on, require Lord Souls on | 476 | 0 | 0 | 9,524 |
| C: disconnected off, require Lord Souls off | 549 | 4 | 0 | 9,447 |
| D: disconnected on, require Lord Souls off | 453 | 0 | 0 | 9,547 |
| Total, 40,000 cases | 2,038 | 6 | 0 | 37,956 |

Every upstream-only acceptance was rejected by the Compact post-boss physical-route validator or its required boss-completion-edge check. There were 0 unexplained solvability divergences and 0 Compact-only accepts.

Extended profiles used 2,000 raw seeds each: Major PvP 36 accept / 1,964 expected V5 rejects; Minor PvP 100 / 1,900; Major + Minor PvP 55 / 1,945; Lordvessel gates 110 accept / 1 reject by both / 1,889 expected V5 rejects; Random Start 115 / 1,885; Glitched Logic 103 / 1,897. Across 12,000 cases: 519 MATCH_ACCEPT, 1 MATCH_REJECT, 0 COMPACT_ONLY_ACCEPT, 11,480 expected V5 safety divergences, and 0 unexplained solvability divergences.

Across all 52,000 cases, authored Compact graph inputs/pools differed from the upstream annotation oracle in 51,993 graph-connected comparisons; input-order differences were 0 and unexplained topology differences were 0. There were no exact-topology matches counted, so this sweep does not claim topology parity where the authored graph inputs differ. The case-level gzip reports remain in local Temp because they contain game-derived graph data.

The raw-seed/profile selector was added to the test harness for focused follow-up. The owner QA Seed Code below round-trips exactly as ds1tr-gen-v5 with the current full settings. Its Fog attempts 0 and 1 (raw seeds 3,674,583,767 and 1,588,105,375) are expected V5 safety rejects; attempt 2 (raw Fog seed 6,843) is accepted by both systems. That accepted topology includes o5865_0000 from Anor Londo Main to burg_lower, paired through o1413_0000; o2916_0000 from the defeated Artorias arena to blighttown_upper, gated by 11210001; and the Ceaseless encounter edges. A full backend generation attempt was also made from the Seed Code with the read-only QA DSR and Temp-only state/workspace. It stopped before the combined engine with GENERATION_PROFILE_MISMATCH: the generated Compact catalog fingerprint was 73f3c842d51490d45a836a489105b37f57d702eaa2ffda084f42781e5aaef00f while ds1tr-gen-v5 pins 774ed7c1ecaaad006646eaaf0dd6bef86aafe033a3881076d9cd3bda7ffcd36c. The same mismatch occurred with both the older audit root and the app's offline reconstruction. No package had been produced at that Night Shift checkpoint; the QA source remained vanilla. This was subsequently resolved: the same Seed Code completed end-to-end after V5 profile reconciliation, with all 73 output hashes and combined/Fog validations passing. The QA source remained read-only.

Owner gameplay QA Seed Code: DS1TR1-06NWCQQ3-K1HD8E66-2S3AD5N6-CTHZBKB8-FMSNNQWC-TRVW78NY-040F30XX-F0 (master seed 13825956, Fog attempt 2, Fog seed 6843; PvP options off). The candidate graph covers the Gaping entrance side, Artorias post-defeat exit, Ceaseless route, Parish/Andre/Firelink PvP-off routes, and the o5865 to o1413 landing. The fingerprint/package gate is now resolved; gameplay remains blocked by the measured low success rate and unresolved physical-itinerary safety decision below. Exact graph pairings and proposed test steps are in docs/FOGHOST_INTEGRATION.md.

Normal CI should run a small deterministic differential set (for example 50 seeds per core profile plus named lifecycle/landing seeds). Pre-release should run 2,000 seeds per core and extended profile plus the real-format GameDataWriter matrix. The 10,000-seed-per-profile core sweep and other deep sweeps remain manual QA; do not make the 40,000+ case matrix a default CI job.

At that Night Shift checkpoint, FogHost implementation/project version was 0.7.4, source Program.HostVersion was 0.7.3, and the JSON wire schema was schemaVersion=3. Backend was then 0.46.3. No version bump, Portable, publish, tag, or release was made at that checkpoint. The follow-on profile reconciliation and terminal failure-code correction are recorded below; backend is now 0.46.4. V1-V4 code paths and fixtures remain unchanged.
# Implementation status

## Ceaseless single-case QA telemetry preparation (2026-10-29)

Prepared a standalone .NET 8 development-only `tools/qa-telemetry` helper and one fail-closed launcher for the previously selected Lord-Souls-off Ceaseless candidate. The current package was independently rehashed: 74 files / 78,082,827 bytes; package tree SHA-256 `32f0c2afeff25c9341405989b80ba7dc6a72da1f3e90ecdf90cf37ca2b5f79a9`; run-manifest SHA-256 `e81a504da9c251d9e784eb6708133aa3e98a34cd4df9757d4eee3e259cf7324d`; V2 attestation SHA-256 `6d4a2fb7eb0445b92c5b729b16b84ae23b6316bb56b53107a3d282a5870ae4a4`. All 74 per-file hashes match and no reparse points were found. This resolves the previous truncated hash display.

The helper verifies package and exact executable locks, rejects Steam paths and linked/reparse inputs, provides a compact JSONL writer with create-new sessions and hashed summaries, and imports traces while keeping untrusted/synthetic observations `UNKNOWN`. The build requests no process rights and contains no live process reader; its future rights allowlist is query/read only. No offsets or marker fields were guessed; all ten telemetry fields remain `UNVERIFIED`, and this build has no gameplay-promotion path.

The established QA DSR root is an extracted data-only snapshot with 199 files, not a complete runtime: no matching `.bhd`/`.bdt` archives or complete collision/runtime assets were found. The launcher therefore returns `QA_RUNTIME_INCOMPLETE` / `QA_RUNTIME_PROFILE_UNVERIFIED`, pauses, and does not launch or attach to the game. No gameplay telemetry was fabricated; this task is **PARTIAL**, not gameplay-ready. The current helper cannot generate a trusted gameplay trace; after a complete isolated runtime is available, exact-build marker validation and a reviewed live read-only reader still need separate implementation. Detailed case identity, fail gates, checkpoints, pass/fail taxonomy, upstream comparison settings, and the exact next owner action are in `docs/CEASELESS_QA_TELEMETRY.md`. No production behavior or application version changed.

Verification: standalone .NET 8 Release build passed with 0 warnings/errors; focused synthetic QA helper tests passed 24/24. The actual selected package passes `verify-case`; preflight returns the expected `QA_RUNTIME_INCOMPLETE` with no process rights requested and no game launched. V5 backend, generation, retry, FogHost, and release behavior were not changed or rerun.

### Runtime completion follow-up (2026-10-29)

This supersedes the preceding section's runtime-incomplete status; its 24-test count and preflight result describe the earlier checkpoint. Steam metadata identified the installed DSR source (AppID 570940, build 10943698). The source was inventoried/read only, then copied to two isolated runtime trees outside Git: a clean baseline and a separate test runtime. The full runtime inventory has 6,013 files / 7,366,427,395 bytes and matches the source appmanifest `SizeOnDisk`. This proves a complete copy of the installed source, not official depot authentication or vanilla provenance. No Steam file was changed or game launched.

The selected package was reverified before application. Its declared game files were applied only to the separate test runtime; all 73 changed runtime paths are package-listed, and the executable is unchanged. The clean baseline is preserved. External canonical manifests and hashes remain local and are not committed.

Final Release build: 0 warnings / 0 errors. Focused QA helper suite: 30/30. The selected package verifies, and preflight returns `QA_RUNTIME_COMPLETE`, zero blockers, required runtime assets present, `processRightsRequested: 0`, `gameLaunched: false`, and telemetry `UNVERIFIED`. The updated launcher was smoke-tested through the preflight path only. Static Demon Ruins inspection decoded MSB1 (119 collision models / 119 parts), MCP (49 rooms), MCG (51 nodes / 65 edges), H/L BXF3 collision archives (119 entries each), and NVM BND3 (52 entries). The available SoulsFormats dependency cannot decode HKX triangles, so continuous Ceaseless-to-lava traversability remains `UNKNOWN`.

No exact-build telemetry markers or live reader are implemented. Therefore the overall task remains **PARTIAL**: isolated runtime/package preflight is complete, but telemetry-backed gameplay is not ready. Production validator, V1–V5 semantics, retry limits, safe baseline tag, app version, and release artifacts were unchanged.

## Experimental physical-witness shadow tool (2026-10-28; dev tool 0.2.0)

Added a development-only evidence graph and a read-only audit over the existing certified 331 STRICT cases. Production validation/generation remains unchanged; no cases were regenerated and the production validator was not rerun. Safe dispositions are inherited from the canonical dataset selection.

Results: 0 PROVEN_ACTIONABLE, 0 PROVEN_NON_ACTIONABLE, 2,823 UNKNOWN edges; 0 solvable, 0 unsolvable, 331 UNRESOLVED_MODEL_GAP. All 331 have a reachable UNKNOWN candidate escape. No positive witness classes or manual QA candidates exist. Of 1,102 randomized transition rows, 1,019 carry complete structural claims (864 ordinary, 131 PvP, 24 boss-boundary); they were not promoted because current staging bytes have no historical per-case expected hashes and runtime actionability/physical approach remain unverified. All 331 staging trees had 59 files and the same relative-path inventory. Three full audits produced byte-identical JSON and Markdown reports.

The audit follows each certified postBossPath by source-object identity, leaves ambiguous identity unresolved, requires the main Demon Ruins waypoint before the lower-lava target, and never turns Area.To or ConnectCollision into traversal proof. Report paths, data provenance, mechanism coverage, read-only telemetry design, and limitations are in docs/EXPERIMENTAL_PHYSICAL_WITNESS.md. The QA telemetry helper itself is not implemented or run. Only tools/fog-reconstruction was versioned to 0.2.0; product, backend, and FogHost versions are unchanged.

Verification: FogReconstruction Release build passed with 0 errors and 14 existing SoulsFormats obsolete-API warnings. The tool self-test passed, including 6 physical-witness groups and 4 path-safety cases. The same certified 331 cases completed three times with deterministic report hashes. No production validator, retry limit, generation profile, game files, QA DSR, or Steam DSR were touched.


## V5 fingerprint reconciliation and real backend study (2026-10-26; backend 0.46.4)

### Catalog provenance

- Old V5 catalog fingerprint: `774ed7c1ecaaad006646eaaf0dd6bef86aafe033a3881076d9cd3bda7ffcd36c`; old semantic fingerprint: `6d01e20879755c5d1368a99c747cdc4b8a5b794a7b7dd9e0b97881db5a5c5b0d`.
- Reconciled Compact V2 fingerprint: `73f3c842d51490d45a836a489105b37f57d702eaa2ffda084f42781e5aaef00f`; semantic fingerprint: `6c73ee8777629c43759403d0c156cd928107cfcc8d21439ca5f1eff09686e5f0`; world-data id: `ef625777d6aa5abf`.
- Added records: boss completion `11000001` (Gaping, trigger `11005391`, entrance `o1400_0000`); boss completion `11210001` (Artorias, trigger `11215011`, entrance `o2915_0000`); active entrances `o1400_0000` and `o2916_0000`.
- Removed record: `writerSupportEntrances[o2916_0000]`; it is represented as the active Artorias exit entrance instead.
- Six changed fields: `bossCompletions[11410410].requireFixedPostBossRoute` -> `true`; and `o2915_0000` BSide fields `bossEncounterStartEventId` `0 -> 11215011`, `bossTrigger` `11210001 -> 0`, `bossTriggerArea` -> `null`, `flag` `0 -> 11210001`, `tags` `Higher -> None`.
- Reordering: zero. Classification: EXPECTED_FROM_BOSS_FOG_FIX for the four added records, the removed writer-support record, and the five changed o2915_0000 fields; EXPECTED_FROM_PREVIOUS_APPROVED_V5_FIX for bossCompletions[11410410].requireFixedPostBossRoute; UNEXPECTED: zero. The fingerprint was not bypassed.
- Three separate exports from the clean QA DSR source produced identical fingerprints. Normalized semantic JSON SHA-256 was `E83D21BF79E1C8384C79E414B6735E4CCD792207C2CB34D4EC0170C90A94E586` (503,325 bytes). Separate temp/output directories produced the same bytes; no stale output, network, or Steam data participated.
- Source was `C:\Users\Adam\ds1tr-qa\game-inst\DARK SOULS REMASTERED`, read-only. The previously blocked Seed Code `DS1TR1-06NWCQQ3-K1HD8E66-2S3AD5N6-CTHZBKB8-FMSNNQWC-TRVW78NY-040F30XX-F0` (master `13825956`) completed end-to-end on Fog attempt 2, Fog seed `6843`. All 73 manifest files rehashed successfully; combined and Fog output validations passed.

### Real end-to-end study

- Actual backend pipeline, current V5 profile, Triple defaults with bosses/Fog on, owner QA overlay off, unchanged retry bounds. Masters `1-1000` were all present exactly once.
- Combined attempts: 1,000 used one attempt; none required a combined retry.
- Fog attempts: 4,489 total calls; 4,241 `FOG_SEED_UNSOLVABLE` responses and 248 accepted outputs.
- Final results: 248/1,000 successes (24.8%); 752/1,000 failures (75.2%). Every failed master exhausted all five Fog attempts. Ceaseless physical-return rule: 4,241/4,241 rejected Fog calls (100%) and 752/752 failed masters (100%); no other V5 safety category or technical failure occurred.
- Successful Fog attempt indices: attempt 0: 50; attempt 1: 52; attempt 2: 55; attempt 3: 45; attempt 4: 46. Successful generation used mean 2.94, median 3, p95 5 Fog calls.
- Every successful manifest validated all 73/73 package files and both combined/Fog hash checks. Retry limits were not increased.
- The original study log recorded `FOG_SEED_UNSOLVABLE` as the final code for exhausted masters. A narrow pipeline correction now reports the terminal typed code `FOG_RETRIES_EXHAUSTED`; the raw per-attempt code remains `FOG_SEED_UNSOLVABLE`. The focused test and a real backend rerun of master seed `2` verified five rejected Fog attempts and the corrected final code. The 1,000-run matrix was not repeated for this return-code-only correction.
- Log segments: masters 1-643 at C:\Users\Adam\AppData\Local\Temp\ds1tr-v5-e2e-study-plwo2F\master-seeds.jsonl (SHA-256 4A0AB87E0C0DA034B992F7AF2351CE3065B9ED119CF45F04F3D6D3A9CC232825); masters 644-1000 at C:\Users\Adam\AppData\Local\Temp\ds1tr-v5-e2e-study-GZEfwl\master-seeds.jsonl (SHA-256 6064596681EE9E32222B7F330D2B9E0F20B38A3DF2655F648910BD1E46487663). The first process stopped at seed 643 with EBUSY while appending its JSONL; the resumed segment was written separately. Offline aggregation confirms 1,000 unique masters, with no duplicates or gaps.

### Dominant-rule audit and readiness

- A deterministic 20-seed sample from the rejected Fog attempts was compared against pinned FogMod. All 20 were accepted by upstream's graph checker and rejected by V5's expected post-boss fixed-route validator for event `11410410`; zero unexplained topology/solvability divergences. No sample was proven physically safe, so no validator false positive is confirmed. This limited comparison also cannot establish that the validator has zero false positives.
- The 24.8% master-level success rate makes ordinary Randomize use unreliable. Keep the proven Ceaseless rule and retry budget unchanged; do not create a Portable or issue new gameplay QA seeds until the owner chooses whether an evidence-backed randomized-itinerary safety model may replace the fixed-only requirement.
- No live Steam path was used. QA DSR and upstream FogMod checkout were read-only; run workspaces were temporary.

### Verification

- Full backend suite: 615 tests, 613 passed, 2 skipped, 0 failed. This includes V1-V4 profile/Seed Code/golden compatibility tests and V5 goldens.
- Root typecheck passed (contracts, backend, desktop and Electron).
- FogHost Release build passed, 0 warnings/errors. Full data-enabled FogHost suite: 155 passed, 0 failed, 0 skipped; 47 child processes, peak 4/4, 0 owned/orphan processes remaining, 0 process-path read failures.
- The existing Compact candidate and real-format writer checks remain green: 17/17 configurations and deterministic repeat, 1000-seed graph stress; real-format GameDataWriter 17/17. No generation retry limit or FogHost validation semantics changed.
- Backend bumped from 0.46.3 to 0.46.4. V1-V4 code and fixtures were not modified. No Portable, release, tag, or publish.


## V5 visible boss fogs without interaction (2026-10-25)

The owner reported two separate cases in V5 Seed Code
`DS1TR1-06NWCQQ3-K2HDEE79-Z4WJJR09-VPHFSMMJ-AKEY5N64-MBJ0RQD3-T7X6FD7Y-36PQYHQB-KXGN3ZR0-01B27F77`
(FogHost 0.7.3, backend 0.46.3, attempt 0, Fog seed `2098234880`, PvP off,
boss Fog on):

- Gaping Dragon: outside the arena, before the fight, at `o1400_0000`, entity
  `1001990`, Depths map `m10_00_00_00`, ASide `depths`.
- Artorias: inside the arena after the boss was defeated, at the exit-side
  `o2916_0000`, entity `1211892`, DLC map `m12_01_00_00`, ASide
  `dlc_artorias`.

The saved package retained both visible MSB objects but projected neither
entrance into Compact V2's active graph. Its generated world therefore had no
randomized pair/destination for either side, no side action region and no
Event 5700 mode-0 dispatcher. The original boss-start action checks are not
randomized transitions, and the corresponding completion events do not
deactivate these objects. This was a coverage mismatch between visible boss
fog scenery and the Compact catalog, not a graph edge that GraphChecker
considered traversable while the writer omitted its prompt. Source interaction
was missing; destination entry conditions were not evaluated.

Compact V2 now resolves and activates both project-owned boss gates from
pristine DSR facts, matching pinned FogMod's flags and side policy. Gaping's
outside source is flag-free and usable before the fight; its inside side
retains completion flag `2`. Artorias's arena exit side requires completion
flag `11210001`; its opposite side retains the upstream
`ExcludeIfRandomized=o2920_0000` behavior. The separate Artorias entrance
`o2915_0000` still permits entry from the forest and keeps its post-defeat
arena-side gating. Details and upstream comparison are in
`docs/FOGHOST_INTEGRATION.md`, “V5 visible boss fogs without a prompt.”

The complete boss actionability audit covers 24 active boss gates / 48 sides.
The boss-enabled graph test verifies all active sides are in the randomized
graph. On real-format outputs for Fog seeds `42` and `56`, all 24 gates had the
expected object, side action regions and Event 5700 mode-0 source dispatchers;
both runs also passed the Ceaseless and Capra physical landing checks. No
unexplained actionability mismatch remained. The exact reported seed and the
previous Capra-pair seed now fail as typed, retryable
`FOG_SEED_UNSOLVABLE` cases under the existing Ceaseless physical-route guard.
Across the exact seed plus seeds `1..60` and the previous Capra seed, 2/62
generated and 60/62 were typed retryable rejections; there were no unexpected
failures. The accepted seeds verify generation mechanics, not post-fix manual
gameplay.

FogHost project/file version is `0.7.4`; its generation protocol
`HostVersion` remains `0.7.3` because the request/response schema is unchanged;
backend remains `0.46.3`. V1–V4 code paths and fixtures were not modified. The
QA DSR source was read-only; the live installation was not accessed, and no
Portable was built. Manual gameplay QA with a new V5 package remains
outstanding.

## Confirmed V5 o5865 to o1413 under-map landing (2026-10-25)

The owner's exact V5 gameplay code matches the saved attempt-4 package
manifest 55/55. It records app 0.46.2, FogHost 0.7.2, master seed 1653231178,
combined seed 84332a4856ced43d8ca0538e789a36a0, and Fog seed 2831875538.
Major and Minor PvP options were off. The confirmed transition is
o5865_0000 / anorlondo_main to o1413_0000 / burg_capra.

Root cause: Compact FogHost 0.7.2 used the Capra BossTriggerArea as a
player-centered warp. The saved player c0000_0059 / entity 1815927 appeared at
(-72.25, -44, -17.2), exactly the boss trigger center. Pinned FogMod
6e6dc7886d0f8bcc53c1800d95c9e859d1f2f87f's dist/fog.txt has no boss trigger or
custom warp for o1413 BSide, and its GameDataWriter uses the default
object-relative spawn. From pristine entity 1011790 at
(-72.75, -43.57, -16.5), yaw 150, that spawn is
(-73.25, -43.57, -15.633975), yaw 150. FogHost 0.7.3 restores the same
default placement globally for boss sides; the boss trigger remains a separate
region. This is not an o1413-specific fix.

The exact-seed real-format regression in tools/fog-host/tests/
CompactRealGenerationTest.cs verifies the route log, MSB player position,
no player at the boss-trigger center, the separate default action region, and
the independent Capra boss-start region. Its current output is player entity
1815927 at the upstream position, action region 1815926, boss trigger region
1815925.

The full landing audit covers 194 Entrance sides: 144 match pinned upstream,
42 are explicit project-owned sides without upstream identities, and 8 are
doors that produce no player. Unexplained mismatches: 0. The per-side
game-derived coordinate CSV remains in the temporary path recorded in
docs/COMPACT_FULL_FOG_V2.md. The separate PvP-gate issue is unaffected.

Verification:
- FogHost and test Release build: 0 warnings, 0 errors.
- Compact V2 real-generation mode: 17/17 matrix cases plus the exact
  o5865-to-o1413 regression passed; deterministic repeat passed; 2 expected
  typed FOG_SEED_UNSOLVABLE retries were observed.
- The standard suite pointed at the reconstructed Compact data root reported
  137 passed and 14 failed because its legacy full-root checks require the
  original unmodified upstream hashes. The dedicated Compact V2 real-format
  mode passed with the matching reconstructed-root verification.
- Standard FogHost suite without a full legacy upstream data root: 104 passed,
  0 failed, 15 data-gated skips. The reconstructed Compact data root is valid
  for the dedicated V2 mode, but the legacy full-suite data-root checks
  correctly reject it because its files intentionally differ from the
  unmodified upstream hash set.
- The corrected 0.7.3 output has not yet been played in-game. No Portable was
  built, and neither the read-only QA DSR source nor the live Steam install was
  modified.


## V5 PvP gate OFF behavior and landing-parity audit (2026-10-25)

FogHost `0.7.3` / backend `0.46.3` correct Compact V2's treatment of vanilla
PvP fog gates when both PvP options are off. The option filter removes these
gates from the randomized graph, while `FogCompactV2PvpPolicy` installs the
FogMod-compatible Event 5700 mode-1 solo initializers for physical PvP gates
that are no longer present in the projected annotation. Compact V2 preserves
the corresponding fixed `Area.To` routes. The observed Parish gates are
`o1408_0000` (entity `1011996`, Parish to Andre) and `o1410_0000` (entity
`1011988`, Parish / Firelink dual elevator); both are Major PvP gates. In
pristine upstream and Compact output, both retain the same MSB object transform
and a common Event 0 mode-1 initializer. PvP randomization ON continues to put
enabled gates into the randomization graph. No gate is globally hidden.

The pinned FogMod annotation has 46 PvP records (15 major, 31 minor). Twelve
are door records and one is unused, leaving 33 active non-door records. Compact
V2 includes those 33 plus 20 project-owned Anor Londo arena gates, for 53 total
(31 major, 22 minor). The 13 upstream door/unused records remain outside the
randomized graph; their physical solo behavior is initialized independently.

The complete physical player-placement comparison against pinned FogMod was
run on real-format QA data (audit Fog seed `4009338015`). Across 194 Compact V2
Entrance sides, 144 matched upstream exactly: 130 default object-relative,
2 custom warp, 3 destination-map override, and 9 special-tag offsets. The other
42 sides are the two sides of project-owned `o1309` and the 20 `o2780_*` arena
gates, which have no pinned upstream identity. Eight sides across
`o2908_0000`, `o3963_0000`, `o4960_0000`, and `o7907_0000` are door transitions
that intentionally generate no player part. The report has zero unexplained
landing mismatches. Full coordinate CSV remains at
`%TEMP%\fogmod-v5-physical-audit-harness-20261025-a\reports-current-rebuilt-seed4009338015\compact-v2-landing-parity.csv`
because it contains game-derived MSB coordinates.

The owner supplied V5 Seed Code
`DS1TR1-06NWCQQ3-K2HDEE66-RS30D9N6-2R31C11B-3KT74XF8-TRW6G1J0-5CE38MF4-582WV6E4-AGVH0B8M-TGV4HJ8W-JKKMNWTJ-HBS764X1-NV3N20D1-QDJM9NA0-S1JG2TEN-9X97WJ86-QKQ035S2-YJN7E80N-16X6QG5H-MAHG8BAS-82RG8KA0-C0FJ02D7-2R3SE92P-QAJ2D9P0-HBDD2TMC-HHN0RPQT-2ANCA016-ZGP0P`
(master seed `332055808`, PvP off). The support bundle supplied with the
gameplay report records a V4 code ending `...2ANCA013-N99NW`, so it does not
identify the V5 package that produced the supplied code.

The saved FogHost 0.7.0/0.7.1 attempt-0 package and a replay of its graph/writer
path identify a candidate later route from `o4972_0000` BSide in
`demonruins_izalith` to `o1419_0000` ASide in Parish. Player `1815829` is at
`m10_01_00_00.msb` `(-50.22262, -21.81, -32.293694)`, yaw `155`. This matches
the pinned FogMod default object-relative landing and the current real-format
Compact parity report, including action region `1012600`; no Compact-only
landing offset is evidenced. FogHost 0.7.2 instead rejects attempts 0–3 and
accepts attempt 4 with Fog seed `31341427`, which is a different world output.
The screenshots document the initial Asylum-to-Demon-Ruins crossing, not the
Parish landing. The later owner-confirmed o5865-to-o1413 gameplay run and its corrected
landing are documented in the status section above. Gameplay on output
containing FogHost 0.7.3 remains unconfirmed, so a new gameplay Portable
remains blocked. No Steam installation was accessed, and V1-V4 profile
behavior and fixtures were not changed.

Verification: FogHost Release build clean and FogHost suite **120/120**;
backend suite **615 total, 613 passed, 0 failed, 2 skipped**; root typecheck
passed. The exact Compact V2 real-generation audit and landing-parity report
are described in `docs/COMPACT_FULL_FOG_V2.md`.

## Fresh V5 unsigned Portable for local gameplay QA (2026-10-24)

Built the local Portable from source HEAD
`a24cc36e9df3ec78168dcb4298f30be9624e2add` on
`fix/compact-fog-v5-progression`. The artifact is
`apps/desktop/release/DS1-Multi-Randomizer-0.39.2-Portable-x64.exe`,
204,923,961 bytes, SHA-256
`2f6b7c467a18c81153ce551df03b26b2f329135921ac043cbb8a34203e4e9e10`.
The development-mode release verifier passed; the package is unsigned and is
for local owner QA only. No version bump, tag, release, or publication was
performed. The packaged renderer contains the Skill Issue Mode control, and
the packaged backend contains the separate local-gameplay request path and
`ownerQaLoadout` manifest marker. Packaged contracts set
`CURRENT_GENERATION_PROFILE` to `ds1tr-gen-v5`.

The exact V5 reproduction Seed Code from the promotion entry was generated
through the packaged runtime against the read-only QA DSR source. Fog seeds
`4009337993`, `1035824285`, `3787474680`, and `899537058` were rejected as
`FOG_SEED_UNSOLVABLE`; attempt 4, seed `31341427`, succeeded. The resulting
55-file package digest is
`f43eb1df06649f2ba9df12f720a53767fc06a1f54a49a0fe4b0caad41d2f6a3c` and
matches the updated real-format V5 support golden. Its run-manifest SHA-256 is
`2a0788c054bce3f6463ab1ba7c9fb3bbaffc7518d308d21aa42788c4f0264132`; all 55
listed file hashes match. In this accepted world, the first Asylum Fog
connects project Entrance `asylum-oscar-cell-wall` (side A, Area `asylum`) to
`dlc-kalameet-boundary`: Entrance object `o2919_0000`, side A, Area
`dlc_forest`, map `m12_01_00_00`. The generated landing Player
`c0000_0056` (entity `1815889`) is at `(877.24274, -344.6, 751.366)`, rotation
`(0, -140, 0)`. The Entrance object is at `(876.6, -344.6, 750.6)`, yaw 40.
Thus this accepted package's first Fog lands in the DLC forest approach, not
in Demon Ruins/Ceaseless. Attempt 0 was rejected because event `11410410`
could not reach `demonruins_lava` from `demonruins_ceaseless` through its
`o4961_0000` exit and fixed routes; attempts 1 to 3 also returned
`FOG_SEED_UNSOLVABLE`. This is staging/package evidence, not a claim of in-game
gameplay success.

The old V5 full-Triple golden seed now fails the same route validator on every
bounded attempt. The authorized V5-only development fixture was re-recorded
through the standard recorder with successful master seed
`golden-v5-route-search-2`; its package has 73 files and digest
`e0057daaee6ee5f01b319825689bd5c90bc8f86650e856046debf02ab5c23b13`. V1-V4
fixtures and semantics were not changed. Verification: both V5 real-format
goldens passed, backend suite **615 total, 613 passed, 0 failed, 2 skipped**,
and root typecheck passed. The packaged-runtime generation matched the support
golden and all manifest hashes. The QA source remained read-only; the live
Steam installation was not accessed. Owner gameplay QA remains outstanding.

## V5 Ceaseless post-boss physical route correction (2026-10-23)

The exact owner reproduction now fails closed when the Ceaseless pocket has no
physical post-boss route. Compact V2 removes both false local shortcuts between
`demonruins_ceaseless` and `demonruins_lava`; the lower route is owned by the
main `demonruins` Area and remains gated by boss completion event `11410410`.
After ordinary world solving, FogHost now checks each boss-gated destination
from that encounter with the boss completion set, taking the encounter's
actual exit entrance and then following only fixed physical routes. A different
randomized Fog gate cannot satisfy this postcondition. Failures are retryable
`FOG_SEED_UNSOLVABLE` errors at `solve-graph`. The optional edge filter in the
vendored `GraphChecker` is not supplied by legacy profiles, preserving their
existing behavior.

The exact V5 reproduction Seed Code from the preceding promotion entry was run
through the real backend pipeline against the read-only pristine QA root
`C:\Users\Adam\ds1tr-qa\game-inst\DARK SOULS REMASTERED`. The backend used
pristine snapshot `1742ab1e6e31fb926b7780fcaf8481789dac6c9da66eba7a0a9cddbeb64b3f9b`;
four route-relevant source files were hash-equal to the QA root. Fog attempt 0
(`4009337993`) was correctly rejected because event `11410410` could not reach
`demonruins_lava` from `demonruins_ceaseless` by its `o4961_0000` exit and fixed
routes; it would require another randomized entrance. Attempts 1 to 3 were also
rejected by the graph constraints. Attempt 4 (`31341427`) passed. The first
Asylum Fog led to `dlc_forest`, and the generated boss-gated route was
reachable. The accepted package contains 55 manifest-listed files; all sizes
and SHA-256 hashes verified. Manifest SHA-256:
`2a0788c054bce3f6463ab1ba7c9fb3bbaffc7518d308d21aa42788c4f0264132`.
A separate-process rerun selected the same attempts and produced identical
manifest entries and hash.

FogHost is now `0.7.2`, backend `0.46.2`, V5 compact fingerprint
`e56423307d97617b6198776d349e1dbcb27d0ca37ebc6a26ece5e7a9f01811ff`, and
world-data ID `75a60153e8563574`. Verification: FogHost Release build clean;
FogHost suite **118/118**; backend suite **615 total, 613 passed, 0 failed,
2 skipped**; root typecheck passed for contracts, backend, desktop renderer,
and Electron main. The accepted output was also checked for deterministic
regeneration and manifest hashes. This is real-format staging proof, not a
claim of in-game gameplay success. The QA source was read-only; the live Steam
installation was not accessed.

## Ceaseless default landing correction (2026-10-22; V5 gameplay QA pending)

The owner's manual QA of V5 reproduction Seed Code
`DS1TR1-06NWCQQ3-K2HDEE66-RS30D9N6-2R31C11B-3KT74XF8-TRW6G1J0-5CE38MF4-582WV6E4-AGVH0B8M-TGV4HJ8W-JKKMNWTJ-HBS764X1-NV3N20D1-QDJM9NA0-S1JG2TEN-9X97WJ86-QKQ035S2-YJN7E80N-16X6QG5H-MAHG8BAS-82RG8KA0-C0FJ02D7-2R3SE92P-QAJ2D9P0-HBDD2TMC-HHN0RPQT-2ANCA016-ZGP0P`
found that the player fell below the map after entering Asylum -> Demon Ruins.
The immediate cause was V5 placing the player at the center of the Ceaseless
boss trigger region. That was not FogMod's landing behavior.

Pinned FogMod `6e6dc7886d0f8bcc53c1800d95c9e859d1f2f87f` was checked in the
read-only checkout `%TEMP%\fogmod-src`. Its complete `o4961_0000` Entrance
record is: ID `1411790`, Area `demonruins`, Text `To Ceaseless Discharge`,
Tags `boss`; ASide Area `demonruins`; BSide Area `demonruins_ceaseless`, Flag
`11410900`. BSide has no BossTrigger, BossTriggerArea, CustomWarp,
ActionRegion, DestinationMap, or side Tags.

In the pinned `GameDataWriter`, an ordinary BSide with no CustomWarp uses the
Fog object's transform. With object `o4961_0000` at `(249, -283.15, 70.4)`,
yaw `-136`, the writer moves the player one metre along the opposite facing
(yaw `44`) and keeps player yaw `-136`. The generated arrival is
`(249.69466, -283.15, 71.11934)`, yaw `-136`, in `m14_01_00_00`; it is not
the trigger-region center `(248.5, -284, 69.7)`. The boss-start trigger region
is separate from both the player spawn and the generated fog action region.
The latter follows FogMod's ordinary one-metre offset and vertical adjustment.
In the exact Fog-seed `4009337993` real-format support reproduction, the player
part is `c0000_0051`; V2's generated action-region entity is `1815856` at
`(249.69466, -284.15, 71.11934)`, yaw `44`. These entity IDs are output-local
allocations, not IDs authored in the upstream Entrance record.
Relative to trigger region `1412698` (yaw `-135`, box 5 x 2 x 1.5), the landing
is about 1.85 units along its depth axis from center; the half-depth is 0.75.
It is therefore not claimed to start the Ceaseless event immediately on
arrival; the player must reach the physical trigger, which remains an owner
gameplay check.

The V5 center came from `FogCompactCatalogBuilder.BossTriggerCenteredSpawn`
in `tools/fog-host/src/FogCompactCatalog.cs`, which projected the verified
BossTriggerArea as `CustomWarp`. This conflated the event trigger's geometry
with the player landing and bypassed the upstream default placement branch.
V5 now clears BossTrigger, BossTriggerArea, and CustomWarp only on the exact
Ceaseless BSide and preserves the host-only encounter-start identity
`11415371`. The checker distinguishes that start event (which checks region
`1412698`) from boss-death/completion event `11410410`; it still requires the
exact directed entrance and default landing semantics before modeling an
encounter opportunity. The graph route
`demonruins_ceaseless -> demonruins_lava` remains gated by
`boss_defeated_11410410`, and Area visitation alone does not unlock it.
No hand-authored coordinate was added. A successful in-game boss start/kill
and passage beyond the arena still require owner gameplay QA.

FogHost is now `0.7.1`; backend is `0.46.1`. The V5 Compact fingerprint is
`111d6e06227205fa62fc43fa9d0375274753c76a11af959b2d794a63c870fa49` and its
world-data ID is `d927863b6583f1c5`. This is an explicitly authorized
pre-release V5 correctness correction: the V5 Seed Code and settings remain
the same, but generated V5 packages change. V1-V4 source behavior and golden
fixtures are unchanged.

Both V5 real-format golden cases were regenerated from their existing Seed
Codes and now verify successfully: support reproduction, 55 files, digest
`6bdd3ab7f11e5e1fc4e46d906942cb819b0b5862e739cf7bbcf45e1be3d908a9`; full
Items + Enemies + Bosses + Fog, 73 files, digest
`52765e667a9d23ff6079e9aa494da981608750b7a171d2be38e7bd79aff72934`.
Each has 14 changed output hashes: `event/common.emevd.dcx` and the MSBs
`m10_01_00_00`, `m10_02_00_00`, `m11_00_00_00`, `m12_01_00_00`,
`m13_00_00_00`, `m13_01_00_00`, `m14_01_00_00`, `m15_00_00_00`,
`m15_01_00_00`, `m16_00_00_00`, `m17_00_00_00`, `m18_00_00_00`, and
`m18_01_00_00`. The golden verifier passed both cases against the read-only QA
DSR source. The live Steam installation was not accessed.

Final verification for this correction: FogHost Release build passed with 0
warnings/errors; the full FogHost console suite passed **149/149**. Focused
backend profile/projection/prerequisite tests passed **18/18**; the full backend
suite passed **615 total, 613 passed, 0 failed, 2 skipped**. Root typecheck
passed contracts, backend, desktop renderer, and Electron main. Both V5 golden
cases passed real-format regeneration against the read-only QA source.

## ds1tr-gen-v5 promoted for local gameplay QA (2026-10-21)

`CURRENT_GENERATION_PROFILE` is now `ds1tr-gen-v5` for newly created worlds,
by owner decision. This is profile selection only; V5 generation semantics
were not changed. Existing V1-V4 Seed Codes and golden fixture files remain
unchanged. The reported V4 hard-lock Seed Code from support bundle
`DS1TR-support-06NWCQQ3-20261020-181751Z.zip` still decodes as V4 and
re-encodes byte-for-byte identically.

The QA reproduction is a new V5 Seed Code created from the original canonical
world settings and master seed `332055808`:

```text
DS1TR1-06NWCQQ3-K2HDEE66-RS30D9N6-2R31C11B-3KT74XF8-TRW6G1J0-5CE38MF4-582WV6E4-AGVH0B8M-TGV4HJ8W-JKKMNWTJ-HBS764X1-NV3N20D1-QDJM9NA0-S1JG2TEN-9X97WJ86-QKQ035S2-YJN7E80N-16X6QG5H-MAHG8BAS-82RG8KA0-C0FJ02D7-2R3SE92P-QAJ2D9P0-HBDD2TMC-HHN0RPQT-2ANCA016-ZGP0P
```

At the original 2026-10-21 promotion checkpoint, the profile-aware derivation
gave combined seed `025aa1170ca6f73955bde4f8a2eb8f5c` and Fog seed `4009337993`.
The pre-correction real-format
V5 support reproduction passed on attempt 0 with 55 files and package digest
`4ff13748e6c52ac10b845c6dfb9ba2c253dff8387fb70e5c493627b4a5cdfc34`.
The V5 full Items + Enemies + Bosses + Fog golden also passed: 73 files,
digest `c70b79d3fe7333b83ba7250babf78237d8a1c13d0d8067f95f2a16367c2f6024`.
Both were regenerated against the read-only QA DSR source with the pinned
FogHost/data root and matched all expected package hashes.

Promotion checks: generation-profile, Seed-Code and golden metadata tests
passed; all recorded V1-V5 golden Seed Codes decode to their recorded profile
and re-encode exactly. Focused profile/Seed-Code/golden tests: 30 passed,
1 environment-gated regeneration test skipped (the two V5 real-format
regenerations above ran separately). Full backend suite: 615 total, 613
passed, 0 failed, 2 skipped. Root typecheck passed for contracts, backend,
desktop renderer and Electron main. No package has been released or
published; gameplay QA remains outstanding.

Packaging review found a separate historical-runtime limitation: V3/V4
contracts require FogHost 0.6.0, but the current package builder places only
FogHost 0.7.1 at the shared Compact-host path. The profile guard therefore
refuses V3/V4 Fog generation in this packaged build. V1/V2 still select their
separately pinned 0.5.0 host. This promotion leaves all those profile contracts
unchanged; the V5 QA package is not evidence that every historical profile is
playable from the package. Preserve this as a release compatibility blocker.

## Initial Compact Fog V2 / ds1tr-gen-v5 boss progression (2026-10-21; landing policy superseded)

The owner-approved Path A now represents Ceaseless completion as a typed
V5-only graph condition. The Compact Fog V2 route
`demonruins_ceaseless -> demonruins_lava` requires
`boss_defeated_11410410`; the reverse edge is removed. Visiting the Area alone
does not unlock the route. The initial V5 checker required the exact trigger
map/region and a centered custom spawn. That centered-spawn requirement was
incorrect and is superseded by the 2026-10-22 default-landing correction above.
The completion state remains a reachability model, not a combat simulator.

The initial V5 Asylum-to-Ceaseless output landed at the center of region
`1412698` in `m14_01_00_00`, but owner gameplay QA found that this location was
below the map. The current V5 output restores FogMod's object-relative default
landing; event `11415371` remains the encounter-start event for the trigger
region, and `11410410` remains the boss-death progression event. Gameplay
verification is pending.

Pristine event `11410090` is classified as a dormant/unreferenced,
non-randomizable system script. It contains two parameter-bound `2004[41]`
short-warp requests whose destination argument is placeholder zero, plus two
parameter-bound `3[18]` action checks. A scan across every pristine EMEVD
archive found no `InitializeEvent` or `InitializeEventNoSkip` caller, so there
is no executable call site to resolve source, destination, direction, or
prerequisite. It supplies no Ceaseless route evidence. Upstream FogMod at
`6e6dc7886d0f8bcc53c1800d95c9e859d1f2f87f` was used only to compare its Area
condition, Entrance record, graph solver and writer behavior; no upstream
annotation data was copied.

The profile is `ds1tr-gen-v5`, with “Compact Fog V2” identifying its catalog
generation. At the time of this development report, V5 was not promoted and
`CURRENT_GENERATION_PROFILE` stayed v4; v1-v4 behavior remains frozen.

Baseline ToTG comparison used the same .NET SDK 8.0.425, pinned FogMod data
root and read-only QA DSR source. Baseline v4 FogHost suite: **117 passed, 0
failed**. V5 initially exposed a test-porting error in two Japanese region-name
literals; after restoring those literals, the V5 suite passed **118/118**,
including the ToTG anchor check. This is not a V5 product regression.

### V5 golden provenance recovery and final verification (2026-10-21)

- Recovered the original support package at
  `%TEMP%\ds1tr-v5-support-1d78a3dba8d540769a501fc03e20fda8\v2\staging`;
  all **55/55** expected hashes match the old fixture. The adjacent request
  and response identify FogHost 0.7.0, FogMod commit
  `6e6dc7886d0f8bcc53c1800d95c9e859d1f2f87f`, old annotation fingerprint
  `77ab12f68523a83d4a77f28d34d9b34b9658df2f96720bb75e5a43dc5c2abab9`,
  master seed `332055808`, and Fog seed `4009337993`.
- Semantic comparison against current V5 output found exactly 24
  `Parts.Enemies.NPCParamID` changes across four MSBs: 8 in `m13_01`, 7 in
  `m13_02`, 1 in `m15_00`, and 8 in `m17_00`. No object, region, collision,
  ConnectCollision, transform, entity ID, or event-related field differs.
  GameParam differences are confined to `GameAreaParam` and `NpcParam`
  scaling/reward data. Thus the old package carries earlier enemy parameter
  assignment/scaling output; it does not carry a different Fog route or
  arrival geometry. Current V5 uses project catalog fingerprint
  `701f5aa84085ac2361bee382c43a05c4813e11878fac8a462dd1341a859a1d7a` and
  world-data id `221c01fa780daba7`.
- Classification: **STALE DEVELOPMENT FIXTURE**. V5 was never promoted or
  published, and the old projection differs from the final isolated V5
  projection. The recovered old package was compared semantically; the final
  output is based on current project-owned policy and passes the route,
  arrival, and real-format checks below. The old fixture copy is retained in
  `%TEMP%` for audit. No v1-v4 fixture was changed.
- The standard golden recorder encodes the declared fixture profile in its
  Seed Code. This initially permitted a development V5 recording while
  `CURRENT_GENERATION_PROFILE` remained v4; it did not change the runtime
  default at that time.
- The replacement fixture was recorded through
  `goldenCompatibility.mjs record ds1tr-gen-v5 compact-fog`:
  `v5-support-reproduction` is 55 files, digest
  `4ff13748e6c52ac10b845c6dfb9ba2c253dff8387fb70e5c493627b4a5cdfc34`,
  Fog seed `4009337993`; `v5-compact-full-triple` is 73 files, digest
  `c70b79d3fe7333b83ba7250babf78237d8a1c13d0d8067f95f2a16367c2f6024`,
  Fog seed `2366392824`. Both succeeded on attempt 0. Two independent
  Seed-Code verification passes regenerated both cases and matched their
  complete package hashes.
- The full Items + Enemies + Fog case also regenerated twice before
  re-recording (73/73 files each time). Compact Fog's 17-configuration
  real-format matrix passed 17/17; its support reproduction and deterministic
  rerun checks passed. The Ceaseless route requires
  `boss_defeated_11410410`; visiting its Area alone does not unlock the lava
  route. Arrival is centered at `(248.5, -284, 69.7)` in region `1412698`,
  which event `11415371` checks. Event `11410090` remains unreferenced and is
  not used as route evidence.
- FogHost was freshly Release-built with .NET SDK 8.0.425 (0 warnings, 0
  errors). The real-data test suite passed **149/149** using the read-only QA
  DSR root and verified Fog data. The separate baseline support-bundle fix is
  commit `eaa8b680a322537b5991160ced790e34a90f602d`; no changes were made to
  the original dirty reference worktree.
- Final root typecheck passed for contracts, backend, desktop renderer, and
  Electron main. Full backend suite: **615 total, 613 passed, 0 failed, 2
  skipped**. Golden profile/Seed-Code tests passed; the optional in-test real
  regeneration remains skipped because the dedicated Seed-Code runs above
  already verified both V5 fixtures twice.
- At the time of this original V5 verification, it was development-only and
  unpromoted (`CURRENT_GENERATION_PROFILE` was v4). The later local gameplay
  QA promotion is documented above; no version bump, tag, release, or publish
  was made.

## Skill Issue Mode local starting loadout (2026-10-20)

The former default-off post-generation loadout is now a normal local convenience switch in **Your game**, named **Skill Issue Mode / Tryb Skill Issue**. Electron persists it in `userData/settings.json` (absent means off); a narrow renderer-to-main IPC setting is sent with each generation request as `localGameplay.skillIssueMode`, outside `RandomizerConfig`. It takes effect without restarting. The existing internal `DS1TR_OWNER_QA_LOADOUT=1` override remains available. The manifest retains the separate `ownerQaLoadout: true` diagnostic marker. The canonical starting-class stats/equipment/weapon options remain stored unchanged, with an on-screen note that the resulting starting character is locally overridden.

Resistance was previously written to `baseLuc` and the validator read that same wrong field back, so the test passed while the game still displayed the vanilla Resistance value (12). Reading the clean QA source's `CHARACTER_INIT_PARAM` PARAMDEF and its actual class rows shows that the displayed Resistance is `baseDurability`; `baseLuc` is a separate field (10 in the source rows). The overlay now writes and rereads `baseDurability=99`, and checks this against the actual DSR PARAMDEF before applying. All eight displayed fields are now `baseVit`, `baseWil`, `baseEnd`, `baseStr`, `baseDex`, `baseDurability`, `baseMag`, and `baseFai`.

The old shared `sum(stats)-soulLv=81` assumption also included `baseLuc`, so it is no longer used. From each pristine class's eight displayed values, the tool computes `newSoulLv = sourceSoulLv + 792 - sourceDisplayedStatSum` and applies the same result to that class's display/start rows. The resulting levels are: Warrior 710, Knight 711, Wanderer 709, Thief 711, Bandit 710, Hunter 710, Sorcerer 713, Pyromancer 709, Cleric 710, Deprived 710. This is class-specific because the source classes have different starting stat/level totals; 711 is not a universal level for every class.

The early-blacksmith proposal was rejected as unsafe and unnecessarily invasive: adding a second interactive smith would require new NPC/entity and talk/ESD behavior with isolated service and quest state. Skill Issue Mode instead starts with Black Knight Halberd +5. The clean DSR English item FMG names its reinforcement identities `Black Knight Halberd` and `Black Knight Halberd+1` through `+5`, with item IDs `1105000` through `1105005`. These are not six separate `EquipParamWeapon` rows: `EquipParamWeapon` base row `1105000` has `reinforceTypeId=1200`, and `ReinforceParamWeapon` row `1200` has `reinforcementLevel=5`. The tool resolves the exact FMG `+5` identity, checks the shared base-family EquipParamWeapon row and its reinforcement parameter data, then equips item ID `1105005`; it does not infer the weapon level from arithmetic alone. The remaining loadout is unchanged: eight displayed attributes at 99, Havel's full set, Grass Crest Shield in the left hand, Ring of Favor and Protection plus Cloranthy Ring, exactly 10 Twinkling Titanite, and exactly 10,000 starting souls from `soul`. No progression item/key, Havel's Ring, or Havel's Greatshield is granted. If a normal item/enemy stage or Fog-only run did not produce GameParam, the overlay now seeds the package from the verified pristine GameParam binder and changes only `CharaInitParam`; this also supports launcher-only/no-randomizer output when Skill Issue Mode is on.

Verification for the Skill Issue Mode implementation: DsrDataTool Release build passed with .NET SDK 8.0.425 and zero warnings/errors. Against the read-only `C:\Users\Adam\ds1tr-qa\game-inst\DARK SOULS REMASTERED` source, the real-tool test applied the overlay to both an existing-mod GameParam package and an initially empty launcher-only package; the tool decoded the serialized PARAM and verified all 20 class rows, eight displayed fields, class-specific levels, equipment, inventory, currency and item identities. For BKH it confirmed FMG item ID `1105005`, EquipParamWeapon base row `1105000`, `reinforceTypeId=1200`, and ReinforceParamWeapon row `1200` with reinforcement level `5`; the serialized `CharaInitParam` rows contain equipped ID `1105005`. The source English FMG/GameParam/PARAMDEF hashes were unchanged. Follow-up focused backend tests: 50/50; root typecheck (contracts, backend, desktop) passed. Existing earlier full-suite results are above and were unrelated. Pipeline matrix covers Items+Enemies+Fog, Fog-only, Items-only, Enemies-only, and launcher-only, with the overlay after normal engines and no change to Seed Code/profile/seeds/options/Fog request. Public version/release metadata was not changed.

Separate manual Fog gameplay QA observation (not investigated or changed here): one early randomized Fog led to an apparently invalid under-map location near Oolacile Parish, and reloading retained the suspicious location. Track this as a separate Seed Code/diagnostics task; no Fog behavior was changed in this work.

## Profile-scoped roaming-boss fit compatibility fix (desktop 0.39.2; 2026-10-15)

The owner-approved roaming-boss candidate and fit rules now select generation profile `ds1tr-gen-v4`. Existing `gen-v1`, `gen-v2`, and `gen-v3` explicitly restore the pre-change behavior; v4 inherits v3's Compact Fog runtime unchanged. Three original v2 golden outputs had drifted under the transient global rules; their existing fixtures remain untouched. A separate v4 golden fixture records the corresponding owner-approved outputs.

Verification: root typecheck passed; focused generation profile/pipeline/Seed Code/history/API tests passed **56/56**; combined config mapping passed **15/15**; roaming-boss engine regressions passed **28/28**; golden metadata/code tests passed **4/4** with the optional end-to-end test skipped there. Real package-hash regeneration passed for **all 4 v2 fixtures**, **the v3 Compact fixture**, and **all 3 new v4 cases**. Four additional v1 roaming-boss cases matched; two v1 cases requiring the unavailable local legacy Fog cache stopped with `WORLD_DATA_LEGACY_UNAVAILABLE` before generation.

Release: [v0.39.2 public prerelease](https://github.com/avoydan/DS1-Multi-Randomizer/releases/tag/v0.39.2), tag commit `8ab421c45ab4a1d61d2cdc83f3dd26ccff3b08e1`. GitHub reports `draft=false`, `prerelease=true`, and six assets. The Setup and Portable package verification passed unsigned-release mode. All six assets were downloaded from GitHub; five entries in `SHA256SUMS.txt` matched independently calculated SHA-256 values, and the manifest, repository identity, profile, and updater metadata were verified. The release remains unsigned; no trusted signature is claimed.

## Compact Full Fog V1 production path (2026-10-14; desktop 0.39.0 retained)

FogCompactCatalogBuilder compiles verified pristine DSR facts plus project rules into the existing typed FogAnnotationCatalog; FogLogicalAreaResolver resolves map defaults, boss entities/events/collisions, custom-start regions, and authored entrance objects. Production Compact projection is enabled for profile ds1tr-gen-v3 under fingerprint 8c03fd3de1cd7c772d5c933753ae54eab35f9e8b70a1aef2954322330d0002d4. It does not read, bundle, or download fog.txt.

The offline manifest contains 58 verified inputs: 19 copied from the clean game snapshot and 39 locally reconstructed files, with zero upstream entries. The catalog covers 131 Areas, 64 Entrances, 6 project Warps, 22 key-item identities (9 required / 13 random-only / 0 hard-only), 723 safe lots, 69 enemy rules, 22 completion flags, and 131 costs. V1/v2 continue using the frozen 59-file legacy data and item-tracking behavior.

Verification: Compact candidate graph test passed (14 graph profiles, 16 starts, 1000-seed progression stress). Real GameDataWriter matrix passed 18/18 configurations with 54 outputs decoded each, plus deterministic repeat. Cold-cache full Items + Enemies + Fog generation produced a 73-file package in one attempt. New v3 golden fixture regenerated from the clean QA DSR source with an empty cache and matched all 73 package file hashes. Focused backend tests: 36 passed, 0 failed, 1 general golden regeneration test skipped by design; the v3 golden was separately regenerated and passed. FogHost Release build passed with NU1900 because NuGet's vulnerability index was unreachable. No DSR gameplay launch, app version bump, commit, push, or release was done.
## Local game convenience: free cursor shortcut (desktop 0.39.0; 2026-10-13)

*Superseded on 2026-12-05: the free-cursor feature and its helper were removed (see the first entry of this file and docs/DECISIONS.md). The text below is history.*

The default-off **Free cursor / Swobodny kursor** card is in **Your game / Twoja gra**. Its configurable shortcut defaults to F10 and is stored with Electron's local `userData/settings.json` settings, outside generation settings and Seed Codes. With the option enabled, the detached Windows `GameCursorHelper.exe` installs a low-level keyboard hook and reacts only when the configured key and modifiers are pressed while a visible `DarkSoulsRemastered.exe` window is foreground. After a 65 ms delay it calls `ClipCursor(NULL)` and activates the most recently used sensible non-DSR top-level window; if none is remembered, it selects the first eligible window. It excludes the launcher and helper, does not minimize DSR, and clicking the game restores focus normally. The helper starts when the enabled setting is loaded (even before the game is launched), survives launcher exit, and exits after it has observed DSR and the game process closes; if DSR never starts, it exits five minutes after the launcher closes. Changing the shortcut restarts the helper immediately. No injection or administrator rights are used. The launcher-only run still permits all randomizers OFF, applies an empty package, writes no DSR files, and advances to **Launch game**. Cursor helper tests 5/5, UI check 1/1, launcher-only checks 3/3, and Windows helper `--self-test` passed; the owner manually verified the configured shortcut in-game.

## Fog offline reconstruction development history (2026-10-13; superseded by production status above)

Added a development-only `audit-transition-facts` report that reads 132 pristine MSB `ConnectCollision` parts across 17 maps and embeds the existing typed ObjAct/EMEVD/flag/warp evidence. All 132 exact/wildcard target map IDs match one supported map; the facts are explicitly marked as map-load metadata, not traversal. No Area/Entrance/Warp relation was inferred from this source. The prior graph remains incomplete: 98 Area records unresolved; 2 static links, 3 Entrance candidates, no authored Warps, 23 no-static dispositions, and 104 unresolved Area dispositions.

DefaultFlagCols now has 22 authored project-policy entries. Each records its expected boss completion event, anchor kind (collision enemy, encoded negative PlayRegionID, or both), and rationale; the resolver validates those anchors against pristine MSB/EMEVD and the common event-970 flag flow. Post-derivation comparison classifies 19 as E and 3 as project-only B. The three B cases have a same-collision boss enemy mapped to a unique HandleBossDefeat event consumed by event 970; they are retained as intentional project policy rather than omitted to match the reference. Eighty-eight reference-active rows remain outside this project policy, and the Firelink sentinel remains unused. KeyItem identity policy now covers all 22 independently observed pristine Goods possession-check candidates (including exact GameParam IDs, English FMG names, and map/event anchors); the 16 identity matches are a subset, while six are project-only candidates. This is identity progress only: candidate completeness is not claimed, and default Area, mechanic disposition (required/random-only/hard), and complete Fog item records remain open pending the separate progression-item pass. Talk/ESD and interaction-derived additions have not yet been closed. LotLocations remain 0/440; source facts exist for treasure, enemy drops, and event awards, but source owner-to-Area policy is still open. Enemies remain 0/392; map defaults, collision overrides, and `Includes` still need authored ownership. DefaultCost remains 0/127; the project tier curve is still pending the stable graph. Backend project-catalog projection, provider comparison, progression matrices, and production offline switch remain gated.

`FogProjectAreaPolicyV1` now materializes all 131 stable Area IDs as typed project records with owner map, ordinary/boss/optional/trivial classification, rationale, map-membership anchor, and additional verified boss/start/gate/static-link anchors. Field counts: map 131/131, classification 131/131, rationale 131/131, at least one anchor 131/131, and 2 authored static-link sources. Full transition topology is still incomplete: 129 IDs have no authored static `Area.To` edge and remain explicitly pending Entrance/Warp route ownership; empty link lists are not treated as evidence that no physical connection exists.

FogHost's .NET 8 SDK is available at `C:\Users\Adam\dn8sdk\dotnet.exe`. A focused Release build of FogHost.Tests passes with two NU1900 warnings because NuGet's vulnerability index is unreachable. With the valid local Fog data root and byte-verified clean DSR copy, FogHost.Tests passes 117/117, including the 22 DefaultFlagCols policy anchors, 22 item identity/GameParam/FMG/EMEVD checks, all 131 Area policy records, and the Entrance V1 checks below. A first run used an incomplete local root and reported 14 fixture-path failures; that was corrected by using the existing complete root, and the full test run then passed. Backend typecheck and packaging from the previous continuation remain unchanged; no runtime Fog provider change, version bump, commit, push, tag, or release has been made in this pass.

Entrance policy authoring now has a typed V1 slice for the two fixed key doors and the Pinwheel boss boundary. All three have authored logical sides, classifications, rationale, and pristine object anchors; the Crest door and Pinwheel gate also validate action regions, and all three validate their interaction events. The key-door conditions validate the exact required Goods IDs against their event checks. Field completeness is 3/3 within this authored slice; the full project Entrance inventory remains open, and the Pinwheel project policy is not yet projected to runtime FogMod DTOs. The focused clean-DSR suite passes **117/117** after this addition.

The current Warp investigation corrected `WarpPlayer` initial-area decoding in `AreaGateEvidenceAudit`: the field is read from its aligned argument offset, with a short-argument guard and self-test fixture. This fixes evidence parsing only; it does not author or infer a randomizable Warp route. The focused reconstruction self-test and Release build passed before the work was paused.

## Roaming-boss 100% placement correctness (2026-10-12)

New runs use `ds1tr-gen-v2`. The public prerelease 0.38.4 had already exposed the roaming-boss Seed Code options, so `ds1tr-gen-v1` remains frozen with its prior protected-slot behavior and its existing golden fixtures were not changed. V2 reuses the existing safe handlers for passive, event-model-locked, tangible ghost and Darkroot butterfly-path destinations. For Both + 100% boss chance it skips the normal assignment the boss pass would discard; the distinct-model budget itself remains intact. Seed Code format and combined engine RNG salt `0.5.66` are unchanged. The six full-playthrough QA Seed Codes in `FINAL_GAMEPLAY_QA.md` were regenerated from their recipes under v2; the manually pinned `SMOKE_TESTS.md` v1 codes were left untouched.

The real-catalog core matrix ran three seeds each for Bosses only 0/50/100 and Both 0/50/100. Results: 0% = 0 bosses; Bosses only 50% = 2,600/5,148; Bosses only 100% = 5,148/5,148; Both 50% = 2,533 bosses plus normal fallback/model-budget cases; Both 100% = 5,148/5,148 with zero normal draws and zero unchanged reasons. A paired run with the same master seed produced identical sorted Bosses only / Both + 100% slot-ID sets (1,716 each); boss models per slot can differ due to Both's category draw. All 18 core runs completed without retries, event-window overruns, event-owner errors or nondeterministic reruns. Additional runs covered stay-dead ON/OFF, fit, representative curves, Prevent same ON/OFF, Type replacement ON/OFF and Fog ON/OFF. The final output audit contains all 1,716 eligible ordinary slots; planned boss models match the final encoded output for all slots, and the event-owner audit reports zero missing/duplicate owners. Details and CSV: `docs/BOSSES_ONLY_AUDIT.md` and `docs/placement-audits/bosses-only-100-seed-d4a649e430e4222ab4546ecb20a38c3b.csv`.

**Verification:** backend typecheck passes; all backend tests except the environment-dependent `supportBundle.test.mjs` pass (581 pass, 2 skipped). The full backend test command reports one file-load failure because this sandbox returns `uv_os_get_passwd ENOMEM` from `os.userInfo()`. `DsrDataTool.Tests` passes 14/14. All four v2 roaming-boss golden cases pass. Full local golden verification has 26 unrelated QA-environment failures: Fog-enabled digest drift against the local world-data root and 16 key-placement cases without progression-model JSON. Desktop stays 0.39.0. No game was launched; gameplay AI/navigation/grounding/performance remain unverified. Fog checkpoint `870aa577a3a282206645ef63753dca0c37c90e4b` and Fog reconstruction files remain untouched. No release, commit or push was made, per task instruction.

## Fog annotation reconstruction update (2026-10-12)

The 16 project-owned custom starts now resolve to named pristine DSR spawn regions and match the reference locations, stable ordering, and logical-area assignments (16/16 for each). Runtime inspection confirms that a selected custom start sets the reachability origin, resolves a spawn region, and supplies the in-game return label. The Depths start additionally sets ObjAct entity 11000120's ObjActParamID to -1 to bypass its entrance key; no other start has an event/flag prerequisite. Two display labels are reviewed as representation-only (R). Six start-area records now have explicit, independently reviewed area semantics (ordinary progression region, no area-static links or scaling-base override); the Lost Izalith pre-lava node has a fact-anchored `trivial` connector tag. A comparison-only audit reports 6/16 complete consumed area records, 16/16 tag matches, 16/16 scaling-base matches, and 16 reference links across the ten remaining start nodes. This reduces unresolved Areas from 131 to 125; full graph connectivity remains open. Clean Darkroot EMEVD tracing separates the Crest-sensitive `11200100`/`11200110` gate interactions from the distinct two-sided `11200090` CP1 short-warp wall; their logical-area endpoints and relationship to the start node's static link remain unassigned. The cross-map candidate audit indexes 249 name-marked transition regions; a focused pass over seven unresolved start maps characterized 74 of them and added yaw/shape extents to the evidence report. These remain candidates, not authored graph edges. The typed model separates project area IDs from FogMod projection keys and resolves references consistently across categories. The Asylum `h0016B1` boss flag now resolves through a named project rule linking its pristine `HandleBossDefeat` event to common event 970's flag read; `DefaultFlagCols` is 1 project-policy, 1 unused, and 106 unresolved. All 16 starts resolve to a declared node with matching pristine map membership. `FogDsrFacts` labels EMEVD provenance and reads pristine EMEVD when the clean game path is supplied, after byte-checking all maps and GameParam. FogHost full tests passed with the pinned data root and clean QA copy: 117/117, including the spatial-anchor assertion. The production downloader/data root remain unchanged, with no version bump or release.

**Area inventory audit (2026-10-12):** added a development-only `audit-area-catalog` report. It resolves the existing 16 start-area anchors from pristine DSR and emits each project field, evidence, completeness status, and per-entry R/E/B/U classification across the 131-entry comparison inventory; it does not emit or import oracle graph fields. The current report is 16 derived anchors, 16 partial project policies, 6 complete records, and 125 unresolved (R=6, E=0, B=0, U=125). FogReconstruction self-tests pass, including checks for unresolved inventory and representation-only differences. A separate EMEVD candidate scan covers all 17 maps: 249 name-marked regions, 985 nearby-object associations, and 950 aligned raw-int32 candidate uses in its initial run. The scanner now checks every byte offset; those matches remain untyped leads and have not been assigned to project areas or entrances. The local .NET 8 SDK is available at `C:\Users\Adam\dn8sdk\dotnet.exe`; the global `dotnet` command does not find it.

# CURRENT TASK: OFFLINE FOG DATA RECONSTRUCTION — IN PROGRESS (2026-10-12; baseline 0.39.0 retained)

**2026-10-12 continuation:** the `Only where they fit` roaming-boss audit found filtering happens before candidate selection; no fitting boss is drawn and rejected. On the fixed production plan, 562/1,716 ordinary destinations received a boss and the other 1,154 have the explicit `fit` reason because no candidate fits their measured size class. Per-class and representative-map distributions, plus planner-to-final MSB/PARAM comparison (562/562 exact), are recorded in `docs/BOSSES_ONLY_AUDIT.md`. No size override or generation change was justified; v1 stays frozen and local `v0.38.4` contains only v1. External GitHub release listing was unavailable, so this relies on the repository's recorded public baseline and local tag.

**Fog continuation:** the 2026-10-12 world-transition and treasure-location audit is recorded at the top of `docs/FOG_OFFLINE_RECONSTRUCTION_ANALYSIS.md`. Areas still have 98 unresolved semantics; combined fixed-default/fixed-hard graphs remain B despite zero node/unpaired-exit differences. The current inventory has 2 static links, 3 entrance candidates, no authored warps, 23 no-static dispositions, and 104 unresolved area dispositions. KeyItems remain 0/27 and LotLocations 0/440 because pristine spatial evidence does not provide logical ownership for many references. DefaultFlagCols (106 unresolved), Enemies (0/392 complete), and DefaultCost (0/127) remain open. The production downloader/provider remains unchanged; no production switch or offline-network test was made.

**Verification and local package:** backend typecheck passed; roaming-boss focused tests passed 14/14. FogReconstruction Release build and self-test passed (14 existing obsolete-API warnings, 0 errors). FogHost Release packaging succeeded; FogHost.Tests passed 147/148 when given the clean DSR copy and current QA data root. The one failure is the environment's Goods FMG lookup for “Peculiar Doll”; no code was changed for it. The standard desktop packaging workflow and development release verifier passed for unsigned internal-channel 0.39.0. Artifacts: `apps/desktop/release/DS1-Multi-Randomizer-0.39.0-Setup-x64.exe` (182,237,218 bytes) and `apps/desktop/release/DS1-Multi-Randomizer-0.39.0-Portable-x64.exe` (181,600,369 bytes). No version bump, tag, push, or public release was made.

**Annotation follow-up (2026-10-12):** the pinned DS1 annotation-consumption audit is recorded in `docs/FOG_ANNOTATION_CONSUMPTION.md`. The typed semantic model now separates warp sides from ordinary entrance sides, records logical-area map membership and validates active entrance/warp endpoint map ownership, adapts to fresh FogMod DTOs, and has consumed-field and per-category fingerprints (v2 now includes the in-game custom-start return label). The development-only category comparer emits exact/unresolved/reviewed classifications and is covered by synthetic self-tests; it has not been run against a populated catalog. The DSR fact index reads all 17 supported maps, objects/collisions/enemies, 3,755 region IDs/transforms/shapes (Point=2,123, Box=1,191, Cylinder=177, Sphere=264), spawn points, direct `SetEventFlag` writes from map/common EMEVD (including the shared Darkroot archive mapping), and treasure-part transforms; 427/558 treasure events and 407/534 slot-1 ItemLot references have unique part transforms. It also reads GameParam item rows/slots and, when given the clean game path, English item names from FMG. The name resolver supports an explicit DSR item category, requires all four English FMG item tables, rejects duplicate table IDs plus wrong-category and unknown names, and resolves goods `3:384` to Peculiar Doll. A typed `FogKeyItemPolicy` resolver now maps authored semantic names plus English DSR item names to GameParam IDs while retaining policy order, default area and tags. A typed custom-start policy similarly resolves an authored map/region name to the DSR spawn-point ID and rejects absent or ambiguous regions. A project-owned 16-entry custom-start policy now resolves named DSR spawn regions, passes pristine fact validation, and matches the development oracle location set and authored order exactly. All 16 start area IDs and graph memberships now match the reference and validate against pristine MSB facts. FogMod starts reachability from that area and consumes the start display label in its return message; the project adapter now supplies it. Two clearer labels are reviewed as R (Anor Londo building and Painted World), with all IDs, areas, respawns, and ordering exact. The Depths start explicitly bypasses the entrance key requirement at ObjAct entity 11000120, while the other 15 starts have no per-start event/flag prerequisite. Full area topology remains unresolved, and the catalog is not connected to production. `FogTreasureCollisionAreaPolicy` groups slot-1 lot locations by authored map/collision rules, preserves rule order, rejects conflicting assignments, and reports unresolved references. A fact-backed enemy-scaling resolver now validates authored map/collision assignments and included enemy part names against pristine MSB facts, applies a map-wide default to otherwise-unassigned collisions, and reports still-unassigned groups; this is resolver infrastructure only, not a complete policy. A dev-only oracle audit found 286 map/collision groups: 273 with one annotated area, 11 spanning multiple areas and 2 with no annotated area; this is comparison evidence, not copied policy. A separate development-only query matched all 108 DefaultFlagCols entries to DSR collisions, but none of the assigned boss flags equal the collision PlayRegionID or DisableBonfireEntityID; all 108 source PlayRegionIDs are below 10, so those MSB fields alone do not derive the boss-flag association. Direct map-archive `SetEventFlag` scanning found same-map writers for 25/27 raw map/flag pairs (106/108 collision rows); the `firelink/h0017B2_0000` sentinel row is shadowed by an earlier writer special case, while `asylum/h0016B1` → `11810900` has no literal `SetEventFlag` writer. The clean-source trace links its collision enemy to `HandleBossDefeat` event `11810900`; common event 0 passes that ID to event 970, whose mapped conditions read the parameter as an event flag before its item-lot award instructions. This association is implemented and tested as project policy; see the C classification below. The development-only FogDsrSpatialIndex tests point containment for all four MSB shapes, including yaw-rotated boxes; its geometric candidates do not establish logical-area semantics. A verified-QA report covered 543 positive treasure slots: 412 have part transforms, 216 positioned references match no region volume, 72 match multiple regions, the maximum overlap was 10 regions for one reference. It distinguishes all five MSB treasure slots: 534 positive slot-1 references include 421 ItemLotParam matches and 113 distinct unmatched IDs; nine positive values are in slots 2-5. The unmatched IDs are absent from the pinned oracle's active `LotLocations`, so they are preserved as map facts but excluded from the consumed annotation model. The dev-only oracle scope is 131 areas, 27 keys, 15 warps, 109 entrances, 16 custom starts, 127 costs, 392 enemy rules, 440 lot starts and 108 default collision flags. The synthetic catalog test passes, but no complete project-owned policy has been authored yet. There is no production runtime switch, backend migration, or new-catalog/reference generation comparison. The production data root remains 58/59 and the downloader is still required. The existing oracle/oracle matrices do not validate the new catalog. Current verification: .NET 8 SDK 8.0.425 FogHost build and tests passed (117/117); FogReconstruction build and self-test passed (14 existing obsolete API warnings, 0 errors). Next: author the independent policy from verified DSR facts and project semantics, connect all consumers, then run new-vs-reference matrices and cold-offline verification. No release or version bump is authorized before those gates pass.

The previous “blocked at event 5700” status is superseded. FogHost now uses a named-instruction Event 5700 builder with a bounded contract harness and an eight-profile call matrix (1,335 initializers, four modes, 12 call shapes). All 20 added event bodies now have project-authored implementations: Event 5700 is checked for behavioral contract parity; the other 19 are checked against the pinned reference's operation and parameter semantics. This includes the eight Anor Londo/Battle of Stoicism events. Common events 5690, 8900, 8901 and 8950 and two Bed of Chaos helpers were already covered; Bed of Chaos helpers are derived from the pristine archive only when `noFallBedOfChaos` is enabled. Event 8960 reconstructs class-gated starting rewards, the one-time guard, delayed optional rewards and fixed Estus lot. The current temporary runtime verifier passes all 13 small added-event builders, including all eight Anor Londo events. Talk/ESD normalization now reaches 178/178 semantic parity across 17 archives; raw-model parity is 105/178. The full FogHost suite passes 143 tests (0 failed, 0 skipped) against a clean DSR staging copy. The current environment has the .NET 8 runtime but no SDK, so I compiled to a temporary directory with the installed Roslyn compiler and ran the suite on the .NET 8 runtime; standard dotnet build was unavailable.

Added/removed caller audit scanned all 18 reference archives: 20 added events (12 with direct reference callers; 8 with no static archive caller) and 96 removed events (zero remaining direct callers, including cross-archive candidates). Added-event reconstruction is complete. One hundred sixty-six of the 174 modified bodies now have project-authored transforms matching pinned-reference event semantics; 8 remain unresolved, all protected BossOverlay bodies (including 11810310 and 11815382). Common event 0 now reconstructs its randomized-start initializers under full source/target fingerprints and preserves the generated dynamic suffix when the known Fog target body is the exact prefix. M10 Parish event 0 removes the obsolete object/SFX and initializer sequences and corrects three skip spans, also preserving generated suffix instructions. The last ordinary body, m12_01 event 11210700, is now reconstructed exactly at the semantic level with named PvP arena mode, participant, prompt, watcher and gate initializers under strict source and target fingerprints. M12 event 0 restores exact object/SFX and skip changes; M13 base event 0 restores exact object/initializer removals and condition changes; M15 DLC event 0 restores exact object/initializer, skip and object/SFX changes; M14 DLC event 0 restores exact gate condition, object/SFX and initializer changes. They use full source/target fingerprints; M14 additionally accepts only the validated skip-count and entity-remap variants. DLC elevator state watchers 11210110, 11210120, 11210130 and 11210140 now receive their exact state guards and zero-frame delay under anchor/count guards; event 11210831 reconstructs its exact DLC message check and five parameter bindings; event 11210837 reconstructs its exact 16-instruction message watcher body; event 11210840 reconstructs its exact 30-instruction DLC event and 11 parameter bindings under a strict full-body/parameter guard; event 11210850 replaces its message block and reindexes eight bindings to five under a strict full-body/parameter guard; event 11210800 reconstructs its exact six-instruction body and reindexes four parameter bindings to three under a strict full-body/parameter guard; event 11210890 reconstructs its exact nine-instruction body and adds two parameter bindings under a strict full-body/parameter guard; event 11210849 reconstructs its exact activation and cleanup body under a strict full-body guard; event 11210900 removes an exact obsolete 11-instruction condition block while preserving its event parameter; event 11210886 reconstructs its exact message checks and six parameter bindings; event 11210839 now rebuilds its six-group multiplayer area watcher with named conditions and flag operations under full source/target semantic fingerprints. Common event 840 removes its exact eight flag conditions and reindexes seven parameter bindings to six under a strict full-body/parameter guard. The 23 explicit EndUnconditionally edits, ten conditional watcher prefixes, and 37 exact adjacent DeactivateObject plus DeleteMapSFX/SpawnMapSFX removals across 27 events have parser/diff verification showing only the expected operation changes. M11 event `11100000` now removes its exact object/SFX pair; event `11100710` reconstructs its exact progression body under a strict full-body guard; event 50 removes only the reference-omitted initializer for event 11105030; event-50 cleanup now removes 30 exact omitted initializer calls across 11 map archives; M13-2 event 0 removes its exact four-instruction omitted initializer block; M18 event 0 removes its exact multiplayer-state/object/SFX setup sequence; M11 event 0 removes exact Fog-omitted initializers and object/SFX operations while correcting the affected skip span under full source/target semantic fingerprints; M15 event 0 removes its exact multiplayer/object-SFX block and initializer calls and shortens the remaining skip span. M10 event 0 now restores its exact three initializer calls, removes omitted object/SFX and initializer operations, and adjusts its two affected skip operands under strict source/target semantic fingerprints. M12 DLC event 11210875 now reconstructs its complete multiplayer-area watcher body and clears its obsolete parameter table under exact source/target body and parameter checks. Event 11210100 now reconstructs its complete area-state watcher body under strict source/target semantic fingerprints. Events 11210830 and 11210870 now reconstruct their exact DLC area-enemy and guidance bodies; 11210870 restores all 31 ordered parameter records from its 115-instruction pristine body under strict source/target fingerprints; 11210435 restores its 72-instruction seven-state watcher and all 49 ordered parameter records from its pristine body under full semantic fingerprints. M18 DLC event 0 now applies its two exact flag replacements and removes the pinned object/SFX and initializer operations under full source/target fingerprints. M13 DLC event 0 removes its exact condition, object/SFX and initializer operations and changes one skip target under strict source/target fingerprints. M14 event 0 removes its exact gate, object/SFX and initializer operations and corrects one skip condition under strict source/target fingerprints. M10 Parish events `11010001` and `11010901` each remove their exact sequence of two object/SFX pairs; Depths event `11200000` removes its two exact object/SFX operations; M12 event `11200900` removes its exact two-pair object/SFX sequence; gate condition/object-state edits are reconstructed in `11005030`, `11005033`, `11015100` and `11015103`; `11005391` also gets the reference's leading common operation and condition conversion; `11005392` removes its exact two conditions and adjacent skip; `11010000` removes the Parish condition/skip block; and `m10_02` event 50 now reconstructs its exact event flag and initializer changes under full source/target semantic fingerprints; events `11020001`, transition `11020021` plus DLC event `11020899` are now reconstructed; event `11020001` removes its exact conditional skip block and related flag check; the latter removes the exact area conditions and reindexes both parameter bindings. M12 event `11200005` reconstructs its exact guarded body; event `11200006` reconstructs its exact progression body under a strict full-body guard; DLC event `11210401` reconstructs its exact region, delay, event-call and wait changes; event `11210404` removes three obsolete condition instructions, corrects the initial flag check and reindexes eight parameter bindings under a strict full-body/parameter guard; event `11210430` reconstructs its exact 15-instruction body and reindexes six parameter bindings to three under a strict full-body/parameter guard; event `11210701` reconstructs its exact 34-instruction progression body and remaps five condition parameters to nine under a strict full-body/parameter guard; event `11210434` reconstructs two exact area checks and removes the known obsolete condition block under a strict full-body guard; event `11210831` reconstructs its exact message check and five parameter bindings under a strict full-body/parameter guard; event `11210835` removes five duplicate checks and reindexes four parameters under a strict full-body/parameter guard; event `11210836` reconstructs its exact conditions and sound sequence under a strict full-body guard; event `11210837` reconstructs its exact 16-instruction DLC message watcher body under a strict full-body guard; event `11210840` reconstructs its exact 30-instruction body and 11 parameter bindings under a strict full-body/parameter guard; event `11210850` replaces its message block and reindexes eight bindings to five under a strict full-body/parameter guard; event `11210849` reconstructs the exact DLC event activation/cleanup body under a strict full-body guard; event `11210900` removes an exact obsolete 11-instruction condition block while preserving its event parameter; DLC events `11210000`, `11210838`, `11210439`, `11210407`, `11210878` and `11210402` remove exact operation/condition sequences; M12 event `11200900` removes its two object/SFX pairs; events `11215007` and `11215009` prepend the exact missing map condition. M13 event 50 removes its two exact obsolete initializer calls, and event `11305000` reconstructs its exact watcher and cleanup body under a strict full-body guard; M13 DLC event 50 removes only the reference-omitted initializer for event 11315030; events `11310052`, `11315393`, `11315394` and `11315398` now reconstruct their exact flag-state, delay, area-check and object-operation changes; the latter three use full-body guards because their changes affect control flow or object operations. M10 event `11005150` replaces its exact 15-instruction prefix with the reference skip, removes two exact flag writes, and remaps ten parameter bindings under full source/target semantic fingerprints while preserving the reference skip operand; M17 event `11700000` now replaces its exact first object/SFX pair with an unconditional end and removes its second exact pair; M14 events `11400001`, `11410410` and `11410901` each remove two exact adjacent object/SFX pairs; M14 DLC event `11410001` restores the gate-control body and removes two obsolete waits under an exact full-body guard; `11400200` reconstructs the operation removal and `11415373` one-frame wait, while `11415380` accepts only its exact validated FogMod runtime form. M15 DLC event `11510001` removes its exact three-pair object/SFX sequence; event `11510900` reconstructs its exact delay and cleanup body under a strict full-body guard; event `11500210` reconstructs the exact Demon Ruins progression watcher body under a strict full-body guard; events `11510502` and `11510240` reconstruct the exact parameterized flag-write removal and gate-area transition respectively; event `11510543` removes six exact adjacent sound-effect pairs and reindexes four parameter bindings under a strict full-body/parameter guard; `11515381` reconstructs two exact operation substitutions under a full-body guard; the former reindexes its following parameter record. Common event `260` now removes its exact flag condition and reindexes both remaining parameter references. M18 DLC event `11815394` now restores the exact final flag write before its event end. The real-data FogHost parity test covers all 166 implemented event bodies and passes against the pinned reference; the full test executable also passes 143/143 tests, including deterministic writes across representative seeds and option profiles. Complete offline-root parity and network-blocked generation proof are outstanding. Production downloader, data root, generation version, Seed Code, and release remain unchanged; baseline stays 0.39.0 and 0.40.0 is not created or published.

# CURRENT TASK: BUILD-TIME NEXUS DISTRIBUTION (desktop 0.39.0; 2026-10-10)

Added an immutable `distribution: github | nexus` build field, independent from `channel: public | internal`. Valid legacy build-info without `distribution` remains GitHub; malformed metadata or an explicit invalid value disables updater behavior. GitHub builds retain stable-only public updates and internal prerelease QA. Nexus builds do not eagerly load the updater or GitHub API code, instantiate an updater, configure a feed, or schedule update checks. Update IPC remains local and unavailable; the EN/PL Updates card shows the installed version and Nexus guidance, with no check/download/install controls. `autoCheck` is retained without being rewritten. A future Nexus link can be provided through validated `DS1TR_NEXUS_PAGE_URL`; none is configured currently.

Both packages built locally on Electron 44.7.0. GitHub uses the existing public unsigned release flow and canonical artifact names. Nexus uses `apps/desktop/release/nexus/`, separate `Nexus-Setup` / `Nexus-Portable` artifact names, and no `app-update.yml` or `latest.yml`. The packaged verifier inspected `app.asar` and confirmed its Nexus main entry has no eager updater or GitHub API imports. Nexus files remain local and were not uploaded. The variants retain the same app ID, package identity, user-data path, and updater dependency; Fog data networking, generation, Seed Code, and signing are unchanged.

**Verification:** root typecheck and desktop tests 122/122 passed. All 51 golden compatibility cases passed against the clean QA game copy. Release workflow [38051084653](https://github.com/avoydan/DS1-Multi-Randomizer/actions/runs/38051084653) passed backend tests, typecheck, desktop tests, public unsigned NSIS/Portable packaging, release verification, asset staging, and draft creation. Published [v0.39.0 as a public prerelease](https://github.com/avoydan/DS1-Multi-Randomizer/releases/tag/v0.39.0); GitHub API reports `draft=false`, `prerelease=true`, and the tag resolves to `feb0499c271cbb665c969e33366125f47600fe61`. Downloaded all six assets from the published tag; API SHA-256 digests and sizes match, all five `SHA256SUMS.txt` entries pass, `latest.yml` matches the Setup installer SHA-512, and the manifest matches the release commit, repository, and artifact hashes. Local Nexus Setup/Portable packages and manifest are verified and remain unpublished; the packaged verifier confirms Nexus has no updater imports or `app-update.yml` / `latest.yml`. No signing or Nexus upload occurred.

**PUBLIC PRERELEASE 0.38.4 AND ELECTRON BASELINE (2026-10-10; release commit `baffdb4e90aca2b20fd03ff69981da13aa0a1e68`)** - Packaged Electron upgraded from 34.5.8 to 44.7.0; `electron-updater` 6.8.9 and `electron-builder` 26.15.3 remain unchanged. The game-folder dialog now passes an explicit start path and remembers the visited parent for Electron 43 behavior; the release inventory includes Electron 44's `dxcompiler.dll` and `dxil.dll`. Published [v0.38.4 as a public prerelease](https://github.com/avoydan/DS1-Multi-Randomizer/releases/tag/v0.38.4); GitHub reports `draft=false`, `prerelease=true`, and tag `v0.38.4` points to the release commit. All six assets are uploaded; GitHub API SHA-256 digests agree with all five entries in `SHA256SUMS.txt`, and the downloaded sums/manifest/latest.yml match their API digests. The manifest records Electron 44.7.0, public unsigned mode, `avoydan/DS1-Multi-Randomizer`, the exact commit, and a clean workflow tree. `latest.yml` names the 0.38.4 Setup installer and its size/hash; the release verifier checked it against the packaged installer. The README download CTA points to v0.38.4. **Verification:** workflow [38039032950](https://github.com/avoydan/DS1-Multi-Randomizer/actions/runs/38039032950) passed backend tests, root typecheck, desktop tests, public unsigned NSIS/Portable packaging, release verification and asset staging; local desktop tests 115/115 and all 51 golden fixtures passed. The local full backend test invocation had one sandbox-specific `os.userInfo()` `ENOMEM` failure in `supportBundle.test.mjs`; excluding that environment-dependent file yielded 577 pass / 2 skipped, and the full GitHub-hosted backend step passed. Packaged GUI smoke could not complete because the Windows AppContainer sandbox denied access under workspace/temp ACLs; the sandbox was not disabled. The packaged Electron executable successfully ran its existing `ELECTRON_RUN_AS_NODE=1` backend path as Electron 44.7.0 / Node 24.21.0. Lockfile audit went from 14 advisories (2 critical, 4 high, 8 moderate) to 17 (2 critical, 12 high, 3 moderate); production-only audit is 0 and no Electron runtime advisory remains. Remaining findings are in build/development tools and were not bulk-updated. All release artifacts remain unsigned.

**PUBLIC PRERELEASE 0.38.3 AND TRUST PRECHECK (2026-10-10; app commits `6107f604f542e4419262ca6275c5123f5141990a`, `f829c2d0ee6cafe1cf88f6e068332c4c2c60d184`)** - Fixed the public updater's no-stable-release case while keeping public prerelease checks disabled; genuine network/API failures remain errors and internal QA still opts into prereleases. Added a narrow Electron popup/navigation guard for the one external license link. Published [v0.38.3 as a public prerelease](https://github.com/avoydan/DS1-Multi-Randomizer/releases/tag/v0.38.3); GitHub reports `draft=false`, `prerelease=true`, and the tag points to `f829c2d`. The six assets match GitHub SHA-256 digests and `SHA256SUMS.txt`; the release manifest and `latest.yml` match version, source repository, payload hashes and provenance. Old-owner asset URLs return HTTP 200 after redirect. **Verification:** release workflow [38008781155](https://github.com/avoydan/DS1-Multi-Randomizer/actions/runs/38008781155) passed backend tests, desktop typecheck/tests, unsigned packaging, release verification and draft staging; desktop tests 113/113, typecheck/build and all 51 golden fixtures passed locally. Local backend run had one environment-only `os.userInfo()` `ENOMEM` failure; the hosted workflow backend suite passed (585). A focused dependency audit recorded 14 advisories including unsupported Electron 34.5.8; the popup/navigation exposure was fixed, while the Electron major upgrade remains an explicit residual trust limitation in `docs/RELEASE_TRUST.md`. Nexus page materials are prepared; no Nexus upload or antivirus submission was made. An isolated internal 0.38.0 install is prepared for the published 0.38.3 update test, but the actual UI download/restart has not been run.

**GITHUB OWNER MIGRATION / PUBLIC PRERELEASE 0.38.2 (2026-10-10; app commit `f546d4eea0668d60c0868910a7b7760224d1dd57`)** - The active updater source and electron-builder publish target now use `avoydan/DS1-Multi-Randomizer`; README links directly to [v0.38.2](https://github.com/avoydan/DS1-Multi-Randomizer/releases/tag/v0.38.2). GitHub reports `draft=false`, `prerelease=true`; the tag points to this app commit. The release workflow [38004245414](https://github.com/avoydan/DS1-Multi-Randomizer/actions/runs/38004245414) passed backend tests, typecheck, desktop tests, public packaging, publication verification and asset staging; its default `GITHUB_TOKEN` created the draft under the new owner. **Verification:** local backend tests 585 passed / 2 skipped, desktop tests 104/104, desktop typecheck, public package and release verifier passed; all 51 golden fixtures passed on the clean game copy. Downloaded all six public assets and matched their digests against GitHub API; the five payload files also match `SHA256SUMS.txt`. The manifest records version 0.38.2, public channel, new update owner/repository, clean tree and the tagged commit. Public updates remain stable-only; internal QA prerelease opt-in is unchanged. Generation logic and Seed Code compatibility are unchanged.

**PUBLIC UPDATER NO-STABLE STATE (2026-10-10; desktop 0.38.1; app commit `040f07171266408f16ab563d967cd8324c331df0`)** - A public check now treats only electron-updater's wrapped 404 for the configured GitHub `/releases/latest` endpoint, with at least one Atom release entry, as “no stable release”. The app shows a translated informational state, records the check as successful and keeps public prereleases disabled. Network/API errors remain errors; the internal prerelease opt-in is unchanged. **Verification:** desktop build, typecheck, tests 104/104, local unsigned publication verifier, and all 51 golden fixtures passed. GitHub Actions [37995727832](https://github.com/remohomer/DS1-Multi-Randomizer/actions/runs/37995727832) passed backend tests, typecheck, desktop tests, public unsigned packaging, release verification and asset staging. Published [v0.38.1 as a public prerelease](https://github.com/remohomer/DS1-Multi-Randomizer/releases/tag/v0.38.1), targeting the app commit; all six release assets are uploaded. `/releases/latest` still returns 404 because no stable release exists, as expected. An isolated internal 0.38.0 setup build from the exact v0.38.0 commit is prepared at `C:\Users\Adam\ds1tr-qa\update-test-0.38.0-to-0.38.1`; its launcher keeps QA app data separate. **Installed N→N+1 UI test is prepared but not yet run.**

**0.38.0 PUBLIC PRERELEASE (2026-10-09; desktop 0.38.0, backend 0.46.0, contracts 0.33.0)** - The UI reorganization from commit `2b2f377` and internal-only prerelease updater gate are included in commit `1cda4f51e38a8485af7c520caa54342fd4ed3f4a`, fast-forward pushed to `main`. Clean DSR source verified at `C:\Users\Adam\AppData\Local\Temp\ds1tr-clean-game\DARK SOULS REMASTERED`; four local copies had the same 199-file structure and matching executable/GameParam hashes, and none were under `steamapps`. The first golden attempt exposed a stale local FogHost helper; rebuilding from the committed source with `C:\Users\Adam\dn8sdk\dotnet.exe` fixed it. **Verification:** full `goldenCompatibility.mjs verify` passed; release workflow [37987526637](https://github.com/remohomer/DS1-Multi-Randomizer/actions/runs/37987526637) passed backend tests, typecheck, desktop tests, public unsigned packaging, release verifier and asset staging. Published [v0.38.0 as a GitHub prerelease](https://github.com/remohomer/DS1-Multi-Randomizer/releases/tag/v0.38.0), not stable/latest. Its six assets are Setup, Setup blockmap, Portable, `latest.yml`, release manifest and `SHA256SUMS.txt`; downloaded hashes matched the sums file and GitHub asset digests. The manifest records the exact release commit, a clean workflow tree, public channel and unsigned status. Public updater builds still ignore prereleases; internal builds opt in. **N to N+1 installed update E2E remains untested:** v0.37.0 predates the internal QA opt-in and v0.38.0 is a prerelease of the same app version, so there is not yet a distinct internal N build followed by a published N+1.

**SETTINGS UX ORGANIZATION (2026-10-09; desktop 0.38.0, contracts 0.33.0)** - Advanced mode has a clearer `combat` panel with subsections for regular enemies, regular world slots/roaming bosses, and arena bosses. Enemy-only legacy options sit with regular enemies; Gargoyle/Gwyn options sit with arena bosses. Toggle rows use two columns above 960 CSS px; selects, ranges and the pool editor span the panel; smaller windows use one column. Dependency reasons include a direct jump to their enabling setting. EN/PL help remains covered; setting IDs, values, Seed Codes, presets and generation are unchanged. **Verification:** focused UI/localization tests 35/35, desktop typecheck and production build passed. The full desktop suite was 96/97: its release-verifier test reads stale local 0.37.0 package artifacts after the version bump to 0.38.0. **Visual check:** not completed; the Vite dev server could not read its parent directory outside the permitted workspace. The CSS breakpoint and full-width behavior are covered by a static UI test.

**RELEASE ARTIFACT NAMING (2026-10-09; commit `26f0066`; desktop 0.37.0, backend 0.46.0, contracts 0.32.1)** - canonical files are `DS1-Multi-Randomizer-X.Y.Z-Setup-x64.exe` and `DS1-Multi-Randomizer-X.Y.Z-Portable-x64.exe`. The local 0.37.0 build emitted both names, `latest.yml` points at the Setup filename and its size/SHA-512, the matching blockmap exists, and the release manifest records the installer/portable SHA-256 values. `release-verify` returned OK in development mode; focused release checks passed **20/20**. Release notes point users to the generated `SHA256SUMS.txt` instead of embedding stale checksums. This package is internal-channel and is not a publishable release artifact. GitHub could not be rechecked from the takeover environment (Git transport had no credentials and public API requests failed); the cached `origin/main` ref points to `26f0066`, which is not proof of live remote state. No remote assets were changed and nothing was published. The pre-existing GitHub release notes below are historical until remote state is verified. Packaging-only change; no generation or golden-fixture impact.

**FIRST GITHUB DRAFT RELEASE (state previously verified 2026-10-09; live state not rechecked during takeover; desktop 0.37.0, backend 0.46.0 unchanged; gameplay and goldens unchanged; NOT published at that verification)** - repository `github.com/remohomer/DS1-Multi-Randomizer` (public, `main`), update source `remohomer/DS1-Multi-Randomizer` in `updateSource.ts` and `electron-builder.yml`. The workflow `Release (draft)` created the DRAFT `v0.37.0` (installer, blockmap, portable, `latest.yml`, manifest, SHA256SUMS) with the default `GITHUB_TOKEN` after a first run failed on a runner-only PowerShell issue (fixed, `d29c1c7`). GITHUB VERIFIED at that time: workflow, draft state, assets; downloaded assets verified (latest.yml vs installer, blockmap size, hashes, app-update.yml owner/repo, product name, release-verify OK). **N to N+1 update test: DEFERRED** (procedure in `docs/AUTO_UPDATE.md`, section 13). Remaining manual step at that time: review the draft and press Publish release; confirm live state before taking a release action.

**GITHUB RELEASES AND AUTO-UPDATE (2026-10-09; desktop 0.37.0, backend 0.46.0, contracts 0.32.1; generation profile `ds1tr-gen-v1` and every golden fixture unchanged; builds UNSIGNED)** - design, limits, owner setup and QA: `docs/AUTO_UPDATE.md`; per-release steps: `docs/RELEASE_CHECKLIST.md`.
- **What it is.** electron-updater 6.8.9 (exact; electron-builder stays 26.15.3, no upgrade needed) in the Electron main process only; the renderer gets six narrow IPC calls (state, check, download, install, openReleasePage, setAutoCheck) and a state event. Source: explicit `provider: github, owner, repo` in `electron/updateSource.ts` and `electron-builder.yml` (`avoydan/DS1-Multi-Randomizer`; a build with the placeholder owner `REPLACE_WITH_GITHUB_OWNER` reports "updates unavailable" and cannot be published). Installed NSIS = download in app, user clicks "Restart and update"; portable = detects a newer release and opens the release page. Stable clients ignore prereleases and drafts; never a downgrade; no silent install; no token anywhere.
- **Safety.** The backend counts running mutating requests (`GET /api/activity`, `core/activity.ts`); Restart and update is refused while a generation, apply or restore runs (or when the state is unknown). An update never touches the game, the applied world or the user data.
- **Release automation.** `.github/workflows/release.yml`: manual only, creates a DRAFT release (installer, blockmap, portable, `latest.yml`, manifest, SHA256SUMS) from one build, after backend/desktop tests, typecheck, packaging and `release-verify --publication --tag`; the tag/requested version must equal the packaged version; the golden fixtures cannot run on a hosted runner, so the workflow demands the commit hash the owner verified locally. `GITHUB_TOKEN` (`contents: write` on the one job) is enough in a single repository.
- **Packaging fix found on the way.** The first package did not contain electron-updater (a root `node_modules` is never walked by electron-builder and `beforeBuild` returns false); the closure is now staged into `dist-electron/node_modules` and `release-verify` fails any package whose asar lacks it.
- **Verification.** AUTOMATED: `electron/updater.test.mjs` (26), `tools/release/update-lib.test.mjs` (8), backend `activity.test.mjs` and the integration test, locales parity. PACKAGED VERIFIED: the installer, blockmap, `latest.yml`, `app-update.yml`, the unpacked app starting and answering `unsupported/no-update-source` through the real bridge. **NOT verified:** a GitHub workflow run, a draft/published release, an installed N to N+1 update, the portable flow against a real release (all DEFERRED until a repository exists); not called production-ready for that reason.

**UNIT PARTICIPATION (G-03 / F-01) AND THE RENAME TO "DS1 Multi Randomizer" (2026-10-09; desktop 0.36.0, backend 0.45.6, contracts 0.32.1; generation profile `ds1tr-gen-v1` unchanged; builds UNSIGNED, nothing built)** - evidence: `docs/GENERATION_GUARD_AUDIT.md` section 12, `docs/ENEMY_PLACEMENT_MODEL.md` 10.11, `docs/GENERATION_COMPATIBILITY.md` "Recorded exception 5"
- **Part A (a real correctness bug).** The large regular enemies planned as whole units (dragon-class units, hydras, the Mass of Souls groups) ignored Replacement chance and "Nothing" (about 130 records, about 50 visible body changes per world at 0%). They now take part only when the mode is "Regular enemies only" or "Bosses or regular enemies" and the first draw of the root slot is within the chance (the draw the sampler and the roaming pass already make: no new stream). At 0%, at "Nothing" and under "Bosses only" no unit is exchanged; at 100% with the two ordinary modes nothing changed. AUTOMATED VERIFIED (`enemyUnitParticipation.test.mjs`, 10 tests); REAL PIPELINE VERIFIED (`placementMatrix.mjs unit-participation`: 172/172, with and without Fog, 0 retries, 0 overruns, 0 non-deterministic reruns). One defect found on the way and fixed: a subset made the Parish bonfire Titanite Demon's think-row id collide with a boss think row.
- **Compatibility.** 12 of 51 golden fixtures change (all with a chance below 100), re-recorded in seven files; 39 verify as before. Seed Codes, presets and the profile id are unchanged.
- **Help.** "Nothing" and Replacement chance now say that the large regular enemies follow them (EN, PL); the limits of "Bosses only" name the units with linked parts.
- **Part B (rename, user-facing only).** The product is "DS1 Multi Randomizer" (it was "DS1 Triple Randomizer"). Updated: window title, sidebar heading, About, diagnostics and support-bundle headings, hint sheet, error messages, installer/shortcut/uninstaller names, release policy, Windows file properties of the helper programs, README and the current-state documents. Retained on purpose: the Seed Code prefix `DS1TR1-`, `ds1tr-gen-v1`, `appId com.ds1tr.desktop`, the package name `ds1-triple-randomizer-desktop` (Electron derives the user data folder from it: settings, history, presets and state stay where they are), the seed-derivation namespace, config keys, schema identifiers, historical documents, source-file modification notices. `branding.test.mjs` guards the active surfaces. The icon is unchanged. Expected future artifacts: `DS1-Multi-Randomizer-Setup-0.36.0.exe` and `DS1-Multi-Randomizer-0.36.0-x64.exe`. PACKAGED BEHAVIOUR UNVERIFIED until the next build.

**GENERATION GUARD AUDIT (2026-10-08; no code or version change: desktop 0.35.1, backend 0.45.5, contracts 0.32.0; generation profile `ds1tr-gen-v1` unchanged)** - full evidence and the registry: `docs/GENERATION_GUARD_AUDIT.md`
- **Verdict: the cap of ten was not isolated, and no other fixed count of bosses or events remains.** 55 guards were registered (code, history, docs, legacy `83f008d`): 15 correctness requirements, 9 product rules, 7 legacy requirements, 7 safe-subset deviations, 5 real engine constraints, 2 temporary guards already removed (the cap and the dragon-plan reservation), **1 temporary guard still active, 1 obsolete conservatism, 8 suspicious**. Every bounded search ends in an explicit, typed error; no retry exhaustion leaves content vanilla; there is no candidate-pool truncation and no category or fit fallback (the placeholders of the fallback ladder are never produced).
- **Still open (reported, nothing fixed, no golden or Seed Code touched):** the unit planners ignore Replacement chance and "Nothing" (127 placement records, about 80 visible enemies, per world at 0%; the help says they are not replaced); `HOSTILE_NPC_MAP_CAP = 12` (the sibling of the removed cap: 19.5 instead of 49.2 hostile NPCs per world with Type replacement); the model budget counts every model a map holds while the legacy counts only new ones (about 21 against 30 new models per map, Blighttown 25 against 50); Easy Asylum + Bosses only (the legacy puts Capra, Taurus or the Bell Gargoyles in twelve Asylum slots, DS1TR leaves the Asylum); Pinwheel Chaos removes Pinwheel from the roaming pool; 157 destinations per world never take a boss with no recorded boss-specific reason. Follow-ups F-01 to F-08 in the document. Two sentences of the help committed in 77227da are wrong for these reasons ("rarely matters" under the curve modes; "Nothing" and the Titanite/Drake line while the units move): F-08, not changed here. The earlier statement that Easy Asylum + Bosses only is intended was incomplete (G-12b).
- **Added:** `generationGuards.test.mjs` (a new numeric limit or bounded search in the engine fails until it is registered; the samplers never downgrade a category or relax fit over 64 mode combinations) and `apps/backend/scripts/guardAuditProbe.mjs` (the measurements). Nothing was built, pushed or published; the live installation was not touched.

**BOSSES ONLY AUDIT AND FIX 0.35.1 (2026-10-08; desktop 0.35.1, backend 0.45.5, contracts 0.32.0; generation profile `ds1tr-gen-v1` unchanged; builds UNSIGNED)** - full evidence: `docs/BOSSES_ONLY_AUDIT.md`
- **Root cause (a real gameplay bug).** With Bosses only at 100% about one ordinary enemy in ten changed. (1) A fixed cap of **10 roaming bosses per map** (`ROAMING_BOSS_MAP_CAP`, Part E1, `387f155`) stopped the planner: of 1,702 destinations 170 got a boss, 1,351 were counted as left by the cap. It was a guardrail, not a game constraint; the legacy Enemy Randomizer `83f008d` has no cap (its only limit is the number of DISTINCT models per map, `MAX_UNIQUE` 30, after which bosses already in the map are reused; a slot that finds no boss stays as it is, never an ordinary enemy with Bosses only). (2) The dragon plan exchanged the ordinary dragon-class enemies (Titanite Demons, Drakes, the Bounding Demons) for each other whenever Enemy randomization was on, which put an ordinary enemy in an ordinary slot under Bosses only (60 placements in the owner's world) and reserved those slots against bosses. (3) Easy Asylum keeps the 26 eligible Asylum destinations as they are (intended, local).
- **Fix.** The cap is removed (the model budget counts distinct models only, so 189 bosses in a map use at most 16 models); the dragon-class ordinary slots without linked parts are destinations of the roaming pass (the bridge Hellkite, the Anor Londo gargoyles and the hydras stay with the dragon plan); per-map diagnostics (destinations, protected by reason, selected, boss, normal draw, unchanged by reason, distinct boss models) go into the run manifest. The help of Replace regular enemies with, Replacement chance, Size of replacements and Difficulty matching now says exactly this (EN and PL).
- **Verification.** AUTOMATED: `enemyBossesOnly.test.mjs` (the matrix A-G: 100% with and without Easy Asylum, 50%, both at 0% and 100%, regular enemies only, restrictive fit; stress 24/60/150/260 destinations in a map = 20+/50+/100+/200+ bosses; stay dead on and off; dragon-class slots), `enemyRoamingBosses.test.mjs` updated, `roamingSweep.mjs` on the real catalog (18 configurations x 20 seeds, all invariants, including the non-worsening model budget and determinism). REAL PIPELINE VERIFIED on a safe game copy (real data tool, FogHost, owner-file audit): 16 worlds without and 12 with the world randomizer, 28/28, 0 failures, 0 event-window overruns, 0 non-deterministic reruns, 1,559 roaming bosses in a world, up to 189 in a map (207 events, all unique), no `FOG_MERGE_CONFLICT`.
- **Compatibility.** Only sampling-v1 worlds with Bosses only or Bosses or regular enemies can change (the E1 modes, pre-public); Seed Code format, presets and the profile id are unchanged. **4 of 51 fixtures change** (`roaming-both-combined`, `roaming-bosses-souls-stay-dead`, `roaming-both-boss-sampling-fog`, `triple-modes`), re-recorded in their own files with every other case identical (seed code and digest); the other 47 verify byte for byte before and after (`GENERATION_COMPATIBILITY.md`, "Recorded exception 4").
- **GAMEPLAY UNVERIFIED.** Wake-up, navigation, killability, souls and stay-dead behavior of this many bosses were never played. The one-minute QA check ("Every enemy is a boss", a Seed Code and the exact settings) is in `docs/FINAL_GAMEPLAY_QA.md`.

**EARLY-OPTIONS AUDIT (2026-10-08; no code or version change: desktop 0.35.0, backend 0.45.4, contracts 0.32.0; generation profile `ds1tr-gen-v1` unchanged)**
- **"Guarantee early weapon" and "Balanced early loot" are LEGACY DEAD / NO-OP, and were never lost in a port** (`docs/EARLY_OPTIONS_AUDIT.md`). LEGACY CODE VERIFIED: neither the Item Randomizer `f7cabbd` (complete option set read from `randomizer_gui.py` / `randomizer_options.py` / README) nor the Enemy Randomizer `83f008d` has such an option. The flags come from the vendored engine `f120efe`, whose only implementation (`randomizeItems`, vendored `generator.js:3359-3453`) works on its eight-item, eight-location placeholder data set and is unreachable in DS1TR (`combinedRandomizerBridge.ts:492` refuses a non-extracted result); with real game data the real-data function (`randomizeExtractedItemLots`) never reads them, in upstream's own product too. The 2026-10-05 parity audit that marked them FULL was wrong; corrected in `FEATURE_PARITY.md`.
- **Nothing was restored or changed** (the condition "legacy proves meaningful behavior DS1TR lacks" is not met). Both flags default to true everywhere (engine, `DEFAULT_GENERATION_SETTINGS`, canonical Seed Code text, presets, all 51 golden fixtures), so making them functional would change every world and need a new generation profile; a new early-game guarantee would be a new feature, not a port. Controls stay hidden, fields stay in presets and Seed Codes. Seed Codes, presets and goldens: unchanged (no fixture touched).
- **Evidence.** AUTOMATED: `apps/backend/src/adapters/combinedEarlyOptions.test.mjs` (all four combinations produce identical placements and hash on real-data-shaped catalogs for several seeds and pool combinations; the flags are read only inside the placeholder function); the real pipeline (`settingEffectReal.mjs`, safe game copy): early weapon, balanced early loot and both: SAME game files, the two controls (scaling vanilla vs area, progression logic) DIFFERENT as they must.

**UI / UX PRODUCT CLEANUP 0.35.0 (2026-10-08; desktop 0.35.0, backend 0.45.4, contracts 0.32.0; generation profile `ds1tr-gen-v1` unchanged; builds UNSIGNED; CORE FEATURE FREEZE kept)**
- **What changed.** One settings registry (`packages/contracts/src/settingsRegistry.ts`) drives the whole settings screen; Basic and Advanced are two views of one configuration (the Basic view never rewrites an advanced value and says "Custom advanced settings are active." / "Aktywne są niestandardowe ustawienia zaawansowane."); every one of the 59 drawn options has contextual help (`?`: tooltip on hover / focus, full panel on click or Enter, every choice of a dropdown explained, usable on disabled options) in English and Polish; every disabled option shows why (19 reasons; Starting weapon types: "Włącz „Wyposażenie startowe”, aby zmienić tę opcję."); new sidebar (Your game, Presets, Seed Code, Import / Export, App settings, About); terminology rewritten in EN and PL (`docs/UI_ARCHITECTURE.md`, table); the button is "Generate world" / "Generuj świat"; the withdrawn header brand mark is gone; new application icon (burning sword, ICO 16-256 px); build channel `public | internal` (public hides the internal test worlds). Full description: `docs/UI_ARCHITECTURE.md`; every option: `docs/SETTINGS_INVENTORY.md` (generated, tested for freshness).
- **Options that do nothing are not drawn.** "Guarantee early weapon" and "Balanced early loot" are read only by the older prototype path; the real pipeline writes identical files with them on and off (`apps/backend/scripts/settingEffectReal.mjs`). The fields stay in presets and Seed Codes; the documentation was corrected (`FEATURE_PARITY.md`, `OPTION_MATRIX.md`). "Progressive" enemy scaling produces the same files as "By area"; its help says so.
- **Correction of an earlier claim (DLC, backend 0.45.3).** The earlier DLC audits reported every DLC row "identical"; the verifier skipped the drop-chance cells (`lotItemBasePoint`), so with the DLC off and "Guaranteed enemy drops" on the DLC's own drop tables were still scaled. Found with `dlcVerifierControl.mjs` (16 problems), fixed (fork patch 0026, `dlcExcludedDropLots`), and the verifier now compares the chance cells. **365 DLC-off real-pipeline worlds with guaranteed drops: 0 failures.** The unreleased `ds1tr-gen-v1.dlc-off.json` was recorded a third time (two of four worlds changed); the 47 DLC-on fixtures are byte for byte unchanged (`GENERATION_COMPATIBILITY.md`, "Recorded exception 3").
- **Verification.** AUTOMATED: backend tests, desktop tests (57 / 57 in the clean clone), typecheck, locales parity, help coverage **59 / 59** options (15 selects with every choice, both languages), disabled-state audit (145,140 states over a deterministic walk: every disabled option has a reason written in both languages, all 19 reasons reached), Basic never changes an advanced value, language / view / help change nothing, inventory freshness, goldens: **51 / 51 PASS** on the final commit `92f99c1` (47 DLC-on fixtures byte for byte unchanged, 4 DLC-off after the third recording); backend tests on `92f99c1`: **553 pass, 0 fail, 1 skipped**. VISUAL + AUTOMATED in the packaged **public-channel** portable and installed builds on **safe game copies** (driven over the DevTools protocol: 29 / 29 behavioural checks; window menu `HMENU = 0`; the internal test worlds are absent in the public build; PL, EN and Auto; Basic / Advanced; values preserved across switching view and language; keyboard help: focus shows the tooltip, Enter opens the panel, Escape closes it; every control has an accessible name): a golden Seed Code with fog (`items-enemies-bosses-fog`, portable), a DLC-off one (`dlc-off-items`, portable) and an older one (`enemies-sampling-v1`, installed) were loaded through the Seed Code view, generated, applied and restored on the safe copies, and the package digests equal the golden digests (the spoiler file, an output preference, excluded); preset export and import; run history; hint sheet. The new icon is on the portable, the installer, the installed exe and both shortcuts. Screenshots (PL / EN, Basic / Advanced with help, 1366x768 at 100 / 125 / 150 %, 1600x900, 1920x1080; no horizontal overflow at any of them): `C:\Users\Adam\ds1tr-qa\shots-0.35.0\`.
- **Not verified / limits.** The optional shortcut Ctrl+Shift+Alt+F12 is covered by a unit test of the key predicate and by reading the wiring; synthetic keystrokes did not reach the window in this environment, so the real keyboard path is for the owner to try once. Exporting a support bundle from the UI opens a native save dialog and was not driven (the backend side is covered by tests). The uninstaller of the installed QA copy was refused by Windows ("Odmowa dostępu", unsigned file), so its shortcuts and registry entry were removed by hand and `C:\Users\Adam\ds1tr-qa\installed-3` was left on disk (as in 0.34.2). No signing certificate: UNSIGNED. The differences from the mockup are listed in `UI_ARCHITECTURE.md`.
- **Incident to report.** Three windows of mine auto-discovered the LIVE Steam installation and READ it (validation, state check, copying the managed folders into the test profile's own state folder): the first dev window, and two packaged runs whose test `settings.json` was invalid (a UTF-8 BOM, then a lost backslash escape) so the saved safe-copy path was ignored. No generate / apply / restore request was made by those sessions, and the dev backend log shows no request; the live folder's files were re-created at 17:32:37 by something else (their modification times are the original install time, their creation time is 17:32), which this session cannot attribute (it had restored nothing). Every later run used a validated settings file pointing at a safe copy.
- **Artifacts (INTERNAL candidate, UNSIGNED, public channel, built from a clean clone at commit `92f99c1`).** `C:\Users\Adam\ds1tr-qa\artifacts-0.35.0\`: installer `DS1-Triple-Randomizer-Setup-0.35.0.exe` 128,575,915 bytes SHA-256 `4b2db86d43bd6cd83edbe689c702bea80f850ebe18c7ca91d6603246b444e7c7`; portable `DS1-Triple-Randomizer-0.35.0-x64.exe` 127,939,067 bytes SHA-256 `9ee87fb060aeed9071ebd19dd0d28eb681887e1905db0a6c93736b377b4a1b80`. Nothing was pushed or published.

**RELEASE CANDIDATE 0.34.2 - DLC switch, final UX / configuration audit, QA plan (2026-10-08; desktop 0.34.2, backend 0.45.2, contracts 0.31.2, FogHost project 0.6.0 with HostVersion 0.5.0, fork patch 0025; generation profile `ds1tr-gen-v1` unchanged; builds UNSIGNED; CORE FEATURE FREEZE)**
- **DLC content switch (`docs/DLC_AUDIT.md`, `docs/DECISIONS.md`).** `output.includeDlc` was a dead control; it is now real. ON (default) is exactly what every earlier world was. OFF leaves the DLC map (`m12_01_00_00`: its enemies, bosses, pickups, boss rewards, DLC-only enemy drops, DLC-exclusive starting equipment) out of the randomization as source and destination and never edits the DLC in the game. Done by filtering the catalog before `core.generate` (engine unchanged; fork patch 0025 adds one optional scan tag `dlcOnly`). **Fog randomizer + DLC OFF is UNSUPPORTED** (FogMod always contains the DLC areas): validation refuses it, the interface locks the switch on while the fog randomizer is on. Seed Codes: the field already existed (always `true`), so every earlier code, preset and history entry means DLC on and keeps its text; no new profile. EN "DLC content" / PL "Zawartość DLC"; DLC chip and a world-summary line only for a world without the DLC; test world "DLC content left out - items, enemies and bosses".
- **Golden fixtures (AUTOMATED VERIFIED).** All **47 / 47** earlier fixtures regenerated byte for byte with the DLC changes in place (run before any fixture was recorded) and again, together with the four DLC-off fixtures, at the end (**51 / 51 PASS**). `ds1tr-gen-v1.dlc-off.json` was recorded twice (an unreleased file): the second recording follows the fix below; two of its four worlds changed, the 47 others never did (`GENERATION_COMPATIBILITY.md`, "Recorded exception 3"). In the **installed final release candidate** the Seed Codes of two DLC-off fixtures (`dlc-off-triple-without-fog`, `dlc-off-items`) and one DLC-on fog fixture (`items-enemies-bosses-fog`) were loaded and their package digests are identical to the fixtures (spoiler log off; with it on the only difference is the extra `spoiler.txt`).
- **A gap the release-candidate audit found and closed (backend 0.45.2).** The first version of the exclusion treated every shop and gift as base-game, but the DLC has its own merchants (ShopLineupParam rows 1581-1584, 6410-6426, 6500-6507, 6600-6611) and NPC gifts (item lots 1510 and 1520, Hawkeye Gough and Elizabeth): with the DLC off and the shop or gift pools on they were still randomized, and neither the audit nor `dlc-untouched` could notice because both shared the same blind spot. They are now left out, `dlc-untouched` compares the shop rows and gift lots too, and `dlcVerifierControl.mjs` shows that the verifier FAILS on a DLC-on world (so the check can fail). Shop ownership is not in the scan: it is recognized by the DLC sell-condition flag area and the row ranges the DLC talk script opens, and gifts by their NPCs; every rule errs on the side of leaving a shop or gift as the game has it. Everything below was run after the fix.
- **DLC audit results (AUTOMATED VERIFIED).** Real pipeline (real data tool): **360 DLC-off worlds** (160 in `placementMatrix dlc-off`, 200 in `final-rc`, all run again after the fix) and the DLC-on controls: 0 failures, 0 retries, 0 non-deterministic reruns; SmokeVerify `dlc-untouched` compared **15,480 NpcParam rows of DLC-only enemies, 28,800 item lot rows** (DLC pickups, DLC-only enemy drops, DLC boss reward rows, DLC NPC gifts) **and 13,680 ShopLineupParam rows of the DLC merchants** of every package with the clean game: all identical, the DLC map files are never in a package. Engine level `dlcSweep` (real catalog, shops and gifts searched too): **810 DLC-off worlds**, 0 failures; the same searches find DLC content in 132 / 132 DLC-on controls, and the hint sheet built from a DLC-off plan names the DLC map in 0 hints (84 / 132 control worlds name it). In the final installed release candidate a DLC-off test world applied to a safe copy changed 51 files, none of them a DLC map file, and `dlc-untouched` passed (43 NpcParam rows, 80 lot rows, 38 shop rows identical); Restore returned the copy to the clean game (0 differences).
- **Final broad sweep (AUTOMATED VERIFIED).** *Engine level (real catalog, `defaultSweep`, `roamingSweep`, `bodySweep`, `npcSweep`, `itemModesSweep`, `dlcSweep`):* 500 default (sampling) + 500 classic, 1,800 E1 (bosses in regular slots), 1,800 E2 (normal enemies in boss slots), 1,500 hostile-NPC, 3,800 Race / Race + / difficulty / Laundromat / keys + fog, 810 DLC off = **10,710 worlds, 0 failures, 0 non-deterministic, 0 over the model limit**. *Real pipeline (`placementMatrix final-rc`, real data tool and FogHost, 14 cases x 100):* full Triple without Fog 200 (default and chaos), full Triple with Fog 200 (default and shuffled keys + Lords), Race 100, Race + 100, Very Unfair 100, keys + Lordvessel + Lord Souls 100, E1 100, E2 100, hostile NPCs 100, boss sampling 100, DLC off 200 = **1,400 worlds**: 0 retries, 0 event-window overruns, 0 non-deterministic reruns (two reruns of the first seeds of every case), 238,580 event-owner checks, 709,059 item lot rows, 473,859 placements, 499 key-progression checks by FogMod's own checker (7,983 keys placed), 7,600 Race destination checks, 0 failures of any audit. **Two worlds first failed with `DATA_TOOL_FAILED` ("the process cannot access the file ... .msb because it is being used by another process")**: a transient file lock: root cause UNIDENTIFIED (Windows Defender is not the active antivirus here; another security product is the likely holder, unproven). Both seeds passed alone, unchanged. A rare lock like this can show the player the "game data could not be processed, try again" message; the same Seed Code is deliberately not reseeded or retried automatically, so trying again gives the same world.
- **Final UX / product audit (`docs/FINAL_CONFIG_AUDIT.md`).** Scripted DOM audit of the packaged app (the 0.34.0 build; the two fixes below were verified again on the final installer and portable) in English and Polish (small text, clipped text, key leaks, untranslated leftovers, horizontal scroll, empty buttons) over READY, GENERATING, GENERATED, APPLYING, APPLIED, RESTORING, RESTORED, FAILED (invalid Seed Code, invalid game folder), Items / Enemies / Fog / Advanced / Settings preset / Run history and its row menu / Test worlds / Hint Sheet (low and full) / Diagnostics, Load seed while a world is applied and **Restore and create world**: **0 problems**. Defects found and fixed: a world made from untouched default settings showed "You changed the settings after this world was created" (key-order comparison; `isLoadedSeedModified` now compares by meaning), a permanently disabled "Protected items" placeholder was removed, an 8 px badge is 11 px, 15 failure codes got their own plain messages, 17 preset-problem sentences are translated. Saved game path / invalid saved path / moved install / manual browse / explicit path wins: the existing `gameDiscovery` and `gameSelection` tests, plus the invalid-folder flow in the packaged app (a bad folder is explained in plain language and never replaces the saved one). **DEFERRED:** a preview of the support bundle before saving (a second code path next to the allowlist/redaction/leak-scan path could disagree with it).
- **Configuration consistency (AUTOMATED VERIFIED).** `configConsistency.test.mjs` walks all 61 world-deciding settings: default, preset export, Seed Code round trip, interface control, English/Polish resources, neutral value; no dead, missing or ambiguous setting. Neutral settings never change an old world (DLC on, Laundromat off, hostile NPCs off, E1/E2 classic, Race off, Fair); the spoiler preference, the game path, the language, the hint level and the diagnostics are not part of a world.
- **Tests (AUTOMATED VERIFIED).** Clean clone of commit `2e0f88f`: backend **554 tests, 551 pass, 0 fail, 3 skipped** (need the real helpers / game), desktop **37 / 37**, root typecheck clean. New this phase: `dlcExclusion`, DLC cases in `configValidation` / `preset` / `seedCode` / `seedPersistence` / `generationPipeline`, `configConsistency`, `finalQaDoc`, the stale-notice test, the error-code, problem-text, DLC-string and 11 px tests in `locales.test.mjs`.
- **Release candidate (RELEASE CANDIDATE, UNSIGNED).** Built from a **clean clone of the committed tree** (`workingTreeClean: true`, commit `2e0f88fefe2367179b9ecf5e0b793bc32057d1db`; node_modules copied from the working tree, workspace links re-pointed), `npm run package:win`, `release-verify` OK in development mode, release manifest written. Installer `DS1-Triple-Randomizer-Setup-0.34.2.exe` 130,252,248 bytes, SHA-256 `8a4f556a9896e737f78d81227cccd6705e19241dd04a8c9f4d9f7af3aa54381a`; portable `DS1-Triple-Randomizer-0.34.2-x64.exe` 129,736,097 bytes, SHA-256 `33679b2f77149fd60c674e702bbc5dc070c6e10b89e1d523531502967c998c4c`. The earlier candidates 0.34.0 and 0.34.1 are superseded (0.34.1 fixed the stale-settings notice, 0.34.2 the DLC shops and gifts); commits after `2e0f88f` change documentation only. Signature state UNSIGNED, signing readiness unchanged (`--release` still refuses without a certificate). Windows Defender (checked on 0.34.1): **NO RESULT** (it is not the active antivirus on this machine; nothing was changed, nothing uploaded).
- **Installer, verified on the final artifacts (safe game copies only; the live Steam installation was never read or written).** 0.34.1: silent per-user install (exit 0, no elevation, `HKCU` uninstall entry only, no `HKLM`, no service, no task, Start menu and desktop shortcut), window title and icon, no Electron menu bar, default Triple generation, Apply / Restore, clean quit, **silent uninstall verified** (folder, shortcuts and registry entry removed, user data kept). 0.34.2 (final): silent install (exit 0), version 0.34.2, mode installed, English and Polish audit of the main states, the DLC switch, a DLC-off test world created, applied (DLC rows identical) and restored (0 differences), three golden worlds reproduced byte for byte, no stale notice, clean quit. **Windows answered "access denied" to the first launch of a freshly installed unsigned executable** (the app on 0.34.2, which started a few seconds later, and the 0.34.2 uninstaller): another security product on this machine is the likely cause, unproven; nothing about the system security was changed. **PARTIAL for 0.34.2:** its uninstaller could not be executed at all (denied for the file in place and for a copy, over several minutes), so the uninstall was verified on 0.34.1 only (the same NSIS mechanism). The shortcuts and the uninstall entry of that test install were removed by hand; its folder `C:UsersAdamds1tr-qainstalled-2` is left behind. **STATICALLY VERIFIED:** the English installer wizard (Windows here is pl-PL and the installer follows the Windows language; no safe override exists).
- **Portable, verified on the final artifact (0.34.2; the Auto language on 0.34.1).** Launch with a fresh English profile, mode `portable`, version 0.34.2, generation without a stale notice, hint sheet, Apply and Restore on a copy (0 differences), clean quit; Auto language resolved to Polish on this pl-PL Windows (0.34.1). **Observed, not reproduced:** during the 0.34.1 portable run the interface language changed from English to Polish about a minute after the start (`app.log`: "language set to pl"); none of the scripts touched the language control and a repeat on 0.34.2 with a fresh profile stayed English for the whole run. Most likely a manual click on the visible window; reported as unexplained, not as a defect. **PARTIAL:** exporting the support bundle goes through the native save dialog, which was not driven; the bundle builder is covered by `supportBundle.test.mjs` and was exercised on the previous packaged build.
- **Gameplay QA plan (`docs/FINAL_GAMEPLAY_QA.md`).** 17 quick smoke tests and 8 targeted extended tests under their exact titles in the app, the DLC checks, six full-playthrough worlds as Seed Codes (Recommended Triple, Chaotic Triple, Fog with shuffled keys, Race Mode, Race Mode +, DLC content left out; each generates twice identically through the real pipeline), estimates, what to look for, pass / fail, and which worlds the owner already played. **GAMEPLAY UNVERIFIED** for everything not marked: nothing was played for this phase.
- **CORE FEATURE FREEZE.** From this version only blocker, correctness, data-loss, serious UX and security fixes. Not started, by decision: Seed Hub, auto-update, accounts, telemetry, more languages, more Race parity, more E2 bosses, more Part F NPCs, new modes. **Deferred list:** Polish names of game content (game content names stay English, `I18N.md`), more languages, the full legacy difficulty tables, Race destination parity, unsupported Race + skips, the Purple Coward's Crystal skip, extended Laundromat Mixup, broader E2 / Part F coverage, the DLC off with the fog randomizer (needs a FogMod change), a support bundle preview, Seed Hub, accounts, leaderboards, Daily / Weekly seeds, auto-update (telemetry: none).

**Product UX / support / localization - language (English / Polish), Hint Sheet, diagnostics, support bundle (2026-10-08; backend 0.44.2, contracts 0.30.2, desktop 0.32.3, FogHost project 0.6.0 with HostVersion 0.5.0, patch 0024; generation profile `ds1tr-gen-v1` unchanged; no generation change)**
- **Language** (`docs/I18N.md`): i18next + react-i18next, bundled `locales/en|pl/<area>.json` (13 areas, English canonical, keys type-checked), Auto / English / Polski resolved by the main process before the first render (saved choice, else Windows language; unsupported -> English), persisted in `settings.json`, switched without a restart. Backend errors are stable codes (about 70 translated), plan lines carry keys, the 40 test worlds (quick + extended) and the checklist are translated, dates/numbers follow the language. **The language is not in the Seed Code, the settings or any hash**; the Fog "game language" stays a world setting, relabelled *In-game text language*. Installer: `nsis.installerLanguages [en_US, pl_PL]`.
- **Hint sheet** (`docs/HINT_SHEET.md`): `hints.json` written once next to the run (never in the package); three levels (Low spoilers / Progression / Full spoilers, names only in the resources) as one pure filter; viewer with world summary, search and sections; HTML (self-contained, CSP, no script, escaped), TXT, JSON (`schemaVersion 1`, stable ids); old history entries rebuilt only from placements that still exist. With vanilla keys (the default) Low / Progression are empty by design and say so.
- **Diagnostics and logging** (`docs/DIAGNOSTICS.md`): `Diagnostics` model (versions, install mode, signing state from `build-info.json`, game state, world, package summary, fog retries, timings, event windows), structured JSON logs with the stages GAME_DETECTION ... RESTORE, correlation id per operation (diagnostics only), `diagnostics/last-run.json` that survives failures.
- **Support bundle** (`docs/SUPPORT_BUNDLE.md`): allowlist of 10 named entries, redaction of user / host / folders (every spelling) / secrets / tokens / addresses, leak scan that refuses a bundle, size limits (2 MiB total), ZIP read-back; works after a failed generation, a failed Apply and with no world.
- **History**: row menu has View hints, Export hints, View settings, Diagnostics, Export support bundle, spoiler, delete; "Restore and create world" keeps the old entry (restored), gives the new world its own hint data and diagnostics (backend regression test + packaged app).
- **Tests (AUTOMATED VERIFIED).** Backend 537 tests: 535 pass, 0 fail, 2 skipped (needs the real game); desktop 33/33 (`release-tools` included); root typecheck clean. New: `locales.test.mjs` (parity, plurals, variables, fallback, literal detector), `language.test.mjs`, `hintSheet` / `hintStore` / `hintData`, `redaction`, `supportBundle` (synthetic secrets searched in every ZIP entry), `operations`, `diagnosticsText`, `smokeLocale`, `planBehaviors`, `restoreCreateWorld`, `saveFile`. The seven UX source-pin tests were moved to the resources (key used + English text unchanged).
- **Golden fixtures (AUTOMATED VERIFIED).** `goldenCompatibility.mjs verify` on the clean game copy with the packaged FogHost and DsrDataTool: **47 / 47 PASS, byte for byte** (RESULT: PASS). The whole phase's diff in the generation path is two optional log tags (`component`) and the `appVersion` string; no engine file, no seed or settings code changed.
- **Same world in both languages (AUTOMATED, packaged app).** The same Seed Code generated twice (Polish UI, then English UI): every package file and hash identical (5 files compared; `randomizer.json` compared without `config.outputDirectory`, the workspace path, like the golden check; `config.json` / `patch-manifest.json` excluded for the same reason), same attempts.
- **Packaged-app checks (clean game copy only; the live installation was not touched).** Fresh profile on this pl-PL Windows: Auto resolved to Polish, English / Polski / Auto switched live, the choice survived a restart (no flash: `html lang` correct at first look). A scripted audit of the DOM found, after the 11 px font fix, **0 problems** in every checked screen in both languages (ready, advanced with diagnostics and test worlds, generated, hint dialog at each level and its export section, diagnostics dialog, applied, pending "Przywróć i utwórz nowy świat", history): no raw keys, no `[object Object]`, no text of the other language, no clipping, no text below 11 px, no horizontal scroll. Apply / Restore / Load seed while applied -> restore-and-create / history / hints of both worlds / diagnostics of the old world: all as expected. Real exports through the native save dialog (Enter pressed): the HTML (132,714 bytes; doctype, no script, CSP) and the support-bundle ZIP (12,202 bytes, the 10 allowlisted entries) were written; the ZIP contains no user name, no clean-game folder, no AppData path and not the live session token; the Seed Code is kept. The portable build logged `started (portable)`; a silent install of the installer started, reported `installed / unsigned / 0.32.3` and uninstalled. The installer wizard opened in **Polish** ("Instalator DS1 Triple Randomizer", "Wybierz opcje instalacji", "Dalej >", "Anuluj") on this Polish Windows.
- **Packaged builds (UNSIGNED).** Installer `apps/desktop/release/DS1-Triple-Randomizer-Setup-0.32.3.exe` (130,242,913 bytes, SHA-256 `b5ef88eb4d61c380f1297b9bd6c3fd4e919ff9210ed09440bc0014eba1de7308`), portable `DS1-Triple-Randomizer-0.32.3-x64.exe` (129,726,777 bytes, SHA-256 `e8dc219ab1b4ecfbbd7414fcaec05dc6e27fe23fae47f1e169b3b8c6d17772fe`); `release-verify`: RESULT OK for development mode (UNSIGNED; a public release still needs the owner's certificate, `docs/RELEASE_TRUST.md`).
- **Fixed on the way.** The first hint wording called boss-reward / gift / drop / shop slots by a boss or NPC; the engine names them by the item that lies there in the clean game (now said exactly); spells (equip type 4) were unhintable (16 per world) and are now a hint kind of their own; the diagnostics panel re-reads when the world changes; the 9 / 10 px labels are 11 px.
- **Not done / limits.** PARTIAL: preset and validator problem lines and a few dynamic engine messages stay English technical text under a localized lead; redaction is pattern- and known-value-based. NOT SEEN: the English installer wizard (Windows here is pl-PL; STATICALLY configured) and the live use of the exported hint sheets in the game (GAMEPLAY UNVERIFIED: nothing here was played). DEFERRED: Polish names of game content, more languages, a preview of the bundle before saving. Commit `fb6badc` also contained the owner's uncommitted one-line edit of `docs/AI_EXECUTION_PLAN.md`; commit `f28efd0` takes it back out of the committed file and the edit is in the working tree, uncommitted, as it was.

**Part I: final item randomizer feature-parity pass - Race Mode, Race Mode +, item Difficulty, Laundromat Mixup (2026-10-07; backend 0.41.0, contracts 0.27.0, desktop 0.29.0, FogHost project 0.6.0 with `HostVersion` 0.5.0; patch 0024; generation profile `ds1tr-gen-v1` unchanged; presets version 15). AUTOMATED VERIFIED on real data / STATICALLY VERIFIED; GAMEPLAY UNVERIFIED. All four features are SAFE SUBSETS, none claims exact legacy parity. Builds: UNSIGNED.**
- **Audit first** (`docs/RACE_MODE.md`, `docs/ITEM_DIFFICULTY_MODEL.md`, `docs/LAUNDROMAT_MIXUP.md`, committed alone): the twenty questions per option from the pinned legacy sources (`HotPocketRemix/DarkSoulsItemRandomizer` `f7cabbd`, behavior only). Race Mode = Shuffled with the key candidates limited to the race locations; Race Mode + = the same plus skip edges, no prison check, no Sen's rule, the Purple Coward's Crystal as a key (the GUI forces Fair); Difficulty = an ordered preference of location tiers per item tier (keys HARD, small souls EASY, big and boss souls HARD), Fair = uniform = the legacy default; Laundromat = the armor cells of the NPC rows of CharaInitParam only (the starting classes are not part of it).
- **Race and Race +** (strategies of the one key planner, `KEY_PLACEMENT_STRATEGIES`): race destinations derived from the game data (boss rewards, chests = treasure events with the chest model read by the scan, vanilla pickups of keys and embers; 69 destinations, 87 of the 103 legacy rows agree); the embers, the Rite of Kindling, the Sewer Chamber Key and the Mystery Key are race items (stream `item-race`); Race + uses the vanilla graph plus 11 named skip edges of FogMod's glitched logic (Capra, Lower Burg, Annex jump, Seal skip, Four Kings OOB, crystal edges); 10.3% of Race + worlds need a skip (0% of Race). Excluded and documented: Black Knight and other enemy drops, Andre / Merchant / Ingward rows, the Golem drop, DLC boss drops, the Orange Charred Ring reward, the skips FogMod does not model. With the fog randomizer Race + is made as Race Mode (measured `FOG_KEY_CONFLICT` otherwise).
- **Difficulty** (`difficulty.js`): the policy is exact; the tiers are DS1TR-derived from the game data (agreement with the legacy tables 40% / 39%, chance 33%); measured distribution (200 worlds per mode): HARD items in HARD locations 14.1% (Fair) -> 32.8% (Unfair) -> 50.1% (Very Unfair), HARD items in EASY locations 38.2% -> 3.9% -> 3.9%, EASY items in EASY locations 40.6% -> 81.6% -> 81.6%. No mode can make a world unwinnable. A guard keeps "random only" items (Cast Light) out of the area they open.
- **Laundromat Mixup** (`laundromat.js` + DsrDataTool + `SmokeVerify laundromat`): 60 NPC characters wear pieces other NPCs already wear (no computed id), hollowed variants untouched; 25,757 planned rows read back from written packages (Fog included), 0 differences from the clean game outside the plan.
- **Compatibility.** Extension fields only (`race`, `race-plus`, `itemDifficulty` neutral `fair`, `laundromat` neutral off); presets version 15; **all 36 earlier golden worlds regenerate byte for byte** with the final engine, helpers and FogHost; 11 new `item-modes` worlds recorded and regenerate. Zero RNG when neutral (`combinedItemDifficulty.test.mjs`).
- **Proofs.** Engine level (`itemModesSweep.mjs`, 3,800 worlds, independent audits): 0 failures. Real data tool and FogHost (`placementMatrix.mjs item-modes-h`): **645 worlds, 0 failures, 0 non-deterministic reruns, 1 key placement attempt each, 0 fog retries**. Backend 483 tests (481 pass, 2 skipped by design), typechecks clean.
- **Hint-sheet data** (`core/hintData.ts`): one record per placement (item, kind, importance, original and new location with acquisition type and semantic owner), readiness test over generated worlds; no hint sheet is built; no spoiler severity exists in the architecture.
- **UI.** Items card: Key placement (Vanilla / Shuffled / Race Mode / Race Mode +), the Lordvessel and Lord Soul switches, "Item difficulty" group (Fair / Unfair / Very Unfair; disabled and forced to Fair under Race Mode +), Laundromat Mixup toggle; the "planned" group is gone (nothing planned is left in the card); the pipeline preview lists Key items, Item difficulty and Laundromat Mixup.
- **Quick test worlds (GAMEPLAY UNVERIFIED, statically verified):** `quick-race`, `quick-race-plus`, `quick-fair`, `quick-unfair`, `quick-very-unfair` (item lot 1810080 in the first cell, 2.8 m from the start) and the extended `laundromat-npcs`.
- **Packaged builds (UNSIGNED; clean game copy only, never the live installation).** Installer `apps/desktop/release/DS1-Triple-Randomizer-Setup-0.29.0.exe` (130,225,051 bytes, SHA-256 `cd75e76e8d93cfcccd2abf13fe184dab05d41534d5f355ff1733978aa72d7a3d`) and portable `apps/desktop/release/DS1-Triple-Randomizer-0.29.0-x64.exe` (129,635,344 bytes, SHA-256 `4e810be2c181034f10d63a4dff29eb0062ab38561d6c92f37e60f6f9f1a92ac2`); `release-verify`: RESULT OK for development mode, UNSIGNED, 146 files; desktop tests 14/14. Packaged application (fresh profile, its own UI): all the new controls (Race Mode + forces and disables Fair, leaving the key modes clears the switches, the planned group is gone), a full Triple with Race Mode + / Laundromat (planned as Race Mode with the fog randomizer), Apply and Restore, Load seed while the game is applied (a Race Mode / Very Unfair code: the new world is created with the settings kept, one extra history entry, no duplicate), Load seed of an old golden code (Vanilla / Fair / Laundromat off), the settings after a restart. **Installer:** silent per-user install exits 0, one HKCU uninstall entry, the installed application starts; the silent uninstaller exits 0 and leaves no folder and no entry. **Portable:** starts. Not re-checked in this phase: the icon, the title image and the missing Electron menu (unchanged files).
- **Remaining item parity gaps:** the legacy's hand-rated tiers (exact Difficulty), the skips FogMod does not model, Black Knight / shop destinations in Race, the Purple Coward's Crystal as a movable key, the hat chances and flagged sets of the Laundromat, keys in shops; the hint sheet itself.

**Part H: item and progression parity - Soul items Transposed, key placement, Lordvessel and Lord Souls (2026-10-07; backend 0.40.0, contracts 0.26.0, desktop 0.28.0, FogHost project 0.6.0 with `HostVersion` 0.5.0; patches 0021 to 0023; generation profile `ds1tr-gen-v1` unchanged; presets version 14). AUTOMATED VERIFIED on real data / STATICALLY VERIFIED; GAMEPLAY UNVERIFIED. Builds: UNSIGNED.**
- **Soul items Transposed** (backend 0.39.0): the legacy semantics from the pinned sources and the game data; boss reward catalog (event 970; ownership follows the encounter flag, never a body); 380/380 real-data worlds; 4 golden worlds; a quick test world. `docs/ITEM_PROGRESSION_MODEL.md` sections 1 to 4.
- **Key placement** (`items.keyPlacement`: `vanilla` / `shuffled`): one world model (FogMod's graph exported by `FogHost progression-model`, evaluated by `keys.js`, cross-checked against FogMod's `GraphChecker` on 3000 assignments), assumed fill over certain world and boss pickups, displaced items paired with the freed pickups, bounded and deterministic (streams `item-keys:<n>`, `item-keys-fill`), typed failures (`KEY_PLACEMENT_*`, `FOG_KEY_CONFLICT`), works with the fog randomizer off and on. **Lordvessel and Lord Souls** are two switches inside it (no event is rewritten). Race Mode / Race Mode +: UNSUPPORTED. DLC: decision C unchanged (`includeDlc` fixed on; no key in the DLC).
- **Compatibility.** The new options are extension fields (written to a Seed Code only when non-neutral); every earlier Seed Code, preset and settings record keeps its text and meaning; all 31 earlier golden worlds regenerate byte for byte; 5 new `key-placement` worlds recorded. Neutral engine runs are byte-identical.
- **Proofs.** `placementMatrix.mjs keys-h`: **980 worlds, 0 failures** (510 without Fog, 250 with Fog, 220 full Triple; 460 of them with Lordvessel / Lord Souls), 1 key placement attempt in every world, 0 `FOG_KEY_CONFLICT`, 0 unsatisfiable, 0 duplicates or missing items, 0 non-deterministic reruns; FogMod's reader and checker over the lots of every written package. One measurement artifact (Cast Light, a `randomonly` item) found, explained and corrected in the script (section 9). Backend 461 tests (459 pass, 2 skipped by design), typechecks clean.
- **UI.** Items card: "Key items" group (Key placement Vanilla / Shuffled, Lordvessel placement, Lord Soul placement; the two switches are cleared when Key placement leaves Shuffled), "Legacy parity planned" keeps Difficulty, Race modes ("Not built") and Laundromat Mixup; the pipeline preview lists Soul items, Key items, Lordvessel and Lord Souls.
- **Quick test worlds (GAMEPLAY UNVERIFIED):** `quick-transposed-soul`, `quick-key-placement` (Cage Key in the cell), `quick-lordvessel`, `quick-lord-soul`; each names the exact pickup (item lot 1810080, 2.8 m from the start), the item expected there and what to check; static check `smokeTestCatalog.mjs verify` passes.
- **Packaged builds (UNSIGNED; checked against the clean game copy, never the live installation).** Installer `apps/desktop/release/DS1-Triple-Randomizer-Setup-0.28.0.exe` (130,206,997 bytes, SHA-256 `4bbbf59e668a6ba2111c51da28b1c17bca4124efb59835fa9f7142f426c3c52d`) and portable `apps/desktop/release/DS1-Triple-Randomizer-0.28.0-x64.exe` (129,617,225 bytes, SHA-256 `ce6558e00ee84e7f65fc906769fe50b14404f05a84a382f9979ffe0a1ccf967f`); `release-verify`: RESULT OK for development mode, UNSIGNED, 143 files, no elevation helper; desktop tests 14/14. Packaged application (`win-unpacked`, fresh user data folder, driven through its own UI): the Key items group, the switches (inactive and cleared when Key placement is Vanilla), the warning without World items and the plain refusal at Randomize, a full Triple with Key placement + Lordvessel + Lord Soul placement (the Seed Code decodes to `keyPlacement shuffled`, both switches on), Apply and Restore, the pipeline preview lines, Load seed of an **old golden code** (Vanilla, switches off) and of the keys code (Shuffled, both on), and the settings after a restart. **Not repeated in this phase:** the silent installer install/uninstall and the portable start (they were exercised on the previous builds; the contents are the same packaging path).
- **Remaining parity gaps:** Race modes, Difficulty classes, Laundromat Mixup, the hint sheet (data exists), excluding the DLC, keys from enemy drops / NPC drops / the Orange Charred Ring pickup. Next phase recommended: play the four quick worlds and one full run of a keys world; then Difficulty or the hint sheet.

**Parts A + G + Release trust (2026-10-07; backend 0.38.0 (0.37.1: event owners), contracts 0.24.0, desktop 0.26.0; patch 0018; generation profile `ds1tr-gen-v1` unchanged; RANDOMIZER_VERSION 0.5.66 and FogHost 0.5.0 unchanged; presets version 13). Event owners: AUTOMATED + STATICALLY VERIFIED. Default flip: AUTOMATED VERIFIED. Builds: UNSIGNED (SIGNING READY, never TRUSTED SIGNED).**
- **A. Darkroot Basin event owner.** The Basin (`m12_00_00_01`) has no event file of its own: its EMEVD is the Garden's (`m12_00_00_00`). Proven from the game data by a one-off analysis of a clean copy (every MSB's entity IDs against every event file; the analysis tool was a scratch program and is not in the repository, the finding is recorded in `docs/EVENT_ALLOCATION.md`), guarded in the repository by `EnsureEventOwnersExist` and `SmokeVerify audit`, resolved centrally in DsrDataTool (`EventOwnerMap`, `EnsureEventOwnersExist`, `docs/EVENT_ALLOCATION.md` "Event owners"), event IDs allocated per owner file, ten event filters use the owner, the catalog event source is de-duplicated. Mode `shared` is chosen by the backend for legacy-style sampling worlds; **classic stays frozen** (its Basin placements keep having no events: a documented quirk). Hostile NPCs may now stand in the Basin (the restriction is gone). Verifier: `SmokeVerify audit` and the matrix fail on any placement whose events are missing from its owner file. **Recorded exception 2** in `docs/GENERATION_COMPATIBILITY.md` (12 sampling + 5 hostile fixtures re-recorded; every classic and unaffected fixture byte-identical). Patch `0018-event-owners.patch`.
- **B. Part G, the default.** New configurations start with `sampling-v1` and the legacy defaults ("Sampling (recommended)" / "Classic permutation"; serialized values unchanged); Seed Codes, presets, saved settings and history keep their algorithm; the test worlds use the frozen `SMOKE_TEST_BASE_SETTINGS`; no dead controls (the sampling options are shown only with sampling; the "planned" placeholder is gone). Ordering of the planners is documented and locked by tests (`enemyPlacementOrdering.test.mjs`); a neutral option draws nothing. The placement validation summary is recorded in the run manifest (`enemyPlacement.validation`). Details: `docs/ENEMY_PLACEMENT_MODEL.md` 10.10, `docs/SEED_FORMAT.md` "Defaults and old records", `docs/DECISIONS.md`. **Status wording: Enemy Placement core complete with documented safe-subset deviations.**
- **C. Release trust and antivirus hardening.** `docs/RELEASE_TRUST.md`, `docs/SECURITY_AND_PRIVACY.md`, `tools/release/` (policy, verifier, public-release gate, optional Defender scan, helper format experiment, tests). Installer (per-user NSIS, no administrator, no elevation helper) is the primary download, portable the secondary; helpers are an **uncompressed** single file (entropy 6.71 instead of 7.81 bits per byte; start time DsrDataTool 1,054 to 373 ms, FogHost 315 to 384 ms); executable metadata names this project, not the toolchain; `npm run package:win -- --release` refuses to run without credentials from the environment (tested), signs the application, both helpers, installer, uninstaller and portable when it has them, and ends with `release-verify --require-signature`. **Pipeline tested with a throwaway certificate in a scratch folder** (all five DS1TR files signed by electron-builder; the verifier says `TEST-SIGNED (untrusted root)` and fails public mode; the certificate and the signed output were deleted). A bug found by that test: `signingHashAlgorithms` must be an array (moved to `electron-builder.yml`). No certificate exists: **every build is UNSIGNED.** The tooling folder was previously ignored by `.gitignore` (`release/`): fixed with an explicit exception, and `*.pfx`, `*.p12`, `*.pem`, `*.key`, `.env` are now ignored.
- **Proofs (clean copy of the game only; the live Steam installation was not touched).**
  - Real data tool, event owners (`placementMatrix.mjs event-owners`): **810/810** (E1 roaming + both stay dead, hostile NPCs, Type replacement enabled / except roaming, general sampling: 100 seeds each; Part D boss sampling, E2 bodies, Second Gargoyle: 60 each; classic frozen: 30): 0 failures, 0 event owner failures over about 230,000 checked events, 0 non-deterministic reruns, 0 window overruns.
  - Real data tool, the product default (`placementMatrix.mjs product-default`): Items + Enemies + Bosses 100/100; Enemies + Bosses 100/100; **the full Triple with the real FogHost 100/100**.
  - Fog real format (`fogHostE2e.mjs`, `verify-skips`): default, E1 both + stay dead, hostile NPCs + Type enabled, E2 boss bodies: 4 x 25 = **100/100**, 0 retries, 0 conflicts, 100/100 skip checks, 0 event mismatches (including Basin worlds).
  - Engine sweeps: default 500/500 and classic 500/500 (`defaultSweep.mjs`); feature matrix 384 combinations x 30 seeds (`featureMatrix.mjs`): 7,680 worlds, 3,840 typed refusals, 0 failures.
  - Golden: **27/27** regenerate from their Seed Codes.
- **Packaged builds (UNSIGNED; all checked against the clean game copy, never the live installation).** Installer `apps/desktop/release/DS1-Triple-Randomizer-Setup-0.26.0.exe` (130,184,556 bytes, SHA-256 `ead503ab536b1984cb614d64060934926432da38be912416fe2238bfc9cfd02b`) and portable `apps/desktop/release/DS1-Triple-Randomizer-0.26.0-x64.exe` (129,594,845 bytes, SHA-256 `c97e4251b827fce60d0a1d605720790a4de204e8a4fa74a900901854b78f2a85`); `release-verify` reports UNSIGNED, structure and metadata OK, no `elevate.exe`. In the packaged app with a fresh user data folder: the algorithm select says "Sampling (recommended)", all sampling controls are present, Randomize makes a full Triple (Items + Enemies + Bosses + Fog) whose Seed Code decodes to `sampling-v1`, Apply and Restore succeed, after a restart the settings and history persist (one entry, "Restored"). An **old classic Seed Code** (golden `enemies-classic-permutation`) loaded with Load seed makes that world with "Classic permutation" selected and the sampling controls hidden; after a restart the classic choice persists; Randomize with it makes a code that decodes to `permutation-v1`; "Restore default settings" returns to sampling. **Installer:** silent per-user install exits 0 without an elevation prompt, writes the install folder, one desktop and one Start menu shortcut and one HKCU uninstall entry (no HKLM, no `elevate.exe`); the installed application generates a full Triple, Applies and Restores; the silent uninstaller removes the folder, shortcuts and the entry and keeps the user data. **Portable:** starts and passes the same checks; it runs from a random folder under `%TEMP%` (self-extraction, as documented). The UI/installer checks above were run on the previous build of the same sources (backend 0.37.1 -> 0.38.0 changed only the version strings and the final package was rebuilt from the committed tree and re-verified with `release-verify`; the UI checks were not repeated on it). Local Defender scan: NO RESULT (Defender is not the active antivirus here). **Norton 360 blocked the two throwaway-signed test copies of the helpers** (`IDP.HELU.PSD11`); it did not block any unsigned packaged file in this session (`docs/RELEASE_TRUST.md` section 8).
- **Tests:** backend 425 tests (423 pass, 2 skipped by design, 0 fail), desktop 13/13 (includes the release tooling tests), both typechecks clean. Found and fixed on the way: the integration test picked a random port that can fall into a range Windows reserves (it now asks the operating system for a free port), and two smoke-test assertions that predated the recorded gameplay results.
- **Gameplay status (honest).** *Runtime-verified by the owner:* the main E1 quick tests, boss sampling (first boss), sampling first enemies, E2 Asylum Demon, E2 Taurus Demon. *Not verified by playing:* Part F (hostile NPCs), E2 Capra Demon, the extended Fog / Gargoyle / Parish worlds, the Darkroot Basin test worlds. **No gameplay was claimed or inferred for any of them.**
- **Not done (by design):** no certificate was bought, requested or generated for release; nothing was pushed, published or uploaded to a scanner; the local Defender scan has no result (Defender is not the active antivirus on the machine); no setting of the security software was changed.

**Part F1: hostile NPCs, a safe subset (2026-10-07; backend 0.37.0, contracts 0.23.0, desktop 0.25.0; patch 0017; generation profile `ds1tr-gen-v1` unchanged; RANDOMIZER_VERSION 0.5.66, FogHost 0.5.0; presets version 13). PART F SAFE SUBSET - STATICALLY VERIFIED / GAMEPLAY UNVERIFIED.**
- **What it is.** The legacy "Hostile NPCs" option: the Undead Merchant (Undead Burg), Andre of Astora and Vamos join the pool of normal enemies as hostile fighters (a toggle "Hostile NPCs", shown only where it can apply). The real NPCs are never touched. The legacy "NPC replacement" (E3) is **not built, by decision**: its six slots are services (shops, blacksmiths,
  the Fair Lady) and replacing them removes them; the placeholder control was removed. The legacy has no hostile destination slots, NPC-to-NPC rule, invaders or summons (`c0000` is in no table). Reconstruction of the 20 questions, the classification of every non-regular slot and the cell ownership table: `docs/ENEMY_PLACEMENT_MODEL.md` 10.9.
- **Safety.** Three of the legacy's four sources (Gough and the Lower Burg Merchant are left out, with reasons). The slot owns the actor: team, `npcType`, covenant mark, respawn, drops, humanity, item lots and souls come from the slot's row (asserted by the data tool); the body, animations and AI are the NPC's. No talk script is read, written or present in any package. At most twelve per map (an uncapped run had up to 117 in one map: the cap bounds the wake-up events),
  none in the Darkroot Basin (no event file there; found by the verifier), no wake-up for dummy parts, the Lower Burg Merchant's missing logic script (found by the verifier) is why it is not a source.
- **Compatibility.** `hostileNpcs` is an extension key (neutral false); no new stream, no new constant; the option off adds nothing: all 22 earlier golden fixtures verify byte for byte; 5 new fixtures (`ds1tr-gen-v1.hostile-npcs.json`). No Seed Code changed.
- **Quick test** `quick-hostile-npc` ("Hostile NPC - Andre as an enemy", `smoke-q8-npc-562`, about 30 s): Andre of Astora in the first Hollow's place, 8.7 m from the start. **Not played.** Five extended worlds: `npc-world`, `npc-fog`, `npc-roaming`, `npc-type`, `npc-bosses`.
- **Proofs (real catalog / data tool / FogHost; clean game copy only; the live Steam installation was not touched).**
  - Engine `npcSweep.mjs`: 15 configurations x 100 seeds = 1500/1500. E1 `roamingSweep.mjs` 1800/1800 and E2 `bodySweep.mjs` 1800/1800 unchanged with the option off.
  - Fog (real format, `verify-skips` on every package): **100/100**, 0 retries, 0 conflicts, 0 skip mismatches; every overlay inside the existing 15-event whitelist, the same 12 merges: no new overlay.
  - Static verifier: 29 checks for the quick world; a 100%-replacement world passes 41/41 expectations (rows equal the slot's, no ghost transition, think row, battle and logic script in the map's AI bundle, wake-up event).
  - Real data tool matrix (`placementMatrix.mjs hostile-npc-f1`): 10 cases x 40 seeds (E1 used 100 and 60): **399/400** on the first run and 400/400 with the one exception rerun: seed 36 of `npc-vanilla-scaling` failed once with a Windows file-lock error while the data tool wrote a map file (`The process cannot access the file ... m13_02_00_00.msb because it is being used by another process`, an environment error, not a generation error) and passed when run alone (`--only 36`). 0 retries, 0 event-window overruns, 0 non-deterministic reruns; at most 108 custom events in one map (Demon Ruins, Type replacement except roaming bosses + roaming bosses; the window moved off the Bed of Chaos floor event in 3 seeds, which is what `docs/EVENT_ALLOCATION.md` provides); maximum model count 30 (31 in a map whose fixed models already exceed 30, the non-worsening rule).
- **Tests:** backend 411 tests (409 pass, 2 skipped by design, 0 fail), desktop 6/6, desktop typecheck (both tsconfigs) clean, `goldenCompatibility.mjs verify` 22/22 earlier fixtures plus the 5 new ones recorded after, `smokeTestCatalog.mjs verify` for the quick worlds..
- **Packaged build:** fresh portable EXE `apps/desktop/release/DS1-Triple-Randomizer-0.25.0-x64.exe` (105,550,117 bytes, SHA-256 `43601824a7bb1ea2c8e3ef7c3223a02582a1e910e347d17d656a3b01c584cc08`). In the packaged app: custom icon and no menu bar (`HMENU` 0), a decorative brand mark in the header (withdrawn in 0.35.0), run history collapsed, the game folder remembered after a restart, the "Hostile NPCs" toggle exists only with legacy-style sampling and normal enemies replaced (`normals` / `both`) and no custom pool, goes back to off when the mode is left, and the disabled "NPC replacement" / "Hostile NPCs" placeholders are gone (only "Allow T-pose behavior" is still planned); the quick tests are grouped under "Quick smoke tests" and the new one shows target / expected / time / checks and "not played"; "Create this test world" and Load seed generate the world automatically, the Seed Code equals the one shown, and the loaded settings switch the toggle on; the package the packaged app produced passes the static checks..
- **Not verified by playing:** everything runtime for a hostile NPC (wake-up, hostility, no T-pose, death, only the slot's rewards, respawn like a regular enemy). **E2 was not changed**; the user's E2 tests are separate.

**Part E2: a regular enemy as the body of a boss encounter, a safe subset of three (2026-10-07; backend 0.36.0, contracts 0.22.0, desktop 0.24.0; patch 0016; generation profile `ds1tr-gen-v1` unchanged; RANDOMIZER_VERSION 0.5.66, FogHost 0.5.0 and presets version 12). STATICALLY VERIFIED / GAMEPLAY UNVERIFIED.**
- **What it is.** Boss replacement gains "Only normal enemies (early fights)" (`normals`) and "Bosses or normal enemies" (`both`, with "Boss chance in boss slots", default 90, shown only then). A normal enemy stands in the arena of the **Asylum Demon,
  Taurus Demon or Capra Demon**; the encounter stays the boss's (entity, events, fog gate, what the death unlocks). Every other boss keeps its boss (`normals`) or gets a boss (`both`). This is a subset on purpose: the audit of
  all 24 boss encounters (class and reason for each exclusion) and the reconstruction of the legacy semantics (20 questions) are `docs/ENEMY_PLACEMENT_MODEL.md` 10.8. **Not claimed:** "full E2".
- **Design (decision in `docs/DECISIONS.md`).** Entity-preserving body through the existing Part D boss path: no new event, no new event ID, no new Fog overlay; the body's scaled NpcParam row takes the encounter-owned cells (`dropType`,
  `getSoul`, `disableInitializeDead`, item lots) from the boss row and sets `disableRespawn` 1 (`EncounterOwnedCells`, data tool patch 0016). The health bar keeps the boss's name. Scaling follows the existing setting. Streams `category:slot:<id>` and
  `body:slot:<id>` are new; with the chance at 100 `both` equals boss sampling.
- **Compatibility.** `bossChanceInBossSlots` is an extension key (neutral 90); presets version 12. All 18 earlier golden fixtures verify byte for byte (re-verified after the last engine change); 4 new fixtures (`ds1tr-gen-v1.encounter-bodies.json`: basic,
  Fog, `both` + roaming bosses, Custom Pool edge). No Seed Code changed.
- **Quick test** `quick-encounter-body` ("First boss fight - a normal enemy", `smoke-q7-body-43`, about 90 s): Balder Knight in the Asylum Demon arena, 22.5 m from the start, 13.3 m up; the health bar must say "Asylum Demon", the knight takes boss health,
  the fight completes and the way on opens. **Not played.** Five extended worlds: `body-burg-fights`, `body-fog`, `body-roaming`, `body-both`, `body-gargoyle` (`docs/SMOKE_TESTS.md`, regenerated).
- **Proofs (real catalog / real data tool / real FogHost; clean game copy only; the live Steam installation was not touched).**
  - Engine: `bodySweep.mjs`, 18 configurations x 100 seeds = 1800/1800 (bodies only in the audited slots with the audited models, entity ID and scaled row, scaling as set, model count never above `max(30, vanilla)`, `both` at 100 = boss
    sampling, `both` at 0 = the bodies of `normals`, no body outside a Custom Pool). E1 regression `roamingSweep.mjs`: 18 configurations x 100 seeds = 1800/1800.
  - Fog (real format, `fogHostE2e.mjs`, `verify-skips` on every package): **100/100** generated over 10 configurations x 10 seeds (`normals`, `both`, curve/fits/anywhere, replacement chance 60-100, Unique bosses, Type replacement enabled / except
    roaming bosses, roaming bosses at the same time, Custom Pool), 0 retries, 0 conflicts, 0 skip mismatches over 11,526 edited events / 33,914 surviving skips, **every overlay ID is inside the 15-event boss overlay whitelist (no new overlay)**; the maximum
    model count is 33, the Undead Parish baseline.
  - Static verifier (`tools/smoke-verify`, 23 checks per encounter): read back from the real package of one world with a body in all three slots, **all three slots pass** (entity ID, rows equal the boss row, respawn bit, events kept, no condition / flag-write /
    initializer removed; the only removed instructions are the model-specific forced animations `2003[18]` aimed at the encounter's own entity, which is Part D's sanitization: the Asylum Demon drop and the Taurus Demon entrance).
  - Real data tool matrix (`placementMatrix.mjs encounter-e2`, 10 cases x 40 seeds; E1 used 100 and 60): **400/400** generated (10 cases: `normals` anywhere / fits + curve / chance 50, `both` 40% / Unique, + roaming bosses, Type replacement enabled, Custom Pool, Vanilla scaling, Second Gargoyle + Gwyn strong), 0 retries, 0 window overruns, 0 non-deterministic reruns, maximum model count 30, at most 86 custom events in one map (Demon Ruins, Type replacement) against the 100-ID window.
- **Tests:** backend 405 tests (403 pass, 2 skipped by design, 0 fail; one server-start timeout was seen once while the Fog sweeps were running, it passed alone and in the final run), desktop 6/6, desktop typecheck (both tsconfigs) clean, `goldenCompatibility.mjs verify` 22/22 after the last engine change, `smokeTestCatalog.mjs verify` 7/7 quick worlds.
- **Packaged build:** fresh portable EXE `DS1-Triple-Randomizer-0.24.0-x64.exe` (built twice; the proof is on the second build). In the packaged app: custom icon and no menu bar (`HMENU` 0), a decorative brand mark in the header (withdrawn in 0.35.0), run history collapsed, the game folder remembered after a restart, Boss replacement offers the four modes, "Boss chance in boss slots" exists only with "Bosses or normal enemies" and returns to 90 when the mode is left (Unique bosses is reset when it no longer applies), the quick tests are grouped under "Quick smoke tests" and the new one shows target / expected / time / checks and "not played"; "Create this test world" and Load seed generate the E2 world automatically and the Seed Code equals the one shown (`...TMPK9NTD-S97TKN1N-...-1450`); the package the packaged app produced passes the 23 static checks.
- **Not verified by playing:** everything runtime for a body in the three arenas (wake-up, killability, health bar name, the way on, rewards, no respawn, crashes).

**Runtime smoke-test worlds (2026-10-06; backend 0.33.0, desktop 0.20.0, contracts 0.18.0).**
Advanced has a collapsed "Test worlds for playtesting" panel: eight fixed, reproducible worlds (classic full Triple, sampling of regular enemies,
the second Bell Gargoyle, the Undead Parish, boss sampling, a boss repeated in several places, Unique bosses, partial boss replacement) with a
Seed Code, what to look at in that world and a checklist (model, AI, navigation, floor, health bar, kill, fog exit, progression, rewards, respawn,
crashes). They are created through the normal Load seed path and pinned to `ds1tr-gen-v1`. `docs/SMOKE_TESTS.md` is generated from the same data
(`node apps/backend/scripts/smokeTestCatalog.mjs docs docs/SMOKE_TESTS.md`) and a test fails when a documented code differs from the app's.
Nothing is checked automatically and nothing is marked as passed: the worlds exist so a person can play them. The main screen now starts from
the same `DEFAULT_GENERATION_SETTINGS` as the test worlds (one definition in contracts).

**The game folder you chose is remembered (2026-10-06; desktop 0.19.1, contracts 0.17.0).**
After a restart the app used the Steam copy whenever Steam detection found one, even if the person had chosen another folder, because
the saved choice was honoured only when it was among the detected installations (and a typed folder was never saved at all). Now a folder
chosen by hand (Browse, "Use this folder", or one of several detected copies) is saved after the installation check accepted it and wins at
the next start; Steam detection is only the fallback when nothing is saved, the saved folder is gone, or it no longer passes the check.
The saved choice is machine-local (`userData/settings.json`), never part of a Seed Code, a preset or a generation configuration, and the
per-installation state is keyed by the installation path (`state/installs/<id>`), so state of one copy is never applied to another.
The decision is a pure function (`decideStartupInstallation`, contracts) with tests; a packaged-app proof drove the cases through the UI.

**Fix: custom event window vs the Bed of Chaos floor event (2026-10-06; backend 0.32.1, data tool only; `ds1tr-gen-v1` unchanged).**
`sampling-v1` with Type replacement `enabled`, Placement `anywhere` and bosses on sometimes failed in `patch-enemies` with
`Randomizer event ID is already used: 11419980`. Root cause (reproduced deterministically, details in `docs/EVENT_ALLOCATION.md`): the
per-map window of randomizer events (`x19900`...) is chosen before the fixed-ID Bed of Chaos floor event `11419980` is added, so a
Lost Izalith with more than 80 event-requiring placements (96 in the reproduction) ran into it. The floor event ID is now reserved before the
window is chosen (`FindFreeCustomEventRange(..., reserved)`), and the tool asserts that no map uses more IDs than were reserved. Windows of up
to 80 events, and every other map, are unchanged: the audit shows `IDs used == IDs reserved` in every map of every run.

- **Before / after on the same seed:** index 59 of the 100-seed set (and `golden-v1-boss-combined`) fails with the old tool exactly with
  the 11419980 message and succeeds with the fixed one (window moved to `11419981`). 1 of 100 seeds triggers it in this configuration.
- **100 seeds** of the formerly failing configuration, isolated run: 100/100 success, first attempt, deterministic reruns, 0 window overruns.
  A first run of the same 100 seeds, made while other heavy jobs ran in parallel, had one `DATA_TOOL_FAILED` (index 26) whose details were not
  captured; it did not recur in the isolated run, in three more runs of the same seed, nor in 52 runs under four-fold contention. Not
  explained; the matrix runner now records the tool's message for every failure.
- **Fog:** 30 seeds Type enabled + anywhere + bosses + Fog: 30/30, `verify-skips` clean on every package, the same 15 boss overlay events.
- **Compatibility:** all 14 earlier golden fixtures, the 24 lock hashes and the sampling pins are identical with the fixed tool; one new
  permanent fixture (`ds1tr-gen-v1.event-window.json`) pins the relocated window. A colliding run ended in `DATA_TOOL_FAILED` (one attempt,
  no reseeding), so no package or Seed Code of such a world ever existed; no profile change is needed.
- **Tooling:** `apps/backend/scripts/placementMatrix.mjs` (configuration x seed matrix with window audit, retries, deterministic reruns).

**Roaming boss respawn fix and the first real gameplay results (2026-10-06; backend 0.35.1, contracts 0.21.0, desktop 0.23.0; patch 0015; generation profile `ds1tr-gen-v1` unchanged).**
- **Gameplay milestone.** The five quick smoke tests (roaming boss - basic, roaming boss - souls and respawn, three roaming bosses at once, regular enemies - first three change, boss
  sampling - the first boss) were **played by hand in the real game and passed**: the replacements appeared and rendered, woke up, fought and could be killed, boss and non-boss health bars
  behaved as expected, the souls were as expected, the stay-dead boss stayed dead after the reset, the Asylum Demon encounter completed with the replacement boss, no crash or T-pose.
  This is real gameplay validation of Part D boss sampling on the Asylum Demon, of sampling-v1 regular enemies, and of roaming bosses with stay dead **on**. The extended worlds (Fog,
  Second Bell Gargoyle, Undead Parish, Type + roaming in the Burg, ...) were **not** played and are not marked as verified. Two of the five worlds (`quick-roaming-basic`,
  `quick-roaming-repeated`) were played with the package from before the respawn fix and have not been played again; their record says so.
- **Respawn bug fixed.** Root cause: a roaming boss row is a copy of a boss row (`disableRespawn = 1`) and DsrDataTool only set the bit when stay dead was on, so "stay dead off" never
  cleared it. The tool now writes the bit for every roaming row from the option (1 or 0) and asserts it. Compatibility: only roaming worlds with stay dead off change, and only in that
  cell of `GameParam`; the stay-dead-on fixture, the 15 earlier fixtures and Part D are byte-identical; recorded as a narrow exception without a new profile
  (`docs/GENERATION_COMPATIBILITY.md`). The UI hint "Off: it respawns like a normal enemy" is now true in the data.
- **New quick test `quick-roaming-respawn`** (Capra Demon in place of the Hollow c2500_0007, 11.4 m from the start, stay dead off): kill it, reset the area by dying once, return; the boss must
  be alive again. Statically verified (`disableRespawn = 0`); **not played yet**.
- **Regression (real catalog, real data tool):** golden 18 fixtures: 16 identical, the 2 stay-dead-off roaming cases changed exactly as predicted (`GameParam` only) and were re-recorded, then 18/18; quick static verification 6/6 (packages identical on a second run);
  Part E representative matrix 125/125 (5 cases x 25 seeds), Part D baseline 200/200 (boss sampling and curve, 100 seeds each, same figures as before), Fog 30/30 with `verify-skips` clean (15 boss-overlay events, 12 merges, 0 conflicts);
  0 event-window overruns, 0 non-deterministic reruns, no map above its own model baseline (Undead Parish 33 as before). Backend 397 tests, desktop 6/6.

**Smoke tests redesigned: quick vs extended (2026-10-06; backend 0.35.0, desktop 0.22.0, contracts 0.20.0; engine, data tool and generation profile `ds1tr-gen-v1` unchanged).**
The test worlds under Advanced are split into five **quick smoke tests** and twelve **extended gameplay tests**. A quick test puts the feature next to where the player wakes up
in the Undead Asylum (first visit): a Capra Demon where the first Hollow stood (8.7 m), a Taurus Demon with 100% souls that stays dead, the same Smough in three neighbouring slots,
three different regular enemies instead of the first three Hollows, and a Taurus Demon in place of the Asylum Demon. Each shows its exact slot, the distance from the start, the expected
replacement, an estimated time (20-90 s) and specific checks. **No override or forced placement was needed:** the quick worlds are ordinary worlds whose master seeds were *found* by
`apps/backend/scripts/smokeWorldSearch.mjs` (engine only, real catalog) from normal settings; they stay normal Seed Codes, so nothing in generation, Seed Codes or history changed.
`smokeTestCatalog.mjs verify` generates each quick world twice through the normal pipeline (identical package) and `tools/smoke-verify` reads the package: the MSB part has the promised
model, the model is loaded by the map, the NpcParam and NpcThinkParam rows exist, souls and the respawn bit are as promised, a wake-up event was added for the entity, event ids are
unique and the model count is within the limit. That proves the files contain the target; nothing was played. Details: `docs/SMOKE_TESTS.md`.
- **Found by the static check and fixed in backend 0.35.1 (see the entry above this one):** a roaming boss row is a copy of the boss row, and boss rows carry `disableRespawn = 1`; Part E1 only ever *set* the bit, so with "Roaming bosses stay dead" **off** it stayed 1.
- **Also seen, not changed:** the roaming pass treats dummy slots (`c2500_0004`, `c2500_0008` in the Asylum) as ordinary slots, so a boss can be placed on a part that is never spawned.

**Enemy placement Part E1: bosses in regular enemy slots (2026-10-06; backend 0.34.0, desktop 0.21.0, contracts 0.19.0, patch 0014; RANDOMIZER_VERSION 0.5.66 and FogHost 0.5.0 unchanged; generation profile `ds1tr-gen-v1` unchanged).**
`sampling-v1` with Normal enemy replacement "Only bosses" or "Bosses or normal enemies" places bosses in regular enemy slots ("roaming bosses"), with a
"Boss chance in normal slots" (only with "either"), "Roaming boss souls" (percent of the authored fight souls, written to the scaled NpcParam row's `getSoul`) and
"Roaming bosses stay dead" (the row's own `disableRespawn` bit; **not yet confirmed in the game**). Type replacement "except roaming bosses" is now real. The
controls appear only when they apply and are put back to their defaults when they stop applying. 17 boss archetypes can roam; Bed of Chaos, Ceaseless Discharge,
Dark Sun Gwyndolin, Lord Gwyn and every multi-body boss never do; at most 10 roam in a map; the model limit never gets worse (no Custom Pool grace). **Part E2 (a
regular enemy in a boss slot) is not built** and shows no control; the reasons and what a safe version needs are in `docs/ENEMY_PLACEMENT_MODEL.md` 10.7. Part F (NPC /
hostile NPC replacement) is untouched. Details, legacy semantics, deviations and measurements: `docs/ENEMY_PLACEMENT_MODEL.md` 10.7.

- **Seed Codes:** the three options are extension keys (stored only when non-neutral); `normalReplacement` gained two values an older code cannot contain. All 15 earlier golden
  fixtures verify byte for byte with the Part E engine and data tool; three new fixtures pin roaming worlds (`ds1tr-gen-v1.roaming-bosses.json`). Presets are version 11.
- **Tooling:** `apps/backend/scripts/roamingSweep.mjs` (engine on a real catalog, invariants), `roamingProbe.mjs` (keeps one package), `placementMatrix.mjs roaming-e1`
  (real data tool), six Part E smoke worlds in Advanced (`docs/SMOKE_TESTS.md`).
- **Measurements:** engine 1800/1800 worlds (18 configurations x 100 seeds); real data tool 1780/1780 runs (including 300 baseline runs); Fog 120/120 with `verify-skips` clean, boss overlay unchanged (15 events), 0 conflicts; no map above its own model baseline (Undead Parish 33 as before); 15/15 earlier golden fixtures byte-identical; full table in `docs/ENEMY_PLACEMENT_MODEL.md` 10.7.
- **Not verified in the game (needs playtesting):** that a roaming boss wakes up, navigates, can be killed and drops the intended souls; that "stay dead" holds after resting at a bonfire;
  that no map shows missing textures or crashes with up to ten bosses and 30+ models; the Fog interplay at runtime. Use the Part E worlds under Advanced, Test worlds for playtesting.

**Enemy placement Part D: boss sampling (2026-10-06; backend 0.32.0, desktop 0.19.0, contracts 0.16.0, patch 0012; RANDOMIZER_VERSION 0.5.66 and FogHost 0.5.0 unchanged; generation profile `ds1tr-gen-v1` unchanged).**
`sampling-v1` can draw a replacement for every single-body boss slot from the boss pool (`Boss replacement: Random bosses`), with the
replacement chance per boss slot, the Gwyn nerf per candidate and an optional `Unique bosses` cycle; the controls replace two PLANNED
placeholders. Linked units (Priscilla, Kalameet, Gaping Dragon, Seath, Sanctuary Guardian, Bell Gargoyles, Centipede Demon) stay with their classic planners (unit participation is not built). Details,
evidence and open points: `docs/ENEMY_PLACEMENT_MODEL.md` 10.6. The two new options are **extension keys** of the Seed Code (stored only when
non-neutral), so no existing code changed and none can decode to another world (`docs/SEED_FORMAT.md`, `docs/DECISIONS.md`); presets are version 10.

- **Real format:** 100 boss-sampling seeds with Fog (40 chance 100, 40 Unique at chance 60, 20 with Enemy scaling `vanilla`): 100/100 success,
  boss overlay set unchanged (the same 15 events), 12 instruction merges as before, 0 conflicts, `verify-skips` clean on every package, maximum 30
  models per map; 40/40 for the classic reference. A first run failed 36/40 (`Conflicting custom NpcThinkParam definition`); fixed (per-slot ids).
- **Compatibility:** 24 permutation lock hashes and the sampling pins identical; the 10 original golden fixtures, the two sampling-v1 + classic-boss baselines
  recorded before this change and the two new boss-sampling fixtures reproduce from their Seed Codes (also with a simulated future app version).
- **Found, not fixed:** `sampling-v1` with Type replacement `enabled` and Placement fit `anywhere` fails for some seeds in `patch-enemies`
  ("Randomizer event ID is already used: 11419980", a Bed of Chaos floor event registered twice); present before this change.
- **Tests:** new boss sampler tests, Seed Code extension-key tests, preset v10 migration.

**State-based run area, branding, Fog wording (2026-10-06; desktop 0.18.0, backend 0.31.0, contracts 0.13.0; generation profile ds1tr-gen-v1 unchanged).**
The run area now follows the state of the game (`deriveRunPhase`): original game shows Randomize and Load seed; a generated world shows
Apply to game with Copy seed secondary; an applied game shows Launch game with Restore original game secondary; an interrupted change
shows only Restore. One current message at a time (old success banners are cleared when the next action starts). Load seed generates
the shared world immediately (no "Generate this world" step); when the game is not original, restoring is the one thing asked, and the
world is created automatically afterwards. Run history is collapsed by default (`Run history  N  v`); a row shows time, status, a
shortened Seed Code and Items/Enemies/Bosses/Fog chips with Apply / Play (or Launch game), Copy seed and an overflow menu (View
settings, View spoiler log, Regenerate files, Delete from history). **Regenerate files** (formerly Recreate) refreshes the existing
history entry (same id, Seed Code and creation time) instead of adding one; so does loading a Seed Code that is already in the history.
The user-facing wording is Fog again ("Fog randomizer settings"); the master seed stays under Advanced. The packaged app has no
File/Edit/View/Window/Help menu bar. Branding: the approved icon (`apps/desktop/assets/branding/ds1tr-icon-source.png`) is converted by
`apps/desktop/scripts/make-icon.ps1` into `apps/desktop/build/icon.ico` (16, 24, 32, 48, 64, 128, 256 px) and used by electron-builder
and the window; a small decorative brand mark sat at the right of the header (withdrawn in 0.35.0; the interface has none now).

- **Packaged proof (0.18.0):** menu bar absent (window client area equals window minus frame, `GetMenu` = 0); window, taskbar and EXE
  icons are the DS1TR icon; the whole flow Randomize, Apply, Restore, restart (settings and history persist), Load seed (auto
  generation, same Seed Code, settings restored, history still 1 entry), Regenerate files (same entry), Load seed while applied
  (restore-and-continue) was driven through the UI.
- **Tests:** backend 360 (358 pass, 2 skipped), desktop 5; new tests for the phase logic, history refresh/delete and the UX contract.

**Seed Codes, generation profiles, history and launch (2026-10-06; backend 0.30.0, desktop 0.17.0, contracts 0.13.0; RANDOMIZER_VERSION 0.5.66 and FogHost 0.5.0 unchanged).**
A world is now named by a self-contained Seed Code that carries an immutable generation profile (`ds1tr-gen-v1`), the internal
master seed and the complete canonical settings; the app version is not an input of generation. New: Randomize / Load seed (the
master seed moved to Advanced), persistent settings and run history (Apply, Regenerate files without the run folder, Copy seed, View
settings), explicit Apply / Restore success messages and a Launch game button (Steam, executable fallback). Formats and rules:
`docs/SEED_FORMAT.md`, `docs/GENERATION_COMPATIBILITY.md`, `docs/DECISIONS.md`.

- **Golden fixtures:** `apps/backend/fixtures/golden/ds1tr-gen-v1.json`, 10 permanent cases recorded from a clean game copy (items;
  enemies classic; sampling-v1; items+enemies+bosses; +Fog; broad items with shops; custom pool; second Gargoyle; one-model
  grace; world options). Verified from the Seed Codes alone, also with a simulated application version (`99.1.0-future`):
  identical profile, settings, master seed and package hashes, 10/10.
- **Engines untouched:** no change in `engines/`, seed derivation or retry bounds; only the profile plumbing and drift guard.
- **Tests:** backend 354 (352 pass, 2 skipped: the pre-existing one and the golden regeneration that needs a clean game copy);
  new `seedCode`, `seedPersistence`, `generationProfiles`, `goldenCompatibility`, `seedUx`; desktop 5 (settings migration, launch game).

**World randomizer item tracking (2026-10-06; backend 0.29.1, desktop 0.16.1, FogHost 0.5.0, RANDOMIZER_VERSION 0.5.66).**
Fixed a real failure of the packaged app: with more item categories on, Fog stopped with `Couldn't find darkmoon_seance_ring in item
lots` after three identical combined attempts and the app said "try another seed". FogMod needs exactly one copy of each
required key item in the item lots it annotates and at most one of any; the global item shuffle put the Seance Ring and the
Peculiar Doll outside them (8% to 93% of the seeds depending on the categories) and put the shop copies of the Crest of
Artorias, Residence Key and Cast Light inside them. The shuffle now gives every source of a tracked key item a role (the one
copy: annotated lots only; extra copies: shops only) read from the verified `fog.txt`; nothing is duplicated and no item
category is blocked. `FOG_UPSTREAM_INCOMPATIBLE` is structural (no combined reseeding) with a plain message. Details and
evidence: `docs/FOG_ITEM_TRACKING.md`. Patch `0011`.

- **Real format:** 40 seeds, all item categories, bosses on, Fog on: 40/40 on the first attempt, 0 merge conflicts, same 15 overlay
  events, `verify-skips` clean, deterministic rerun, activation and restore; packaged 0.16.1 through its own UI: Randomize, Apply,
  Restore succeed.
- **Tests:** backend 327 (326 pass, 1 skipped); new `fogTrackedItems.test.mjs` (13) and pipeline tests.
- **Test harness note:** the Fog end-to-end script reconstructs the game from the live installation. Once the app has applied a run to
  the live game that copy is no longer clean (duplicate events in the boss-name patch), so the script can now take a clean copy
  (`DS1TR_E2E_GAME_SOURCE`, for example the app's pristine snapshot).

**User-friendly runtime / Fog bootstrap (2026-10-05; backend 0.29.0, desktop 0.16.0, contracts 0.12.0, FogHost 0.5.0).**
A player no longer picks a FogMod folder or installs .NET. The app finds Dark Souls Remastered through Steam, checks it,
imports the clean snapshot and prepares the world randomizer data itself: 19 of the 59 files are copied from the verified
clean snapshot, 40 are fetched once over HTTPS from the pinned FogMod commit (SHA-256 per file, size bound, temp folder,
whole-set verification, atomic install), after which no network is needed. FogHost and DsrDataTool are self-contained
win-x64 single-file executables. The main screen uses plain wording and readiness indicators; failures are phrased for
players and the exact reason stays in the log and manifest. Details: `docs/FOG_DATA_PROVENANCE.md`,
`docs/DESKTOP_PACKAGING.md`, `docs/DECISIONS.md`.

- **Proof through the packaged path (no `DS1TR_FOG_DATA_ROOT`):** a full Items + Enemies + Bosses + Fog proof with the
  self-contained helpers and an empty state folder (first-run download): generation, byte-identical rerun, activation,
  restore, live installation unchanged. The packaged 0.16.0 app, driven through its own UI on a clean copy of the game: game
  folder check, world data preparation, Randomize, Apply to game, Restore original game.
- **Fixed on the way:** the 0.15.0 portable executable could not start its backend (`@ds1tr/contracts` was not staged).
- **Tests:** backend 312 (311 pass, 1 skipped; new: world data bootstrap, game discovery, prerequisites, plain messages),
  desktop settings migration 2.

**Enemy placement Part C2: custom enemy pool for regular enemies (2026-10-05; contracts 0.12.0, backend 0.28.0, desktop 0.15.0).**
`sampling-v1` gains the custom enemy pool (**PARTIAL**: regular enemies; the original's boss and NPC entries need later
parts). A pool is a canonical sorted list of model ids (`null` = the full pool); it enters only through the candidate
boundary, restricts replacements only (unselected enemies stay where they are, including as the vanilla fallback) and
changes none of fit, Prevent same, Easy Asylum, Type replacement, drop ownership or determinism. Presets are version 9
(1-8 migrate to `permutation-v1` with the full pool, a stale id is an error). The backend lists the regular enemies from the
clean game data (`POST /api/enemy-pool`, cached per snapshot) and the desktop gets a filterable editor. Details: model
document 10.5. Patch `0010`.

- **Model budget (decided 2026-10-05):** nominal 30; the baseline rule `max(30, baseline)` is unchanged; a restricted pool may
  use a **one-model grace to 31** only on a map whose base cap is 30, when 30 is proven impossible and 31 proven sufficient.
  A baseline already above 30 is never raised and nothing above 31 is ever granted. Recorded per map (`nominalCap`,
  `minimumFeasibleModels`, `customPoolModelGrace`). 31 is not a new general limit.
- **Accounting fixes found by the 100-seed validation:** the pool never reached the coverage reserve; the reserve could pick a
  model too big for the smallest slot; the Type ledger could not serve the first group of a map that starts above its cap.
  A coverage witness (the fewest models that keep every participant servable) replaced the reserve of restricted pools;
  slots no pool model can replace join the baseline. The retry bound (3) was not changed.
- **Errors:** structural problems and, at replacement chance 100%, a map whose proven-minimal cover cannot fit even with the
  grace (`map-infeasible`) raise the non-retryable `ENEMY_PLACEMENT_CUSTOM_POOL_INVALID`; a participation draw that does not fit is the
  ordinary `ENEMY_PLACEMENT_INFEASIBLE` (at most 3 map attempts). No percentage or size heuristic rejects pools.
- **Catalog sweep (100 seeds x 18 maps, many pools):** A, B, C, E, N 100/100 in every tested configuration; D at "anywhere"
  100/100, D at "fits" 100% refused or served exactly where provable; 0 fit / Prevent-same / pool-membership / cap violations;
  the grace was used only on Parish and Lost Izalith and ended at 31 models; no baseline above 30 was increased.
- **Real format (Items + Enemies + Fog + bosses):** 50 seeds in 5 pool configurations + 3 full proofs: all pass, 0 merge
  conflicts, same 15 overlay events, `verify-skips` 0 failures, live installation unchanged.
- **Proofs:** `permutation-v1` unchanged (24 hashes, package files of combined-only and combined + Fog runs); the full pool
  equals Part C1 (synthetic pins and 700 real-catalog outputs, same `classTableHash` and retry counts).
- **Parish risk unchanged** (32-33-model baselines of 10.3 are separate and not worsened).
- **Tests:** backend 282 (281 pass, 1 skipped); new `enemyCustomPool.test.mjs` (28 tests); typecheck and desktop build pass.

**Enemy placement Part C1: Type replacement for regular enemies (2026-10-05; contracts 0.11.0, backend 0.27.0, desktop 0.14.0).**
`sampling-v1` gains the legacy Type replacement (**FULL** for regular enemies: disabled = legacy default, enabled, enabled
except roaming bosses = enabled until boss sources exist). The group is the original model within a map; it is decided once
(replacement chance, difficulty class, candidate) from its own stream `type:<map>:<model>` (attempt-aware), every member
slot gets the same replacement and draws only its variant; the candidate fits every member and differs from the
other groups of the map. The model budget is now reference counted for groups (`ModelLedger`: a replaced group frees its
original model). Presets are version 8 (1-7 migrate to `permutation-v1` with Type replacement disabled). Details: model
document 10.4. Patch `0009`. Custom pool (C2) is not started; the candidate pool is an injectable boundary.

- **Measured conflict and decision inside the task:** with strict legacy injectivity 93 of 100 seeds failed at 100% chance
  (the Parish: 15-16 fixed + 17 groups = 32 models, cap 30, deterministic, retries cannot help). Injectivity is now the last
  rung to yield (`shared model`, about 1.6 groups per seed at 100%, 0.01 at 60%, 0 at 25%); fit, budget and fixed entities
  are never relaxed. The retry budget (3) was not changed.
- **Proofs:** `permutation-v1` unchanged (24 hashes; 56/56 and 73/73 package files); with Type replacement off the output
  equals Part B (32 synthetic pins, and 700 real-catalog outputs with identical `classTableHash` and retry counts).
- **Catalog sweep:** 10 variants x 100 seeds, 0 final failures, 0 fit / Prevent-same / cap violations, retry pressure
  at or below Part B. **Real format:** 50 seeds (Items + Enemies + Fog + bosses) + 3 full proofs: all pass, 0 merge
  conflicts, same 15 overlay events, `verify-skips` 0 failures.
- **Parish risk unchanged** (not solved here): with Type replacement the Parish ends at 28-32 models; seeds `parish-26` (31),
  `parish-1` (32), `parish-11`/`parish-34` (map retry) in 10.4.
- **Tests:** backend 253 (252 pass, 1 skipped); new `enemyTypeReplacement.test.mjs` (24 tests); typecheck and desktop build pass.

**Enemy placement Part B: difficulty and map-local retries for regular enemies (2026-10-05; contracts 0.10.0, backend 0.26.0, desktop 0.13.0).**
`sampling-v1` gains Difficulty mode (curve, fully random, and both easy-Asylum modes: legacy default random +
easy Asylum) and Difficulty strictness (strict, a bit loose, very loose), both **FULL** for regular enemies. Classes are
derived by DS1TR (`regular-class-v2`: map progression tier and HP rank, in `classTableHash`), not copied; strictness
tables and the Easy Asylum cap are authored. A map that cannot be placed is replanned alone with attempt streams
(`attempt:<n>:slot:<id>`, at most 3 attempts; attempt 0 equals Part A), so the former whole-run retry for
`ENEMY_PLACEMENT_INFEASIBLE` is now almost never needed. Presets are version 7 (1-6 migrate to `permutation-v1` with
neutral difficulty). Details, eligibility matrix, filtering order and results: model document 10.3. Patch `0008`.

- **Proofs:** `permutation-v1` unchanged (24 hashes; 56/56 and 73/73 package files); 24 Part A synthetic hashes
  identical; real catalog: of 700 Part A outputs 681 are identical and the other 19 (the Part A first-attempt failures) are now solved by a map retry; none differs.
- **Catalog sweep:** 13 variants x 100 seeds: 0 final failures, 0 sampler overflows, 0 fit / Prevent-same / Easy
  Asylum violations. **Real format:** 50 seeds (Items + Enemies + Fog + bosses) + 3 full proofs incl. retried Parish
  maps: all pass, 0 merge conflicts, same 15 overlay events, `verify-skips` 0 failures.
- **Parish risk unchanged:** 31-33 models are reproducible with `parish-12` (31), `parish-11` (32), `parish-28`
  and `parish-92` (33) (config in 10.3); not tested in the game.
- **Tests:** backend 228 (227 pass, 1 skipped); new `enemyDifficulty.test.mjs` (18 tests); typecheck and desktop build pass.

**Enemy placement Part A: `sampling-v1` for regular enemy slots (2026-10-05; contracts 0.9.0, backend 0.25.0, desktop 0.12.0).**
`sampling-v1` is implemented and opt-in (UI: "Legacy-style sampling"); `permutation-v1` stays the default and its
output is unchanged (24 placement hashes; 56/56 and 73/73 package files). It samples regular enemy slots only;
bosses, units and NPCs are planned as before. Controls: Replacement chance (**FULL**, 0-100), Normal enemy
replacement (`none`, `normals`: PARTIAL), Placement fit (**FULL** for regular slots, 0 violations), Prevent same
(FULL). Presets are version 6 (1-5 migrate to `permutation-v1` with neutral settings). Engine:
`vendor/src/core/sampling.js` (patches `0006`, `0007`), class table `regular-size-v1` with `classTableHash`,
coverage reserve, fallback ladder, per-slot streams, slot-owned drops, summary/detail diagnostics.

- **Model budget (decided): non-worsening.** sampling-v1 uses a non-worsening model-budget policy. The normal target is 30 distinct models per map. If out-of-scope/fixed plans already require more than 30, that unavoidable baseline becomes the effective cap. The regular sampler may preserve or reduce that overflow but may not increase it. Details: model document 10.2, `docs/DECISIONS.md`.
- **Catalog validation:** 100 seeds x 17 variants (0/25/60/90/100% x fits/anywhere/Prevent same): 0 sampler
  overflows, 0 fit violations, 0 Prevent-same violations, deterministic. With `fits` at 25%/60% a first attempt
  fails in about 9%/5% of seeds with the retryable `ENEMY_PLACEMENT_INFEASIBLE` (zero headroom in the Parish).
- **Real-format validation:** 55 seeds (100%, 60%, 25%, Prevent same, mode `none`) through the full pipeline with
  Fog and bosses: 55/55 generated, 0 merge conflicts, boss overlay unchanged (15 events), `verify-skips` 0
  failures, byte-identical reruns, live install untouched.
- **Known risk:** the Parish can end at 32-33 models (baseline) when vanilla regular models are kept; not tested in-game.
- **Tests:** backend 210 (209 pass, 1 skipped); `enemySampling.test.mjs` (34 tests), preset v1-v6, mapper,
  bridge and pipeline classification tests; root typecheck and desktop build pass.

**Enemy placement Part 0: infrastructure only (2026-10-05; backend 0.23.0, contracts 0.8.0, desktop 0.11.0).**
Prepares the contract, backend, engine and tests for the future `sampling-v1` placement algorithm without
changing any placement. `permutation-v1` remains the default and the only algorithm that runs; the sampler is
**not implemented**, and selecting `sampling-v1` is refused with `ENEMY_PLACEMENT_ALGORITHM_UNAVAILABLE` at
validation, mapper, bridge and engine level (never a silent fallback). Presets are version 5
(`enemies.placement.algorithm`); versions 1 to 4 migrate to `permutation-v1`. Engine: new
`vendor/src/core/placement.js` (patch `0005`, listed in `UPSTREAM_PIN.md` and the module-set test), the config
key `enemyPlacementAlgorithm`, the dispatch `planExtractedEnemies`, per-slot RNG substreams
(`enemy-placement-v1`, `slot:<id>`), `ModelBudget` (cap 30, no per-map exception), diagnostics and
drop-ownership helpers. Model document: section 10.1.

- **Unchanged output (proof):** 24 placement hashes identical; two combined-only packages identical in all 56
  non-metadata files and the combined + Fog package identical in all 73 (metadata files embed the temporary
  path and gain only the new fields). `RANDOMIZER_VERSION` 0.5.66 and FogHost 0.5.0 are untouched; the
  portable EXE was not rebuilt.
- **Model budget:** checked on the real catalog; vanilla maximum 28 distinct models, none above 30, so the
  safety-first cap of 30 rejects no vanilla map.
- **Known and unchanged:** `permutation-v1` with Enemy scaling `vanilla` still duplicates single-owner
  equipment drops (model document 9.1); `sampling-v1` must always create a scaled row.
- **Tests:** backend 168 (167 pass, 1 skipped), including the new `enemyPlacementInfrastructure.test.mjs`
  (gating, RNG substreams, budget, diagnostics, drop ownership, permutation untouched), preset v1-v5 migration,
  mapper and bridge gating; root typecheck and desktop build pass.

**Enemy placement design (2026-10-05).** `docs/ENEMY_PLACEMENT_MODEL.md` reconstructs the legacy Enemy
Randomizer's per-slot placement model, documents the current permutation engine, compares four
architectures and fixes the target: a new `sampling-v1` planner beside the frozen `permutation-v1`
(`docs/DECISIONS.md`), with an incremental plan (batches 0, A-G) for Replacement chance, the replacement
modes, Boss chance, Placement fit, Difficulty mode and strictness, Type replacement, and the options that
build on them. **No runtime behavior, default, preset, FogHost code or packaging changed.**

- **Prototype** (`engines/combined/prototypes/enemy-placement-sampler.mjs`, scratch, not packaged: the packager
  copies only `engines/combined/vendor/src`): regular-enemy sampler on the real catalog, 1,703 slots, 40 seeds
  per variant, every run repeated for determinism. With a coverage reserve: 0 fit violations, 0 budget errors,
  0 non-deterministic runs, 6-8 ms per seed. Without it: 0.13% of placements end above their size class.
  Curve adherence inside a full model set is 30-31% under the literal legacy rule and 72-77% with the
  documented refinement.
- **Finding (current engine, not fixed):** with Enemy scaling `vanilla` and drops not randomized,
  `permutation-v1` duplicates single-owner equipment drops in 95 of 100 seeds (92 from the Titanite Demon
  group's Titanite Catch Pole; the rest from archetype-duplicated bosses: Pinwheel's masks, Taurus's axe,
  Super Ornstein's ring, Capra's weapon), because placements without a scaled row keep the replacement's own
  drops. Gwyn nerf and Second Gargoyle add about 0.05-0.10 lots per seed. The default `area` scaling shows none
  (0 of 100). None of FogMod's 27 tracked items is reachable through an NpcParam drop lot, so there is no Fog
  or progression impact. The new design makes "drops follow the slot" a rule (model document 6.9).
- **Derived classes** versus the legacy ones as a yardstick: size rank correlation 0.74 (79 of 82 within one
  class), difficulty 0.58 (73 of 82 within two).
- **Open product questions** are listed in section 13 of the model document (default algorithm, model budget
  definition, difficulty overrides, boss scaling, NPC allowlist).
- **Verification:** unchanged runtime, so no new runtime tests were needed; the prototype is not part of
  `npm test`. The earlier backend (152), FogHost (74), typecheck and desktop-build results stand.

**Replace second Gargoyle (2026-10-05; backend 0.22.0, contracts 0.7.0, desktop 0.10.0).**
The option now follows the legacy Enemy Randomizer: legacy default Replace; the second Bell Gargoyle
(`m10_01_00_00:c5350_0001`) is replaced by an independently drawn boss, or left alone with Do not
replace. A third value, Single boss, is the earlier DS1TR behavior and exists only so older presets
reproduce their output. Semantics: `docs/FEATURE_PARITY.md` 6a; policy: `docs/DECISIONS.md`;
patch `engines/combined/vendor/patches/0004-legacy-parity-second-gargoyle.patch`. Presets are version 4
(versions 1 to 3 migrate to Single boss). Parity is now 29 FULL of 54.

- **No FogHost change (FogHost stays 0.5.0).** The Batch 1 stop was based on a wrong premise: FogMod makes
  no edit of its own to events `11015396` and `11015382` (it copies the game directory's instructions
  into them), so the normal merge passes the combined forms through. The 15-event boss overlay is
  unchanged. Instruction-level comparison: `docs/FOGHOST_INTEGRATION.md`, "Second Gargoyle events".
- **FogHost tests:** 74/74 (68 existing + 6 new), run with a manually compiled test assembly because no
  .NET SDK is installed: pass-through of both events without the overlay, hold / 60% / release order,
  exact 15-event overlay set, five divergent FogMod forms refused (added control flow, missing anchor,
  duplicate anchor, added parameter, changed threshold), vanilla forms merge to nothing, and a real FogMod
  run writes both legacy forms out unchanged.
- **Engine checks (real catalog, in-process):** over 40 seeds Replace drew 16 distinct bosses, was
  deterministic, produced no duplicate slot, entity or scaled-NpcParam ids, kept the Parish model count
  at most 30, never drew a Bell Gargoyle, linked unit, excluded Gwyn or (with Chaos on) Pinwheel, left the
  third body and second tail disabled, and added no forced combat activation. Keep produced no placement for
  the body or its tail. Single boss (the engine default) leaves the 24 baseline placement hashes identical.
- **Real `patch-enemies` / `verify-skips`:** Replace, Keep and Single boss accepted, 0 skip mismatches.
  Event `11015396` with Replace holds the body (AI off, invincible), waits for 1010800 at 60%, releases
  it and renames the boss bar; with Keep it is byte-identical to vanilla.
- **Proof run** (generate, byte-identical rerun, activate, restore): all pass, and events `11015396`
  and `11015382` in the final Fog package are identical to the combined package's. Live install untouched.
- **Fog sweeps** (Items + Enemies + Bosses + Fog, live install unchanged, `verify-skips` on every attempt):

  | Option | Seeds | Success | Merge conflicts | Key-item retries | Skip checks | Mismatches |
  |---|---|---|---|---|---|---|
  | Replace | 20 | 20 | 0 | 0 of 20 seeds | 20 | 0 |
  | Do not replace | 8 | 8 | 0 | 2 of 8 seeds | 10 | 0 |
  | Single boss (regression) | 8 | 8 | 0 | 0 of 8 seeds | 8 | 0 |

  Boss overlays stayed on the 15 known events; neither Gargoyle event appears under merges or overlays.
- **Tests:** backend 152 passed, 0 failed, 1 skipped (needs a user Fog data root); root typecheck clean;
  desktop build passed. The portable EXE was not rebuilt.
- **Residual risk:** whether each portable boss's AI wakes correctly from the vanilla release (`set_ai(on)`,
  plus the combined engine's usual wake-up rows) cannot be checked without running the game.

**Legacy parity Batch 2 (2026-10-05; backend 0.21.0, contracts 0.6.0, desktop 0.9.0).**
Soul items (Shuffled and Replaced), Starting items, Pinwheel Chaos and Gwyn nerf are functional end
to end with their legacy defaults (soul items shuffled, starting items Shield + 1H/2H, Pinwheel Chaos
off, Gwyn nerf Medium). Semantics, deviations and legacy references: `docs/FEATURE_PARITY.md` 6b;
policy: `docs/DECISIONS.md`; patch: `engines/combined/vendor/patches/0003-legacy-parity-batch-2.patch`.
Presets are now version 3 (versions 1 and 2 migrate to the behavior-preserving values).

- **Not implemented:** Soul items *Transposed* (boss souls are in none of the catalog's pools; shown
  as a disabled choice), Replace second Gargoyle (still blocked, see Batch 1) and the hintsheet.
- **Include DLC was a dead control** (found by the trace: no backend mapping, no engine reader, no
  FogMod switch). The backend now rejects `includeDlc: false`; the UI shows it as a disabled planned
  control. A real implementation is medium work and cannot cover Fog.
- **A bug the Fog sweep caught:** a first version of the Replaced-souls pool included the unique
  Peculiar Doll, producing `Item peculiar_doll found in both ...` (FogMod tracks 27 key items by id)
  in 10 of 10 seeds. The pool now only holds goods that occur in at least two lots; none of the
  pool's 31 goods is among FogMod's key items.
- **Engine defaults unchanged:** the 24 Batch 1 placement hashes are still identical.
- **Real-catalog checks (in-process):** Replaced souls removed all 3380 lesser souls over the runs and
  kept Fire Keeper Souls; shield starting modes gave shields in every class with unique pickups and
  no assignment failures over 180 seeds per mode; Gwyn appears in about 18% (strong) and 40%
  (medium) of 100 seeds; Pinwheel Chaos replaced exactly the 14 clones with the Catacombs model count
  at most 30 and the main Pinwheel untouched.
- **Real `patch-enemies` / `verify-skips`** (live install, scratch output): all options accepted,
  0 skip mismatches. Pinwheel Chaos edits fewer events in `m13_00` than the default
  (`11305392/396/398/250` are no longer edited); `11305100` is never edited.
- **Fog sweeps** (live install unchanged): product defaults 20/20 (0 conflicts, 21 skip checks, 0
  mismatches, 1 retry in 21 attempts); every Batch 1 and Batch 2 option non-default 12/12 (0
  conflicts, 15 skip checks, 0 mismatches, 2 seeds needed a combined retry). Boss overlays stayed on
  the 15 whitelisted events.
- **Tests:** backend 144 passed, 0 failed, 1 skipped (needs a user Fog data root); new engine tests
  cover every option on synthetic catalogs; root typecheck clean; desktop build passed. The portable
  EXE was not rebuilt.
- **Remaining:** see the gaps in `docs/FEATURE_PARITY.md` section 6.

**Legacy parity Batch 1 (2026-10-05; backend 0.20.0, contracts 0.5.0, desktop 0.8.0).**
Four legacy options are now functional end to end, each with its original legacy default:
Fashion Souls (on), Replace mimics (on), Replace respawning mosquitoes (on) and Prevent same
enemy (off). The vendored core was extended (`patches/0002-legacy-parity-batch-1.patch`);
semantics, deviations and the legacy source references are in `docs/FEATURE_PARITY.md`
section 6a. Presets are now version 2; version 1 presets migrate with the legacy defaults.

- **Not implemented:** Replace second Gargoyle (stop condition: it would edit events
  `11015382` and `11015396`, which FogMod rewrites and which are outside the 15-event boss
  overlay whitelist) and the hintsheet (it reports shuffled key locations, which DS1TR does
  not produce). Both remain documented as UI-only / partial. The portable EXE was not rebuilt.
- **Default output unchanged:** 24 placement hashes (three configurations x eight seeds) from
  the real-format catalog are identical before and after the change.
- **Real-catalog checks (in-process, 60 seeds):** prevent-same left 0 same-model regular
  placements (about 47 per seed before) with at most 30 models per map and deterministic
  output; excluded mimic and mosquito slots were never placed; with Fashion Souls off, all 31
  regular armor homes held a complete, distinct vanilla set in each of 40 seeds.
- **Targeted Bosses + Fog sweep** (5 seeds, mimics off, mosquitoes off, prevent-same on,
  Fashion Souls off): 5/5 succeeded; 0 merge conflicts; boss overlays applied only to the 15
  whitelisted events; 9 combined-package skip checks, 0 mismatches; no Fog/combined event
  mismatches; live installation unchanged. 3 of 5 seeds needed a combined key-item retry
  (4 of 9 attempts), within the range recorded earlier (10 of 50); none exhausted the budget.
  No full 40-seed sweep was run because defaults are unchanged.
- **Tests:** backend 124 passed, 0 failed, 1 skipped (needs a user Fog data root); new
  `combinedLegacyParity.test.mjs` covers the engine on synthetic catalogs (no game data is
  committed); root typecheck clean; desktop build passed. Two runs immediately after the
  sweep hit the integration test's 10 s server-start timeout; four later runs were clean.
- **Remaining:** see the engine gaps in `docs/FEATURE_PARITY.md` section 6; the next batch
  should be the A-B items (Soul items, Starting items, Pinwheel Chaos, Gwyn nerf).

**Feature-parity audit and settings presets (2026-10-05).** `docs/FEATURE_PARITY.md` audits
54 original options (Item 11, Enemy 27, FogMod 16) plus 16 combined-engine native options.
FogMod parity is complete. 21 original options are FULL, 30 are UI-only placeholders that
need new engine behavior, 1 is partial (hintsheet), 1 is intentionally unsupported (PTDE)
and 1 is a duplicate (copy enemy placement). The vendored combined engine reads none of the
legacy Item/Enemy options, so no `PLANNED EXTENSION` control became functional and none was
faked.

- **Newly wired:** settings preset import/export (`/api/preset/*`, backend 0.19.0, contracts
  0.4.0, desktop 0.7.0) and a "Restore default settings" button.
- **Verification:** root typecheck clean; backend tests 110 passed, 1 skipped (needs a user
  Fog data root); desktop build passed. No engine or real-data sweeps were run because no
  engine behavior changed.
- **Remaining:** engine gaps G1-G23 in `docs/FEATURE_PARITY.md`, classed A/B/C by effort and
  Fog risk. The portable executable has not been rebuilt for desktop 0.7.0.

**Windows desktop packaging (2026-09-29):** Electron now starts and stops the backend,
resolves bundled runtime files, stores mutable data outside the app directory, and
offers a FogMod data-root picker. Desktop 0.6.1 and backend 0.18.0. A portable x64
artifact is built at `apps/desktop/release/DS1-Triple-Randomizer-0.6.1-x64.exe`.
It bundles DsrDataTool, FogHost, the combined JS core and license notices; FogMod's
game-derived DS1R data is excluded. See `docs/DESKTOP_PACKAGING.md` for the layout,
build command and .NET 8 runtime prerequisite. Packaged-runtime API/tool smoke checks
passed on staging data. The final portable executable launched outside the restricted
sandbox: the renderer showed `Backend online` and first-run DSR/Fog guidance; health
returned 200 with backend 0.18.0; a missing DSR path returned an explicit problem;
the plan reported the combined engine and FogHost ready. Closing the window stopped
the portable wrapper, Electron main process and backend child. The sandboxed preload
had to compile as CommonJS (`preload.cts`); desktop 0.6.1 includes that fix. No public
GPL fork or release tag exists yet.

- Verification: root typecheck clean; backend tests 108 passed, 1 skipped (requires a
  user Fog data root); desktop, backend, DsrDataTool and FogHost builds passed;
  `package:win` completed; production-dependency audit found 0 advisories.
- Portable smoke: 0.6.1 executable launched from `release/`, renderer preload
  connected, backend health returned 200, missing DSR returned
  `DarkSoulsRemastered.exe not found.`, both packaged tools were reported ready,
  first-run DSR/Fog guidance was visible, and normal window close ended the wrapper,
  Electron main and backend child. Bundled DsrDataTool and FogHost executables ran
  and printed their usage messages. A staged-data run without a Fog root returned
  `FOG_PREREQUISITES_MISSING` before randomization. No live game files were touched.
- Release prerequisites: install .NET 8 runtime on the user machine; supply FogMod
  DS1R data locally; create the public GPL corresponding-source fork and matching
  release tag. Code signing and a custom icon are not configured.


**Boss randomization + Fog works (FogHost 0.5.0, backend 0.17.0, desktop 0.5.0,
2026-09-29).** The `FOG_BOSS_RANDOMIZATION_UNSUPPORTED` rejection is removed, and bosses
are on by default again.

- **Mechanism.** A whitelisted boss-event overlay: FogMod's event is the control-flow base,
  and the combined engine's known boss mutations are re-applied by content. It covers the
  15 boss events both engines edit. Details: `docs/FOGHOST_INTEGRATION.md`,
  `docs/DECISIONS.md`.
- **Also:**
  - FogMod patch 8 (Asylum Demon removal keeps skips consistent);
  - merge refinements: unambiguous-result alignments, skip range = covered lines, and
    event-0 initialization removal;
  - refused events log their base, combined and FogMod versions.
- **Verification:**
  - FogHost 68/68;
  - backend 109/109;
  - typecheck clean;
  - Items + Enemies + Bosses + Fog 40/40 (no conflicts, invariants pass, all skip checks
    clean);
  - 3 full proofs with byte-identical rerun and activation/restore;
  - regressions: Items + Enemies + Fog 5/5 and Items + Fog 5/5.
- **Remaining:**
  - the key-item combined-retry rate with bosses + Fog is 10 of 50 attempts, and no seed
    has exhausted the budget, so the budget is unchanged;
  - the overlay whitelist is fixed to the 15 measured events, so any other boss event
    edited by both engines stays a `FOG_MERGE_CONFLICT`;
  - the FogHost and DsrDataTool test consoles run outside `npm test`;
  - there is no public GPL fork yet;
  - desktop packaging has not started.

FogHost 0.3.1 (2026-09-29): FogMod's boss-trigger rewrite now keeps enclosing DS1 SKIP
counts consistent (vendored patch 7, `tools/fog-host/src/SkipRanges.cs`).

- **Verification:**
  - FogHost self-tests 52/52, including 5 new ones;
  - each of the 11 previously broken FogMod-only events (`11015393`, `11205383`,
    `11215002/3/12/13`, `11405393`, `11415343/383`, `11505393`, `11515393`) checked
    explicitly: 0 mismatches.
- **40-seed sweeps** (live install unchanged):
  - Items + Enemies + Fog 40/40;
  - Items + Fog 40/40.

  Neither had merge conflicts or skip mismatches, in combined packages or in final Fog
  packages (checked against FogMod's templates). Key-item retries are unchanged: 7 of 47
  and 8 of 48 attempts, and no seed exhausted the budget.
- **Remaining:**
  - bosses + Fog is still rejected;
  - the Asylum `11810310` FogMod removal is not skip-adjusted, but it runs only for
    bosses + Fog;
  - the FogHost and DsrDataTool test consoles run outside `npm test`;
  - there is no public GPL fork yet.

FogHost 0.3.0 and backend 0.16.2 (2026-09-29). **Items + Enemies + Fog works on real-format
data: 40/40 seeds.**

- **Changes:**
  - derived SKIP-count adjustments are accepted by the merge under strict conditions;
  - the Fog bridge now reads `randomizer.json` `placements` (the preserved-row list had
    been empty in production);
  - the model-declaration invariant false positive is fixed.
- **Verification:**
  - FogHost self-tests 47/47;
  - DsrDataTool tests 14/14;
  - backend 109/109 with the data root;
  - typecheck clean.
- **Sweep** (`fogHostE2e.mjs`, 40 seeds; live install unchanged):
  - 40/40 succeed, with post-write invariants passing;
  - 0 merge conflicts;
  - combined `verify-skips` 47/47;
  - final Fog packages have 0 skip mismatches in combined or merged events;
  - key items fell outside annotated lots on 7 of 47 attempts (5 seeds retried, none
    exhausted).
- **Remaining:**
  - 11 FogMod-only boss-trigger events have skip ranges broken by stock FogMod's own
    runtime rewrite. This is an upstream observation, not fixed here.
  - Bosses + Fog is still rejected.
  - The FogHost and DsrDataTool test consoles run outside `npm test`.
  - There is no public GPL fork yet.

DsrDataTool skip-count fix (2026-09-28; backend 0.16.1; user-authorized local vendored
modification). The combined engine now keeps DS1 "skip N lines" counts consistent when it
removes or inserts event instructions. Details: `docs/DECISIONS.md`.

- **Tests:**
  - DsrDataTool tests 14/14 (`engines/combined/tests/DsrDataTool.Tests`);
  - FogHost 37/37;
  - backend 108/108;
  - typecheck clean.
- **Real-format 40-seed sweeps**, with every combined package checked by `verify-skips`
  (live install unchanged):

  | Configuration | Result |
  |---|---|
  | Combined-only, Items + Enemies + Bosses | **40/40**; 40/40 packages with 0 skip mismatches (about 134 skips adjusted per package) |
  | Items + Fog | **40/40**; 48/48 skip checks pass; key-item retries on 8 of 48 attempts |
  | Items + Enemies + Fog | **0/40**; 47/47 skip checks pass (38 skips adjusted per package) |

  The Items + Enemies + Fog failures are FogHost merge refusals, not engine errors:
  - `11505392`: rule 4, because the combined engine now correctly changes a SKIP count
    (40 seeds);
  - `11600400`: the adjacency rule (39 seeds).
- **Open decision:** whether rule 4 may accept a skip-count change that is exactly
  explained by the same side's own edits inside that range.

FogHost 0.2.0 (2026-09-28): instruction-level EMEVD merge (user option B), a FogMod
scaling crash fix (patch 6), and boss randomization off by default on the desktop
(desktop 0.4.1).

- **Merge policy:** `docs/FOGHOST_INTEGRATION.md` rule 3 and `docs/DECISIONS.md`.
- **Verification:**
  - FogHost self-tests 37/37 (15 new merge tests, including the `11505392` pattern);
  - backend 108/108;
  - root typecheck clean.
- **Real-format sweeps** (`fogHostE2e.mjs`, `DS1TR_E2E_SWEEP=40`; live install
  unchanged):

  | Configuration | Result |
  |---|---|
  | Items + Fog | **40/40**. Key items fell outside annotated lots on 8 of 48 combined attempts (16.7%); 6 of 40 seeds needed a combined retry; none exhausted the budget. |
  | Items + regular enemies + Fog | **0/40**. 39 are `FOG_MERGE_CONFLICT`: `m15_00_00_00:11505392` in 39 seeds and `m16_00_00_00:11600400` in 38. `m15_00_00_00:11500001` merged at instruction level in 39 seeds. Key items fell outside annotated lots on 7 of 47 attempts (14.9%); 5 seeds needed a combined retry. One transient `DATA_TOOL_FAILED` did not reproduce on rerun. |

  Before patch 6, 11 of 40 enemy seeds crashed with `FOG_ENGINE_FAILED`.
- **Blocker:** both remaining conflicts are caused by the combined engine.
  `DsrDataTool.RemoveEventInstruction` deletes instructions inside SKIP ranges without
  adjusting the line count. One package had 38 such skips in 21 events, and this
  affects combined-only packages too. FogHost refuses to merge them by design. Fixing it
  needs a change to the vendored `DsrDataTool`, which is a user decision.

FogHost v1 (2026-09-28): `tools/fog-host` (FogHost 0.1.0, .NET 8) is built and verified;
`@ds1tr/backend` is 0.16.0.

- **Engine.** FogMod is re-pinned to `6e6dc78`, because `28711c3` cannot run DS1R. The
  host uses SoulsIds `e31a6fd` and `JuicerMV.SoulsFormats` 0.1.3. `GameDataWriter.cs`
  carries a documented patch set: API port, no backups, deferred writes, preserved
  NpcParam rows, and an EMEVD merge hook.
- **Host behavior:**
  - the schema-v2 contract is unchanged;
  - DS1R only, with `dryRun` and `write` modes, and writes only to staging;
  - deterministic output, SHA-256 output list;
  - three-way EMEVD merge;
  - in-memory and post-write invariants;
  - typed failures.
- **Data root.** The FogMod data root is supplied by the user (`DS1TR_FOG_DATA_ROOT`),
  never bundled. It is verified against a 59-file SHA-256 manifest.
- **Backend changes:**
  - a new default `getFogPrerequisites` that receives the Fog language (fixes the
    staged `msg/<language>` file);
  - boss randomization + Fog is rejected with `FOG_BOSS_RANDOMIZATION_UNSUPPORTED`.
- **Verification:**
  - FogHost self-tests: 22/22 with a data root, 12 passed + 10 skipped without one;
  - backend `npm test`: 108/108;
  - root typecheck clean;
  - real-format proof `apps/backend/scripts/fogHostE2e.mjs`:
    - Items + Fog passes 7/7 seeds, including Fog package activation and restore on
      a temp copy (live install unchanged);
    - **regular enemies + Fog fails 5/5**: four seeds hit `FOG_MERGE_CONFLICT` on
      `m15_00_00_00` event `11505392` (both engines edit it), and one seed exhausted
      the key-item retries.
- **Remaining:**
  - enemies + Fog needs an instruction-level merge or a product rule (user
    decision);
  - the desktop default (bosses on, Fog on) is now rejected by design;
  - the FogHost self-tests are not part of `npm test`;
  - no public GPL fork yet.

  Details: `docs/FOGHOST_INTEGRATION.md`, "FogHost v1 implementation".

FogHost preparation (2026-09-28, docs only, no code): the implementation
handoff is `docs/FOGHOST_IMPLEMENTATION_CHECKLIST.md`. It covers:
- the exact pins: FogMod `28711c3`, SoulsIds `e31a6fd` (Apache-2.0, verified),
  and the SoulsFormats candidates;
- the 60-file FogMod data root;
- the project layout, build commands and test plan;
- the `GameDataWriter.cs` patch points.

A throwaway build probe (outside the repo) showed that the audited FogMod
pin `28711c3` cannot generate DS1R (upstream DS3 regression). FogMod
`6e6dc78` + SoulsIds `e31a6fd` + NuGet `JuicerMV.SoulsFormats` 0.1.3, with a
six-rule API port of `GameDataWriter.cs`, builds on net8.0 and runs a
deterministic DS1R dry run and write. Source reading closed two open design
items. FogMod never removes enemy
parts. FogMod `scale` skips non-vanilla NpcParam rows and re-points
`NPCParamID` to clone rows, so the Task 11 "composed scaling" rule and
invariants 1 and 3 need a user decision before the host is built. No plan
task builds FogHost yet.

Task 16 is the final end-to-end audit. `@ds1tr/backend` is 0.15.1.

Fixed:
- **Pristine snapshot omitted `paramdef/`.** The snapshot is the only
  generation source, but `managedRoots` lacked `paramdef`. Without
  `paramdef/paramdef.paramdefbnd.dcx`, DsrDataTool `scan` silently produces
  a catalog with no gifts, drop lots, world lots, starting classes or enemy
  metadata. `patch-enemies` then fails reading it. Task 8 missed this because
  its hand-built copy included `paramdef/`. `paramdef` is now a managed root,
  and a gameState test pins the read-set roots. No snapshots existed yet, so
  no migration is needed.
- `npm test` failed when run from `apps/backend` (npm's cwd). The API
  integration test resolved `apps/backend` from cwd, and Node 24 crashed
  natively on the failed spawn. It now resolves relative to the test file.
- Manifest `appVersion` and `/api/health` report 0.15.1.

Verified (2026-09-28):
- Backend `npm test`: 103/103.
- `apps/backend/scripts/releaseAuditE2e.mjs` (not part of `npm test`; needs
  the live install, built DsrDataTool and .NET 8) passed 18/18. The live
  install was only read. A temp reconstruction of its managed roots (legacy
  `.bak` moved over originals, as in Task 8) went through the production
  path with a temp state root:
  - `importPristine`: 198 files, including paramdef;
  - `generateRun`: combined Items + Enemies with all item options, bosses and
    area scaling, Fog off, 54 patched files including GameParam;
  - a second run with the same seed is byte-identical in `mod/`;
  - no write into the game during generation;
  - `activate`: state `active`, and a second activation is refused;
  - `restore`: the game matches the reconstruction and the pristine store
    still verifies;
  - the live install is byte-identical afterwards.
- Manifest: records the master seed, per-attempt derived seeds and results,
  combined engine version, validation, file hashes, snapshot binding and
  appVersion.
- Licensing: no legacy Python engine code and no FogMod sources are
  tracked. The only vendored code is `kellernz1/ds-randomizer`
  (GPL-3.0-only) with notices. SoulsFormats (GPL-3.0-only, NuGet) is noted in
  both notice files. No game data is tracked.
- Retries are bounded and deterministic, and are recorded per attempt (unit
  tests). Combined retries are exercised only on `GENERATION_FAILED`.

Not verified / release blockers (not fixed here; outside a correctness fix):
- **Fog is not functional.** FogHost is unbuilt and no data root exists.
  No planned task builds it (the Task 12 prerequisite has no numbered task),
  so Task 17's FogHost availability check cannot pass until one is added.
  Fog-enabled generation always returns `FOG_PREREQUISITES_MISSING`. The
  combined -> Fog bridge, Fog retries, the Fog package layout
  (`gameTreeRoot: ''`) and Fog activation have never run. When FogHost is
  built, its read set must fall within the snapshot roots, or staging fails
  closed. The desktop default config enables Fog, so a default run fails
  until then.
- **No in-app recovery from `modified`.** `/api/game/restore` does not expose
  `overwriteUnrecordedChanges`, and the desktop enables restore only for
  `active`/`interrupted`. A Steam file verification leaves stray files in
  managed roots, so the state stays `modified`.
- **No re-import after a game update.** `version-changed` refuses restore,
  and `importPristine` refuses with `SNAPSHOT_EXISTS`. The only way out is
  deleting the state directory by hand.
- Provenance remains "no legacy artifacts", not "proven vanilla" (no
  reference hashes). The real-data proof used reconstructed, not
  verified-vanilla, data.
- Distribution: a public GPL fork with source tags, and FogMod `dist/` data
  licensing, are unresolved (`docs/LICENSING.md`).
- `engines/item/README.md` and `engines/enemy/README.md` still describe
  legacy vendor probes that the backend no longer uses. These are docs only.

Task 15 completes the desktop controls for the supported combined and Fog
options. The run panel now shows the active game package, generation stage and
percentage, logs, failures, and a persistent generated-package summary. A
generated package can be activated only while the current settings still match
the settings used to generate it; changing options also clears a stale plan
preview. Empty seeds and a configuration with no enabled engine cannot start
generation. Desktop version 0.4.0. Desktop build and typecheck passed
(2026-09-28). Fog-enabled generation remains dependent on an unbuilt FogHost;
Task 16 owns the final end-to-end audit.

Task 14 connects the existing backend pipeline and game-state authority to
the desktop application. The backend exposes state, pristine import, streamed
generation, activation, and vanilla restore endpoints. The desktop sends the
typed configuration, displays progress/logs/errors and the generated package,
and enables activation or restore according to the reported game state. A
backend-owned run directory keeps workspace paths out of the renderer. The
new mutation routes reject ordinary foreign browser origins; packaged file
origin remains accepted. Backend 0.15.0, desktop and contracts 0.3.0.
Focused API integration (1/1), pipeline (4/4), backend/desktop builds and
desktop typecheck passed (2026-09-28). FogHost is still unbuilt, so Fog-enabled
generation reports `FOG_PREREQUISITES_MISSING` until that prerequisite exists.
Desktop packaging/startup and full UI polish remain later tasks.

Task 13 adds the single activation/restore authority in
`apps/backend/src/core/gameState.ts` (see `docs/DECISIONS.md`, "One
backend-owned activation/restore authority"). It covers the following:

- a hash-verified pristine snapshot import that refuses legacy `.bak` chains;
- state detection;
- journaled, atomic, verified activation of a generated package;
- automatic rollback;
- vanilla restore.

Destructive operations refuse unknown, stale or running-game states. The
snapshot is now the pipeline's trusted pristine source: `server.ts` injects
`getPristineSource`. The run manifest records `pristineSnapshotId` and
`gameTreeRoot`. No HTTP/IPC endpoints for import/activate/restore exist yet;
that wiring is Task 14. Reference vanilla hashes do not exist, so provenance
is "no legacy artifacts", not "proven vanilla". Backend `npm test` passed
102/102, including 15 focused authority tests (2026-09-28). `@ds1tr/backend`
is 0.14.0.

Task 12 wires the backend generation sequence in
`apps/backend/src/core/generationPipeline.ts`: DSR verification, a verified
pristine-source gate, combined generation in an isolated workspace, output
hash checks, Fog staging and bounded deterministic retries, final output
checks, a package manifest, and typed progress/log events. `/api/randomize`
accepts the generation request and can stream events with
`Accept: text/event-stream`. It never activates files into the game.

The default pristine-source and Fog-prerequisite providers intentionally
return typed `PRISTINE_IMPORT_REQUIRED` and `FOG_PREREQUISITES_MISSING`
failures. No backend pristine authority or built FogHost/data root exists yet;
supplying an arbitrary path is not proof of clean game data. The pipeline can
be exercised with trusted injected providers, but production generation
requires the two separately recorded prerequisite tasks in
`docs/AI_EXECUTION_PLAN.md`. Combined package checks currently cover the
shared patched files described by the bridge; Fog output checks cover files
declared in the host response. Focused pipeline tests and backend build and
typecheck passed (2026-09-28). `@ds1tr/backend` is 0.13.0.

Task 11 defined and implemented the backend side of the Combined -> Fog
compatibility bridge:

- `apps/backend/src/adapters/fogCompatibility.ts` (pure, no I/O):
  - `buildFogCompatibility` derives the schema-v2 `compatibility` object
    from `patch-manifest.json` and the placements file;
  - `fogReadSet` and `planFogStaging` plan the per-attempt staging and
    merge-base directories;
  - `decideFogRetry` is the bounded, deterministic retry table.
- `seeds.ts` gained `deriveAttemptSeeds`; attempt 0 equals `deriveSeeds`.
- `fogHostProcess.ts` moved to schema v2 and validates `compatibility`. It
  also accepts the new codes `FOG_MERGE_CONFLICT` and
  `FOG_COMPATIBILITY_VIOLATED`.

The host-side rules are specified in `docs/FOGHOST_INTEGRATION.md`
("Compatibility bridge"). They cover the three-way EMEVD merge, preserved
NpcParam rows, stock key-item handling and post-write invariants. Fog
scaling and combined scaling compose (decision in `docs/DECISIONS.md`).

Verification: backend tests 83/83 pass, including the build (2026-09-28).
`@ds1tr/backend` is 0.12.0.

Still open:
- the C# host is unbuilt, so none of the host rules is compiled or tested;
- boss randomization together with Fog is unproven (`11810310` conflict);
- the key-item retry rate is unmeasured;
- FogMod's `scale` mechanism is unread, so scaling composition is a
  hypothesis (open item 8).

Task 10 implemented the backend FogHost process adapter in
`apps/backend/src/adapters/fogHostProcess.ts`. It writes a typed schema-v1
request to a fresh JSON path, launches `FogHost.exe generate`, reads the
authoritative response, forwards structured progress and plain log text,
and reports host crashes and timeouts as non-retryable typed failures. It
rejects stale response paths and invalid request options before launch. The
Fog status probe now points to the planned `tools/fog-host` project and
executable. Seven focused tests, backend build, and backend typecheck passed
(2026-09-28). `@ds1tr/backend` is 0.11.0. The C# host is still unbuilt;
Task 11 owns compatibility inputs and Task 12 owns pipeline wiring.

Task 9 designed the FogHost integration (`docs/FOGHOST_INTEGRATION.md`;
decision in `docs/DECISIONS.md`). It is docs only: no code changed and there
is no version bump. The design is a console host that compiles FogMod's
engine sources at the audited commit `28711c3`, never FogMod's CLI (which
forces DS3) or WinForms. It forces DS1R and exchanges JSON request/response
files. FogMod writes DS1 output in place, so each attempt gets a fresh staging
directory, and the host cleans up FogMod's `.bak` files. Errors are typed and
retry-scoped (`combined` vs `fog`). The overlap analysis shows stock FogMod is
lossy on combined output:
- it replaces EMEVD and keeps only legacy-enemy-randomizer event IDs;
- it deletes the combined engine's scaled `NpcParam` rows;
- it finds key items only in annotated item lots.

FogHost therefore carries a minimal patch set in `GameDataWriter.cs` and
`ItemReader.cs`, and Task 11 defines the bridge inputs. Open items:
- no task builds or vendors the C# host yet;
- FogMod's `dist/` data is game-derived and its distribution is unresolved;
- the SoulsFormats/SoulsIds pins and SoulsIds' license are still to be checked.

Task 8 ran the combined Items + Enemies engine end to end for the first time:
typed request → config → vendored JS generator → real `DsrDataTool`
`scan`/`patch-enemies` → workspace package, via
`apps/backend/scripts/combinedEngineE2eProof.mjs` (harness commit
`75c214dc2656693b49c2861c39f3f2a7e6b8e7a8`; not part of `npm test`). The live Steam install is
legacy-modified (legacy item/enemy randomizers and FogMod applied in place);
against it `patch-enemies` correctly refuses (`DATA_TOOL_FAILED`, enemy model
declaration pruning), and the install stayed byte-identical. On a temp copy
of the tool's read set with the legacy `.bak` files restored, all 47 checks
passed (2026-09-28): generation completes, the package's 54 patched files
match `patch-manifest.json`, reruns are byte-identical apart from embedded
workspace paths and timestamps, real catalogs verify and reuse, failures are
typed and recoverable in the same workspace, and neither game directory
changed. This proves the pipeline on real-format data, not on verified
vanilla data. Findings handed to later tasks (up-front detection of
legacy-modified installs, partial seed directories after a failed patch,
missing dll reported as `DATA_TOOL_FAILED`, volatile JSON fields) are in
`docs/COMBINED_ENGINE_INTEGRATION.md` ("End-to-end generation proof").
No application code changed; `@ds1tr/backend` stays `0.10.0`.

Task 7 connected `CombinedRandomizerAdapter.generate()` to the existing
workspace-only execution bridge. It forwards the typed request and
progress/log events, returns the generated seed package directory on success,
and preserves typed bridge failures including retryability. Two focused
adapter tests passed; backend build and typecheck passed (2026-09-28).
`@ds1tr/backend` is `0.10.0`. Implementation commit:
`57d2f846ca362b91673ffcaf3ae025802e5efb64`. The adapter has not yet
run `DsrDataTool` against a real DSR installation (Task 8); generation is
not connected to activation.

Task 6 resolved the remaining combined-engine blockers that had to be fixed
before a real generation run can be attempted: the combined seed is now a
32-hex-character SHA-256 derivation of the master seed that always satisfies
upstream's charset (Blocker 2); `CombinedRandomizerRequest` gained
`generateSpoilerLog`, mapped straight through instead of pinned off
(Blocker 3); and a reused workspace catalog is verified file-by-file (size +
SHA-256) against the game directory before generation, failing with
`CATALOG_SOURCE_MISMATCH` and never rescanning automatically (Blocker 6).
Backend tests 66/66 pass and the full workspace typecheck is clean
(2026-09-28). `@ds1tr/backend` is `0.9.0`. Implementation commit:
`e2664164d1aa1131952e1ddb1a19a87d960198af`. The user confirmed the seed
derivation (option A); `ARCHITECTURE.md`, `source-analysis.md`, and
`CODEX_PROGRESS.md` now mark the earlier pass-through direction superseded.
Task 7 completed adapter wiring. Still open: a real `DsrDataTool` run
(Task 8), the public GPL fork.

Task 5 extended the focused combined bridge tests (commit
`abeb4c2f56ade130a39e4d42837bf333d586e3e0`); no production code changed.

## Backend adapters

- The minimal `CombinedRandomizerAdapter` boundary is defined for combined item
  and enemy generation requests, progress/log events, and typed results.
- The adapter delegates generation to the workspace-only execution bridge and
  maps its package directory and typed failures to the public adapter result.
- The adapter is not yet invoked by the application pipeline. When called, it
  delegates workspace generation to the bridge; activation remains separate.
- A pure, deterministic mapping layer converts combined requests to the
  upstream item/enemy configuration shape, applies parent `enabled` flags, and
  rejects requests with no enabled randomization category. Task 3 verified
  all required item/enemy combinations, parent gating, deterministic output,
  and the case where only safeguard options are selected. Six focused mapper
  tests and backend build/typecheck passed on 2026-09-28. No generation,
  filesystem, subprocess, or game access was added.
- A pure, deterministic workspace planner
  (`combinedRandomizerWorkspace.ts`) computes the catalog path, per-seed
  output directory, and `scan`/`patch-enemies` argument vectors for a
  generation run, and refuses to plan a workspace located inside the live
  game directory. It performs no filesystem I/O and never constructs
  `install`/`restore` arguments. See
  `docs/COMBINED_ENGINE_INTEGRATION.md` ("Workspace execution proof").
- `kellernz1/ds-randomizer` is selectively vendored (the files needed for
  `DsrDataTool.dll`, plus the minimal JavaScript generation core) and pinned
  at commit
  `f120efe0e95b957b7e76109868c3c9966e22720c` under
  `engines/combined/vendor/` (`UPSTREAM_PIN.md` has the full file list and
  update procedure). `DsrDataTool.dll` builds successfully from this
  vendor directory with a locally-installed .NET 8 SDK; see
  `docs/COMBINED_ENGINE_INTEGRATION.md` ("Vendored build proof") for the
  exact command and artifact path.
- `DsrDataToolExecutor` runs only the planner-provided `scan` and
  `patch-enemies` argument vectors through Node `child_process.spawn`, streams
  typed stdout/stderr log events, emits coarse process-status events, and
  returns typed success, process-failure, or spawn-failure results. It is not
  wired into the adapter or generation pipeline yet. Task 1's implementation
  is in commit `5402b447f3d53a1896ca59267fc5fe10461bc071`; its seven
  focused tests, backend build, and backend typecheck passed on 2026-09-27.
  The task remains blocked because Git could not create `.git/index.lock` to
  commit the task's plan/status update under the current filesystem policy.
- The upstream JavaScript generation core is vendored at the same pinned
  commit under `engines/combined/vendor/src/` — five files, the transitive
  closure of `generate()` and `writeOutput()`
  (`core/{config,generator,output,rng}.js`, `data/prototype-data.js`), with a
  closed import graph of Node builtins only. CLI, HTTP, Electron, share-link,
  catalog-loading, and game-detection modules are deliberately excluded.
- `combinedRandomizerCore.ts` is the backend's single loading boundary for
  that core: a computed dynamic `import()` of `file:` URLs resolved from
  `import.meta.url`, hand-written types for the six upstream exports (so the
  vendored bytes stay byte-identical), and typed `JS_CORE_MISSING` /
  `JS_CORE_INCOMPLETE` failures instead of thrown errors. It loads and
  shape-checks the core; it does not call `generate()` or `writeOutput()`
  yet. See `docs/COMBINED_ENGINE_INTEGRATION.md` ("JS core vendor proof").
- Vendored-file identity is verified by comparing Git blob object IDs against
  the pinned upstream commit, not by `diff`: `core.autocrlf` rewrites line
  endings on Windows checkout. All twelve vendored files verified; object IDs
  recorded in `engines/combined/vendor/UPSTREAM_PIN.md`.
- Documentation correction: upstream `validateConfig(config, { requireGame })`
  **returns** a `string[]` of errors and never throws. The earlier analysis
  said it throws; consumers must check the returned array.
- A minimal combined-engine execution bridge
  (`apps/backend/src/adapters/combinedRandomizerBridge.ts`,
  `executeCombinedGeneration`) now chains all five previously independent
  pieces into one internal path: typed request → pure config mapping → the
  vendored JS core (`normalizeConfig`/`validateConfig`/`generate`/
  `writeOutput`) → the pure workspace planner → the `DsrDataTool` executor
  (`scan` when the workspace has no catalog, then `patch-enemies`). It
  returns a typed success carrying the package directory, placements path,
  `patch-manifest.json` path, upstream version, placement hash, and seed, or
  one of fifteen documented failure codes (`CATALOG_SOURCE_MISMATCH` added
  by Task 6). Only `GENERATION_FAILED` is
  marked retryable. See `docs/COMBINED_ENGINE_INTEGRATION.md` ("Execution
  bridge proof") for the exact data flow.
- Generation is proven workspace-only against fixtures: 19 focused tests run
  the real vendored `generate()`/`writeOutput()` in a temporary workspace
  with a synthetic schema-17 catalog, faking only the `DsrDataTool` process
  layer. They assert a real package is produced with
  `dataStatus: "extracted"`, that the process layer receives the planner's
  exact `scan`/`patch-enemies` argument vectors and nothing else, that the
  placements file exists before `patch-enemies` is invoked, that a fixture
  game directory is byte-identical before and after a successful run, and
  that the same request twice yields the same placement hash. Backend tests
  54/54 pass; backend build and the full workspace typecheck are clean
  (2026-09-28).
- The bridge rejects `dataStatus !== "extracted"` before writing any file and
  before spawning any process, so integration Blocker 1's silent prototype
  fallback can no longer reach a package directory. It also pre-checks
  `catalog.schemaVersion !== 17` so an obsolete catalog reports
  `CATALOG_STALE` instead of an opaque generation error.
- The bridge plans the workspace from the **normalized** upstream seed rather
  than the raw request seed, because upstream derives its own
  `seed_<safeSeed>` package directory from the normalized value; planning
  from the raw value would point `--placements` at a file upstream never
  wrote. See `docs/DECISIONS.md`.
- Three upstream config keys are pinned by the bridge rather than inherited
  from `defaultConfig`: `generateSpoilerLog: false` (no request field exists —
  Blocker 3 — and the upstream default `true` would emit an unrequested
  spoiler file), plus `useExtractedData: true` and `dryRun: false`, both
  verified inert at the pinned commit (read nowhere in the vendored core or
  `DsrDataTool`).
- Fixed: `core/pipeline.ts`'s combined-engine probe pointed at
  `vendor/src/cli.js` and `vendor/DSR-Randomizer.exe`, neither of which
  exists or should, so engine status always reported the combined engine as
  missing. It now probes `vendor/src/core/generator.js` and the built
  `vendor/tools/DsrDataTool/bin/Release/net8.0/DsrDataTool.dll`, with a test
  asserting the combined engine reports `source` mode. The bridge itself
  never consults `ExternalAdapter`.
- Historical status at this checkpoint: the bridge had not yet executed the
  real `DsrDataTool` against a real Dark Souls installation. This was superseded
  on 2026-10-14 by the fresh packaged Nexus v3 generation against the clean QA
  DSR copy: the packaged backend completed the real Items + Enemies + Fog
  pipeline and produced a 73-file package; packaged Apply and Restore then
  returned all 73 managed paths to their pristine snapshot hashes. This is
  real pipeline evidence, beyond unit tests. Blockers 2, 3, and 6 were resolved
  by Task 6 (see `docs/COMBINED_ENGINE_INTEGRATION.md`, "Blocker resolution");
  the public GPL fork remains open.

## Fog offline reconstruction task — 2026-10-11

- Project-authored reconstruction was verified against the pinned FogMod
  reference using a clean local DSR copy: **174/174 modified EMEVD bodies**,
  **96/96 removed event IDs**, and semantic parity across all 18 event
  archives; 20 added events have project-authored builders/replacements.
- Talk reconstruction passed all **17/17 archives** and **178/178 scripts**;
  Layout reconstruction passed all **4/4 ParamDef layouts** and decoded and
  re-encoded all four GameParam tables. Fresh reruns were byte-deterministic:
  EMEVD 18/18, Talk 17/17, Layouts 4/4.
- The development-only root assembled from pristine game data and those
  reconstructions contains **58/59 required files**. The only missing file is
  `dist/fog.txt`. Its license scope is unresolved; see
  `docs/FOG_DATA_PROVENANCE.md`. No reference cache file or generated binary
  has been added to the repository.
- FogHost self-tests against the pinned reference root: **113 passed, 0
  failed, 0 skipped**. This validates the existing host and generated event
  builders with the reference root; it does not establish operation from a
  cold network-blocked start.
- The user declined contacting the FogMod maintainer and chose a project-owned
  independent equivalent for `fog.txt`. That equivalent has not been authored
  yet. The development root still contains the reference annotation solely as
  a comparison oracle; it is not a candidate product file.
- Old/new generation comparison passed **100/100 baseline seeds** and an
  additional **100/100 seeds across five option profiles**. Each compared 54
  output files; EMEVD and Talk were compared semantically, and other outputs by
  size/hash. Deterministic reruns passed for the baseline seeds and one sample
  in each of the five option profiles.
- A separate graph/progression comparison passed **100/100 seeds across five
  profiles**, including key-item area assignment, randomized connections and
  reachability. Each world had 131 graph areas, 27 key items, and no required
  areas left unreachable. Five profile samples were deterministic. These
  comparisons still use the same reference `fog.txt` in both roots and do not
  satisfy the independent-annotation parity gate.
- `FogReconstruction self-test` passed. Root `npm run typecheck` passed.
  Backend tests reported **577 passed, 1 failed, 2 skipped**; the isolated
  failure is `supportBundle.test.mjs`, where `os.userInfo()` returns Windows
  `uv_os_get_passwd: ENOMEM`. Desktop tests reported **121 passed, 1 failed**;
  the failure is the existing settings-inventory snapshot mismatch in
  `docs/SETTINGS_INVENTORY.json`. The desktop production build passed.
- The pinned progression verifier rejects the reconstructed root's changed
  reference hashes, as intended; production verification was not weakened.
  The production downloader and strict validation remain in place. The root is
  still **58/59 files**, missing the independent `dist/fog.txt`. Cold
  network-blocked generation, zero-fetch proof, standard SDK build, packaging,
  golden, release verifier and release gates therefore remain pending. No
  version bump, commit, push or release was made.

### Offline annotation continuation — area map membership

- The area inventory audit now applies the project-owned area-ID namespace
  policy to an explicit, ordered 131-ID project inventory and validates its
  identity/order against the comparison inventory. Every resolved map exists
  in the byte-verified pristine DSR map set, all compatibility projections are
  unique, `burg_*` maps to Parish, and unknown namespaces fail closed.
- This resolves only source-map membership. The Areas gate remains open:
  125 records still lack complete tags, scaling-base policy, or static graph
  semantics, so the audit remains U=125 and does not mark them complete.
- `FogReconstruction self-test` passed, including 29 area-audit assertions;
  the real-data audit against the clean DSR copy validated all 131 map
  memberships. No production provider, downloader, version, or release state
  changed.
- The audit now emits aggregate reference shape only (without field values):
  59 areas carry active tags (24 `boss`, 4 `optional`, 35 `trivial`), 9 have
  scaling bases, and 85 static links span 57 areas (38 conditioned links).
  This narrows the remaining graph reconstruction surface and does not import
  those annotations into project policy.
- A focused pristine-MSB pass found 9 name-marked transition candidates in
  Depths. Raw event matching associates the two CP1 regions with map event 0's
  generic initialization instruction; without schema-confirmed runtime use,
  those matches do not establish a logical endpoint or static edge. No edge
  was authored from these candidates.
- Added a development-only pristine boss-event evidence audit. It found 28
  `HandleBossDefeat` rows, 27 with a unique matching MSB enemy part; one
  New Londo event has no matching enemy part and remains unresolved. The audit
  writes only to an external report and assigns no area tags or edges.

### Offline annotation continuation — area classification policy

- Authored explicit project-owned classifications for all active Area tags:
  24 boss encounter areas are validated against their exact pristine
  `HandleBossDefeat` event and MSB enemy parts; 35 trivial connector areas and
  four optional branches use named project balancing rules, with every area
  checked against its verified DSR map owner. Optional and trivial overlap on
  four areas, matching their combined runtime roles.
- The external area audit resolves all 59 tag-bearing area identities
  (`boss=24`, `optional=4`, `trivial=35`) and, as a comparison-only check,
  reports **59/59 tag matches and 0 differences** without emitting reference
  field values. Overall Areas remain open:
  6 complete, 125 unresolved, `R=6/E=0/B=0/U=125`. The ten custom-start nodes
  still have 16 static links without independently established endpoints or
  conditions; the other 115 areas still need complete graph/scaling records.
- The clean DSR FogHost suite passed **117/117**. `FogReconstruction self-test`
  passed, including **30 area-audit assertions**. The audit report and oracle
  comparison remain outside the repository; no reference field values were
  imported into runtime policy.

### Offline annotation continuation — typed transition-gate evidence

- Added a development-only EMEVD/MSB audit for typed `IfPlayerHasItem`,
  `IfActionButton`, `IfActionButtonLineSegment`, event-flag and warp operations.
  It resolves parameterized event values per `InitializeEvent` call site and
  associates action IDs only through exact same-map MSB entity identity.
- On clean DSR it found **53 item-check observations**, **175 action-target
  observations**, and **13 call-site rows containing both an item check and an
  action target** across 17 maps. Three rows retain unresolved parameter
  values and are not used to infer policy.
- The known Crest-of-Artorias event resolves to item `Goods 2002` and its two
  Darkroot gate regions. Depths event `11000110` ties Blighttown Key `Goods
  2007` to object `o1309` / entity `1001200`; event `11000120` checks Sewer
  Chamber Key `Goods 2018`. These are transition/gate facts for later category
  assignment, not evidence of an `Area.To` edge. No area topology was inferred
  from them.
- `FogReconstruction self-test` passes with a known pristine Crest-item
  argument-layout fixture. The full EMEVD/MSB evidence JSON remains in the
  system temp directory and is not added to the repository.

### Offline annotation continuation — first static Area link

- Added one independently authored static route: `depths` to `depths_gaping`,
  tagged `hard` and without a condition. The project rationale is the
  hazardous same-map drop into the Gaping Dragon encounter; the destination
  resolves to the pristine boss-defeat event `11000001` and MSB enemy part
  `c5260_0000`. This is separate from the arena fog-gate Entrance and from the
  Depths key-door EMEVD observations. The existing Race+ skip whitelist
  continues to exclude this FogMod hard edge, preserving its current behavior.
- The area catalog now includes route endpoints and compares only consumed
  static-link tags. The comparison confirms the route's destination,
  condition, and active `hard` behavior; the record is classified R because
  the reference also carries an unconsumed `drop` label, which is not copied.
  Overall Areas move to 7 complete and 124 unresolved, `R=7/E=0/B=0/U=124`;
  all 59 project-owned tag identities still match the comparison inventory.
- Verification: FogHost build and data-backed tests pass **117/117** against
  the clean DSR copy; `FogReconstruction` build succeeds with 14 existing
  SoulsFormats obsolete-API warnings and zero errors; self-test passes with
  30 area-audit assertions. Real area audit confirms 131 inventory entries,
  `B=0`, and `U=124`. Reports remain outside the repository. Production data,
  generation behavior/version, and release state are unchanged.

### Offline annotation continuation — explicit glitch-link policy

- The resolver now distinguishes ordinary `Static` routes from project-owned
  `CrossMapGlitch` graph routes. Ordinary routes must stay within one verified
  map; only explicit CrossMapGlitch routes require the consumed `hard` tag and
  may connect two verified maps. Same-map hard routes remain ordinary Static
  links. Both endpoints, condition operators, condition areas, and resolved
  key-item records backed by pristine GameParam are validated. This
  classification is policy-only and is not emitted to the FogMod DTO;
  Entrances and Warps remain the physical transition records.
- The regression fixture allows a documented-shape Darkroot-to-DLC wrong-warp
  only when marked `CrossMapGlitch` and `hard`; it rejects the same cross-map
  edge as ordinary `Static`, a missing key fact, a non-hard crossing, and a
  same-map CrossMapGlitch. The
  fixture is not itself an authored catalog edge. The real project policy
  still contains only the separately verified Depths-to-Gaping route.
- FogHost build and clean-DSR tests pass **117/117**. `FogReconstruction`
  builds with 14 existing obsolete-API warnings and zero errors; self-test
  passes (30 area-audit assertions). Re-running the external area report keeps
  the Depths route validated and the aggregate at `R=7/E=0/B=0/U=124`.
- The full Area tag policy now assigns a reviewed state to all 131 IDs: special
  boss/optional/trivial tags are explicit and the project default is an ordinary
  progression node. The oracle comparison confirms 131/131 tag sets matched.
  The project intentionally emits no `ScalingBase` overrides: the shipped
  option contract never enables FogMod's debug-only `scalingbase` or `dumpdist`
  flags, and a graph test confirms those fields are ignored with shipped
  options. The audit records this rationale and classifies a scaling-base-only
  difference as behavior-equivalent. The report's `ProjectPolicy` count now
  covers the full 131-entry inventory; `Derived` counts the catalog nodes with
  supporting project evidence in the current slice. Topology remains open at
  124 U.

### Offline annotation continuation — full Area model inventory

- The development Area audit now constructs all 131 typed Area nodes in the
  stable project order, validates their map memberships against the pristine
  DSR facts, applies the complete tag policy, and validates the catalog before
  comparison. A data-backed FogHost test also constructs a 131-node FogMod
  graph from this model; this checks graph construction only, not route
  reachability.
- Each audit entry now reports `UnresolvedFields`. All 124 open records name
  `staticLinks` as the remaining unresolved field; the other project fields
  are present and have documented policy. The external report is at
  `C:\Users\Adam\AppData\Local\Temp\ds1tr-area-catalog-continuation.json`.
- Latest Area audit: 131 total, 40 with pristine-source anchors, 131 under
  project policy, 131/131 tag matches, 7 complete, 124 unresolved,
  `R=7/E=0/B=0/U=124`. Only the independently authored Depths-to-Gaping route
  is present; no oracle edge values were emitted or imported.
- Verification after this slice: FogHost build and clean-DSR tests passed
  **117/117**; FogReconstruction build passed with 14 existing SoulsFormats
  obsolete-API warnings and 0 errors; self-test passed with 30 Area audit
  assertions; focused `git diff --check` passed. Areas remain open and phases B
  and C have not started.

### Offline annotation continuation — ToTG route evidence (2026-10-12)

- The `totg -> totg_lower` hard route now has a clean-source anchor: pristine
  MSB region `1313400` is the Patches kick trigger and region `1312121` is the
  post-kick landing point. Pristine ToTG event `11310002` references the trigger
  at instruction 7 and the landing region in its movement operations at
  instructions 24, 32, and 39. A regression test verifies the map regions,
  event archive, opcode identities, and argument values from the clean DSR
  copy. The route remains a project-owned hard-only static edge, separate from
  fog-wall/door transitions.
- The custom-start fixture now includes the `totg_lower` route endpoint as a
  graph node without incorrectly declaring it a custom start.
- Refreshed Area audit: 131 total, 40 with pristine-source anchors, all 131
  under project policy, 131/131 tag matches, 8 complete, 123 unresolved,
  `R=8/E=0/B=0/U=123`. The additional route is comparison class R due an
  unconsumed reference tag; no reference endpoint or condition was imported.
- Area report format 6 includes only each row's comparison link count, never
  destinations or conditions: 74 areas have zero, 38 have one, 13 have two,
  and 9 have three or four (85 total). This is a review-priority signal only;
  it does not populate project route policy.
- Verification: FogHost tests pass **117/117**; FogHost test build and
  FogReconstruction build passes with 14 existing SoulsFormats obsolete-API
  warnings and 0 errors; FogReconstruction
  self-test passes (31 Area audit assertions); the external Area report was
  regenerated. Entrances, Warps, KeyItems, and LotLocations remain untouched.

### Offline annotation continuation — Depths transition evidence (2026-10-12)

- The pristine EMEVD/MSB regression now also verifies the Depths object
  `o1309` / entity `1001200` against event `11000110`: the event checks the
  English DSR Goods item `Blighttown Key` (`3:2007`), accepts interaction with
  that object, and issues the short-warp request. This is recorded as a
  physical transition candidate for the later Entrance model, never as an
  `Area.To` edge.
- FogHost test build passed with 0 warnings/errors; clean-DSR FogHost tests
  passed **117/117**. The Area inventory remains at 131 total, 8 complete and
  123 unresolved; no route policy was inferred from the new candidate alone.

### Offline annotation continuation — Area edge ownership review (2026-10-12)

- Source review of the pinned FogMod `Graph.Construct` and `GraphConnector`
  confirms that `Area.To` creates fixed graph edges, while Entrances and Warps
  create a separate set of edges that may be shuffled. A physical boundary
  therefore needs exactly one project-owned representation; the later presence
  of an Entrance/Warp cannot by itself justify omitting a required static Area
  route.
- The Depths key-door event `11000110` remains an Entrance candidate, separate
  from the already verified hard-only `depths -> depths_gaping` drop. ToTG's
  Patches descent remains the independently verified hard-only Area route.
  Neither candidate adds an Area edge solely from proximity or a name marker.
- Current Area audit remains 131 total, 8 complete and 123 unresolved
  (`R=8/E=0/B=0/U=123`). This is a design/evidence review only; no production
  generation, data-root, version, or release behavior changed.

### Offline annotation continuation — Area graph behavior audit (2026-10-12)

- Added a development-only Area graph behavior audit that runs the pinned FogMod
  Graph, ItemReader, GraphConnector, and GraphChecker with reference Areas and
  with the project Area projection while holding all other categories equal.
  It writes aggregate results only and never serializes reference edge
  endpoints or conditions. The report is outside the repository at
  `C:\Users\Adam\AppData\Local\Temp\ds1tr-area-graph-behavior-audit.json`.
- The 15-case sample (three profiles by five fixed seeds) has 15/15 reference
  connector passes and 15/15 project connector failures with the current
  two-route project Area policy. In the fixed-default profile, the project
  graph reports 125 areas without a connector route. This confirms that the
  current Area model is incomplete; it is not an equivalence result.
- FogReconstruction builds with 14 existing SoulsFormats obsolete-API warnings
  and zero errors. Its self-test passes, including the new unreachable-count
  parser assertion. No application generation, production data root, version,
  package, or release state changed.

### Offline annotation continuation — boss-area static-route policy (2026-10-12)

- Authored an explicit empty-static-route policy for 23 boss encounter Areas.
  Each entry is validated against its project boss Area, pristine HandleBossDefeat
  event, and exact MSB enemy-part set. These nodes use the separate
  Entrance/Warp boundary model. Catacombs Pinwheel is intentionally excluded
  because its post-boss cave passage remains a static Area route to reconstruct.
  Static route resolution rejects a source that also has a no-static-links
  disposition.
- Refreshed Area audit: 131 total, 40 derived, all 131 under project policy,
  131/131 active tags matched, 31 complete, 100 unresolved,
  `R=31/E=0/B=0/U=100`. The report still contains aggregate reference counts
  only; no oracle endpoints or conditions were emitted.
- Release/runtime data is unchanged. FogHost Release build passed with 0
  warnings/errors; clean-DSR FogHost tests passed **117/117**. The latest
  FogReconstruction build passed with 14 pre-existing SoulsFormats
  obsolete-API warnings and 0 errors. The 15-case Area graph comparison still
  shows the partial project route inventory cannot connect the full graph; this
  no-static policy is a classification step, not an Area closure claim.

### Offline annotation continuation — project-unreachable graph diagnostics (2026-10-12)

- The development-only Area graph behavior report now includes the sorted set
  of project-owned Area IDs left unreachable by the project graph. It still
  excludes all reference edge endpoints and conditions. This makes connector
  failures actionable without copying oracle topology.
- The same 15 fixed profile/seed cases still fail project graph connection;
  the project model reports 125 unreachable Areas in the fixed-default case.
  Area completeness remains 31 complete / 100 unresolved (`R=31/E=0/B=0/U=100`);
  no route policy was inferred from the diagnostic IDs.
- FogReconstruction Release build passed with 14 existing SoulsFormats
  obsolete-API warnings and 0 errors. Its self-test passed, including the new
  unreachable-ID parser test. Fresh clean-DSR area-gate and transition-event
  evidence reports were written outside the repository. Production data,
  generation behavior, version, and release state are unchanged.

### Offline annotation continuation — boss route neighborhood evidence (2026-10-12)

- The pristine boss-fact report now includes up to 40 nearby entity-backed MSB
  objects/regions per matched boss, ordered by 3D distance. It remains
  evidence-only and writes to an external development report.
- The Pinwheel anchor resolves to pristine M13 enemy part `c3320_0000` in
  collision `h0036B0`; its local region set includes boss warp points and the
  boss-room logic region. This confirms the encounter anchor but does not prove
  an independent static exit to another Area, so `catacombs_pinwheel` remains
  unresolved pending route evidence. No Area policy was changed.
- The Release build and real-data report generation passed. The report is at
  `C:\Users\Adam\AppData\Local\Temp\ds1tr-boss-facts-continuation.json`.

### Offline annotation continuation — Pinwheel gate ownership (2026-10-12)

- The empty-static-route policy now covers all 24 boss encounter Areas. For
  `catacombs_pinwheel`, it is anchored to pristine Catacombs object entity
  `1301990` and trigger region `1302998`; the boss event still anchors the
  encounter Area. Project semantics assign this boss-gate boundary to the
  Entrance model instead of duplicating it in `Area.To`.
- Typed EMEVD inspection resolved event `11305350`'s nearby short-warp requests
  to skeleton enemies `c3320_0001/0002`; those are enemy movement, not a player
  exit. No additional static return route was inferred from them.
- Refreshed Area audit: 131 total, 40 derived, 131 under project policy,
  131/131 tag matches, 32 complete, 99 unresolved; structural comparison is
  `R=31/E=0/B=0/U=100`. The Pinwheel row is complete by project policy but
  retains structural `U` until combined Entrance behavior is compared.
- FogHost test build passed with 0 warnings/errors; the full clean-DSR FogHost
  test harness passed. FogReconstruction Release build passed with 14 existing
  SoulsFormats obsolete-API warnings and 0 errors; self-test passed.
  Production data, version, package, and release state are unchanged.

### Offline annotation continuation — Pinwheel approach ownership (2026-10-12)

- The same pristine Catacombs fog-gate boundary is now assigned to the Entrance
  model from both `catacombs_prepinwheel` and `catacombs_pinwheel`. The policy
  validates map-local object entity `1301990`, trigger region `1302998`, and
  interaction event `11305391`; it rejects a static Area route from either
  side. Boss-event evidence remains required for the arena node.
- Area inventory audit: 131 total, 40 derived, 131 under project policy,
  33 complete, 98 unresolved. Structural comparison remains
  `R=31/E=0/B=0/U=100`; the gate-side link differences await the combined
  Entrance comparison.
- FogHost Release build and test build passed with zero warnings/errors. The
  full clean-DSR FogHost suite passed 117/117. FogReconstruction Release build
  passed with 14 existing SoulsFormats obsolete-API warnings and zero errors;
  self-test passed, including all 31 Area catalog assertions. No production
  data, generation behavior, version, packaging, or release state changed.

### Offline annotation continuation — pristine ObjAct evidence (2026-10-12)

- The pristine DSR fact index now records MSB ObjAct object-part identity,
  action entity, parameter, event flag, and state. The development-only Area
  gate report includes those rows alongside typed EMEVD evidence. The clean
  audit found 147 ObjActs across 17 maps; the report is outside the repo at
  `C:\Users\Adam\AppData\Local\Temp\ds1tr-area-gates-objacts.json`.
- In Catacombs, candidate objects `o3020_0000` and `o3021_0000` have no
  corresponding ObjAct row. This does not prove they are not transitions, so
  no Area route was inferred from their names or proximity. Area inventory
  remains 33 complete / 98 unresolved; structural comparison remains
  `R=31/E=0/B=0/U=100`.
- FogHost Release/test builds passed with zero warnings/errors; the full
  clean-DSR suite passed 117/117, including MSB ObjAct/object identity checks.
  FogReconstruction Release build passed with 14 existing SoulsFormats
  obsolete-API warnings and zero errors; self-test passed. No production data,
  generation behavior, version, packaging, or release state changed.

### Offline annotation continuation — ObjAct flag correlation (2026-10-12)

- The gate-evidence report now includes all 940 map-local EMEVD event/flag
  writes so ObjAct enable flags can be compared to pristine script writers.
  Of 147 ObjActs, 43 have a positive event flag and 4 have a direct writer in
  that same map archive. This is a correlation index only; it does not equate
  an enable flag with a door-state transition.
- Catacombs' candidate objects `o3020_0000` and `o3021_0000` still have no
  ObjAct record and no route was inferred from that absence. Areas remain
  33 complete / 98 unresolved; structural comparison remains
  `R=31/E=0/B=0/U=100`. Version stays 0.39.0; production and release remain
  unchanged.

### Offline annotation continuation — combined transition inventory (2026-10-12)

- The work order now treats Areas, Entrances, and Warps as one world-transition
  model. Added a development-only inventory command that reads current project
  policies and byte-verified pristine DSR facts without reading reference
  transition endpoints or conditions.
- The current authored inventory contains two static Area routes, two
  Entrance boundary candidates (the Depths-to-Blighttown key door and the
  Pinwheel fog gate), no Warp policies, 23 explicit no-static-link Area
  dispositions, and 104 unresolved Area dispositions. No duplicate physical
  owners were found. These counts are an inventory checkpoint, not a closure
  result; Entrance runtime projections and all Warp policies remain open.
- The Depths-to-Blighttown boundary policy is anchored to pristine map object
  `o1309` / entity `1001200`, event `11000110`, and Goods `3:2007` (Blighttown
  Key). The existing clean-source event test verifies that the item check and
  object action belong to the same event; the inventory resolver separately
  checks the exact object, event, item identity, and project Area/map owners.
  Its item appears in pristine ItemLotParam rows `2500` and `4006`, with no
  MSB treasure or NpcParam enemy-drop source. Pristine common EMEVD event 970
  also awards lot `2500` through instruction `2003[36]`; common event 0
  instruction 42 supplies that lot ID. Row `4006` still has no identified
  consumer. The fact index now records typed `2003[4]`/`2003[36]` item-lot
  awards and resolves their `InitializeEvent` arguments per caller. The
  key-door Entrance DTO is now authored as a fixed, two-sided FogMod door with
  the logical `blighttown_key` requirement. Its KeyItem policy and the other
  Entrance/Warps remain open.
- Verification: FogHost test build passed with zero warnings/errors; the full
  clean-DSR FogHost suite passed **148/148** with both `DS1TR_TEST_GAME_ROOT`
  and `DS1TR_PRISTINE_DSR_ROOT` set to the QA copy. FogReconstruction Release
  build passed with 14 existing SoulsFormats obsolete-API warnings and zero
  errors; self-test passed, including three new duplicate-anchor inventory
  assertions. The external report is
  `C:\Users\Adam\AppData\Local\Temp\ds1tr-world-transition-inventory.json`.
  Production data, generation behavior, version, packaging, and release state
  are unchanged.

### Offline annotation continuation — boss reward lot provenance (2026-10-12)

- Confirmed from pristine EMEVD bytes that common event 970's `2003[36]` item
  award receives ItemLot `2500` from event 0's initializer at instruction 42.
  That row contains the Blighttown Key. The same initializer passes completion
  flag `2`; Depths boss event `11000001` sets that flag and is anchored to the
  Gaping Dragon area, supporting `depths_gaping` as the key's later default-area
  policy. The numerically separate row `4006` still has no confirmed runtime
  consumer; it is not treated as a second key placement.
- Added a typed item-lot award fact index for `2003[4]` and `2003[36]`, resolving
  integer arguments from same-archive `InitializeEvent` callers. The clean DSR
  integration test now guards the event-970/lot-2500 mapping.
- FogHost.Tests Release build passed with zero warnings/errors; the full
  clean-DSR suite passed **148/148**. FogReconstruction Release build passed
  with 14 existing SoulsFormats obsolete-API warnings and zero errors;
  self-test passed. The clean-DSR test builds the key-door catalog and confirms
  FogMod constructs fixed entrance edges gated by the resolved key. The
  regenerated external inventory shows the event-970 reward source and keeps
  `4006` unresolved; combined transition counts remain 2 static links, 2
  Entrance candidates, 0 Warps, 23 no-static Area dispositions, and 104
  unresolved Area dispositions. No version, production data, packaging,
  release, or commit changes were made.

### Offline annotation continuation — key-door family and short-warp facts (2026-10-12)

- Added the Darkroot Crest gate to the project-owned `FIXED_KEY_DOOR` policy
  family. Clean DSR anchors are object `o2908_0000` / entity `1201986`, event
  `11200100`, action region `1202500`, and Goods `3:2002` (Crest of Artorias).
  The authored project sides are `darkroot` and `darkroot_forest`; the clean
  test checks the item check and resolves the paired event's region parameter.
  FogMod constructs a fixed, bidirectional, Crest-gated edge. This does not
  resolve Darkroot's separate static Area relation.
- Corrected the development area-gate reader's `IssueShortWarpRequest`
  argument layout: entity ID, warp type and destination entity ID are aligned
  Int32 fields at offsets 0, 4 and 8. Offset 5 had produced bogus destination
  values. A focused self-test uses pristine Sen's event `11500102` and expects
  player destination object `o5301_0000` / entity `1501011`.
- The clean-data short-warp report now yields 62 unique player targets: 39
  type 1, 23 type 0; 59 target a unique MSB region/object, and 3 use destination
  ID 0. These are evidence candidates, not 62 authored Warp policies.
- Current combined inventory: 2 static Area routes, 3 Entrance boundary entries
  (including the Pinwheel candidate), 0 authored Warps, 23 no-static Area
  dispositions, 104 unresolved Area dispositions, 0 duplicate owners. Phase 1
  is still open; Phase 2 has not started.
- Verification: clean-DSR FogHost suite **148 passed, 0 failed, 0 skipped**;
  FogReconstruction self-test passed. The reconstruction build retains 14
  pre-existing SoulsFormats obsolete-API warnings. Desktop version and
  production runtime/data root remain unchanged; no commit or push.

### Offline annotation continuation — combined transition comparison (2026-10-12)

- Added a comparison-only graph audit that constructs the pinned FogMod graph
  for combined `Area.To + Entrances + Warps` behavior in fixed-default and hard
  profiles. It compares traversable directed routes and conditions, ignores
  the annotation category when evaluating route equivalence, and emits counts
  only; reference endpoints and conditions are not written to the report.
- Added regression cases proving that reciprocal static routes and one fixed
  two-sided Door compare as behavior-equivalent, a fixed Warp participates as
  a directed edge, and a one-way static route versus a bidirectional Door
  remains behavior-changing. The area-catalog audit
  now includes this combined graph result and projects the two independently
  validated key-door policies into its graph comparison.
- Current partial-model comparison: fixed-default has 286 reference routes
  and 4 project routes (1 shared); hard has 298 reference routes and 6 project
  routes (3 shared, including 2 category-only equivalents). Both profiles
  still show behavior-changing differences; this is a measurement gate, not
  Phase 1 closure. The separate Area field inventory remains unresolved and
  no Warp policy has been authored.
- FogReconstruction Release self-test passes, including the combined graph
  fixtures. The release build has 14 existing SoulsFormats obsolete-API
  warnings and zero errors. No production catalog, generator, version,
  package, release, or Git history changes were made.

### Offline Fog checkpoint — fixed-transition graph audit (2026-10-12)

- Closed the current comparator-correctness fragment. Combined fixed-profile
  routes now use `Graph.Edge.LinkedExpr`, which is the condition evaluated by
  FogMod's progression checker and includes both sides of a connection. The
  graph clone preserves `Entrance.Area`. The audit separately compares node
  inventories and marks a profile U when nodes differ or named exits remain
  unlinked. Exact condition-string comparison is intentionally conservative;
  this is a fixed-default/fixed-hard diagnostic, not proof for randomized
  entrance/warp behavior or executable warp targets.
- Added fixtures for a conditional fixed Entrance, a conditional fixed Warp,
  paired `dnofts` door conditions, a missing isolated node, and unclassified
  unlinked endpoints. Existing reciprocal-route, one-way-route, and Warp
  fixtures remain. FogReconstruction self-test passes.
- Latest Area audit: **33/131 complete**, 40 with resolved DSR identity facts,
  project tag policy on 131/131, and 98 unresolved. Per-area classes are
  R=31/E=0/B=0/U=100; U includes the two Pinwheel Area records whose fields are
  complete but whose combined Entrance behavior is still open. The combined
  fixed-profile comparison is B in both profiles: default 288 reference routes
  versus 4 project routes, hard 300 versus 6. Both have zero node differences
  and zero unlinked named endpoints. These counts do not close Phase 1.
- Current annotation inventory: Areas 33/131 complete; Entrances 0/109
  category-complete (2 authored fixed-key-door DTO policies and one anchored
  Pinwheel candidate, with the rest of the category open); Warps 0/15;
  CustomStarts 16/16 CLOSED (R=2/E=14); KeyItems 0/27; LotLocations 0/440;
  DefaultFlagCols 1 project-policy, 1 unused, 106 unresolved; Enemies 0/392
  policy-complete (resolver infrastructure only); DefaultCost 0/127; Options
  11/11 unused and CLOSED. No Entrances category-level R/E/B/U comparison has
  run; the combined graph result above is B in both fixed profiles. The current
  world inventory reports 2 static Area routes, 3 Entrance candidates, 0 Warp
  policies, 23 no-static dispositions, 104 unresolved transition-owner
  dispositions and 0 duplicate project physical owners. Phase 2 remains
  NOT STARTED.
- Verification on the available local .NET SDK **8.0.425**:
  FogHost Release build passed (0 warnings/errors); the FogHost self-test
  console passed **148/148** against the clean QA DSR and verified Fog data;
  FogReconstruction Release build passed (14 existing SoulsFormats obsolete-API
  warnings, 0 errors); FogReconstruction self-test passed. `dotnet test` is not
  the test runner for FogHost.Tests (the project is a console self-test); the
  documented `dotnet run` workflow was used instead. No game launch, seed
  matrix, production data/downloader change, version bump, package, release or
  push was made.

### Compact Full Fog V1 delivery sprint checkpoint (2026-10-13)

- Corrected the clean-DSR Area disposition assertion to match the current candidate: 4 Areas touch 2 authored static links, 5 additional Areas are Entrance-owned, 122 have explicit no-static-link dispositions, and no Area disposition is unknown. This does not prove that the 131-node graph is traversable.
- Current candidate: 131 Areas, 23 Entrances (2 fixed key doors, Pinwheel, 20 PvP arena gates), 0 Warps, 22 key identities (9 required / 13 random-only), 723 safe LotLocations with 224 unresolved/conflicting sources excluded, 69 enemy rules, 22 project collision flags, 131 costs. Fingerprint `fb7ad72ea5cb888c5718e7504da87d48c171e364a20c4da3580a03e23a6cac55`.
- Batch 1 passed: FogHost Release build; full FogHost self-test **117 passed, 0 failed, 0 skipped** using clean QA DSR + verified Fog data; FogReconstruction self-test; backend typecheck/build; focused backend Fog tests **34 passed, 0 failed, 1 skipped** (integration data-root variable absent).
- Production remains unchanged: HostRunner and backend still consume `fog.txt`, and world-data preparation/downloader remain enabled. Batch 2, stress, real generation, offline proof, and oracle comparison were not run because there is no validated Warp pair, Entrance families/graph connectivity are incomplete, and progression completeness is unproven. Production gate remains closed.
- No app version bump, commit, push, tag, or release.

### Compact Full Fog V1 final content pass (2026-10-13)

- Added project-owned fixed topology using verified DSR transition anchors; the authored policy now resolves 187 static `Area.To` links, including 38 cross-map `ConnectCollision` anchors. The Key to the Seal is assigned to accessible `newlondo_building`.
- Modeled legacy graph key `kiln_start` as Compact V1's Firelink Lordvessel-altar milestone so fixed golden gates require the Lordvessel without cycling through the final Kiln. The physical Kiln route remains gated by the Lordvessel and all four Lord Souls. This is project semantic policy; no FogMod or generator code changed.
- Assigned verified DLC return part `h0037B1_0000` to the project Darkroot hub Area. Corrected random-start graph validation to build a separate seeded graph for each selected custom start; all 16 starts now reach every required Area.
- Latest candidate fingerprint: `bd075f6c36994e8adbd0fde78a1fe3ba1b405360a1f5fdc884ecc671fdeb7fc4`. It contains 131 Areas, 64 Entrances (17 traversable, 22 boss, 16 major / 4 minor PvP, 3 Lordvessel, 2 fixed/key), 0 Warps, 22 KeyItems (9 required / 13 random-only), 723 safe LotLocations, 69 Enemy rules, 22 project Flags, and 131 Costs. All 22 project-used collision flags are covered. Two transition candidates remain unresolved only because physical targets are missing: New Londo event 11605381 / region 1602898 and Demon Ruins event 11410090.
- Warp inventory: 261 actor/NPC short-warps are `NOT_RANDOMIZABLE`. The separate player short-warp inventory has 62 unique `IssueShortWarpRequest` targets (39 type 1 / 23 type 0; 59 resolve to same-map MSB entities, 3 to destination ID 0); these are script relocation effects, not standalone persistent Area Warp pairs. The sole extracted `WarpPlayer` is DLC event 11210849 (caller 11210700) with destination entity 0. Area Warps remain blocked; no destination ID or pair is invented.
- Graph matrix: default and hard graphs each have one structural component; 13 tested graph profiles pass required-Area reachability, including all 16 custom starts. Area Warps are the remaining blocked option family.
- Final verification: FogHost self-test **148 passed, 0 failed, 0 skipped**; FogReconstruction self-test passed; backend typecheck/build passed; focused backend Fog tests **39 passed, 0 failed, 0 skipped**. The 1000-seed progression stress, real-generation matrix, and cold offline generation were not run because Area Warps remain blocked.
- Production remains on `fog.txt`; Compact provider/backend projection are inactive. Offline read/download counts were not instrumented; no cold offline generation or download attempt was made by this task. Desktop version remains 0.39.0. No commit, push, release, profile boundary, or production switch was made, as explicitly requested.

### Compact Full Fog V1 — Area Warps continuation (2026-10-14)

- Added six project-owned Warp directions from pristine cutscene/player relocation facts, forming reciprocal Firelink crow/Asylum, Anor Londo painting/Painted World, and Catacombs/Tomb of the Giants coffin connections. All destination maps and region IDs validate against clean DSR MSBs. `FogWarp` remains the runtime DTO; no generator, seed format, profile, or provider wiring changed.
- Clean relocation inventory: 27 cutscene-warp event families + 62 player short-warp instruction anchors + one direct `WarpPlayer` event = 90 player-relocation anchors. Six are `PROJECT_WARP`; 84 are `NOT_RANDOMIZABLE`. Event `11210849` has no parameters, caller `11210700` passes an unused zero, and its actual destination is region `1218146` on `m12_01`; it is an arena disband/system return. Event `11705100` only sets respawn and saves.
- Candidate fingerprint: `98cf74edcd1c29b4e39d1c848eabb434e2c0dd48efe1150c38e5e6fcd1b9c7b1`; 131 Areas, 64 Entrances, 6 Warps, 22 KeyItems, 723 LotLocations, 69 Enemies, 22 Flags, 131 Costs; all candidate categories report Complete.
- Verification: FogHost full suite **117 passed, 0 failed, 0 skipped**; 14 graph profiles, all 16 random starts, deterministic Warp shuffle, and **1000/1000** Warp/Lord-Soul progression seeds passed (500 randomized starts; prison escape checked each seed). NuGet emitted NU1900 because its vulnerability index was unreachable.
- Real-generation preflight stopped before writing: FogMod `GameDataWriter` unconditionally indexes Entrance `o5869_0000` during Anor Londo processing, but that Entrance is absent from the candidate. No out-of-scope Entrance policy was added. Therefore production Compact provider/backend projection was not activated, no cold-offline generation was run, and desktop version stays 0.39.0. No commit, push, package, or release.

### Nexus release-hardening checkpoint (2026-10-14; local only)

- The current worktree selects `ds1tr-gen-v3` for new runs. `/api/world-data/prepare` now resolves a supplied Seed Code's generation profile before preparing prerequisites; a normal new run uses the current v3 profile. Nexus preparation never opts into upstream downloads. The v3 cold-cache path reconstructs 58 inputs locally and the packaged run generated a 73-file Items + Enemies + Fog package.
- Source-side QA: root typecheck passed; desktop tests **126/126**; FogHost self-test **148/148**; FogReconstruction self-test passed; DsrDataTool.Tests **14/14**; focused profile/API tests passed; v3 golden regeneration passed. The latest backend full suite had **593 passed, 2 skipped, 1 environment failure**: supportBundle.test.mjs could not load because Node 24's `os.userInfo()` raised `uv_os_get_passwd ENOMEM`; isolated and final reruns reproduced the same environment error. Release tooling tests passed **21/21**. Production-only npm audit reported **0 vulnerabilities**; development/build-tool findings remain outside runtime scope.
- Frozen profile verification remains blocked. Of 55 available v1/v2 cases, **39 matched and 16 v1 Fog cases drifted**; the differing outputs were confined to `event/common.emevd.dcx` and `event/m12_01_00_00.emevd.dcx`. The v1/v2 profile gate remains pinned to FogHost 0.5.0; the current Nexus package contains FogHost 0.6.0 only. Do not allow 0.6.0 for those profiles or rewrite fixtures. Until a separately verified compatible legacy host and its data path are available, Nexus v1/v2 Fog Seed Codes are not release-ready.
- The fresh local Nexus Setup and Portable artifacts passed `release-verify.mjs`. Both were exercised through their packaged backend against only `C:\Users\Adam\ds1tr-qa\game-inst\DARK SOULS REMASTERED`: v3 generation, Apply, Restore, and original hashes for all 73 generated paths matched the pristine snapshot. Setup installation and silent uninstall also passed. The test launched the packaged backend in Electron's Node mode rather than automating the visible renderer; no gameplay was claimed. A process-scoped network guard observed no blocked request, the cold v3 cache contained 58 files and no `fog.txt`, and static helper-source review found no HTTP/socket client path.
- Package inventory: 168 unpacked files; DsrDataTool, FogHost, and GameCursorHelper are present; no `fog.txt`, DSR executable, `app-update.yml`, `latest.yml`, upstream Fog `dist`, QA fixture path, or detected secret was found. Nexus updater/GitHub checks remain disabled. Artifacts are unsigned local staging only.
- The reported .NET error window was not reproduced; the prior 48-hour Windows application-event query found no matching .NET Runtime/Application Error entry. There is no evidence to justify a speculative runtime change. No separate long-run generation soak was run because the frozen v1 Fog compatibility gate is still red.
- This checkpoint does not claim owner gameplay QA. Six v3 owner worlds remain listed in `FINAL_GAMEPLAY_QA.md`. App version remains 0.39.0; no commit, push, tag, release, upload, or signing action was performed.

### Legacy FogHost compatibility restoration (2026-10-15; local worktree)

- The authentic FogHost 0.5.0 source is commit `b2ba7d6148810b367bd01d955688364cad30c845`, subtree `tools/fog-host`, tree `438b66455982060760419a755283acaa23997979`. The drift came from sending Compact-only schema-3 fields to this strict schema-2 host; the backend now builds the correct request contract from the frozen generation profile.
- All **55/55 v1/v2 golden cases** and the **1/1 v3 Compact golden** passed with frozen hashes and zero fixture edits. The 16 drifting v1 Fog cases now use the existing legacy 59-file cache and legacy item tracking with host 0.5.0. Key-placement runs use the 0.6.0 read-only progression exporter on the same legacy data; Fog generation itself stays on 0.5.0. The existing four v2 fixtures have Fog disabled.
- Routing is profile-derived and fail-closed: v1/v2 -> FogHost 0.5.0/schema 2; v3 -> FogHost 0.6.0/schema 3. The package builds the historical executable from its pinned source tree and ships it at `resources/runtime/tools/fog-host-legacy/FogHost.exe`; the current host remains at `resources/runtime/tools/fog-host/FogHost.exe`.
- Packaged backend QA on the clean `ds1tr-qa` DSR copy confirmed v1 used 0.5.0 + legacy data (59 files, `fog.txt`), 73 package files, digest `c63cc4ec4c1d97a3e2c6dab784a4aa4cbd57c2af5c68bee7f06adfbf4910cad8` (golden match). A Fog-enabled v2 smoke used 0.5.0 + the same legacy data, 55 package files, digest `ce3b956401841e0b740753249e08a7d84a823fe37f9b474a00ccdf76e0ab1de8`; no Fog-enabled v2 golden exists to compare. V3 used 0.6.0 + Compact data (58 files, no `fog.txt`), 73 package files, digest `dcb3ac2be4b79a64b33e1c793a1ff24795f0c8170f469babfcfd11540d02cd31` (golden match).
- Offline policy is unchanged: Nexus v1/v2 Fog needs an already available, hash-verified 59-file legacy cache; that data is not bundled or fetched by Nexus. V3 remains reconstructable from the verified local game files with zero downloads.
- Final verification: root typecheck passed; desktop suite **127/127**; backend full suite **595 passed, 2 skipped, 1 environment failure** (`supportBundle.test.mjs`, Node `os.userInfo()` -> `uv_os_get_passwd ENOMEM`); all other backend tests passed when that environment-dependent file was excluded (**595 passed, 2 skipped**). Current FogHost self-test **148/148**, pinned legacy FogHost self-test **74/74**, DsrDataTool.Tests **14/14**, and the packaged Nexus verifier passed. Backend profile/Seed Code tests include the simulated future app-version check and passed.
- Local unsigned Nexus artifacts are `apps/desktop/release/nexus/DS1-Multi-Randomizer-0.39.0-Nexus-Setup-x64.exe` (205,539,307 bytes; SHA-256 `f8333252f28601cde16844898b939ac7ebfd6bb0225787d1239f79f65c23b820`) and `apps/desktop/release/nexus/DS1-Multi-Randomizer-0.39.0-Nexus-Portable-x64.exe` (204,902,445 bytes; SHA-256 `fcceba7bd13b922b917264d236237c84f6b4129a6fc7ca67091fa031e49d7b96`). These are ready for local owner gameplay QA, subject to the legacy-cache requirement for v1/v2 Fog. Version remains 0.39.0; no commit, push, tag, public release, upload, fixture edit, or live Steam DSR write was made.

# Owner-approved roaming-boss fit correction (2026-10-15; local only)

- The pre-change boss fit snapshot is preserved at `docs/placement-audits/boss-fit-classification-pre-nexus-2026-10-15.md` and `.json`. It records 17 candidates, 15 explicit excluded models, source rules, exact restore instructions and the 562/1,716 (32.75%) baseline. Current owner minimums are Artorias 0, Capra 0, Pinwheel 0, Taurus 2, and Gwyndolin 0. Other boss rules and Moonlight Butterfly's class-3 override are unchanged.
- Same-catalog deterministic fit audit: 562 -> 1,716 bosses, 1,154 -> 0 fit survivors. Candidate availability is 4 in classes 0-1, 5 in class 2, 11 in class 3, 16 in class 4 (no destinations), and 18 in class 5. Eight engine-level option cases reran deterministically. Full details and a 5-case manual owner QA Seed Code list are in `docs/placement-audits/boss-fit-validation-2026-10-15.json` and `docs/BOSSES_ONLY_AUDIT.md`.
- Production package matrix on the safe QA copy passed for Bosses-only 100% fit and Both + Fog. The Fog merge completed; no event-window overrun, missing/duplicate event owner, or nondeterministic rerun was reported. The direct final-output audit for Seed Code `DS1TR1-06NWCQQ3-32HXEE10-CZNTCSCP-X3K2DSMN-4VKEG5H6-X8D1G60H-NHYX02YS-T7N6FA2P-7ZMEBH0G-NNZS0JR2-T8N1YT66-GQAKVR2J-CGGEP7B8-R265CF2M-N1W00N7B-0G10` matched all 1,716 planned roaming placements to the scanned final MSB model, scaled NpcParam ID, and NpcThinkParam ID. Gwyndolin's class-0 output also passed SmokeVerify for loaded model, parameter rows, souls, respawn bit, unique map event IDs, wake-up event and map model count. Event-owner audit: 1,716 checked, zero missing or duplicate owners.
- No gameplay safety claim: the five narrow/corridor borderline placements are prepared for owner testing. No Steam installation was used. Focused boss regression tests passed 56/56; root typecheck passed; DsrDataTool.Tests passed 14/14. The full backend suite had 596 passed, 2 skipped, and 1 environment failure: `supportBundle.test.mjs` could not call Node `os.userInfo()` because `uv_os_get_passwd` returned ENOMEM. Desktop version is bumped to 0.39.1 per the project SemVer rule; no release, commit, push, or tag was created.

### Compact Fog owner hard-lock diagnosis (2026-10-20; source-only)

- Replayed the supplied support-bundle FogHost request (ZIP SHA-256 `8e10c3739c16a59a823c991cdaeb58dc08d3e4a6cfdf2fe2a38dd1a0103f2764`) against the read-only QA DSR source `C:\Users\Adam\ds1tr-qa\game-inst\DARK SOULS REMASTERED`. Seed `4009337993`, Fog attempt 0, Compact world data `compact-runtime-offline-v1`, FogHost 0.6.0, and FogMod pin `6e6dc7886d0f8bcc53c1800d95c9e859d1f2f87f` match the support data. Replayed output matched all 54/54 support-recorded FogHost output paths, sizes, and SHA-256 values. No live Steam path was accessed.
- The exact shuffled pair is `asylum-oscar-cell-wall` side A (`asylum`, map `m18_00_00_00`, object `o8952_0000` / entity 1811700, event 11810090, action regions 1812600/1812601) to `demonruins-ceaseless-boundary` side B (`demonruins_ceaseless`, map `m14_01_00_00`, object `o4961_0000` / entity 1411790, boss interaction event 11415371, boss region 1412698). FogMod places the B-side player at `(249.69466, -283.15, 71.11934)`; the copied boss-start box is centered at `(248.5, -284, 69.7)`, yaw -135 degrees, size 5 x 2 x 1.5. Transforming the spawn into the box's local coordinates puts it about 1.85 units along its depth axis, outside the 0.75 half-depth. Pristine and replayed event 11415371 both retain the region check for 1412698; that condition is not retargeted to generated region 1815856 or the randomized spawn.
- The progression graph's false escape is the unconditioned local route `demonruins_ceaseless -> demonruins_lava` (and reciprocal edge), created by `AddLocalSequence` in `FogAnnotationPolicy.cs`. `LocalRoute` supplies no physical anchor or condition for this link. The player's physical location is the Ceaseless boss pocket; the owner reports no reachable exit there before defeating the boss. The policy separately ties collision `h0018B1` to Ceaseless completion event 11410410. The graph accepts the world because the logical `Area.To` edge is treated as a traversable route; its checks do not validate collision connectivity from the randomized arrival side or the boss-state gate on that route.
- The successful replay graph contains 131 Area nodes and 234 directed edge records. The graph dump shows the exact pair above and the Ceaseless-to-lava local edge. The automated graph model connects all required Areas from the normal `asylum` start; this establishes logical reachability only. The 1000-seed stress tested the same abstract Area/Entrance graph, so it could not detect a physically isolated pocket or an unmodeled boss condition.
- Demon Ruins event 11410090 remains `UNKNOWN` for this failure. Its pristine event contains two `2004[41]` short-warp instructions and two `3[18]` checks, but the project has not resolved their physical destination/transition; map identity alone does not prove that they connect the Ceaseless pocket.
- No gameplay or compatibility fix is implemented. Correcting the Area partition/route condition and making the boss-side arrival trigger-safe would change Compact Fog graph validation and potentially shuffled outputs. `ds1tr-gen-v3` and `ds1tr-gen-v4` must remain frozen; a corrected production profile boundary needs owner approval before implementation. No gameplay regression test or full graph/profile test was run in this diagnostic-only pass.

### Focused physical-witness shift: boss-boundary lifecycle (2026-10-28)

- Read-only audit of the existing 331 STRICT staging cases classified 787 UNKNOWN boss-boundary Mode-0 rows across 241 worlds into directional endpoint subtypes; no subtype was promoted because alive/dead, entry/exit, and re-entry semantics are not encoded completely in the dataset. Pinwheel's null object-part policy leaves 15 of 24 tagged rows unmatched at both endpoints.
- The pristine Ceaseless lifecycle trace confirms that boss death (11410410) releases two light-wall barriers, with duplicate defeated-state cleanup in boss controller 11415342 and event 0. The 331 staging audit observed that the two barrier objects/collisions remain but cleanup is missing from all three locations. Fresh V2 generation later established that combined-only workspaces preserve cleanup while successful Fog outputs remove it in the same way as pinned FogMod; the older staging observation alone does not establish a generator regression. Start event 11415371, elevator event 11410400, immobile-dialog event 11410402, and event 11410090 remain instruction-equivalent to the read-only QA source in 331/331. Full collision-to-walkable route connectivity is still unproven.
- Reran the existing 331-case shadow audit without regeneration: same report JSON hash `68421ea830ac0eac3abe19de1cfecd37bdc7d040ae64a0b990e9257685f2dc53`; 483 actionable, 0 non-actionable, 4,639 unknown, 331/331 unresolved, zero positive whole-world witnesses. Even hypothetical acceptance of the boss-boundary rows or repair of only the Ceaseless exit leaves every case unresolved because physical approach/identity and route gaps remain.
- No production behavior, validator, retry limit, profile, version, or live game files changed. Full source evidence, event details, subtype table, blockers, and a generation-time package-attestation recommendation are recorded in `docs/EXPERIMENTAL_PHYSICAL_WITNESS.md`. No architectural decision was made, so `docs/DECISIONS.md` is unchanged.

### Overnight physical-witness continuation (2026-10-28; shadow-only)

- Completed after the focused boss-boundary lifecycle shift (`fb1c312092384399d225fea9f995ea7ceabee556`). The existing strict 331-case dataset and staging trees were reread; no worlds were regenerated. FogReconstruction development tool is now 0.3.2 and schema-4 JSON retains every per-world candidate edge, including UNKNOWN edges, so blocker-frontier analysis is reproducible. The v0.3.1 correction changed Mode-2 p0=0 coverage reporting only; certainty did not change.
- Fresh audit result and deterministic repeat: **483 actionable, 0 non-actionable, 4,639 unknown; 0 solvable, 0 unsolvable, 331 unresolved**. JSON SHA-256 `DA16DDF3376CB667FE43AB4FDB7760B26516411CD8DE9A970FFC7F56FB040DEB`; Markdown SHA-256 `61AE337F0E19B5B1DBD559749079259B53429676EA435C7A1EE4910D9028A521`; repeat hashes match exactly. No new mechanism class was certified.
- The minimum *candidate-graph* frontier is 119 worlds with a directed possible route; 13 have six UNKNOWN edges, and each route needs boss-boundary Mode 0, physical trigger approach, landing-to-main, and main-to-lower-lava evidence. This is not a set of playable worlds. The dataset's 1,459 postBossPath steps only map uniquely to 574 staged transition rows; 885 do not map, across 237 worlds. Historical package hashes are absent.
- The read-only QA MSB confirms the Ceaseless barrier objects and elevator regions. The 331 staging comparison observed missing vanilla barrier-release blocks; the later fresh differential attributes that state in successful outputs to the expected FogMod-compatible event reconstruction, while combined-only workspaces retain cleanup. The QA `map/` tree contains MSBs but no collision meshes, so static route continuity remains unknown. Mode-2 p0=0 remains unresolved: 1,986 candidates across six families in all 331 worlds; no evidence supports treating zero as either valid-unconditional or broken.
- Verification: FogReconstruction .NET 8 Release build passed (0 errors; 14 existing obsolete-SoulsFormats warnings); full tool self-test passed; 331-case audit passed twice with byte-identical schema-4 outputs. No production validator, retry limit, profile, catalog, V1–V5 semantics, safe baseline tag, or live Steam DSR changed. No game process or process memory was accessed. Manifest and read-only telemetry recommendations remain proposals; no telemetry code was implemented.
