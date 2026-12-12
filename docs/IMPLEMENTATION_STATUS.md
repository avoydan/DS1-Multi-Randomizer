# Implementation status

The current state of DS1 Multi Randomizer, in one page. **This is not a log.** Update it when the state changes; do not append a dated entry per task. A task's report belongs in its commit message, a decision in `docs/DECISIONS.md`, a finished feature in its own document, and the checks still owed in `docs/RELEASE_GATE.md`. (The earlier 2,900-line work log was replaced by this page on 2026-12-11 and remains in Git history.)

## Snapshot

| | |
|---|---|
| Last published release | **1.1.0** (GitHub, 2026-12-10, stable; 24 languages). 1.0.0 (2026-12-09) is the first stable release. Records and hashes: `docs/RELEASE_HISTORY.md`. |
| Next release | **1.2.0, candidate prepared, not released** (no tag, no push, no publication). Feature freeze is in force: only fixes, documentation and the checks of `docs/RELEASE_GATE.md`. Release notes: `docs/release-notes/v1.2.0.md` (its verification status is completed from the QA record before publishing). |
| Versions in the tree | desktop, backend and contracts `1.2.0` (the candidate); FogHost project `0.9.0`, `HostVersion` `0.7.3`; generator profile `ds1tr-gen-v7` |
| Generation profile | `ds1tr-gen-v7` (current). v3 to v6 replay old Seed Codes; v1 and v2 are retired (`RETIRED_PROFILE`). `docs/GENERATION_COMPATIBILITY.md` |
| Distribution | GitHub Releases (Setup and Portable), unsigned, with build provenance attestations. **Nexus Mods: prepared, not published.** No in-app updates. |
| Platform | Windows 64-bit, Dark Souls Remastered only (PTDE out of scope) |

## What the application does

- **Randomization:** one master seed, one Seed Code; items and enemies/bosses through the combined DSR engine; fog gates and world transitions through FogMod (`FogHost`); automatic, bounded, recorded retries; validation before a world is offered. Architecture: `docs/ARCHITECTURE.md`.
- **Safe apply and restore:** generation in a workspace, Apply only on request, one pristine snapshot as the restore authority. The snapshot is trusted only through a bundled reference of a known original build or the person's confirmation (`docs/GAME_REFERENCE.md`).
- **Runtime:** offline (no outbound connection), backend on a random loopback port with a per-session token; no updater, no Free Cursor, no GameCursorHelper (removed 2026-12; `docs/DECISIONS.md`).
- **Interface:** React/Electron, 24 languages (AI-assisted translations, not all reviewed by native speakers; `docs/I18N.md`), run history, presets, Hint Sheet, diagnostics and support bundle, optional Skill Issue Mode.

## Feature status

| Feature | Status | Where |
|---|---|---|
| Fog Hints (Hint Sheet fog connections) | IMPLEMENTED | `docs/HINT_SHEET.md` |
| Spoiler Integrity (UNSPOILED / SPOILED / UNKNOWN ledger) | IMPLEMENTED | `docs/HINT_SHEET.md` |
| Spoiler Storage Protection (AES-256-GCM at rest, per-installation DPAPI key) | IMPLEMENTED, **runtime QA pending** | `docs/SECURITY_AND_PRIVACY.md`, `docs/HINT_SHEET.md` |
| Challenge Overlay (card above the game window; off by default) | IMPLEMENTED, **runtime QA pending** | `docs/CHALLENGE_OVERLAY.md` |
| Window tracker (passive foreground-window polling through Koffi 2.16.4) | IMPLEMENTED, **runtime QA pending**; never run on real Windows | `docs/CHALLENGE_OVERLAY.md`, section 3 |
| Original game files (reference-verified restore point, "Original game files" card, Steam verification, transactional re-save) | IMPLEMENTED; backend tests on synthetic data pass; **runtime QA on a real installation pending** | `docs/GAME_REFERENCE.md` |
| Internal QA mode (solver route, smoke tools; never in a public build) | IMPLEMENTED | `docs/INTERNAL_QA.md`, `docs/SOLVER_WITNESS.md` |

"Implemented" means the code exists and passed unit tests, mocks and static checks. It does **not** mean it was exercised on a real machine; an unrun test is not a pass.

## Verification state (this commit)

- **Run in the last full pass** (before the documentation cleanup): typecheck clean; desktop suite 329 passed, 1 skipped (the release verifier test skips against a stale pre-Koffi local build), 0 failed, without the real-DPAPI test; locale validation 0 errors; settings inventory up to date.
- **Golden compatibility 13/13** was last run on the 1.1.0 release commit `5c0be22`. It has **not** been re-run on the commits since, and determinism is **not freshly verified**. Seed Code derivation, profiles and the combined engine are unchanged in code since then. **FogHost's source did change** (the Fog-connections sidecar for the Hint Sheet, `FogConnections.cs` and a call in `HostRunner.cs`, written after every validator and never failing generation), so the shipped FogHost executable differs from 1.1.0's. That generated files are unchanged is a reading of the diff, not a test; the golden run on the final commit is the evidence (`docs/RELEASE_GATE.md`, check 1.7 and 1.8).
- **Not run since 1.1.0:** Electron and the packaged application, the game, Setup, Portable, packaged QA, FogHost and DsrDataTool, world generation, the production build, the full backend suite, the .NET tests, `npm ci` on the candidate. The real Koffi load has run once, in plain Node, with the tracker's loader (the passive Win32 calls only). All of it is planned in `docs/RELEASE_GATE.md`; the QA runs on the owner's main computer, in stages, through `tools/release/final-qa.mjs`.

## Known limits and open items

- **Unsigned.** SmartScreen or antivirus may warn; `docs/CODE_SIGNING.md`, `docs/ANTIVIRUS_FALSE_POSITIVES.md`. The new `koffi.node` is unsigned too.
- **Windows system stalls** around launching the application are **unexplained**; nothing claims a fix. `docs/DIAGNOSTICS.md`, section 7 (libuv #5458 and the Chromium network-service sandbox are tracked there as things to re-check at each Electron update).
- **Branch `experiment/norton-compat` (not merged, not part of the candidate):** the backend hosted in an Electron utility process with a controlled stop (exit code 0, a forced end is a logged failure), and the QA launch gate (one ledger, at least 90 seconds between every two starts, and a passive stop signal: a scan the security product started and did not report as finished within 90 seconds). **Runtime tests are stopped** after a second system stall at a single start through the gate (2026-12-12); the incidents and STOP files are cleared only by the owner. The stop signal is a warning and a lock, not a protection, and neither the application stall nor the system stall is claimed solved. `docs/DECISIONS.md` (the two decisions of 2026-12-12), `docs/RELEASE_GATE.md`, "The launch gate", `docs/DIAGNOSTICS.md`, section 7.
- **Portable QA "installation key 0 bytes" FAIL:** cause unknown, not reproduced by analysis; the key diagnostic was added to find it (`docs/RELEASE_GATE.md`, A4).
- **Challenge Overlay limits:** exclusive fullscreen cannot show it; DPI-unaware window virtualization is unverified; OBS capture behaviour is untested and no compatibility is claimed.
- **Smoke world `quick-roaming-repeated`** fails its static check under v7 (a QA-aid scenario, **not a release blocker**). Its text and the in-app note now say it **requires re-validation**; no seed search was made (`docs/RELEASE_GATE.md`, section C; `docs/SMOKE_TESTS.md`). The test worlds have not been played on v7.
- **`tools/qa-telemetry`** (the owner-only Ceaseless QA tool) takes its workspace from `DS1TR_QA_WORKSPACE` or the repository's `.workspace/qa`, and the dotnet path from `DS1TR_DOTNET`; it is not built by CI, not packaged and not referenced by the application.
- **Retired Seed Codes:** v1 and v2 codes are refused (a documented break at 1.0.0).
- **Coverage reduced at 1.0.0:** the removed v1/v2 goldens were the only goldens for several combined-engine option sets (item modes, soul items, hostile NPCs, DLC off, event window, encounter bodies, key placement); the engine is shared, but those option sets have no golden.
- The published 1.0.0 notes still mention releases that no longer exist (historical wording, deliberately left).

## Next steps to 1.2.0

1. Run `docs/RELEASE_GATE.md` by its execution plan on the main computer: seven stages, one at a time, through `node tools/release/final-qa.mjs run`; section A is blocking, section B is optional. First the existing dumps are preserved by the owner. State: stage 1 (build and automated checks) passes; stage 2 stopped under the STOP procedure and its incident is **unresolved**, so a persistent STOP lock refuses every further QA run until the owner resolves it (`docs/RELEASE_GATE.md`, "When a run must stop"); stages 3 to 7 have not been run.
2. Fix only what the gate finds (a fix is a new commit and a new QA record); finish the verification status in the release notes from the QA record.
3. CI dry run from a candidate branch (`create_draft` off), then the real draft with the golden attestation of the commit that passed stage 5.
4. Release by `docs/RELEASING.md` (the owner pushes, tags and publishes). Nexus is a separate decision.
