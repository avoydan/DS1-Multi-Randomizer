# Implementation status

The current state of DS1 Multi Randomizer, in one page. **This is not a log.** Update it when the state changes; do not append a dated entry per task. A task's report belongs in its commit message, a decision in `docs/DECISIONS.md`, a finished feature in its own document, and the checks still owed in `docs/RELEASE_GATE.md`. (The earlier 2,900-line work log was replaced by this page on 2026-12-11 and remains in Git history.)

## Snapshot

| | |
|---|---|
| Last published release | **1.2.1** (GitHub, 2026-12-13, stable; commit `dc67b7f`, tag `v1.2.1`; a text fix on top of 1.2.0). Earlier: 1.2.0 (2026-12-13; commit `271a6ef`, tag `v1.2.0`), 1.1.0 (2026-12-10, 24 languages) and 1.0.0 (2026-12-09, the first stable release). Records and hashes: `docs/RELEASE_HISTORY.md`. **1.2.0 is the project's Known Good reference version** (`docs/DECISIONS.md`). |
| Next release | None in preparation. |
| Versions in the tree | desktop, backend and contracts `1.2.1`; FogHost project `0.9.1`, `HostVersion` `0.7.3`; generator profile `ds1tr-gen-v7` |
| Generation profile | `ds1tr-gen-v7` (current). v3 to v6 replay old Seed Codes; v1 and v2 are retired (`RETIRED_PROFILE`). `docs/GENERATION_COMPATIBILITY.md` |
| Distribution | GitHub Releases (Setup and Portable), unsigned, with build provenance attestations. **Nexus Mods:** the mod page is https://www.nexusmods.com/darksoulsremastered/mods/1621; the owner uploads the locally built Nexus edition by hand (no attestation). No in-app updates. |
| Platform | Windows 64-bit, Dark Souls Remastered only (PTDE out of scope) |

## What the application does

- **Randomization:** one master seed, one Seed Code; items and enemies/bosses through the combined DSR engine; fog gates and world transitions through FogMod (`FogHost`); automatic, bounded, recorded retries; validation before a world is offered. Architecture: `docs/ARCHITECTURE.md`.
- **Safe apply and restore:** generation in a workspace, Apply only on request, one pristine snapshot as the restore authority. The snapshot is trusted only through a bundled reference of a known original build or the person's confirmation (`docs/GAME_REFERENCE.md`).
- **Runtime:** offline (no outbound connection), backend in an Electron utility process (from 1.2.0) on a random loopback port with a per-session token, stopped on request when the application closes; no updater, no Free Cursor, no GameCursorHelper (removed 2026-12; `docs/DECISIONS.md`).
- **Interface:** React/Electron, 24 languages (AI-assisted translations, not all reviewed by native speakers; `docs/I18N.md`), run history, presets, Hint Sheet, diagnostics and support bundle, optional Skill Issue Mode.

## Feature status

| Feature | Status | Where |
|---|---|---|
| Fog Hints (Hint Sheet fog connections) | IMPLEMENTED | `docs/HINT_SHEET.md` |
| Spoiler Integrity (UNSPOILED / SPOILED / UNKNOWN ledger) | IMPLEMENTED | `docs/HINT_SHEET.md` |
| Spoiler Storage Protection (AES-256-GCM at rest, per-installation DPAPI key) | IMPLEMENTED, **runtime QA pending** | `docs/SECURITY_AND_PRIVACY.md`, `docs/HINT_SHEET.md` |
| Challenge Overlay (card above the game window; off by default) | IMPLEMENTED; tested by hand by the owner on earlier 1.2.0 builds and accepted by the owner's decision (not repeated on the final commit) | `docs/CHALLENGE_OVERLAY.md` |
| Window tracker (passive foreground-window polling through Koffi 2.16.4) | IMPLEMENTED; part of the owner's manual Challenge Overlay tests (same acceptance); the real Koffi load is an automatic check | `docs/CHALLENGE_OVERLAY.md`, section 3 |
| Original game files (reference-verified restore point, "Original game files" card, Steam verification, transactional re-save) | IMPLEMENTED; backend tests on synthetic data pass; **runtime QA on a real installation pending** | `docs/GAME_REFERENCE.md` |
| Internal QA mode (solver route, smoke tools; never in a public build) | IMPLEMENTED | `docs/INTERNAL_QA.md`, `docs/SOLVER_WITNESS.md` |
| Fog texts in every game language (1.2.1; fixes the `?ActionE` bonfire menu line) | IMPLEMENTED and released in 1.2.1; file-level test on a clean game copy passes; the owner confirmed the fix in the game before publication (not every language was read); the golden regeneration was not repeated for it | `docs/GENERATION_COMPATIBILITY.md` |

"Implemented" means the code exists and passed unit tests, mocks and static checks. It does **not** mean it was exercised on a real machine; an unrun test is not a pass.

## Verification state (release 1.2.0)

- **Release commit `271a6ef`, tag `v1.2.0`, published 2026-12-13.** Built, tested and attested by the release workflow on a hosted Windows machine: backend and desktop tests, typecheck, locales, the installation key through the real DPAPI, a real Koffi load, packaging and release verification, the installer's test program, and the installation test of the Setup it had just built (a first installation, the normal update, the clean reinstall refused without consent and done with it, an earlier rollback folder left alone, the uninstallation; 31 checks).
- **The local release gate (`docs/RELEASE_GATE.md`) ran on `a6c837d`**, whose application code is that of the release except for the display order of the language lists: stage 1; stage 2 (three start/close cycles of win-unpacked); stage 3 (the real DPAPI test 1 of 1, packaged storage QA 33 checks, the storage leak test); stage 5 (backend with the game environment 816 tests, 814 passed, 2 skipped; DsrDataTool 14; FogHost 127 passed, 17 skipped; QA telemetry 59; Golden 13/13); the automatic part of stage 6 (Portable: two start/close cycles with 28 checks, packaged storage QA 33 checks). All of it on the owner's computer with its security product active and no new exclusion; every scan the product logged for these runs ended, and no Windows stall was observed that day.
- **Golden on `33fda61`: 13/13 PASS** (v3 1, v4 3, v5 2, v6 4, v7 3), no fixture differs. The release commit differs from `33fda61` only in the release workflow, the CI installation test script and one line of `docs/RELEASING.md`; the generators, the backend and the fixtures are the same files.
- **1.2.1 (commit `dc67b7f`, tag `v1.2.1`, published 2026-12-13)** differs from 1.2.0 in the Fog texts only. The release workflow built, tested and attested it on a hosted Windows machine (a dry run on the branch first, then the run on `main`); locally only the focused text tests ran. The local release gate and the golden regeneration were **not** repeated for it (`docs/RELEASE_HISTORY.md`).
- **Accepted by the owner, not test results of the release commit:** stage 4 (Challenge Overlay with the game) and stage 7 (a usage session with the game) on the owner's earlier manual tests (`docs/DECISIONS.md`); the owner installed and checked the candidate build before publication (the owner's statement). **Not done:** a repeat of the migration check of a 1.1.0 profile on an isolated copy (one earlier start showed the data being migrated, but its driver stopped on a false alarm of its own, so it is not counted as a passed test), and a run of the Nexus package.

## Known limits and open items

- **Unsigned.** SmartScreen or antivirus may warn; `docs/CODE_SIGNING.md`, `docs/ANTIVIRUS_FALSE_POSITIVES.md`. The new `koffi.node` is unsigned too.
- **Windows system stalls** around launching the application are **unexplained**; nothing claims a fix. `docs/DIAGNOSTICS.md`, section 7 (libuv #5458 and the Chromium network-service sandbox are tracked there as things to re-check at each Electron update). **The update to Electron 45.7.0 is not a fix for them; its effect on them is not known.**
- **Start-up and shutdown changes in 1.2.0:** the backend hosted in an Electron utility process with a controlled stop (exit code 0, a forced end is a logged failure), every end of a child process logged, the publisher text aVoydan, and Electron 45.7.0. The QA tools start the application only through the launch gate (one ledger, at least 90 seconds between every two starts including the ones the gate does not make itself, and a passive stop signal: a scan the security product started and did not report as finished within 90 seconds). Two system stalls happened during starts of an earlier experimental build (2026-12-12); none was observed in the starts of the candidate since, which says nothing about how often they occur. The stop signal is a warning and a lock, not a protection, and neither the application stall nor the system stall is claimed solved. `docs/DIAGNOSTICS.md`, section 7.
- **Branch `experiment/electron-version-matrix` (kept, not merged; no part of 1.2.0 or of any artifact):** a minimal diagnostic Electron application with a one-start driver that goes through the launch gate. Four single starts on 2026-12-13 (44.7.0, 45.7.0, 34.5.8, and 34.5.8 with parallel process launch switched on) were all complete and reproduced no stall; the comparison is closed, and the probe is started again only for a new, concrete hypothesis. `docs/DIAGNOSTICS.md`, section 7.
- **Owed at the update to Electron 46:** the asynchronous `safeStorage` calls for the installation key (the synchronous ones are deprecated in 45 and removed in 46) and the changed `kill()` of a utility process. `docs/RELEASE_TRUST.md`, "Electron 44 to 45 compatibility notes".
- **Installer:** when the previous version's uninstaller cannot be started, the Setup asks and then replaces the program folder cleanly, with a rollback (`docs/RELEASING.md`, section 6). No rollback can run if the Setup is ended while it copies files; the previous version then stays in the `.rollback` folder. Security software can still block an installer or an uninstaller; that is recorded as its own outcome, never as a pass.
- **Portable under the security product of the test machine:** the launcher was analysed at every start (about 26 seconds each time), and the product's log records that it could not add its automatic exclusion (its own error 122) for the Portable launcher and the two helper programs (`docs/DIAGNOSTICS.md`, section 7). An observation; no cause is attributed.
- **The backend answers one request at a time while it prepares the world data.** At a first start with an original, reference-verified game the preparation ran 11.6 seconds in the one measured start, and the backend answered no other request in that time; the interface stayed drawn and answered. A performance limit to consider after 1.2.0, not changed under the feature freeze; how the start/close check judges it: `docs/DECISIONS.md`, `docs/RELEASE_GATE.md`.
- **Portable QA "installation key 0 bytes" FAIL:** cause unknown, not reproduced by analysis; the key diagnostic was added to find it (`docs/RELEASE_GATE.md`, A4).
- **Challenge Overlay limits:** exclusive fullscreen cannot show it; DPI-unaware window virtualization is unverified; OBS capture behaviour is untested and no compatibility is claimed.
- **Smoke world `quick-roaming-repeated`** fails its static check under v7 (a QA-aid scenario, **not a release blocker**). Its text and the in-app note now say it **requires re-validation**; no seed search was made (`docs/RELEASE_GATE.md`, section C; `docs/SMOKE_TESTS.md`). The test worlds have not been played on v7.
- **`tools/qa-telemetry`** (the owner-only Ceaseless QA tool) takes its workspace from `DS1TR_QA_WORKSPACE` or the repository's `.workspace/qa`, and the dotnet path from `DS1TR_DOTNET`; it is not built by CI, not packaged and not referenced by the application.
- **Retired Seed Codes:** v1 and v2 codes are refused (a documented break at 1.0.0).
- **Coverage reduced at 1.0.0:** the removed v1/v2 goldens were the only goldens for several combined-engine option sets (item modes, soul items, hostile NPCs, DLC off, event window, encounter bodies, key placement); the engine is shared, but those option sets have no golden.
- The published 1.0.0 notes still mention releases that no longer exist (historical wording, deliberately left).

## After 1.2.0

1. **Nexus Mods** is in the owner's hands: the mod page exists (`docs/RELEASING.md`, section 5), and the Nexus edition of 1.2.1 is built from the release commit (sizes and hashes in `docs/RELEASE_HISTORY.md`). What is uploaded there is not tracked in this repository.
2. **Noted for a later version, nothing started:** the backend answering one request at a time while it prepares the world data; the two items owed at the update to Electron 46; the repeat of the 1.1.0 profile migration check; the open items above.
