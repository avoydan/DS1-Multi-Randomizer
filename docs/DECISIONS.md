# Decisions

This file keeps decisions and their reasoning; it is not a changelog and Git history is the full log. Every entry carries one status:

- **ACTIVE**: in force today.
- **SUPERSEDED**: replaced by a later decision (named in the entry); do not act on it.
- **HISTORICAL**: describes a frozen profile, a retired engine version or finished work; kept for the reasoning. Read it as a record, not as an instruction.
- **DEFERRED**: considered and postponed on purpose; not implemented.
- **REJECTED**: considered and refused; do not bring it back without a new decision.

A status may say "in part": the entry then names which part is replaced and which part stays in force.

The entries are not strictly in date order (the newest cluster is at the top, the rest follows roughly newest first, with some late additions at the end). A feature that an entry describes but a later entry removed (the free cursor, the in-app updater, the download of Fog data) must not be restored from the older text. The current facts are in `docs/ARCHITECTURE.md` and `docs/IMPLEMENTATION_STATUS.md`.

## The agent instruction file is internal: untracked, ignored, removed from the published history (2026-12-12, owner decision)

**Status: ACTIVE.**

1. `AGENTS.md` (the working rules for the AI agents) is an internal file. It exists only on a developer's machine; Git ignores it in every folder (`.gitignore`), and it is in no public material: no branch, no tag, no source archive, no package.
2. The history of the repository is rewritten once (`git filter-repo`, this one path removed and nothing else) so that no reachable commit contains the file. It is a deliberate, single exception to the rule against rewriting published history. Every commit hash and both annotated tag objects change; the rest of every commit stays as it was (the same files, message, author and dates).
3. **Hashes written before the rewrite are not edited.** In documents, QA records, release manifests, the `build-info.json` of the published 1.0.0 and 1.1.0 files and their build provenance attestations they name the commits that were really built and tested; they no longer resolve in the repository. The map from the earlier hashes to the present ones is kept locally and is not part of the repository.
4. The release verification (`tools/release/release-verify.mjs`) fails when Git tracks a file of that name, or when the package, the release folder or `app.asar` contains one. The check covers this one file name; widening it needs its own decision.
5. Older entries below and other documents name `AGENTS.md` as the source of a rule. Read that as "the project's working rules"; what a reader of the repository needs is in the documents listed in `docs/README.md`.

## Challenge Overlay: generation date on the card and corrected default offsets (2026-12-12, owner decision after the manual test)

**Status: ACTIVE.** Refines the two entries below (item 3 "Defaults" of the next entry is superseded by item 1 here); the identification algorithms, the Spoiler Integrity ledger, generation and Seed Codes are not touched.

1. **Default offsets.** Bottom-right corner, **2 %** horizontal and **15 %** vertical (they were 15 % and 2 %, the wrong way round). The defaults and the values "Restore defaults" puts back are the same constants. A saved preference is never rewritten: a person whose settings file holds explicit offsets keeps them, and a value that is missing still falls back to the default. The positioning mechanism (`computeOverlayPlacement`) is unchanged.
2. **Generation date.** The card always shows when the applied world was generated, in all three layouts and in the settings preview: `YYYY-MM-DD HH:mm` in the local time zone of the computer (the label is translated, the date format is not). The time is the creation time of the world's own run-history record (`createdAt`), written once at generation: a repeated Apply, a Restore, a refresh of the overlay or the clock never change it, and it is never the Apply time, the game start or the current time. A regeneration of the same Seed Code keeps the original time (the history rule: the same world is not a new run).
3. **No reliable date.** A record with a missing, unparseable, pre-2018 or more-than-a-day-in-the-future time shows "no data" (translated) in the same row; a date is never made up. The backend (`reliableGeneratedAt`) and the main process (`formatGeneratedAt`) apply the same bounds.
4. **Size.** The date is one more row (17 px plus the 3 px gap) in every layout, so the default card is 93 px high instead of 73 px; `cardSize` counts it and the CSS pins it.

**Status: ACTIVE.** Refines the entry below; the identification algorithms are not touched.

1. **Identifier.** The card shows the Full Seed Code (default) or the Seed Fingerprint (`idMode`: `seed`, `world`; the default changed from the fingerprint to the full code by owner decision, saved choices are kept); showing both together was offered and removed (owner decision). The modes of the earlier candidates are read as `compact` and `full` = `world` and `seed`, and a saved `both` = `world`. A Seed Code over 300 characters is replaced by the labeled Seed Fingerprint, never cut off.
2. **Layouts.** `vertical` (default, owner decision after the manual test), `horizontal` and `minimal` (no background panel; the text has a dark outline). All always show the name DS1 MULTI RANDOMIZER, the version, the Spoiler Integrity status and the identifiers. The card size comes from `cardSize` in the main process and travels in the view, so a layout, a language or a Seed Code cannot clip anything.
3. **Defaults.** Bottom-right, 15 % and 2 % (superseded: now 2 % horizontal and 15 % vertical, see the entry above), scale 100 %, background opacity 70 % (30 % transparent). Saved preferences are never overwritten. "Restore defaults" resets the corner, the offsets, the scale and the opacity, nothing else.
4. **Names (owner decision).** On screen, World ID is called **Seed Fingerprint** (PL "Skrót seeda") and Seed Code is called **Full Seed Code** (PL "Pełny kod seeda"), in the settings, the preview, the card, the documentation of this feature and the 24 languages; a tooltip explains that the fingerprint is a short, deterministic identifier of the Full Seed Code and cannot recreate the world alone. Only labels changed: algorithm, `W-` format, code identifiers and saved settings are the same.
5. **Randomizer tags (owner decision).** The card shows small tags (Items, Enemies, Bosses, Fog) for the randomizers active in the **applied** world, from the settings recorded with that world (`activeRandomizers` in the applied-world answer, the same rule as the chips of the run history), never from the settings being edited; switch `showRandomizers`, default on, live and kept. Seed Code, generation and Spoiler Integrity are untouched.

## Challenge Overlay: informational only (no watermark), anchor and percent positioning, configuration in Extras, tray independent (2026-12-12)

**Status: ACTIVE.** Unreleased work on `main` after 1.1.0 (1.2.0 candidate). In part supersedes what the 1.2.0 candidates did (below); the window tracker decision that follows stays in force.

1. **No watermark.** The overlay is an informational aid, not an anti-cheat and not a recording-verification mechanism. The faint changing watermark of the earlier candidates is removed completely (generator, drawing, setting, translations, tests); the overlay does not return to verifying recordings. The card shows the status, the application name and version and the chosen identifier (Seed Fingerprint or Full Seed Code: the entry above) and nothing else. The 60 s refresh timer stays: it keeps the Spoiler Integrity status fresh against the 90 s limit.
2. **Position.** The nine fixed positions and four sizes are replaced by an anchor corner, two offsets of 0 to 100 % (step 0.1) of the room the card has left, and a scale of 50 to 200 % (step 5), computed from the real client area of the game window (`docs/CHALLENGE_OVERLAY.md`, section 4). Defaults: bottom-right, 15 %, 2 %, 100 % (changed in the entry above). Position and scale are global local preferences, not part of the Seed Code; old stored positions are converted on load.
3. **Where.** The configuration (switch, position, scale, preview, defaults) lives in Your game -> Extras. The preview is a pure computation (no tracker, no Koffi, no window).
4. **Tray.** The option to keep the application in the system tray stays in the application settings and no longer depends on the overlay: it is stored in the same settings object (`challengeOverlay.tray`, so nothing is migrated), but the tray exists whenever its setting is on. (The earlier candidates made the tray require the overlay; the owner asked for the tray to stay an application setting, and the two instructions were read as: separate in the interface and in behaviour. To go back to the old coupling, `trayWanted` in `electron/trayPolicy.ts` would again require `enabled`.)
5. **The overlay follows the game folder the interface validated**, not a path remembered in the settings file (a stale remembered subfolder made the card vanish after a restart).

## Challenge Overlay window tracker: passive foreground polling with Koffi 2.16.4 in the main process (2026-12-10)

**Status: ACTIVE.** Unreleased work on `main` after 1.1.0; runtime QA pending (`docs/RELEASE_GATE.md`).

The overlay follows the game window by polling the foreground window from the Electron main process through Koffi. Details and the dependency review are in `docs/CHALLENGE_OVERLAY.md`, section 3.

- **Approved:** Koffi in the main process, exactly the ten Win32 calls listed there, `PROCESS_QUERY_LIMITED_INFORMATION` only, lazy initialisation, fail-hidden behaviour. Koffi is pinned to 2.16.4 with the binary hashes in `apps/desktop/scripts/koffi-pin.json`.
- **REJECTED:** a helper EXE, a custom C/C++ addon, memory reads, window or process enumeration, hooks and anything that injects into or reads the game process; Koffi 3.5.0 (too new, a recent leak regression, a different distribution layout).
- **DEFERRED:** `SetWinEventHook` instead of polling; reconsider only after the runtime QA of the polling tracker.

## Windows system stalls: no cause is established and no fix is claimed (2026-12)

**Status: ACTIVE** for the limits below; the investigation itself is open (`docs/DIAGNOSTICS.md`, section 7).

- **SUPERSEDED in part (2026-12-12) by "The backend runs in an Electron utility process and stops in control", which is part of the 1.2.0 candidate since 2026-12-13:** the backend was started by Electron's main process with Node `spawn` (not `detached`), and `utilityProcess` for the backend was deferred. That is still the state of the published releases up to 1.1.0. **DEFERRED (unchanged):** `detached` spawning, enabling Chromium's network-service sandbox. **REJECTED (unchanged):** `NetworkServiceInProcess`, a custom Electron/Chromium build, weakening the sandbox.
- The application never presents an unconfirmed cause as a fact, and the release notes keep saying the stalls are unexplained. libuv PR #5458 is checked at every Electron update.
- The Portable edition stays; publication proceeds with the limit stated (owner decision, 2026-12-08).

## Localization: 24 languages, official game names where they exist, static bundling, developer-only text exempt (2026-12-09; unreleased work on `main` after 1.0.0, no version bump)

**Status: ACTIVE.**

Owner mission: the whole interface in 24 languages (en, es, zh-CN, pt-BR, tr, de, ko, pl, fr, zh-TW, it, uk, ja, cs, th, pt-PT, sv, fi, hu, no, nl, vi, ro, da), nothing else about the product changes. Decisions taken while doing it (`docs/I18N.md`, `docs/I18N.md`, `docs/I18N_STYLE_GUIDE.md`, `docs/I18N_GLOSSARY.md`):

- **The language never reaches generation.** Not in the Seed Code, the settings, a hash, the manifest or history identity. Generator, seed derivation, fog, RNG, `ds1tr-gen-v7` and every golden fixture are untouched (a diff of those paths since the pushed base is empty). The only backend change is the English wording of user messages.
- **Official Dark Souls Remastered names wherever the game is localized in that language** (es, fr, it, de, pt-BR, pl, ja, ko, zh-CN, zh-TW; pt-PT takes the Brazilian names, the only Portuguese the game has). **Polish changed policy:** it used to keep English names like every language; it now uses the official Polish names, from the game's own text files (`docs/I18N_GLOSSARY.md`). Where the game has no localization (tr, uk, cs, th, sv, fi, hu, no, nl, vi, ro, da) proper names stay English and only the words around them are translated: no invented local names for bosses, places, items or mechanics. Runtime game names (hint sheet, plan preview) arrive as parameters in English and are framed in quotation marks; localized lookup is a possible later step.
- **es is one neutral Spanish; pt-BR and pt-PT, zh-CN and zh-TW are separate real translations** (written without reading each other; the overlap was measured and is names and short words only). `no` is Bokmål. System-language resolution is region- and script-aware (Hant/TW/HK/MO to zh-TW, PT/African Lusophone regions to pt-PT, nb/nn/no to no).
- **All languages are bundled statically** (eager `import.meta.glob`), not loaded on demand: the packaged application loads from files and must not depend on chunk loading; switching is instant. Cost: about 3.3 MB of JSON in the renderer bundle.
- **`main.json` is a locale area for the Electron main process, compiled into `electron/mainMessages.generated.ts`** by `tools/i18n/sync-main-messages.mjs` (a test fails when it is stale), because the main process is compiled separately and cannot import renderer files. The language code list therefore exists twice (renderer and main process); a test keeps them identical.
- **The developer-only test-world panel (`smoke`, 273 keys) is translated for English and Polish only.** It is shown only under Advanced for QA; the other 22 languages fall back to English there. Documented exemption (`DEVELOPER_ONLY_AREAS`), pinned by a test; every other area is 100 % in every language.
- **Keyboard keys are not protected tokens** (a translator writes the key as that language's keyboards label it); **Seed Code gets a natural local equivalent**; the feature names Race Mode, Race Mode +, Skill Issue Mode and Laundromat Mixup stay English.
- **Generation-failure semantics are the 1.0.0 ones in every language:** an internal retry is not a failure; a final failure says the new world was not created and the currently applied game was not changed; a retired v1/v2 Seed Code is explained as "made with a generation profile retired in 1.0.0, its world can no longer be recreated" and offers a new world.
- **Quality statement:** all translations except English and Polish are AI-written and not reviewed by native speakers; the mechanical gates (keys, placeholders, script, budgets, nine-width layout sweep, glyph check) pass. Installer (NSIS) languages stay English and Polish (deferred). No pseudo-locale.
- **The word "randomizer" is the recognisable loanword in every language except hu and cs (decision 2026-12-10, before 1.1.0).** sv, fi, es, pt-PT, vi and no had native coinages (*slumpverktyg*, *satunnaistin*, *aleatorizador*, *ngẫu nhiên hóa*, *randomiseringsmotor*) that sit next to the product name "DS1 Multi Randomizer" and next to the community tools every Dark Souls player knows; they now use *randomizer* (inflected only where natural). hu *randomizáló* and cs *randomizér* are established forms and stay; nl already used the loanword. Public wording for the release: "AI-translated with semantic and UI QA", never "native reviewed". Details: `docs/I18N.md` section 14.

## 1.0.0: the generator profiles v1 and v2 and the frozen FogHost 0.5.0 are retired; the Seed Code break is intentional (2026-12-08)

**Status: ACTIVE.**

Owner decision (DS1 1.0.0 stable offline release). The previous decision (below) removed the download but left the legacy profiles runnable only with a data folder the player would have to supply. 1.0.0 removes them instead, so that nothing in the product needs external FogMod data, a cache or an override.

- **Retired:** profiles `ds1tr-gen-v1` and `ds1tr-gen-v2`; the frozen FogHost 0.5.0 (wire schema 2) with its packaging, self-check, allowlists and release inventory entries (`tools/fog-host-legacy/`); `DS1TR_FOG_DATA_ROOT` (application and backend), the world-data cache read, `WORLD_DATA_LEGACY_UNAVAILABLE`, the legacy tracked-items module and the v1/v2 branches of the progression model and prerequisites; the twelve golden fixture files of v1/v2 and the parity harness `fogRuntimeParity.mjs`.
- **Seed Codes:** a v1/v2 code is read far enough to identify its profile and refused with `RETIRED_PROFILE` (plain English and Polish message), not `UNSUPPORTED_PROFILE`. No fallback to another profile (it would be a different world under the same code), no download. History entries of those profiles stay visible with a "retired" badge, Regenerate is disabled, Apply and Restore of an already generated world keep working. This break is documented, not hidden: `docs/GENERATION_COMPATIBILITY.md` ("Retired profiles"), the README and the 1.0.0 release notes.
- **Not changed (checked):** profiles v3 to v7, their seeds, RNG and options. All 13 golden worlds (v3 1, v4 3, v5 2, v6 4, v7 3) regenerate bit-for-bit on a computer with an empty state folder, no legacy cache and no override. No fixture of a supported profile was edited or re-recorded; deleting the v1/v2 files is the only fixture change. The `ds1tr-gen-v7` profile stays current (no v8).
- **Kept on purpose (shared with v3 to v7 or part of a stable contract):** `seed-derivation-v1`, the roaming-boss fit policy `legacy-v1` (v3), `protected-v1`, `compact-fog-item-tracking-v1`, `sampling-v1`, `ds1tr-local-fog-data-v1`, the `DS1TR1-` prefix, the dictionary in `seedCode.ts` (a byte-for-byte contract that happens to contain the retired id), and the C# FogHost's own handling of the `legacy-fogmod` annotation source and its test harness (which still reads `DS1TR_FOG_DATA_ROOT`; its data tests are reported as skipped without it).
- **Consequence for coverage:** the v1 fixtures were the only goldens for several combined-engine option sets (item modes, soul items, hostile NPCs, DLC off, event window, encounter bodies, key placement). The engine is unchanged and shared by v3 to v7, but golden coverage of those option sets is smaller; it is not replaced by re-recording anything.
- **Orphan data:** a cache folder `f394fa536ba9b66d` from an earlier GitHub build is neither read nor deleted.

## The shipped runtime makes no automatic outbound Internet connection: the legacy Fog data download is removed (2026-12-08)

**Status: ACTIVE.**

Owner decision. DS1 Multi Randomizer runs fully locally. The one remaining runtime download, the GitHub edition's fetch of 40 FogMod static files for legacy generation profiles v1/v2 from `raw.githubusercontent.com` (`defaultFetchBytes`, `download()`, `allowUpstreamDownloads` in `worldData.ts`/`fogPrerequisites.ts`, gated by `DS1TR_DISTRIBUTION=github`), is **removed completely**, not disabled: no download function, no retry, no remote hash verification, no cache write of downloaded files, no GitHub-versus-Nexus distinction for data, no dormant path. The statement the project now stands behind: *DS1 Multi Randomizer does not make automatic outbound Internet connections during normal runtime* (loopback between the window and its own backend is not Internet; links the person clicks are not automatic). Evidence and its limits: `docs/NETWORK_AUDIT.md`.

- **Why the data was not simply added to the package:** 39 of the 40 files are FromSoftware event and talk scripts edited by the FogMod author plus layout files without a redistribution statement; the project's own provenance decision (`docs/FOG_DATA_PROVENANCE.md`, `AGENTS.md`) forbids bundling them. Only `fog.txt` (Apache-2.0, unmodified) ships, for profile v7. So the legacy set cannot be made complete inside the package.
- **What legacy Seed Codes (v1/v2) now do (superseded by the 1.0.0 decision above, which retires both profiles):** the profiles and the frozen FogHost 0.5.0 stayed, so a v1/v2 Seed Code generates exactly the same world as before **when a complete SHA-256-verified copy of its data is already on the computer** (`<state>/world-data/f394fa536ba9b66d`, filled by earlier GitHub builds, or a folder named by the developer override `DS1TR_FOG_DATA_ROOT`). Otherwise the app says `WORLD_DATA_LEGACY_UNAVAILABLE` ("older Fog data that is not part of this application and is never downloaded; use a newer Seed Code"), creates nothing and fetches nothing. Profiles v3 to v7 need no legacy data. Removing the v1/v2 profiles and the frozen host altogether is possible but is a compatibility break, and was not done (open owner decision).
- **Also removed:** the error codes `WORLD_DATA_OFFLINE` and `WORLD_DATA_DOWNLOAD_CORRUPT` (and their English and Polish texts that sent the person to "check your internet connection"), the `downloaded` counter of the world-data result, the `DS1TR_DISTRIBUTION` environment variable passed to the backend (the distribution remains build metadata for logs, release verification and the Nexus link), and the claim in the package notice that GitHub builds download data.
- **Found by the audit and fixed:** Electron's built-in spellchecker is on by default and, on Windows, downloads hunspell dictionaries from the Chromium CDN. It is now switched off (`spellcheck: false` and `setSpellCheckerEnabled(false)`).
- **Kept true by machinery:** `apps/desktop/electron/offlineRuntime.test.mjs` (source), the trap tests in `worldData.test.mjs`, and `tools/release/release-verify.mjs` (the built package: no network code, bundled data present with its pinned SHA-256, no upstream file needed by the Compact and V7 data sets).
- **Not changed:** generation, seeds, RNG, profiles, golden fixtures (none re-recorded), published release 0.43.0 and its notes (historical: they still describe the removed download), version number (the next release number is the owner's decision).

## The in-app update check is removed: the application is offline-only for updates (2026-12-08)

**Status: ACTIVE.**

Owner decision. DS1 Multi Randomizer has **no built-in mechanism for checking for or installing updates**: the "Updates" section of Application settings (the check button, the automatic-check switch, "last checked", the notice line and the card in About), the update settings (`updates.autoCheck`, `lastCheckAt`, `lastCheckOk`), the main-process updater (`updater.ts`, `updateRuntime.ts`, `githubReleaseApi.ts`, `updateSource.ts`, the 20 s start check, the 6 h timer, the `updates:*` IPC calls, the preload `updates` API, the browser-preview stub), and the `electron-updater` library with its staging step are removed, not hidden or disabled. Reason: the shipped application was meant to be offline-only (the Nexus Mods rule on network connections was the reason for that design); a section that sends a request to GitHub is a regression against it. A new version is downloaded by hand from the official distribution page. This claims nothing about Nexus policy beyond what docs/RELEASING.md and docs/PRE_NEXUS_AUDIT.md already record. Compatibility: an old `settings.json` that still holds the `updates` object is read without an error, the key is ignored (`REMOVED_SETTING_KEYS` in `electron/settings.ts`), and the file is NOT rewritten because of it. Not changed: the GitHub release flow (`release.yml`, `release-assets.mjs`, `latest.yml`, the blockmap and `resources/app-update.yml` are still produced and cross-checked as inert release metadata that nothing in the application reads; the release repository is now read from the `publish` block of `electron-builder.yml` instead of `updateSource.ts`), the generator, Fog, Seed Codes, Apply and Restore, the backend process management and the version (0.43.0, unreleased). `release-verify.mjs` now fails any package whose `main.js`, source or `app.asar` holds a trace of an update mechanism or the updater library. The one remaining outbound request of the shipped runtime is not an update check: the GitHub edition may download FogMod static data for the legacy generation profiles v1/v2 when the files are missing (hash-verified; never in the Nexus edition). The earlier update decisions below are history and are superseded by this one. Dropping the `publish` block and the metadata files is a separate decision for the owner.

## The free-cursor feature and its helper are removed (2026-12-05)

**Status: ACTIVE.**

Owner decision. The optional "free cursor in menus" convenience (`freeCursorInMenus` and `freeCursorShortcut` in `settings.json`, the card in "Your game", the IPC calls, the Electron `CursorHelper` watcher with its periodic `tasklist.exe` probe, and the self-contained `GameCursorHelper.exe` with its project, packaging, release policy and verifier entries) is removed from the product, not hidden or disabled. **Feature removed as unnecessary process-management complexity during the system-stall investigation.** It is NOT claimed to have caused the stall: the root cause is unproven (docs/incidents/2026-11-08-system-stall.md; a kernel dump showed process creation and a security driver on the blocked stacks, which is an observation, not a cause (`docs/DIAGNOSTICS.md`, section 7), and a build without the probe, the diagnostic A/B build of 2026-11-09, did not remove it). It was the only user of `GameCursorHelper.exe` (checked: no other reference in the source, the build or the package), so the helper is removed with it; the temporary diagnostic guard `DIAGNOSTIC_CURSOR_PROBE_DISABLED` of that experiment is gone too. Compatibility: an old `settings.json` that still holds either key is read without an error, the keys are ignored, and the file is NOT rewritten because of them (they disappear when the file is saved for another reason). Not changed: the backend's `tasklist` check before Apply and Restore (`gameState.ts`), `reg query`, the backend spawn, and Skill Issue Mode (the other local game convenience). The earlier decisions below about the helper are history and are superseded by this one. Version stays 0.43.0 (not released).

## The solver witness observes the accepting search and lives next to the run (2026-11-04)

**Status: ACTIVE.**

The owner needs to see why a world is believed solvable. Decisions: (1) the proof is recorded **inside** the search that accepts the world (an optional, read-only `WitnessObserver` parameter of `GraphChecker.Check`, null for every other caller), never rebuilt afterwards and never from `NodeRecord` state that later paths rewrite; (2) FogHost writes `solver-witness.json` as a sidecar next to its log, outside `game/` and outside the response schema (the backend parses the response strictly and the package is hashed), and a failure to write it is logged and never fails generation; (3) the backend keeps the accepted attempt's witness plus the run context in the run folder (like `hints.json`), renders `solver-route.md` from it, and exposes it through one typed route and one panel; (4) nothing about generation changes: no profile, no Seed Code, no V7, `HostVersion` stays `0.7.3` because profiles pin it (only the FogHost project version moved); (5) the witness reports metadata only: an edge kind is named only if the catalog data supports it (the compact catalog has no ladder, drop or elevator tag, so none is shown), and gate descriptions are the catalog's own text. Findings about suspicious routes are recorded in `docs/SOLVER_WITNESS.md` and are not fixed until the owner has tried the route in the game.

## Free cursor helper runs only during a Dark Souls Remastered session; releases come only from the workflow (2026-10-31)

**Status: SUPERSEDED (in part).** The free-cursor feature and its helper were removed on 2026-12-05; do not restore them. The rule in the last paragraph, that public releases come only from the `Release (draft)` workflow, remains ACTIVE (`docs/RELEASING.md`).

*Superseded on 2026-12-05: the free-cursor feature and its helper were removed (see "The free-cursor feature and its helper are removed (2026-12-05)"). The text below is history.*

The saved `freeCursorInMenus` preference used to start `GameCursorHelper.exe` at every application start, and the helper installed a global `WH_KEYBOARD_LL` hook before it checked for the game. Electron now only arms a light check (one `tasklist` call every 10 s while the setting is on); it spawns at most one helper per game session when `DarkSoulsRemastered.exe` exists, whether the game was started from the app's Steam button or directly from Steam, and stops it when the game is gone or the setting is off. The helper additionally exits without a hook when the game is not running and runs as one instance per Windows session. This reduces an unnecessary startup hook; it does not make the helper trusted and is not an antivirus remedy.

Public releases are produced only by the `Release (draft)` workflow (hosted build, verification, draft, owner publishes; prerelease by default). v0.39.2 was uploaded by hand from another account and is the one release outside that flow; it is not a precedent. Releases are never replaced: a fix ships as a higher version.

## V3/V4 Compact Fog runs on the shipped FogHost; V5 goldens refreshed (2026-10-31)

**Status: ACTIVE.**

`ds1tr-gen-v3` and `ds1tr-gen-v4` now list FogHost `0.7.3` next to `0.6.0`. The 0.6.0 build no longer ships, so v3/v4 Seed Codes with Fog were refused with `GENERATION_PROFILE_MISMATCH`. Admission is justified only by proof of byte-identical output: the frozen v3 golden and an 11-world differential against a 0.6.0 host built from `eaa8b68` (see `docs/GENERATION_COMPATIBILITY.md`). No profile, catalog or fixture of v1-v4 changed.

The two pre-release V5 goldens were re-recorded because later accepted V5 fixes (`15e58e9`, `0992b8e`, `abc6a52`) legitimately changed the graph a Fog seed produces. The Ceaseless validator and the five-attempt Fog budget are unchanged; a world the conservative validator rejects remains an accepted limitation, and the full-triple golden now uses a deterministic accepted master seed (`golden-v5-route-search-7`) instead of a rejected one.

## Keep the Ceaseless fixed-route safety gate pending itinerary proof (2026-10-26)

**Status: SUPERSEDED.** By the `ds1tr-gen-v6` entry ("fix the start trap at its root"); profile v5 keeps the gate frozen.

The V5 catalog fingerprint was updated only after a semantic comparison showed that all changes were previously approved boss-fog actionability and Ceaseless route work, with zero unexplained changes, and independent exports reproduced the new value. This reconciles the unpublished profile pin; it does not loosen Fog validation. V1-V4 remain frozen.

A real backend study over 1,000 deterministic master seeds found a 24.8% generation success rate. Every failed Fog attempt was rejected by the existing Ceaseless post-boss rule for event `11410410`; 20 sampled cases were accepted by pinned FogMod's graph checker but remained unproven as physically safe itineraries. Keep the current fixed-only return requirement and retry budget unchanged until an itinerary-based model is independently grounded in physical routes and boss lifecycle/actionability. Do not treat upstream graph acceptance as proof and do not raise retries to hide the rejection rate. The product-level choice to authorize an itinerary model remains open.


## V5 boss-gated routes require the encounter's physical exit (2026-10-23)

**Status: HISTORICAL.** Describes frozen profile v5; v6 and v7 supersede it for new runs.

Compact Fog V2 must prove a boss-gated destination is physically reachable
after the boss is defeated. Global graph reachability is insufficient because
an unrelated randomized Fog entrance can make a destination reachable while
the encounter remains a physical pocket. The V5-only postcondition starts at
the encounter with its completion condition set, traverses that encounter's
named exit entrance, then permits only fixed physical routes. It rejects the
seed with retryable `FOG_SEED_UNSOLVABLE` when a second randomized entrance is
required. The optional `GraphChecker` edge predicate defaults to unrestricted,
so V1–V4 retain their existing graph behavior. For Ceaseless, the lower Demon
Ruins route is owned by main `demonruins`, gated by event `11410410`; the
Ceaseless pocket has no local shortcut to `demonruins_lava`. The exact owner
reproduction rejected Fog attempt 0 and succeeded on attempt 4 under the
catalog that existed when this decision was recorded. The later boss-gate
actionability expansion changes the randomized pool, so that attempt result is
historical, not a current V5 generation guarantee. Current retry outcomes are
recorded in `docs/IMPLEMENTATION_STATUS.md`.
This is a pre-release correction to V5; V1–V4 remain unchanged. Details and
real-format verification are recorded in `docs/COMPACT_FULL_FOG_V3.md` and
`docs/IMPLEMENTATION_STATUS.md`.

## V5 boss fog actionability follows each gate's lifecycle state (2026-10-25)

**Status: HISTORICAL.** Describes frozen profile v5; v6 and v7 supersede it for new runs.

Compact Fog V2 must create a randomized source action for every active boss
fog side and preserve the verified source-state flags. A visible MSB fog object
alone does not prove that the player can interact with it. The Gaping Dragon
outside side is available before the fight (`o1400_0000`, flag `0`); its arena
side uses the verified completion flag `2`. The Artorias arena exit side is
available after completion flag `11210001` is set (`o2916_0000`); the separate
forest-to-arena entrance remains a distinct transition. Tests verify the
generated action regions and Event 5700 mode-0 dispatchers for both sides of
all 24 active boss gates, in addition to the two pristine encounter action
checks. The post-boss fixed-route validator remains required for Ceaseless;
Gaping and Artorias are represented by their own randomized, completion-gated
entrances and do not use that fixed-route postcondition. This policy is limited
to Compact V2 and does not change V1–V4.

## Restore FogMod default Ceaseless landing for pre-release V5 (2026-10-22)

**Status: HISTORICAL.** A pre-release V5 correction; the profile is frozen.

Owner gameplay QA showed that the trigger-region-centered spawn used by the
initial V5 implementation fell below the map. The pinned FogMod Entrance
`o4961_0000` BSide has no `BossTrigger`, `BossTriggerArea`, `CustomWarp`, or
`ActionRegion`; the pinned writer derives the player warp from the fog object
transform. Compact V2 therefore clears those spawn overrides on this exact
side and preserves the host-only encounter-start event identity
`11415371`. No coordinate is authored by hand.

The encounter-start event `11415371` (which checks region `1412698`) is distinct
from the boss-death progression event `11410410`. V5 graph reachability still
requires the exact directed Ceaseless boundary with default landing semantics;
the lava route remains gated by `boss_defeated_11410410`, and visiting the boss
Area alone does not unlock it. This is an explicitly authorized correction to
unreleased V5 output; V1-V4 behavior and fixtures remain frozen. It does not
claim successful gameplay until owner in-game QA passes.

## Compact Fog V2 uses explicit boss-completion progression in profile v5 (2026-10-21)

**Status: HISTORICAL.** Describes frozen profile v5; catalog details are in `docs/COMPACT_FULL_FOG_V3.md`.

The owner selected Path A: represent boss completion as a typed V5-only graph
condition rather than restore the unconditional Ceaseless/lava shortcut or
reject ordinary Fog combinations. The Compact Fog V2 route
`demonruins_ceaseless -> demonruins_lava` requires
`boss_defeated_11410410`; the reverse edge is absent. The condition is backed
by the project-owned boss event identity, pristine event-970 completion-flow
facts, and the independently evidenced physical-route policy. A
`DefaultFlagCols` collision mapping does not create a route by itself.

The initial checker kept boss completion distinct from Area and item
visitation, but incorrectly required a trigger-centered spawn. The 2026-10-22
decision above supersedes that physical-placement rule: Ceaseless now uses
FogMod's default object-relative landing. The checker still models an
accessible encounter as defeatable for reachability; it does not simulate
combat. The game sets the real completion flag on boss death.

This policy is assigned only to `ds1tr-gen-v5`, which is now
`CURRENT_GENERATION_PROFILE` for new worlds for local owner gameplay QA.
Profiles v1-v4 and their generated
behavior remain frozen. “Compact Fog V2” names the catalog/policy generation;
it is not the historical profile `ds1tr-gen-v2`. Promotion initially changed
only the default profile selection. The later landing correction is recorded
above and is not a release-readiness or gameplay-verification claim.

Pristine event `11410090` was classified as an unreferenced, non-randomizable
system script, not evidence for a Ceaseless route. It has parameter-bound
short-warp operations but no `InitializeEvent`/`InitializeEventNoSkip` caller
in any pristine DSR EMEVD archive; the target fields are placeholders and no
runtime source/destination can be resolved. The actual encounter-start event
is `11415371`. Upstream FogMod records were comparison-only and did not define
the V5 policy. Details and evidence are in `docs/COMPACT_FULL_FOG_V3.md`.

## Skill Issue Mode is a local post-generation convenience

**Status: ACTIVE.**

Date: 2026-10-20

Skill Issue Mode is a default-off local gameplay convenience in the Your game view. Its setting lives in Electron `userData/settings.json`; the renderer sends it on each run as a separate operational `localGameplay` value, not through `RandomizerConfig`. It applies after normal generation, without restart, and changes only the generated package's starting-character `CharaInitParam`. Seed Codes, profiles, presets, canonical options, RNG streams, placements, and Fog topology remain unaffected. `ownerQaLoadout: true` remains a diagnostic manifest marker, and `DS1TR_OWNER_QA_LOADOUT=1` remains an internal override. When normal output has no GameParam archive, the tool copies the verified pristine binder into the package and edits only `CharaInitParam`; this enables Fog-only and launcher-only operation without changing normal engine behavior.

The actual DSR `CHARACTER_INIT_PARAM` definition maps displayed Resistance to `baseDurability`; `baseLuc` is a separate field and must not be used as a proxy. The Soul Level is derived per class from its pristine eight displayed stats and starting level, not from a global offset. The tool verifies the selected DSR PARAMDEF and rereads serialized output. Item names/IDs are checked against the clean source's English FMG and PARAM rows. The loadout is Havel's full set, Black Knight Halberd (`1105000`), Grass Crest Shield (`1453000`), Ring of Favor and Protection (`143`), Cloranthy Ring (`104`), exactly 10 Twinkling Titanite, and 10,000 souls; it excludes progression items, Havel's Ring (`100`) and Havel's Greatshield (`1505000`).

## Skill Issue Mode final QA loadout is limited by the start-kit table (2026-11-03; the missing items are delivered by the one-time grant below)

**Status: ACTIVE.**

The start kit the game reads from `CharaInitParam` can carry exactly ten goods (`item_01` to `item_10` with a quantity), one weapon per hand slot (four), four armor pieces and two usable rings (`equip_Accessory03` to `05` exist but the game has two ring slots; they stay empty). Equipped pieces enter the inventory; nothing else does. The overlay therefore adds what that table can carry without a new mechanism, and everything else stays out:

- Added: a Skull Lantern (a lantern-class weapon, goods-less, `1396000`) in the second left-hand slot (vanilla class rows already keep catalyst-class weapons in the second hand slots; it is not the active item), and nine consumables at 99 each, the game's own `maxNum`: Humanity (goods `500`, the consumable that item lots use; goods `350` of the same name is not it), Twin Humanities, Divine Blessing, Homeward Bone, Green Blossom, Purging Stone, Blooming Purple Moss Clump, Transient Curse and Repair Powder. Slot 1 stays Twinkling Titanite x10, the rest of the existing loadout is unchanged.
- Not added, because the table cannot carry them: Prism Stone (the eleventh goods item, one more than the ten slots); the Sunlight Maggot and the three Pinwheel masks (all are head armor: the only head slot holds Havel's Helm, which the loadout keeps); Dark Wood Grain Ring, Havel's Ring, Rusted Iron Ring and Slumbering Dragoncrest Ring (rings have no inventory slot: the two usable ring slots hold the existing Ring of Favor and Protection and Cloranthy Ring, and writing a ring into the unused accessory fields is unverified and unsafe). Delivering them needs an in-game grant (an item lot awarded by a new event), which adds event and item-lot data to the world and a flag, so it is not part of this change; it needs a decision.
- The overlay proves it changes only the starting loadout: every other `CharaInitParam` row and every non-loadout field of the class rows is re-read and compared, the goods allow-list is exact (so no key, Lord Soul or other progression item can appear), and the overlay touches no event, flag, item lot or map. Same Seed Code with the mode off and on generates the same package; only the GameParam binder (and the manifest line that records the overlay) differs.
- Versions are not bumped: this is a loadout adjustment within the unreleased 0.41.0 and changes no generation profile.

## Skill Issue Mode one-time grant for the items the start kit cannot carry (2026-11-03)

**Status: ACTIVE.**

The owner wants the Sunlight Maggot, the three Pinwheel masks, the Dark Wood Grain Ring, Havel's Ring, the Rusted Iron Ring, the Slumbering Dragoncrest Ring and Prism Stone x99. They cannot be in the start kit, so the Skill Issue overlay (and only the overlay) adds a minimal grant:

- **What is added.** Nine item lots in `ItemLotParam` (IDs 90010, 90020, ..., 90090; one item each, probability 100, no pickup flag, copied from vanilla lot 100000), and a common event `8990` in `common.emevd`: wait 1 s, end if flag `6931` is on, award the nine lots (`2003[36]`, the instruction vanilla uses 41 times against 6 for `2003[4]`), set flag `6931`. The event is initialized by one `InitializeEvent` appended to common event 0. The shape follows Fog's own start-of-game award event 8960. Nothing is equipped: the items arrive in the inventory.
- **Run once.** The flag is tested before any award and set after the last one with nothing in between, so a reload, death or rest never grants twice, and an interrupted start (the event is dropped when the map changes inside its one-second wait) leaves the flag off and grants on the next load. Another new character with the mode on grants again if its flag is off. Persistence across save and load is the one property that cannot be proven offline: flag `6931` sits in the same 69xx family as Fog's own run-once flags (6908, 6909, 6910, 6920) and next to vanilla DLC progression flags (6980-6990), none of which it collides with; it is not proven by running the game.
- **Collision evidence, enforced at run time and in tests.** The flag and the event ID are absent as an event ID or as any int32 in every argument of every pristine and package event file, the flag is not a row ID or an int cell of any pristine GameParam table, the lots and their neighbours are free in the pristine and the package `ItemLotParam`, and the event ID is free in the package's `common.emevd` (Fog's own are 8900, 8901, 8950, 8960). New rows are inserted in ascending order.
- **Exactness.** The overlay re-reads what it wrote and proves that every other event (event 0 differs only by the appended initializer), every other `ItemLotParam` row and every other `CharaInitParam` row and field is unchanged, and that the nine lots are exactly the allow-list. No key, Lord Soul, covenant item, Lordvessel, Orange Charred Ring, Master Key or flag is granted or set.
- **Package differences, only with the mode on.** `GameParam` (the class rows and the nine lots), `event/common.emevd.dcx` (the grant event and its initializer; copied from the pristine file when the package had none), `patch-manifest.json` for combined-engine ("mod") packages, and `run-manifest.json` (the overlay record). Seed Code, settings and every randomized decision (the combined output tree, item locations, Fog's graph log) are identical with the mode off and on; with it off the package contains none of this.
- **A defect fixed on the way.** A "mod" package (Fog off, items or enemies on) lists its changed files and hashes in `patch-manifest.json`, and activation refuses a package whose files disagree. The overlay changed `GameParam` after that manifest was written, so Skill Issue Mode with Fog off failed to activate (`PACKAGE_TAMPERED`). The overlay now records `GameParam` and `common.emevd` there. Verified with real activation and restore for Fog on, Fog off and items-only packages.
- Versions are not bumped: this stays inside the unreleased 0.41.0; no generation profile changes.

## Owner-approved roaming-boss fit is scoped to generation profile v4

**Status: ACTIVE.**

Date: 2026-10-15

The updated fit classifications and Pinwheel Chaos roaming-candidate behavior change generated enemy placements. They therefore belong to `ds1tr-gen-v4`; v1, v2, and v3 explicitly select the pre-change candidate exclusions and fit classes. This preserves all three existing profile contracts, including local v3 Seed Codes, while making the owner-approved rules the behavior for new worlds. V4 inherits v3's Compact Fog runtime and data contract. The `RANDOMIZER_VERSION` salt and canonical user settings stay unchanged; the profile supplies the internal policy.

Three existing v2 golden outputs changed when the owner-approved rules were first applied globally. The change was not released. The profile-aware behavior restores those golden outputs and records the new v4 results in a separate fixture file; no existing golden is modified. Intermediate unreleased worlds created under the transient global behavior while labeled v3 cannot be inferred from their Seed Codes and must be recreated under v4 if their exact output matters.

## Compact Fog uses a new offline generation profile

**Status: HISTORICAL.** The statements about profiles v1/v2 are superseded by their 1.0.0 retirement; profile v3 itself remains supported and frozen.

Date: 2026-10-14

Compact Fog was introduced for new runs in profile v3. Its 58-file world-data set is assembled from verified DSR files and deterministic local reconstruction; it has no upstream annotation files and does not read or package `fog.txt`. Profiles v1/v2 retain their original 59-file data manifest and frozen item-tracking rules; v4 inherits the exact v3 Compact Fog contract.

The Compact catalog contains 22 key-item identities, but only its 9 `required` items constrain backend item placement before Fog runs. `RandomOnly` and `Hard` entries remain in the Fog catalog but are omitted from that backend-required set. The catalog has 13 RandomOnly and no Hard entries; FogMod's reader excludes RandomOnly entries from its item hash and handles their multiple source lots as optional, while Hard entries remain controlled by Fog's hard-logic option. Applying the old `required:false => shop-only` backend rule made a valid full run fail for Eye of Death when its source was a world lot or enemy drop. This policy was introduced in `ds1tr-gen-v3` and is inherited by v4; v1/v2 behavior and fixtures remain frozen.

The v3 generation profile pins FogHost 0.6.0, the Compact catalog fingerprint, offline world-data identity, and Compact item tracking. V4 inherits these values while adding its independent roaming-boss fit policy. The original Compact change was implemented under desktop 0.39.0; the later profile-scoping patch is prepared as desktop 0.39.2.

## Nexus packages do not download legacy Fog data

**Status: HISTORICAL.** Profiles v1/v2 and every download were removed in 1.0.0.

Date: 2026-10-14

The Nexus build receives its immutable distribution from packaged build metadata and passes it to the backend at process start. Only the explicit `github` distribution may download missing upstream Fog inputs. Nexus reuses a complete, hash-verified v1/v2 legacy cache when present; if that cache is cold or invalid, the request fails with a localized explanation and leaves the cache untouched. It never substitutes Compact v3 data for an older Seed Code. V3 remains fully local through its 58-input reconstruction path. This preserves old-profile behavior while honoring the Nexus no-download requirement; cold Nexus installs cannot run v1/v2 Fog codes unless a valid legacy cache already exists.

## Compact Fog catalog reuses the typed adapter and fails closed until complete

**Status: HISTORICAL.** The design record of the Compact catalog adapter (frozen profiles v3 to v6).

Date: 2026-10-13 (development decision; superseded 2026-10-14)

Compact Full Fog V1 compiles pristine DSR facts and project-owned rules into the existing `FogAnnotationCatalog`; it does not introduce another runtime DTO architecture or use `fog.txt` as a source. This was the gate while category coverage was incomplete. The catalog and production gates have since passed; the current runtime decision is recorded above.

## Free cursor is a local launcher preference with an owned Windows watcher

**Status: SUPERSEDED.** The free-cursor feature was removed on 2026-12-05. Do not restore it.

*Superseded on 2026-12-05: the free-cursor feature and its helper were removed (see "The free-cursor feature and its helper are removed (2026-12-05)"). The text below is history.*

Date: 2026-10-12

The free-cursor option is stored only in Electron's `userData/settings.json`; it is never added to the world configuration, generation profiles, presets, or Seed Codes. A separate self-contained .NET Windows helper is started only while the option is enabled. It verifies that the visible foreground window belongs to the `DarkSoulsRemastered.exe` process and checks system cursor visibility before removing a clip. It polls at 40 ms because the game may reapply its clip rectangle. On a verified DSR focus loss, it releases clipping once even if the cursor was hidden during normal gameplay, then rechecks the foreground to reduce the unavoidable race from the global `ClipCursor` API. The renderer controls the helper through narrow main-process IPC; the app stops it on disable and shutdown. It does not inject code, patch the game, change saves, or require elevation.

## Roaming-boss safety changes use a new generation profile

**Status: HISTORICAL.** The profile it created (`ds1tr-gen-v2`) was retired in 1.0.0.

Date: 2026-10-12

The roaming-boss modes were already available in public prerelease 0.38.4, so changing their output under `ds1tr-gen-v1` would break the published Seed Code contract. New runs use `ds1tr-gen-v2`; v1 explicitly retains its protected destination set. V2 enables the four audited safe destination handlers and avoids making a discarded normal assignment before `both` at 100% boss chance. The Seed Code envelope and format stay the same, and the combined engine's 0.5.66 seed-stream salt stays pinned. Profile compatibility is selected by a validated internal engine config field, not a user setting. Evidence and frozen fixtures are recorded in `docs/GENERATION_COMPATIBILITY.md` and `docs/ENEMY_PLACEMENT_MODEL.md`.

## Distribution is an immutable build capability, independent of update channel

**Status: SUPERSEDED.** In part: the in-app update check was removed on 2026-12-08; the `distribution` field of the build metadata remains.

*Superseded on 2026-12-08: the in-app update check was removed (see "The in-app update check is removed (2026-12-08)"). The text below is history.*

Date: 2026-10-10

Represent `distribution: github | nexus` separately from `channel: public | internal` in packaged build metadata. GitHub remains the default for schema-valid legacy metadata with no distribution field. Missing or malformed metadata and an explicitly invalid distribution fail closed: the app reports updates unavailable and does not load updater code.

Only a positively identified GitHub distribution dynamically loads `electron-updater`, the GitHub source, and the no-stable-release API confirmation helper, then configures the existing channel policy and schedules its checks. Nexus uses a local inert IPC implementation, keeps the user's saved `autoCheck` preference untouched, and exposes no update controls. An optional Nexus page URL is build-time configuration validated against the official HTTPS Nexus host and DSR mod-page path; unset means no button.

The variants share `appId`, product metadata, user-data identity, runtime, and source tree. Nexus packaging clears electron-builder's publish configuration and uses separate local artifact names and output path; the GitHub artifact contract stays unchanged. This gate covers application updates only. The Fog data downloader remains a separate subsystem and is unchanged.

## GitHub prerelease updates are limited to the internal build channel

**Status: SUPERSEDED.** The in-app update check was removed on 2026-12-08. Do not restore it.

*Superseded on 2026-12-08: the in-app update check was removed (see "The in-app update check is removed (2026-12-08)"). The text below is history.*

Date: 2026-10-09

The updater remains stable-only in every public build (`allowPrerelease = false`). A packaged internal build may inspect GitHub prereleases for controlled N to N+1 QA; missing or unreadable build metadata defaults to public. The main process must load the packaged channel before it constructs the updater. Public release tags remain numeric `X.Y.Z`; GitHub's prerelease flag is separate from a semver suffix, which the application continues to reject. After an internal N installation updates to public N+1, the installed app returns to stable-only behavior; repeat QA from a fresh internal N build.

This reuses the existing `public` / `internal` build-channel distinction and adds no user setting, server, telemetry or persistent QA enrollment. The release workflow continues to package only `--channel=public`.

## Enemy placement: a second, explicit sampling algorithm beside a frozen permutation

**Status: ACTIVE.**

Date: 2026-10-05

Chosen for the next legacy-parity group (Replacement chance, the Boss / Normal enemy / NPC modes, Boss
chance, Placement fit, Difficulty mode and strictness, Type replacement and what depends on them). Full
reasoning, the algorithm and the plan are in `docs/ENEMY_PLACEMENT_MODEL.md`. Nothing is implemented yet.

- **Two cores, one frozen.** The current count-preserving permutation becomes `permutation-v1` and is not
  edited again; every existing preset keeps it. A new slot-by-slot planner, `sampling-v1`, implements the
  group. The legacy tool is not count preserving and decides per slot, so the group cannot be expressed on a
  bijection (a boss in a normal slot needs a duplicate; a partial replacement leaves nothing to permute).
  Approaches that emulate the options around the permutation, or replace it outright, were rejected: the
  first cannot reproduce the options, the second breaks every old preset.
- **Algorithm identity is explicit and separate from product versions.** Sampling draws use their own stream
  version string (`enemy-placement-v1`), so `RANDOMIZER_VERSION` stays 0.5.66 and no existing stream moves.
  The contract carries `enemies.placement.algorithm`; presets move to version 5 and migrate versions 1-4 to
  `permutation` with the neutral value of every new option. The backend rejects non-neutral values under
  `permutation` instead of ignoring them.
- **Per-slot streams** isolate how many draws a slot consumes. Outcomes remain order dependent inside a map;
  this is not claimed to be independence.
- **Budget as an invariant with a checked precondition.** DS1TR keeps counting every model present in a map
  (cap 30) because DsrDataTool prunes unused models. A per-class coverage reserve (the vanilla model of the
  smallest participating slot of each class) guarantees a fitting in-map type; if the precondition cannot
  hold, slots are demoted deterministically, and only a map already over the cap through the special plans
  fails (as `permutation-v1` does). The prototype showed the failure the reserve prevents (0.13% of
  placements above their size class) and the fix (0 of 68,120).
- **Drops and team always follow the slot.** Every changed sampling placement carries a scaled NpcParam row
  whatever the scaling mode; otherwise a sampled type's own drops are duplicated or lost. Measured on the
  shipped engine: with scaling `vanilla`, single-owner equipment drops are already duplicated in 95 of 100
  seeds (mostly the Titanite Demon group), with the default `area` scaling in none. Not fixed here.
- **Fallback is bounded and ordered, and respects categories:** sampled, the legacy category fallback (only
  in "both" modes), keep vanilla (allowed under Prevent same; the legacy outcome), a type of the slot's own
  class that fits (a requested boss that cannot be placed downgrades to a normal enemy, never to a
  vacancy; NPC slots stop at keep vanilla), fit relaxed for normal slots (a recorded diagnostic, expected to
  be unreachable), then a typed retryable error. No unbounded retries.
- **Classes are derived, not copied.** Size and difficulty classes come from catalog data. Against the legacy
  classes (used only as a yardstick) size agrees well (rank correlation 0.74) and difficulty only roughly
  (0.58); weights were deliberately not tuned against the legacy table.
- **Deviation D-1:** the difficulty filter stays active inside a full model set. Taken literally, the legacy
  rule drops it, which left 30-31% of full-set placements on the slot's own class against 72-77% with the
  refinement.
- **Linked and multi-body bosses stay units.** They participate as a whole and swap with other units; they
  are not sampled into normal slots.

Not decided here, listed in section 13 of the model document for a later task: whether `sampling` becomes the
default for new presets, the model-budget definition and a Blighttown exception, curated difficulty
overrides, how bosses placed in normal slots interact with Enemy scaling, the NPC and hostile-NPC allowlists,
the Easy Asylum rule, and the in-game behavior of respawning roaming bosses.

## Replace second Gargoyle follows the legacy tool; three engine values; no FogHost overlay

**Status: ACTIVE.**

Date: 2026-10-05

Product decision (user): the authoritative target is the original Enemy Randomizer behavior, not the
combined engine's earlier approximation. This supersedes the Batch 1 stop for this option.

- **The Batch 1 premise was wrong.** It said FogMod rewrites events `11015396` and `11015382`, so
  supporting the legacy edits would need a new FogHost overlay. FogMod's own source says the opposite:
  both events "have no modifications in fog rando" and are copied from the game directory. FogMod's
  template for them is the vanilla form, and the normal merge (rule 3, "already identical") takes
  the combined form unchanged. **No FogHost code changed.** The 15-event boss overlay is untouched and
  a test pins its exact membership; the two events are explicitly not part of it. The comparison is
  in `docs/FOGHOST_INTEGRATION.md`.
- **Three engine values.** `replace` (legacy 1, the product default), `keep` (legacy 0) and
  `single-boss` (the earlier behavior). `single-boss` is not a legacy value; it exists so that
  older presets keep reproducing their output, and it is the vendored engine's own default so the
  Batch 1 and 2 hash locks still hold. The UI shows it as "Single boss (earlier DS1TR behavior)".
- **Product default changes default output.** With bosses on, the default Bell Gargoyle fight now has
  two independently drawn bosses instead of one. That is the legacy default and the requested target.
  Presets of versions 1 to 3 migrate to `single-boss`; presets are now version 4.
- **No forced combat activation for the replaced body.** The generic forced-activation event would set
  its AI on at map load and defeat the vanilla hold (event `11015396` switches it off and invincible
  until the first body reaches 60% health). The release uses the vanilla event plus the combined engine's
  usual wake-up rows for the bosses that need them.
- **Placement list.** The replaced body is not a catalogued boss slot, so DsrDataTool refuses it in the
  boss list (`A boss placement targets a protected slot`). Its placement is appended to the regular
  list through the linked-boss plan, which also counts its model in the per-map budget.
- **Untestable here:** whether every portable boss's AI wakes correctly from the vanilla release needs
  the game; that is the one accepted residual risk.

## Legacy-parity Batch 2: legacy product defaults, behavior-preserving engine defaults, honest scope

**Status: ACTIVE.**

Date: 2026-10-05

Soul items (Shuffled and Replaced), Starting items, Pinwheel Chaos and Gwyn nerf are implemented in
the vendored core (`patches/0003-legacy-parity-batch-2.patch`, same policy as Batch 1).

- **Two sets of defaults.** The contract and the UI use the legacy defaults (soul items shuffled,
  starting items Shield + 1H/2H, Pinwheel Chaos off, Gwyn nerf Medium). The vendored engine's own
  defaults keep the old behavior (`mixed-pool`, Gwyn `none`), so the engine stays byte-identical
  without the options and the Batch 1 hash lock still holds. The backend always sends explicit
  values, so the product default wins. Consequence: with Starting equipment on, the default now
  gives shields in the left hand, and with bosses on, Lord Gwyn is withheld from the boss pool in
  60% of seeds. Presets of version 1 and 2 migrate to the old-behavior values, so they reproduce
  their old output; presets are now version 3.
- **Soul items "Transposed" was not offered in Batch 2** because the boss souls were in none of the catalog's pools; it is built in Part H (see "Soul items Transposed and the boss reward catalog" at the end of this file).
- **Replaced souls use a catalog-derived pool, not the legacy list.** Reusing the unlicensed legacy
  table is excluded by project policy. The pool is the unprotected world goods that already occur in
  at least two lots. The two-lot rule exists because FogMod tracks 27 key items by id and rejects a
  second copy (`Item peculiar_doll found in both ...`); a first version of the rule without it broke
  every Fog run.
- **Gwyn nerf is a boss-candidate exclusion, not a pin.** Pinning Gwyn in place would make "Gwyn at
  the Kiln" common, the opposite of the legacy rejection. With the legacy probability Gwyn is
  removed from the candidates (the Kiln included) and another boss may appear twice.
- **Pinwheel Chaos draws clone sources with repetition**, as the legacy tool does, and replaced
  clones keep their own stats (scaling `vanilla` for those 14 placements) so they do not inherit the
  clone's 1 HP.
- **Include DLC was a dead control** (nothing reads `output.includeDlc`, and FogMod has no matching
  switch). It is now a disabled planned control and the backend rejects `false` instead of
  ignoring it. Importing a preset with `includeDlc: false` therefore fails. A real implementation
  is medium work and cannot cover Fog.

## Legacy-parity Batch 1 extends the vendored core, with legacy defaults and a stop at the Gargoyle

**Status: ACTIVE.**

Date: 2026-10-05

Fashion Souls, Replace mimics, Replace respawning mosquitoes and Prevent same enemy are
implemented inside the vendored combined core (`patches/0002-legacy-parity-batch-1.patch`,
`UPSTREAM_PIN.md` "Local modifications"). They cannot be built from outside: the enemy slot
filter, the per-map model budget and the item permutation are internal to the unmodified
`generator.js`, and AGENTS.md requires missing legacy behavior to be implemented in the GPL
combined fork. The earlier policy allowed only "required correctness fixes"; this extends it
to parity features and is recorded here.

- **Defaults are the legacy defaults, which equal the old engine behavior.** Fashion Souls
  on, mimics on, mosquitoes on, prevent-same off. With every option at its default, placement
  hashes were identical over 24 seeds in three configurations, so earlier sweep evidence
  still applies. New code consumes no rng and reorders nothing at the defaults.
- **`RANDOMIZER_VERSION` stays `0.5.66`.** It salts every seed stream; changing it would
  reshuffle every seed and fail the pin assertion.
- **Presets move to version 2.** Strict validation makes the new keys required. Version 1
  presets are migrated with the legacy defaults, which reproduce their output.
- **Pool coupling for mimics and mosquitoes.** The combined engine permutes sources among
  slots, so a slot left in place is also a source left out of the pool. The legacy tool
  chooses replacements from its own catalog. We keep the permutation model and document the
  difference.
- **Fashion Souls off exchanges whole sets between set locations** (runs of consecutive
  item-lot rows in one map) instead of placing a set at any location with spare capacity.
  Expressing "together" at an arbitrary location would need multi-entry lots in DsrDataTool.
- **Replace second Gargoyle is not implemented.** Legacy mode 1 replaces events `11015382`
  and `11015396`, which FogMod also rewrites and which are outside the 15-event overlay
  whitelist. The engine's linked-unit design matches neither legacy value, and the legacy
  default would change default Bosses + Fog output. A product decision and event measurement
  are needed first (`docs/FEATURE_PARITY.md`, section 6a). The whitelist was not broadened.

## Settings presets are a backend-validated JSON document, not the legacy config string

**Status: ACTIVE.**

Date: 2026-10-05

DS1TR exports and imports settings as a versioned JSON document (`ds1tr-preset`, version 1)
covering Items, Enemies, Fog and output options, without the game path. Both directions
pass through `validateRandomizerConfig`, so a preset can never carry an unsupported or
unsafe option. The Enemy Randomizer's `/-/` config string is not imported: its semantics
(per-slot probabilities) do not match the combined engine, and the legacy "copy enemy
placement" workflow is superseded by the deterministic master seed plus a preset. The
full option audit is in `docs/FEATURE_PARITY.md`.

## The Windows desktop ships a portable Electron payload with a separate packaged runtime

**Status: ACTIVE.**

Date: 2026-09-29

The desktop package carries the compiled backend, the vendored combined JavaScript core,
and framework-dependent .NET 8 builds of DsrDataTool and FogHost in `resources/runtime`.
Electron launches the backend in Node mode on a random loopback port with a per-session
token. Electron's user-data directory holds mutable state. FogMod's game-derived DS1R
data remains outside the package and is selected by the user. See
`docs/DESKTOP_PACKAGING.md`.

Why: the desktop needs one process authority for generation and activation, while the
renderer stays isolated from game files. A framework-dependent build can be produced
from the available SDK and cached dependencies; self-contained Windows runtime packs
were unavailable in this build environment. .NET 8 runtime is therefore an explicit
installation prerequisite.

Architectural decisions that are not fully derivable from reading the code
alone. Keep entries short; link to the analysis doc that has the detail.

## Workspace containment is enforced before any upstream call, not only by upstream itself

**Status: ACTIVE.**

Date: 2026-09-27

`kellernz1/ds-randomizer`'s `patch-enemies` already refuses to write
outside a caller-supplied output directory into the live game directory
(`docs/ARCHITECTURE.md`, "Workspace execution proof"). We do
not rely on that upstream guard alone. `planCombinedRandomizerWorkspace()`
(`apps/backend/src/adapters/combinedRandomizerWorkspace.ts`) independently
rejects a workspace path equal to, or nested inside, the game directory in
pure TypeScript, before any path is ever handed to a subprocess.

Why: defense in depth for a irreversible-if-wrong operation (writing into
a user's live game install), and it keeps the safety check testable without
the upstream binary present. Consistent with the workspace policy in
`AGENTS.md` ("Avoid modifying the live DSR installation during
intermediate generation").

This module never constructs `install`/`restore` argument vectors at all —
those commands are the only upstream commands that write into `--game`,
and are intentionally not called from generation.

## Vendor upstream selectively, and build with a local SDK outside the repo path

**Status: ACTIVE.**

Date: 2026-09-27

Two related decisions made while vendoring `kellernz1/ds-randomizer` and
building `DsrDataTool.dll` (`docs/ARCHITECTURE.md`,
"Vendored build proof"):

1. **Selective vendor, not a full mirror.** Only the files required to
   build `DsrDataTool.dll` were copied into `engines/combined/vendor/`
   (recorded with their exact pinned commit in
   `engines/combined/vendor/UPSTREAM_PIN.md`). The upstream JS core is
   analyzed but not copied in until the task that actually imports it.
   Why: avoids vendoring code this repository does not yet build or
   import, per `AGENTS.md`'s "do not implement future tasks in advance."
   `.gitignore`'s `engines/*/vendor/` blanket rule was narrowed to only
   ignore `.tools/`, `.tmp/`, `bin/`, `obj/` under vendor directories, so
   vendored source itself is actually committable — the previous rule
   would have silently discarded it.

2. **Local .NET 8 SDK installed outside the repository tree
   (`C:\Users\<user>\dn8sdk`), not at upstream's own
   `<project>/.tools/dotnet` convention.** Installing to
   `engines/combined/vendor/.tools/dotnet` failed with
   `DirectoryNotFoundException` while extracting the SDK archive — a
   ~245-character path under that location exceeded Windows' legacy
   260-character `MAX_PATH` limit on this machine. Enabling long paths
   requires an administrator-level registry change
   (`HKLM\SYSTEM\CurrentControlSet\Control\FileSystem\LongPathsEnabled`),
   which was out of scope for a vendoring task and affects the whole
   machine, not just this repository. Installing the SDK to a short path
   outside the repo sidesteps this without any system-wide change; it is
   a build-tool location, not a vendored or committed file, and any
   contributor/agent hitting the same failure should do the same rather
   than request the registry change.

## The vendored JS core is loaded by computed dynamic `import()`, and includes `writeOutput`

**Status: ACTIVE.**

Date: 2026-09-28

Three choices made while vendoring the upstream JavaScript generation core
(`docs/ARCHITECTURE.md`, "JS core vendor proof"):

1. **`writeOutput` is part of the vendored boundary, not just `generate`.**
   `generate()` alone is the pure core, but `patch-enemies --placements`
   consumes `seed_<safeSeed>/randomizer.json` — exactly the layout
   `core/output.js` writes and the layout the committed workspace planner
   already encodes. Reimplementing it would fork that layout in two places
   with nothing gained. `core/rng.js` and `data/prototype-data.js` come
   along only because `generator.js` statically imports them.
   `data/catalog.js` and `game/detection.js` stay out: catalog loading and
   staleness verification are a separate, still-open concern.

2. **Loading uses a runtime-computed dynamic `import()` of a `file:` URL,
   with types hand-written in the backend.** A static TypeScript import
   cannot reach the vendor tree — it sits outside the backend's `rootDir`,
   so it either drags a file outside the program root into compilation
   (TS6059) or fails to resolve as typed (TS2307). `pathToFileURL()` is
   mandatory rather than cosmetic: a bare Windows `C:\…` path is not a
   valid ESM specifier (`ERR_UNSUPPORTED_ESM_URL_SCHEME`). Types live in
   `apps/backend/src/adapters/combinedRandomizerCore.ts` instead of `.d.ts`
   files beside the vendored code, so vendored bytes stay byte-identical to
   the pinned commit and a pin update is a pure file replacement.

3. **Vendor identity is verified by Git blob object ID, not by `diff`.**
   `core.autocrlf` is enabled on the development machine, so vendored files
   are checked out with CRLF while upstream stores LF — a raw byte
   comparison against a fresh clone reports false mismatches on Windows.
   Blob object IDs are computed on the normalized content this repository
   actually stores and distributes, which is what the GPL "corresponding
   source" obligation is about. The IDs are recorded in
   `engines/combined/vendor/UPSTREAM_PIN.md` so a future pin update has a
   fixed baseline. A `.gitattributes` override was considered and rejected:
   the stored blobs already match upstream exactly, so it would only change
   working-copy bytes while adding churn to another task's files.

A fourth, smaller consequence: `engines/combined/vendor/package.json` is
**repository-authored, not vendored**. The vendored `.js` files are ES
modules and the nearest enclosing manifest is this repository's root
`package.json`, which is not `"type": "module"`, so Node would reparse each
file (`MODULE_TYPELESS_PACKAGE_JSON`). Upstream's own `package.json` is not
vendored because it carries Electron/`electron-builder` configuration that
is out of scope; only the `"type": "module"` declaration is reproduced.

## The workspace is planned from the normalized upstream seed, and the package layout is asserted

**Status: ACTIVE.**

Date: 2026-09-28

`executeCombinedGeneration()`
(`apps/backend/src/adapters/combinedRandomizerBridge.ts`) calls
`normalizeConfig` **before** `planCombinedRandomizerWorkspace()`, and plans
with `config.seed` rather than `request.combinedSeed`
(`docs/ARCHITECTURE.md`, "Execution bridge proof").

Why: two independent pieces of code derive the same `seed_<...>` directory
name. The planner applies `sanitizeUpstreamSeed()` to the seed it is given;
upstream `writeOutput` applies its own `safeSeed()` to `result.seed`, which
`normalizeConfig` has already trimmed and string-coerced. Feeding the planner
the raw request seed makes the two disagree whenever normalization changes
anything — `"  abc  "` plans `seed__abc__` while upstream writes `seed_abc` —
and the `patch-enemies --placements` argument then points at a file that was
never written. The process fails with an upstream error message that describes
a missing file rather than the actual cause.

Normalizing first makes the planner's input identical to upstream's, so the
two derivations cannot diverge. As a backstop against a future pin changing
`safeSeed`, the directory `writeOutput` returns is compared against the
planned one and a mismatch is reported as `OUTPUT_LAYOUT_MISMATCH` instead of
being silently carried into the patch step.

The alternative — dropping `sanitizeUpstreamSeed()` and using whatever
directory `writeOutput` returns — was rejected: the planner must produce the
complete `patch-enemies` argument vector while staying pure and
filesystem-free, which it cannot do if one of its paths is only knowable after
an upstream async write.

A related consequence: the bridge does **not** normalize the seed into
upstream's `/^[\w.-]{1,64}$/` charset. A non-compliant seed is reported as
`INVALID_CONFIG` and left to the boundary that produces `combinedSeed`
(integration Blocker 2). Trimming is upstream's own documented normalization;
rewriting a user's seed into a different value is a product decision about
reproducibility, and hiding it inside the execution bridge would make the
recorded manifest seed differ from the seed the user typed.

## The combined-engine seed is a named SHA-256 derivation of the master seed

**Status: ACTIVE.**

Date: 2026-09-28

Status: **accepted** (user confirmed option A, 2026-09-28). Supersedes the
earlier direction in `docs/ARCHITECTURE.md` § Master seed and
the original analysis (Git history) of passing the normalized master seed directly to
the combined engine; the rejected alternative was keeping pass-through and
restricting master seeds to upstream's ASCII charset.

`deriveSeeds()` (`apps/backend/src/core/seeds.ts`) now derives `combined` as
the first 32 lowercase hex characters of
`SHA-256("ds1-triple-randomizer:v1:<trimmed master seed>:combined")` instead
of passing the trimmed master seed through. Resolves integration Blocker 2.

Why: upstream `validateConfig` accepts only `/^[\w.-]{1,64}$/`, while the
master seed is free text at the API boundary. The two alternatives were
tightening master-seed validation to upstream's charset, or deriving a
compliant token. Derivation was chosen because `AGENTS.md`'s seed policy
already prescribes stable named SHA-256 derivation per engine, it matches how
the Fog seed was already derived, and it keeps the master seed free text
without coupling the user-facing seed format to one engine's charset. 32 hex
characters (128 bits) satisfy upstream for every input and keep the
`seed_<token>` package directory short under the Windows `MAX_PATH` limit.

Consequences:

- The upstream `seed` recorded in a generated package's `config.json` is the
  derived token, not the typed master seed; the run manifest must record both
  (as `AGENTS.md` already requires). A run of standalone upstream
  `ds-randomizer` with the same typed seed does not reproduce our layout —
  that was never a goal.
- No compatibility break: the combined adapter still returns
  `NOT_IMPLEMENTED`, so no run has ever been produced with the old value.
- The Fog derivation is byte-identical to before.
- The execution bridge still never rewrites seeds; a non-compliant
  `combinedSeed` handed to it directly still reports `INVALID_CONFIG`.

## A reused catalog that does not match the game directory is a hard failure, never an automatic rescan

**Status: ACTIVE.**

Date: 2026-09-28

Before generating, `executeCombinedGeneration()` verifies a **reused**
workspace catalog against `request.gamePath`
(`apps/backend/src/adapters/combinedRandomizerCatalog.ts`): every
`sourceFiles` entry recorded by `DsrDataTool scan` must resolve inside the
game directory and match by size and SHA-256. Any mismatch — or a catalog
recording no sources at all — returns non-retryable
`CATALOG_SOURCE_MISMATCH` with per-file `catalogProblems`. Resolves
integration Blocker 6 at the orchestration layer.

Why not rescan automatically: the most likely cause of a mismatch is a game
directory that has since been modified (e.g. a previous randomized package is
active). Rescanning it would silently capture modified data as the new
baseline. The user must restore clean files, or explicitly request a rescan
(`forceCatalogRescan`) if the directory really is the intended clean install.

`lastWriteTimeUtc` is ignored because copying or restoring a clean install
changes it without changing content. A catalog this run just scanned is not
re-verified.

Limit: this proves the catalog matches the directory, not that the directory
is vanilla. Pristine provenance stays with the backend's pristine
import/backup authority. `patch-enemies` independently re-checks the hashes
of the files it touches; this check exists to fail early and explain why.

## FogHost compiles pinned FogMod engine sources with a minimal patch set, behind a file-based JSON boundary

**Status: ACTIVE.**

Date: 2026-09-28

Fog runs in a dedicated console host, `tools/fog-host` (`FogHost.exe
generate --request <json> --response <json>`). The host compiles FogMod's
engine sources at the audited commit `28711c3f…e526` directly.
(**Superseded pin:** FogHost uses `6e6dc78`; see "FogHost v1" below.) It never
uses `Program.cs` (its CLI path forces `FromGame.DS3`), `MainForm*` or
WinForms. It forces `FromGame.DS1R`, sets the CWD to a supplied FogMod data
root, points FogMod's `gameDir` at a fresh per-attempt staging directory
(DS1 `Write()` ignores `outDir` and writes in place), redirects FogMod's
console output to a log, and returns typed, retry-scoped errors. Full
contract: `docs/FOGHOST_INTEGRATION.md`.

Stock FogMod is lossy on combined output. It replaces EMEVD with its own
templates and carries over only hardcoded legacy-Enemy-Randomizer event IDs,
it deletes non-vanilla `NpcParam` rows (the combined engine's scaled rows),
and it finds key items only in annotated item lots. FogHost therefore
carries a patch set **confined to `GameDataWriter.cs` and `ItemReader.cs`**,
driven by the request's `compatibility` object. Task 11 defines the exact
inputs and rules. Modified files carry Apache-2.0 §4(b) change notices.

Why: the alternatives were running Fog before the combined engine (the
combined key-item logic would ignore the fog graph, which breaks progression
safety) and reconstructing combined changes after an unmodified Fog run (a
3-way merge on binary formats outside any engine, which is more fragile than
a small patch at the exact carry-over points). `AGENTS.md` already forbids
rewriting FogMod and prefers a small dedicated C# host.

Consequences: the fog probe in `apps/backend/src/core/pipeline.ts` and
`engines/fog/README.md` are superseded (replaced in Task 10). FogMod's
`dist/` data is game-derived, and its distribution is an open licensing
question. Building the host is not yet assigned to any task.

## Combined -> Fog bridge: three-way EMEVD merge, preserved NpcParam rows, composed scaling, backend-owned retry table

**Status: ACTIVE.**

Date: 2026-09-28

FogHost request/response schema is now v2. Its `compatibility` object
carries three things:

- the combined MSB/EMEVD/GameParam files with their base and output
  hashes;
- a pristine merge-base directory;
- the combined engine's scaled NpcParam rows, each with the vanilla row it
  stands in for.

The host patch set (`GameDataWriter.cs` only; `ItemReader.cs` stays stock):

- merges EMEVD three ways (base / combined / FogMod output): combined
  custom events and event-0 `2000[00]` registrations are carried over, and
  combined edits to vanilla events win where FogMod left the event
  unchanged;
- keeps the preserved NpcParam rows and scales them like their base row;
- checks post-write invariants.

Both-sides event edits are `FOG_MERGE_CONFLICT`. Full rules:
`docs/FOGHOST_INTEGRATION.md` ("Compatibility bridge").

The decisions:

- **Scaling composes; no option combination is rejected (hypothesis on
  the FogMod side).** This corrects the Task 9 "double-scales" note.
  `DsrDataTool` scaling (`area` and `progressive` are identical there)
  normalizes a replacement to the destination slot's vanilla strength. That
  should be what FogMod's `scale` expects before it re-tiers by fog
  position, but FogMod's scaling code has not been read. This must be
  confirmed when the host is built (`FOGHOST_INTEGRATION.md` open item 8);
  the fallback is to reject the combination or to pick one owner.
- **Retry scope comes from a backend table, not from the host.**
  `FOG_SEED_UNSOLVABLE` retries Fog. `FOG_UPSTREAM_INCOMPATIBLE` retries
  the combined stage and resets the Fog attempt. Merge conflicts and
  invariant violations never retry: custom event IDs are chosen from the
  base EMEVD, so a new combined seed cannot remove a structural conflict.
- **Retry seeds**: `deriveAttemptSeeds`. Attempt 0 equals `deriveSeeds`, so
  existing seeds are unchanged; later attempts use the named streams
  `combined-retry:<n>` and `fog-retry:<n>`.

Why not the alternatives:

- Rejecting Fog scaling together with combined scaling would have broken
  the desktop default configuration without a real conflict.
- Letting the host decide retry scope would spread the policy across two
  languages.

Consequence: boss randomization together with Fog stays unproven until the
host exists and the both-sides conflict set (e.g. `11810310`) is measured.

## One backend-owned activation/restore authority with a hash-verified pristine snapshot and a pre-write journal

**Status: ACTIVE.**

Date: 2026-09-28

`apps/backend/src/core/gameState.ts` (`GameStateAuthority`) is the only code
that writes into a live DSR installation. Its state lives in a backend
directory outside the game (`DS1TR_STATE_DIR`; the packaged application sets it to `state` in its user data folder, `installs\<path hash>` below it):

- **Pristine snapshot.** `importPristine` copies `DarkSoulsRemastered.exe`
  and every file under the managed roots (`event`, `map/MapStudio`, `msg`,
  `param/GameParam`, `paramdef`, `script`, `sfx`) into `pristine/`, hash-verifying each
  copy. `snapshot.json` is written last and commits the snapshot. Import is
  refused when the managed roots contain `*.bak` or our temp files (legacy
  randomizer chains). The snapshot directory is the pipeline's only trusted
  pristine source (`getPristineSource`, wired in `server.ts`). It is
  re-verified before every use. Because it is the generation source, the
  roots must cover DsrDataTool's whole read set (`paramdef` added by Task 16).
- **Package binding.** The run manifest records `pristineSnapshotId` and an
  explicit `gameTreeRoot` (`mod` for combined-only packages, `''` for the
  Fog game tree). Activation is driven only by `run-manifest.json` `files`,
  never by a directory walk. It refuses packages from another snapshot. It
  also refuses any file that fails its hash, lies outside the snapshot, or is
  a `.bak`/temp file. Combined packages must agree exactly with
  `patch-manifest.json` (outputs and snapshot `sourceSha256`). Every check
  runs before the first write.
- **State detection** (`invalid`, `no-snapshot`, `version-changed`,
  `vanilla`, `active`, `interrupted`, `modified`) hashes the snapshot file
  set against the game and the journal. Mutations re-detect under a PID lock
  file and refuse unless the state allows them. Activation requires
  `vanilla`. Restore accepts `active`/`interrupted`, is a no-op on `vanilla`,
  and refuses `version-changed` (stale snapshot). It refuses `modified`
  unless `overwriteUnrecordedChanges` is set. That override also removes
  unrecorded files in managed roots. Both refuse while the game is running.
- **Crash safety.** An `activation.json` journal (`activating` -> `active`)
  is written atomically before the first game write. Each file is copied to
  `<target>.ds1tr-tmp`, verified, then renamed over the target. A failed
  activation rolls back from the snapshot. If rollback also fails, the
  journal stays and the state reads `interrupted` until restore.

Why not reuse DsrDataTool `install`/`restore` or FogMod `.bak`: they are
independent backup authorities (`AGENTS.md` backup policy).

Both limits this decision originally recorded (a snapshot proving only the
absence of legacy artifacts; modded files accepted as pristine after the state
was lost or the game moved) are closed by the decision "A pristine snapshot is
trusted only through a reference or the person's confirmation" below.

## FogHost v1: FogMod re-pinned to 6e6dc78; user-supplied data root; no Fog rescaling of combined rows; boss randomization + Fog rejected

**Status: HISTORICAL.** Records the first FogHost; the pin is still `6e6dc78` (see `tools/fog-host/vendor/UPSTREAM_PIN.md`), the rest is superseded by later FogHost entries.

Date: 2026-09-28. Implemented in `tools/fog-host` (FogHost 0.1.0), backend 0.16.0.

1. **FogMod pin `6e6dc78`, not `28711c3`.** `28711c3`'s DS3 update breaks DS1R:
   entrances are keyed `Area_ID` while DS1 code looks them up by name, and the DS1
   connector loop only exits in a DS3 branch (every seed throws). Both failures were
   observed at runtime. `6e6dc78` is the last DS1-only commit; `dist/DS1R` is identical,
   and `GameDataWriter.cs` differs only by renames. SoulsIds `e31a6fd` and
   `JuicerMV.SoulsFormats` 0.1.3 (the package `DsrDataTool` already uses, GPL-3.0-only)
   build it on .NET 8 after a six-rename API port.
2. **Data root is user-supplied and verified, never bundled or downloaded.** FogMod
   `dist/DS1R` is FromSoftware-derived. FogHost verifies the exact 59-file read set
   against an embedded SHA-256 manifest on every run (LF-normalized for `.txt`/`.xml`).
   Unexpected files in directories FogMod enumerates are rejected. A missing, altered or
   extra file is `FOG_DATA_MISSING` with the file list and the pin. The backend locates
   the root from `DS1TR_FOG_DATA_ROOT`; unset means `FOG_PREREQUISITES_MISSING`.
3. **Scaling v1: FogMod never rescales combined NpcParam rows.** Source reading showed
   FogMod scales per (NpcParam ID, area) via SpEffects, skips non-vanilla rows, and
   re-points MSB parts to clone rows for IDs used in several areas. The Task 11
   "composed scaling" rule is withdrawn. Preserved rows are kept, never restored or
   scaled, and must be byte-for-byte cell-identical after the write. Invariant 1 now
   allows a part whose input row is not preserved to move only to a FogMod scale clone
   (a new row whose `pcAttr` hint encodes the input row). Preserved IDs must not be
   vanilla rows. Randomized enemies keep the combined destination-slot normalization
   and get no fog-graph tier.
4. **Boss randomization + Fog is rejected** before any engine runs, with
   `FOG_BOSS_RANDOMIZATION_UNSUPPORTED` (`generationPipeline.ts`). It is never silently
   disabled; the manifest records the options as requested.

Why: the three product decisions were made by the user. The pin change follows from the
runtime evidence. Writes are deferred inside the patched writer, so dry runs write
nothing, and merge conflicts or invariant violations are raised before staging changes.

Measured on real-format data (`apps/backend/scripts/fogHostE2e.mjs`, live install only
read):

- Items + Fog passed 7/7 seeds. One seed needed one combined retry for a key item
  outside FogMod's annotated lots.
- **Regular-enemy randomization + Fog failed on every seed tried (5/5)** with
  `FOG_MERGE_CONFLICT` on event `11505392` (Sen's Fortress). The combined engine removes
  one `2004[17]` instruction, and FogMod rewrites the same event's `3[02]` boss-trigger
  region check at runtime. The event-level merge rule refuses this, as designed; no
  corrupt package is produced.
- One enemy seed exhausted all three combined attempts on `peculiar_doll`.

Resolving the conflict needs either an instruction-level merge (control-flow and skip
aware) or a product rule for enemies + Fog; that is an open decision.

## FogHost 0.2.0: instruction-level EMEVD merge, unannotated-collision scaling fix, bosses off by default

**Status: ACTIVE.** The host version in the title is historical; the mechanism is part of the current FogHost.

Date: 2026-09-28. User chose option (B) for regular enemies + Fog.

1. **Instruction-level merge for events edited by both engines.** The merge
   succeeds only when the two edits are provably independent; otherwise it
   reports `FOG_MERGE_CONFLICT`, listing every conflicting event. It requires:
   - identical rest behavior;
   - unambiguous LCS edit scripts;
   - no shared or adjacent base position;
   - no control-flow instruction (banks 1000–1999) touched by either side;
   - condition instructions (banks 0–999) changed by at most one side;
   - no line-count-changing edit within `[p+1, p+n+1]` of any DS1 skip
     instruction;
   - unchanged, re-indexable event parameters.

   Instruction classes follow the DS1 EMEDF (DarkScript3, reference only). A
   count-preserving replacement inside a skip range is allowed, because
   positions do not move. Post-write invariant 4 is unchanged: the merged
   event must be written exactly. Details: `docs/FOGHOST_INTEGRATION.md`,
   rule 3.
2. **Vendored FogMod patch 6.** FogMod's scale pass used `null` as a
   `Dictionary` key for enemies on collisions without an area annotation.
   That crashed 11 of 40 real-format enemy seeds (`FOG_ENGINE_FAILED`). A
   sentinel key keeps those groups unscaled, which is upstream's intended
   behavior.
3. **Desktop default: boss randomization off.** Fog is on by default, and
   boss randomization + Fog is rejected. Only the initial state changes
   (desktop 0.4.1). A user who turns bosses on with Fog still gets
   `FOG_BOSS_RANDOMIZATION_UNSUPPORTED`.

**Finding: the combined engine breaks skip ranges.** `DsrDataTool.RemoveEventInstruction`
shifts event parameters but never adjusts the line count of an enclosing
`SKIP` (DS1 `1000[01/03/05/07]`, `1003[01/03/05/07]`, `1005[01]`). In one
real-format package (seed `enemies-1`), 38 skip ranges in 21 events lose
lines without the count changing. The skip then covers different
instructions, and this happens in combined-only packages as well. Two
examples:

- In `11505392`, the SKIP 7 now also skips `2004[01]` (set AI state).
- In `11505011`, each SKIP 1 now skips the next condition registration.

FogHost correctly refuses to merge such events when FogMod also edits them.
On real data that is always `11505392`, and nearly always `11600400`. So
regular enemies + Fog remains 0/40 until the combined engine adjusts skip
counts. That fix belongs in the vendored `DsrDataTool`, and it is an open
user decision.

## DsrDataTool keeps DS1 skip counts consistent (local vendored modification)

**Status: ACTIVE.**

Date: 2026-09-28. User-authorized correctness fix to the combined engine, not a Fog workaround.

- **Removals and insertions.** `RemoveEventInstruction` and `InsertEventInstruction` now
  adjust every enclosing DS1 "skip N lines" instruction (`1000[01/03/05/07]`,
  `1003[01/03/05/07]`, `1005[01]`) through the new `EventSkipRanges.cs`:
  - a removal inside a range shrinks it;
  - an insertion grows every skip that covers its **anchor**. Every call site now states
    an anchor: boss health-bar companions use `After` the health bar, and the Asylum AI
    re-enable uses `Before` the terminal instruction. A position alone is ambiguous at a
    range's last line.
- **Unchanged cases.** Same-length replacements (in-place argument edits) and edits
  outside a range leave skips unchanged. Nested and overlapping skips are each adjusted.
- **Refusals.** The tool throws if an edit would:
  - remove a skip;
  - insert right after a skip instruction;
  - change a parameterized count;
  - overflow a count.
- **Documentation.** The modification is documented in
  `engines/combined/vendor/UPSTREAM_PIN.md` ("Local modifications"), with a GPL-3.0 §5(a)
  notice in `Program.cs` and a patch in `vendor/patches/`. That document previously
  forbade in-place edits; they are now allowed only as listed and patched until the
  public GPL fork exists. Backend 0.16.1, because combined packages change for the same
  seed.
- **Verification** (`engines/combined/tests/DsrDataTool.Tests`):
  - 14 unit tests, including the `11505392` and `11600400` cases;
  - `verify-skips`, which checks that every surviving base skip covers exactly its
    original surviving instructions. It flags the unpatched tool's output.
  - Combined-only 40-seed sweep with bosses: 40/40 packages, 0 mismatches, about 134
    skips adjusted per package.

**Effect on Fog (measured, merge rules unchanged).** Items + Enemies + Fog is still 0/40:

- `11505392`: the combined engine now changes SKIP 7 to 6, and merge rule 4 refuses any
  control-flow change. This happens in 40 of 40 seeds.
- `11600400`: the corrected skip at base 2 is adjacent to FogMod's edits at 0–1, so the
  adjacency rule refuses it. This happens in 39 of 40 seeds.

Allowing a skip-count change that is exactly explained by the same side's own
count-changing edits in its range would be a change to rule 4. That is an open user
decision; the rules were not changed.

## FogHost 0.3.0: derived SKIP-count adjustments are not control-flow edits; bridge reads nested placements

**Status: ACTIVE.** The host version in the title is historical; the mechanism is part of the current FogHost.

Date: 2026-09-29. User-approved narrowing of merge rules 3 (overlap/adjacency) and 4
(control flow). Details: `docs/FOGHOST_INTEGRATION.md`, "Derived skip-count adjustment".

- **Alignment.** Skips are aligned ignoring only their line-count byte.
- **When a count change is accepted.** A skip whose count changed is a derived
  structural adjustment only if all of these hold:
  - opcode, other arguments and layer are unchanged;
  - every same-side edit touching the range lies wholly inside it;
  - the adjusted skip covers exactly the surviving base lines plus the side's own
    inserted lines, which also proves the count delta;
  - the other side does not edit `[p+1, p+n+1]` or the skip;
  - the alignment is unambiguous;
  - the count is not taken from an event parameter.
- **What the exception covers.** Only the hunks accounted for by such an adjustment are
  exempt from rules 3 and 6. Every other skip change, and every other control-flow edit,
  is still `FOG_MERGE_CONFLICT`.
- **Bridge bug fixed (backend 0.16.2).** `buildFogCompatibility` read `enemies`/`bosses`
  at the top level of `randomizer.json`, but they live under `placements`. So
  `preservedNpcParams` was always empty in production, and FogMod restored vanilla
  NpcParam IDs over the combined engine's scaled rows. Top-level lists are now rejected
  rather than silently yielding nothing.
- **Invariant 1 false positive fixed.** DS1 human enemies use `c0000`, declared as a
  Player model; the check only looked at Enemy models, which also fails on vanilla data.
  A model must now keep every declaration category it had in the input, and must be
  declared somewhere.

**Result on real-format data** (40 seeds, Items + Enemies + Fog):

- 40/40 succeed, with post-write invariants passing on all;
- `11505392` and `11500001` merge at instruction level in 40 seeds, `11600400` in 39;
- no conflicts remain;
- combined packages pass `verify-skips` 47/47;
- final Fog packages, checked against FogMod's own templates, have 0 skip mismatches in
  any event the combined engine or the merge touched.

**Upstream FogMod observation (fixed by FogHost 0.3.1; see the next entry).** In every seed, 11
boss-trigger events that only FogMod edits end up with skip ranges covering different
instructions: `11015393`, `11205383`, `11215002/3/12/13`, `11405393`, `11415343/383`,
`11505393`, `11515393`. This comes from FogMod's runtime boss-trigger rewrite, which
replaces a `3[02]` with several instructions without adjusting the enclosing skip.
Stock FogMod does the same, so it is pre-existing FogMod behavior.

## FogHost 0.3.1: FogMod's boss-trigger rewrite keeps enclosing SKIP counts consistent

**Status: ACTIVE.** The host version in the title is historical; the mechanism is part of the current FogHost.

Date: 2026-09-29. Correctness fix in the vendored FogMod engine (patch 7), not a merge
workaround.

- **Root cause.** `GameDataWriter.cs` replaces one `IF In/Outside Area` (`3[02]`) in
  place with `1 + (1 + alternates)` instructions (region checks plus an
  `IF Condition Group`). Enclosing DS1 "skip N lines" instructions were not adjusted, so
  they covered different instructions.
- **Fix.** One call, `FogHost.SkipRanges.BeforeReplace(evt, index, inserted)`, runs
  before the rewrite. It grows every skip covering the replaced instruction by the net
  line change, which is the same principle as the combined engine's `EventSkipRanges`.
  The replacement sits exactly where the covered original was, so the adjustment is
  unambiguous. It refuses, with `FOG_ENGINE_FAILED`:
  - a control-flow target;
  - a parameterized skip count;
  - an overflowing count.
- **Scope.** No other FogMod behavior changed. FogMod's other count-changing edits are
  appends after the end of event 0 or whole-event copies. The Asylum `11810310`
  `RemoveAll` runs only for boss randomization + Fog, which v1 rejects, and is left
  unchanged.
- **Verification:**
  - 5 new focused FogHost tests (inside a range, last covered line, outside, nested,
    refusals);
  - each of the 11 events checked explicitly: all present, 0 mismatches;
  - 40-seed sweeps: Items + Enemies + Fog 40/40 and Items + Fog 40/40, with no merge
    conflicts and 0 skip mismatches in combined packages and in final Fog packages
    (against FogMod's templates, combined-edited and FogMod-only events alike). The
    key-item retry budget is unchanged.
- **Documentation.** `tools/fog-host/vendor/UPSTREAM_PIN.md` (patch 7), with the
  change notice in `GameDataWriter.cs`.

## Boss randomization + Fog: a whitelisted boss-event overlay on FogMod's event (FogHost 0.5.0)

**Status: ACTIVE.** The version in the title is historical (the frozen FogHost 0.5.0 was retired in 1.0.0); the boss-event overlay itself lives on in the current FogHost (`tools/fog-host/src/BossOverlay.cs`).

Date: 2026-09-29. User-approved. Boss randomization + Fog is now supported; the
`FOG_BOSS_RANDOMIZATION_UNSUPPORTED` rejection is removed (backend 0.17.0), and the
desktop default for bosses is on again (desktop 0.5.0).

Measured (Items + Enemies + Bosses + Fog, real-format data): 15 boss events are edited by
both engines in every seed, and the normal instruction merge cannot combine them. FogMod
changes their control flow: it removes host-only gates (`4[03]` ×2 + `1000[02]`), shortens
WAITs, and disables vanilla events with END. Its edits are also adjacent to or overlap the
combined engine's.

**Decision.** For those events only (explicit ID whitelist in
`tools/fog-host/src/BossOverlay.cs`), and only after the normal merge refuses, FogMod's
event is the control-flow and world-logic base. The combined engine's boss mutations are
re-applied by content, and only these operations are allowed:

1. replace a boss health bar (`2003[11]`, same enable/entity/slot, new name) whose
   original instruction is uniquely present;
2. remove an instruction kind the combined engine removes for replaced enemies (its
   model-specific, portable-boss and static-lifecycle lists: `2003[18]`, `2004[1,5,8,9,10,12,
   13,15,17,21,22,26,27,28,29,30,31,32,35,36,40,41,42]`), matched exactly. If the base had
   several identical copies, all of them must be removed;
3. insert boss-support instructions (`2004[01]` AI state, `2004[20]` AI re-plan, `2003[18]`
   force animation) after a unique content anchor: the nearest preceding combined-side
   instruction present once in FogMod's event. Anything skipped on the way must be an
   absent command, never control flow or a condition;
4. a mutation FogMod already made (same instruction removed, same instruction present at
   the insertion point) is satisfied, never applied twice.

**Guards.**

- An interpretation of the combined edit is valid only if its operations, applied to the
  base event, reproduce the combined event exactly, skip counts included.
- All valid interpretations must give the identical result.
- Every insertion and deletion adjusts enclosing skips and event parameters
  (`SkipRanges`).
- The overlay fails with `FOG_MERGE_CONFLICT` if:
  - any other mutation is needed;
  - an anchor or health bar is missing or ambiguous;
  - FogMod has extra copies of a removed instruction;
  - an inserted or replaced instruction would be unreachable (static control-flow check);
  - a support instruction would be duplicated;
  - FogMod's control-flow and condition skeleton would change.
- The overlaid event must then be written exactly (invariant 4).

The normal instruction merge is unchanged for every other event.

Why: FogMod's boss-event rewrites are deliberate world logic (who can start a fight, and
which events FogMod replaces). The combined engine's boss edits are a small, known set of
command-level mutations. Re-applying those by content keeps both intents without
position-based merging across FogMod's control-flow changes.

Also: the Asylum Demon `RemoveAll` in FogMod goes through `SkipRanges.Remove` (patch 8).
Merge refinements, each provable: ambiguous alignments with an identical result, the skip
range defined as `[p+1, p+n]`, and event-0 initialization removal.

## Enemy placement algorithm is explicit; sampling-v1 infrastructure exists but cannot run (Part 0)

**Status: SUPERSEDED.** By the "sampling-v1 for regular enemy slots (Part A)" entry, which made the algorithm runnable.

Decision: the enemy placement algorithm is a typed, versioned part of the configuration
(`enemies.placement.algorithm`: `permutation-v1` | `sampling-v1`), and presets move to version 5 to state it.

- `permutation-v1` is the production default and is frozen; presets of versions 1-4 migrate to it explicitly
  (never to `sampling-v1`), and a v5 preset must state the algorithm. Its output is unchanged.
- `sampling-v1` is a known identifier but is not in the implemented list; every layer refuses it with the same
  stable code, `ENEMY_PLACEMENT_ALGORITHM_UNAVAILABLE`, and nothing falls back to another algorithm. The key
  deliberately bypasses the engine's enum-fallback in `normalizeConfig`.
- Sampling RNG streams use the version string `enemy-placement-v1` and the name `slot:<stable-slot-id>`,
  independent of `RANDOMIZER_VERSION` (frozen at 0.5.66) and of product versions. The permutation path derives
  none of them.
- Model budget policy for `sampling-v1`: safety first. The target (30) applies to the final distinct models of a
  map, counts fixed and vanilla-kept models, admits deterministically, records the reason `model-budget`, has no
  Blighttown exception and not the legacy quirk of counting only new models. (Vanilla maximum measured: 28.)
  **Refined by the Part A decision below: 30 is a target, not an unconditional invariant.**
- Drop-ownership compatibility policy: `permutation-v1` keeps its documented legacy behavior (duplicated
  single-owner drops under Enemy scaling `vanilla`) because fixing it would change existing presets' packages;
  `sampling-v1` must give every changed placement a scaled NpcParam row, so drops and team follow the slot.
- The new engine module `placement.js` is repository-authored (GPL-3.0-only) inside the vendored source tree,
  recorded as patch `0005` and in `UPSTREAM_PIN.md`.

Why: the sampler changes every enemy seed, so it must never be reached implicitly; the infrastructure lands
first so that Part A is only the planner and its options, with the regression proof for the old algorithm
already in place.

## sampling-v1 for regular enemy slots (Part A): scope, classes and what is deliberately not decided

**Status: ACTIVE.**

- `sampling-v1` is implemented for regular enemy slots only and is opt-in; the default stays `permutation-v1`.
  Slots that are not replaced get no placement. Everything else is planned by the unchanged code.
- Presets move to version 6 (`enemies.placement` = algorithm, `replacementChance`, `normalReplacement`, `fit`);
  versions 1-5 migrate to `permutation-v1` with the neutral values (100, `normals`, `anywhere`). Under
  `permutation-v1` any other value is rejected by validation and by the engine.
- Size classes are derived from the catalog capsule (`regular-size-v1`, model footprint = largest usable slot
  footprint) and fingerprinted by `classTableHash`; no curated table.
- Every changed `sampling-v1` placement carries a scaled NpcParam row, so the destination slot's drops and team
  win in every scaling mode.
- The reserve repair of the design (demote participants) cannot lower the model count; it is replaced by
  trimming the reserve, with the fallback ladder as the safety net.

## sampling-v1 model budget is non-worsening (Part A, decided 2026-10-05)

**Status: ACTIVE.**

Decision: sampling-v1 uses a non-worsening model-budget policy. The normal target is 30 distinct models per map. If out-of-scope/fixed plans already require more than 30, that unavoidable baseline becomes the effective cap. The regular sampler may preserve or reduce that overflow but may not increase it.

- Baseline of a map = the distinct models of the fixed plans (bosses, dragons, units, Mass of Souls, special and
  other non-regular slots, at their final models) plus the vanilla models of regular slots that the replacement
  chance (or mode `none`) leaves alone. `effectiveCap = max(30, baseline)`. No separate allowance for the
  sampler, no Blighttown exception, no legacy "only new models count".
- Final-model accounting is exact by construction (baseline plus admitted models; a replaced slot's vanilla
  model is never added), so a model whose last slot is replaced stops counting without reference counting.
- Why: the earlier hard cap rested on vanilla data only. After the dragon/boss plans the Undead Parish has
  30-31 models (88 of 100 seeds with `permutation-v1`, regular enemies off), and with kept vanilla models up to
  33, so a hard 30 rejected valid configurations the shipped algorithm already produces. 32-33 models in the
  Parish exceed anything shipped before and have not been tested in the game.
- Consequence for fit: with zero headroom a slot can be left without a fitting type. The `fit-relaxed` rung was
  removed instead of violating the fit invariant; the slot raises the retryable `ENEMY_PLACEMENT_INFEASIBLE`
  (about 9% of seeds at 25% and 5% at 60% with `fits`; none with `anywhere` or from 90%), and the pipeline
  retries with a new combined seed (3 attempts).
- Error classification: `ENEMY_PLACEMENT_INFEASIBLE` is retryable and typed; `ENEMY_PLACEMENT_BUDGET_UNSATISFIABLE`,
  `ENEMY_PLACEMENT_CLASS_UNDERIVABLE`, `ENEMY_PLACEMENT_OPTIONS_INVALID` and
  `ENEMY_PLACEMENT_ALGORITHM_UNAVAILABLE` are deterministic and never retried. The Fog retries are unchanged.

## sampling-v1 difficulty: derived classes, authored curve, map-local retries (Part B)

**Status: ACTIVE.**

- Difficulty mode and strictness keep the legacy values and meanings (modes 1-4, strictness 0-2, strictness only in the
  curve modes); new sampling configurations default to the legacy defaults (random + easy Asylum, a bit loose);
  `permutation-v1` requires `random` / `loose`. Presets move to version 7.
- Difficulty classes are derived (`regular-class-v2`): map progression tier (authored play-order table) and HP rank;
  the destination class is the class of the slot's own model. No legacy class table; agreement with the original
  classes is moderate by design. The class table, progression table and strictness tables are fingerprinted/versioned.
- The strictness offset tables and the Easy Asylum rule (every regular Asylum slot accepts only classes 0-1) are
  DS1TR-authored; the legacy tables and hard-coded Asylum lists are not used.
- Under budget pressure the difficulty filter widens to the nearest class (counted); physical Placement fit is never
  relaxed, and no `fit-relaxed` placement exists.
- An infeasible map is replanned alone with attempt-specific streams (`attempt:<n>:slot:<id>`, attempt 0 = the
  unchanged `slot:<id>` stream), at most 3 attempts; after that `ENEMY_PLACEMENT_INFEASIBLE` carries map, attempts,
  settings, baseline and effective cap and stays retryable at the pipeline level. Structural errors stay non-retryable.
- Residual risk, deliberately not addressed here: a Parish with 31-33 models has not been tried in the game.

## sampling-v1 Type replacement: map-level groups, injectivity yields to the model budget (Part C1)

**Status: ACTIVE.**

- Type replacement keeps the legacy values and default (disabled; `permutation-v1` requires disabled). Presets move to
  version 8. For regular enemies "enabled, except roaming bosses" behaves as "enabled" (no boss source exists yet).
- The group is the original model within one map (the original resets its type map per map), decided once from its own
  stream (`type:<map>:<model>`, attempt-aware); the group candidate must satisfy every member. Later members never
  bypass fit or difficulty as they do in the original.
- The model count of a group decision is reference counted (`ModelLedger`): a replaced group frees its original model unless
  something else still owns it. `effectiveCap = max(30, baseline)` is unchanged.
- The original's rule that two kinds in one map never get the same replacement is kept as a preference. It is the last
  thing to yield (shared-model rung): measured, it makes the Parish infeasible at high replacement chances under the
  DS1TR cap (93 of 100 seeds), deterministically, so retries cannot solve it. Fit, the budget and fixed entities never yield.
- The map-local retry limit stays 3: Type replacement does not raise retry pressure above Part B.
- A custom enemy pool enters through `createCandidatePool` / `candidateFilter` (implemented in Part C2, below).

## sampling-v1 custom enemy pool: restricts replacements, provable validation, one-model grace (Part C2)

**Status: ACTIVE.**

- The pool is a set of model ids for **regular enemies**; the original's boss and NPC entries are a documented gap (parity
  PARTIAL). It restricts replacement candidates only: unselected enemies stay in the game and may be the vanilla fallback;
  fit, Prevent same, Easy Asylum, Type replacement, drop ownership and determinism are untouched. Presets move to version 9.
- Validation rejects a pool only when the impossibility can be **proven** (malformed or stale ids, no slot can take any
  selected enemy, or - at replacement chance 100% - a map whose proven-minimal model cover cannot fit). Percentage and
  "smallest model larger than a slot" heuristics were measured to reject healthy pools and are not used. Structural errors
  are never retried; a participation draw that does not fit stays a bounded map-local retry. The retry count stays 3.
- Slots no pool model can ever replace stay vanilla and belong to the baseline; the coverage reserve of a restricted pool is the
  fewest models that keep every participant servable (a coverage witness).
- **Model grace:** the nominal target stays 30 and the baseline rule `max(30, baseline)` stays. A restricted pool may use an
  effective cap of **31**, and only when the base cap is 30, 30 is proven impossible and 31 is proven sufficient. A baseline above 30
  gets no grace (it may be kept or reduced, never raised: 31 stays 31, 32 stays 32, 33 stays 33), and nothing above 31 is ever
  granted. Reason: without it a unique single-slot model that participates on a map already filled to 30 by the slots
  left alone has no solution at any draw, a failure retries cannot remove (about 2 of 100 seeds at 25% for a small healthy
  pool); 31 is a model count `permutation-v1` already produces in valid output. This is not a general raise of the limit and the
  Parish 32-33 baseline risk stays a separate item. Use of the grace is recorded per map in the diagnostics.

## The world randomizer data is prepared by the application; helpers are self-contained (backend 0.29.0, desktop 0.16.0)

**Status: HISTORICAL.** The legacy data download and cache it describes were removed in 1.0.0; the preparation of locally rebuilt data remains.

Date: 2026-10-05. Supersedes point 2 of "FogHost v1: ... user-supplied data root" (the data root is no longer chosen by the
player) and the "Fog data root" blocker of the packaging notes.

1. **Product rule:** a player needs Windows, Dark Souls Remastered and DS1TR only. No folder of another tool, no .NET, no
   Node, no command line.
2. **Provenance first** (`docs/FOG_DATA_PROVENANCE.md`): of the 59 files FogHost reads, 19 (18 maps, GameParam) are
   byte-identical to a clean installation and are copied from the verified pristine snapshot; 40 (fog.txt, 4 layouts, 18 event
   and 17 talk files) are not vanilla (the events and talk scripts are FromSoftware data edited by the FogMod author) and
   cannot be derived.
3. **Nothing from FogMod's `dist` is bundled.** The 40 files are fetched by the player's computer, once, over HTTPS, from the
   FogMod repository at the pinned commit (SHA-256 per file, size bound, atomic install, no execution of anything
   downloaded). This replaces "never bundled or downloaded" with "never bundled, fetched from upstream by the player's own
   machine". It carries a legal caveat for the project owner (the fetched scripts are FromSoftware-derived material the
   upstream repository already publishes); if upstream disappears or objects, the world randomizer is refused with a plain
   message and no copy is ever shipped.
4. **Offline:** a valid cache needs no network; only the first run of the world randomizer does. An unsupported game build
   (a derived file whose hash differs) is reported as such, never worked around.
5. **Self-contained .NET:** DsrDataTool and FogHost are published `win-x64`, `--self-contained`, single-file with compression.
   Each carries its own runtime; no PATH, global dotnet or `dotnet` CLI is used at run time. The packager fails if a helper
   does not start with all .NET locations hidden.
6. **Plain-language errors:** the primary message is for players; the code and exact reason go to the run log and manifest.
   `DS1TR_FOG_DATA_ROOT` stays as a developer override only.

## The item shuffle keeps FogMod's key items where FogMod can follow them (backend 0.29.1)

**Status: ACTIVE.**

Date: 2026-10-06.

1. **Cause, not seed luck.** FogMod derives the logic area of a key item from the annotated item lot that holds it
   (`ItemReader.FindItems`), needs exactly one copy of each required item there and rejects a second copy in another area.
   It cannot represent shops, NPC gifts or enemy drops that it does not annotate, nor the starting inventory. The combined
   engine shuffled everything globally, so the failure was likely (up to 93% of the seeds) and identical on every reseed.
2. **Fix in the planner, not in the user's settings.** The engine receives the key items and annotated lots from the verified
   `fog.txt` and keeps the single copy of each required item inside annotated lots and every extra copy (shop duplicates of
   the Crest of Artorias and Residence Key, Cast Light, non-required items) inside shops. The items still move; nothing is
   duplicated; no item category is disabled and nothing is blocked in the UI. A shuffle that already satisfied the rule is
   unchanged, so earlier working seeds keep their placement.
3. **Retry classification:** `FOG_UPSTREAM_INCOMPATIBLE` is structural and not retried with another combined seed (the
   shuffle already honors the rule, so a repeat means the data or the configuration cannot work). `FOG_SEED_UNSOLVABLE` stays
   retryable with another Fog seed.
4. **Message:** "These item and world settings cannot be combined yet ..." with no item or lot names; the exact reason stays in
   the log and the manifest. The case should no longer occur.

## Seed Codes and immutable generation profiles (backend 0.30.0, desktop 0.17.0, contracts 0.13.0)

**Status: ACTIVE.** The rule (a Seed Code names an immutable profile; a change of output needs a new profile) is in force. Its examples describe profile `ds1tr-gen-v1` and FogHost 0.5.0 as they were in 0.30.0; both were retired in 1.0.0 (`docs/GENERATION_COMPATIBILITY.md`).

Date: 2026-10-06.

1. **A world is identified by a Seed Code, offline and self-contained.** `DS1TR1-` + Crockford base32 of format byte, deflated
   canonical envelope (profile id, master seed, complete settings) and a 4-byte SHA-256 checksum. No server, no database.
   Settings are stored in full (not as a diff from defaults) so a changed default can never change an old code.
2. **Application version and generation behavior are separate.** `ds1tr-gen-v1` = the behavior of desktop 0.16.1 (combined
   engine 0.5.66, seed derivation v1, retries 3/5, FogHost 0.5.0 / FogMod 6e6dc78 / world data f394fa53, item tracking v1).
   Profile ids never contain an app version, the app version never influences output (recorded in the manifest only), and an
   app refuses a code only if it does not know the profile.
3. **Core rule:** any change that alters the output of an existing seed needs a new profile; published profiles and golden
   fixtures are never edited and fixtures are never regenerated to make a test pass (`docs/GENERATION_COMPATIBILITY.md`).
4. **Drift is loud.** The pipeline compares the engines it actually used with the profile's allow-lists and stops with
   `GENERATION_PROFILE_MISMATCH` rather than silently generating another world.
5. **The master seed is made at Randomize** by the backend when the run starts (never at startup or import); it is an Advanced
   detail. Loading a Seed Code makes its settings authoritative; any later change to a generation setting ends that identity.
   Numeric/explicit master seeds of older configurations still work. Presets keep storing settings only.
6. **Backend owns persistence.** Settings (`settings/ui-settings.json`, schema 1, with fallback warning) and run history
   (`history/runs.json`, schema 1, 200 entries) live in the backend state folder; the game path stays separate machine state.
   Regenerate files (was Recreate) uses only the Seed Code and refreshes the existing entry; a Seed Code that is already in the
   history never creates a second entry.
7. **Spoiler preference and game path are excluded** from the code (documented per field in `GENERATION_FIELD_POLICY`; a test
   fails if an option is added without a decision).
8. **Launch game** is a desktop (Electron) concern: Steam `steam://rungameid/570940` first, the game executable as a fallback,
   and the method used is reported. The renderer never starts processes.

## Event owners: one resolver for which event file serves a map (backend 0.37.1)

**Status: ACTIVE.**

Date: 2026-10-07.

1. **The bug.** The Darkroot Basin has no event file; custom events for its parts were silently dropped (roaming bosses, hostile NPCs, deferred and disabled entities, model-specific locks). Proven from the game data: it shares the Garden's 108 entity IDs and the Garden's file names 96 of them.
2. **One resolver, in the data tool.** `EventOwnerMap`; no `if m12_00_00_01` anywhere else. `EnsureEventOwnersExist` fails loudly when a map would have no owner. Allocation is per owner file.
3. **The classic permutation stays frozen.** The mode is chosen by the backend for `sampling-v1`, travels in the catalog, and the patch step reads it from there. 10 of the 27 golden fixtures are identical, 12 sampling fixtures change in the owner event file only, 5 hostile NPC fixtures change because the Basin is now a legal destination. Recorded exception 2.
4. **The Basin is not excluded.** The earlier exclusion of hostile NPCs from the Basin was a workaround for this bug and is removed.
5. **A guard that fails on the old behavior.** `SmokeVerify audit` runs in every matrix world and every quick-world check.

## Hostile NPCs: a body in a regular slot, owned by the slot; NPC replacement not built (Part F1; backend 0.37.0, desktop 0.25.0, contracts 0.23.0)

**Status: ACTIVE.**

Date: 2026-10-07.

1. **Scope: F1 only.** The legacy has two NPC options (reconstruction in `ENEMY_PLACEMENT_MODEL.md` 10.9). **Hostile NPCs** is built. **NPC replacement** is **not built, by decision**: its six slots (two Merchants, Andre, Vamos, Gough, the Fair Lady) are services and the legacy
   removes them; friendly NPC support would need talk-script, quest-event and service work that cannot be proven without playing (the hard stop of the task). No control is shown for it and the planned placeholder was removed. The legacy has no hostile NPC destination slots, no NPC-to-NPC rule,
   no invaders or summons (`c0000` is in no table): there is nothing to build for them.
2. **Three of four sources.** The Undead Merchant (Undead Burg), Andre and Vamos. Gough (his part has think 0, his AI is event driven, a giant capsule, 20,000 souls) and the Lower Burg Merchant (a logic script the data tool does not copy) are left out, each for a documented reason; an unknown NPC defaults to unsafe (`classifyNpcSlot`).
3. **The slot owns the actor.** The row of a hostile NPC takes its team, `npcType`, covenant mark, respawn bit, drop type, humanity lot, item lots and `getSoul` (in every scaling mode) from the slot; the body, animations and AI are the NPC's. Rejected: letting the NPC carry its row as in the legacy (a hostile Andre would drop Andre's loot and
   never respawn).
4. **Pool membership, not a second pass.** The legacy adds the models to the normal pool, so they are appended to the candidate table after the regular classes are derived and drawn from the existing streams. No new stream, no new constant; the option off adds nothing and the earlier worlds are byte-identical.
5. **Wake-up events with a limit.** Every live hostile NPC gets the existing wake-up event (it also sets team 6, the legacy allegiance event); the limit of 12 per map bounds the events (the uncapped numbers are in the event allocation document). Hostile NPCs are refused with a custom pool (the pool lists enemies) and with `normalReplacement` `none` / `bosses`.
6. **Seed Codes and presets.** `hostileNpcs` is an extension key (neutral false), presets version 13; no existing code changes (22 golden fixtures byte-identical).
7. **No talk file.** No ESD is read or written by Part F; the package file list has none.

## A regular enemy as the body of a boss encounter: a safe subset of three (Part E2; backend 0.36.0, desktop 0.24.0, contracts 0.22.0)

**Status: ACTIVE.**

Date: 2026-10-07.

1. **Scope: a subset, honestly named.** Legacy "Boss replacement: only with normal enemies / either" puts a normal enemy into every boss arena. DS1TR builds it for **the Asylum Demon, Taurus Demon and Capra Demon
   only**. The audit of every boss encounter, with a class and a reason for each exclusion, is `ENEMY_PLACEMENT_MODEL.md` 10.8. Adding an encounter needs a documented decision and a game test; "full E2" is not
   claimed. (This supersedes decision 1 of Part E1, which deferred E2 entirely.)
2. **Entity-preserving body, no adapter.** The slot keeps its boss entity ID and its events; only the body that stands in the arena changes, through the existing Part D boss placement path. Rejected: a new
   wake-up/death/fog adapter per boss (new events, new Fog overlay rules, a second source of truth for the same encounter) and a model-specific event rewrite per boss (the "broad bespoke per-boss rewrite" that
   is a hard stop). Proof: EMEVD diff against Part D packages, no new events.
3. **The encounter owns the reward and the respawn.** The body's scaled NpcParam row takes `dropType`, `getSoul`, `disableInitializeDead` and the item-lot cells from the boss row and sets `disableRespawn` to 1
   (`EncounterOwnedCells`). A body never respawns and never drops its own loot instead of the encounter's.
4. **The health bar keeps the boss's name.** Functional completion beats visual parity: a body model has no boss-name id; the quick test says so explicitly.
5. **Scaling is the existing setting.** Area and Progressive give the body the boss's HP and strength (a boss's fight length), Vanilla keeps its own stats; no slot-specific rule.
6. **RNG.** Two new named streams under `enemy-placement-v1`: `category:slot:<id>` (the `both` draw) and `body:slot:<id>`. No stream that exists today is consumed differently: neutral worlds are identical,
   and with the chance at 100 `both` equals Part D's boss sampling exactly.
7. **Seed Codes.** `bossChanceInBossSlots` (neutral 90) is an extension key, `bossReplacement` gains `normals` / `both`; no existing code changes (18 earlier golden fixtures byte-identical); presets version 12.
8. **Model budget.** `max(30, the map's vanilla model count)` against the running counts of the pass; no Custom Pool grace, no relaxing of any event collision check.
9. **UI.** The existing Boss replacement select gains two options; "Boss chance in boss slots" appears only with `both`; the hint names the three encounters and the kept bosses. No control for a thing that does not happen.

## Roaming boss respawn bit written for both values (backend 0.35.1)

**Status: ACTIVE.**

Date: 2026-10-06. The roaming-boss row inherits `disableRespawn = 1` from the boss row, so only writing the bit when stay dead is on left "stay dead off" without effect. DsrDataTool now writes
the bit for every roaming row (1 for stay dead, 0 otherwise) and asserts it. Only roaming worlds with stay dead off change, in one cell of `GameParam`; no new generation profile (pre-release,
narrow, proven; `docs/GENERATION_COMPATIBILITY.md`, "Recorded exception"). A sixth quick test (`quick-roaming-respawn`) exercises the respawning variant; the stay-dead variant was played and passed.

## Smoke tests: quick worlds by seed search, no forced placements (backend 0.35.0, desktop 0.22.0, contracts 0.20.0)

**Status: ACTIVE.** Profile names in this entry (`ds1tr-gen-v1`) are those of the time; profile v1 was retired in 1.0.0 (`docs/GENERATION_COMPATIBILITY.md`).

Date: 2026-10-06.

1. **Why.** The first Part E test worlds put their targets in the Undead Burg and Parish, an hour of play away. A smoke test has to show one feature within about a minute.
2. **Quick vs extended.** Quick worlds name an exact slot, the distance from the player start and the expected replacement, and promise 20-90 s from gaining control. Everything that needs
   travel or progression, or exercises a whole system (Fog, the Bell Gargoyle event, a map full of bosses), stays as an *extended gameplay test* in its own group.
3. **No test-only override.** A forced-placement mechanism (a config key that overwrites chosen slots) was considered and rejected: it would add an engine path that production never takes,
   put a second definition of a world next to the Seed Code, and make history, Copy seed and Regenerate files able to drop the override silently. A search over normal master seeds finds
   worlds with the same properties (the roaming pass visits slots in a fixed order, the Part D sampler at 100% always replaces the Asylum Demon) using only normal settings. The quick worlds
   are therefore ordinary Seed Codes of `ds1tr-gen-v1`; nothing about Seed Codes, the engine, the data tool or normal Randomize changed.
4. **First visit.** The Asylum map holds both visits' enemies (event 11810350 switches the sets); a target must have entity id 1810101-1810113 to exist the first time. Dummy slots and the
   passive Asylum Hollows are not targets.
5. **The definition is the guard.** A quick world's expectations (slot, model, souls, respawn bit, wake-up event) live next to its seed in `packages/contracts/src/smokeTests.ts`; unit tests pin
   their shape and the documented Seed Codes, and `smokeTestCatalog.mjs verify` regenerates each world and fails loudly if the files no longer contain the promised target.
6. **Type replacement is not a quick test.** The Asylum's Hollow kind contains the protected passive slots, so the planner never replaces the whole kind there; the Type + roaming world stays
   extended (Undead Burg). The "except roaming bosses" behavior (each slot decides) is what the three-Smough quick world runs under.

## Roaming bosses: bosses in regular enemy slots, Part E1 (backend 0.34.0, desktop 0.21.0, contracts 0.19.0)

**Status: ACTIVE.** Profile names in this entry (`ds1tr-gen-v1`) are those of the time; profile v1 was retired in 1.0.0 (`docs/GENERATION_COMPATIBILITY.md`).

Date: 2026-10-06.

1. **Scope.** Part E = cross-class replacement. E1 (a boss in a regular enemy slot, "roaming boss") is built; **E2 (a regular enemy in a boss slot) is deliberately not
   built**: a boss arena's completion depends on the boss entity (boss-bar name, health, fog gate and kill-flag events, the Fog boss overlay), and a safe version needs a
   wrapper that cannot be proven without playing. No control is shown for it (a control without an effect is a bug).
2. **A second pass, not a rewrite.** The regular sampler is unchanged and runs with `normals` / `none`; `planRoamingBosses` overrides slots afterwards from named streams
   that did not exist before. A slot that gets no boss keeps exactly what it had (proved byte for byte in the sweeps), so enabling the option never reshuffles the normal
   enemies that stay.
3. **Safety boundary (DS1TR, not legacy).** Bosses with an authored souls entry may roam, except those that need scripted terrain, cannot move or are neutral (Bed of Chaos,
   Ceaseless Discharge, Dark Sun Gwyndolin, Lord Gwyn) and every multi-body boss. Slots with special handling never take a boss. At most 10 per map.
4. **Souls and respawn are properties of the placement's scaled NpcParam row** (decision D-7 of the model document, now built): `getSoul` = percent of an authored table of the
   fight's souls (the real boss rows have almost no `getSoul`); "stay dead" sets the row's own `disableRespawn` bit instead of the legacy per-entity event (no vanilla event is
   touched). The bit is unverified in the game and the UI says so.
5. **Model budget:** the non-worsening rule of Part B (`max(30, size before the pass)`), exact admission per boss, **no Custom Pool grace**; a boss that would raise a map above the
   limit is not placed.
6. **Seed Codes and profile:** extension keys again (`bossChanceInNormalSlots` 10, `roamingBossSouls` 50, `roamingBossesStayDead` false); `normalReplacement` gains `bosses` and
   `both`. No new generation profile: the change is additive and gated behind options no earlier code can contain, proven by the 15 earlier golden fixtures, the 24 lock hashes
   and the sampling pins. Worlds that use the new values are pinned by `ds1tr-gen-v1.roaming-bosses.json`.
7. **Unique bosses** does not apply to roaming bosses (legacy: it only concerns a boss replacing a boss). **Type replacement:** `enabled` gives a whole kind one boss;
   `enabled-except-roaming-bosses` lets every slot of the kind decide on its own - the legacy distinction.

## Boss sampling (Part D) and extension keys (backend 0.32.0, desktop 0.19.0, contracts 0.16.0)

**Status: ACTIVE.** Profile names in this entry (`ds1tr-gen-v1`) are those of the time; profile v1 was retired in 1.0.0 (`docs/GENERATION_COMPATIBILITY.md`).

Date: 2026-10-06.

1. **Scope.** `sampling-v1` gains `enemies.placement.bossReplacement` (`classic` = the existing archetype shuffle, the neutral value; `bosses`
   = every single-body boss slot draws its own replacement from the portable boss pool, with repeats) and `uniqueBosses` (the pool is
   used up before a boss repeats). The replacement chance applies to every boss slot; Gwyn follows the Gwyn spawn nerf per candidate.
   **Linked units (Priscilla, Kalameet, Gaping Dragon, Seath, the Sanctuary Guardian, the Bell Gargoyles and the Centipede Demon) stay with their own planners in both modes** (Four Kings and Bed of Chaos are members of the sampled pool): unit
   participation by chance and unit sampling are not part of this step. `bossChanceInBossSlots` and the cross-class modes belong to
   Part E and are not exposed (a control without an effect is a bug).
2. **No new generation profile.** The new options default to a neutral value that reproduces the earlier behavior exactly, and the
   engine change was proven byte-neutral (10 + 2 golden fixtures from the Seed Codes alone, 24 permutation lock hashes, the sampling
   pins). Rule for such options: **extension keys**. The canonical settings are complete in memory; a Seed Code stores an extension key
   only when it is non-neutral, so no existing code changes its text and none can decode to a different world. The profile id stays
   `ds1tr-gen-v1`; worlds that use a non-neutral value are frozen from the moment they are shared and have their own golden fixtures
   (`ds1tr-gen-v1.boss-sampling.json`).
3. **Unique bosses** is defined as a cycle over the boss pool (restarts once every boss was used); the legacy reset after 22 uses is tied
   to its own pool size and is not copied. The Second Gargoyle independent draw keeps its own stream and its per-seed Gwyn coin.
4. **A boss slot that takes part draws from its own stream** (`slot:<id>`, `enemy-placement-v1`), the chance is its first draw, so lowering
   the chance only removes slots and never changes the boss another slot gets. Boss slots left vanilla emit no placement (their events
   are not edited).
5. **Known defect found (not part of this change):** `sampling-v1` with Type replacement `enabled` and Placement fit `anywhere` fails for
   some seeds in `DsrDataTool patch-enemies` with "Randomizer event ID is already used: 11419980". Logged in `IMPLEMENTATION_STATUS.md`.

## Event windows reserve fixed IDs (backend 0.32.1)

**Status: ACTIVE.**

Date: 2026-10-06.

1. **Root cause, not a retry.** The `Randomizer event ID is already used: 11419980` failure came from the allocator, not from a seed: the
   custom event window of a map is chosen before the fixed-ID Bed of Chaos floor event is added. The tool now reserves every fixed ID it
   will add before it chooses the window, and asserts that no map uses more IDs than it reserved. The duplicate check at registration stays
   (no overwrite is ever allowed). Details and the namespace table: `docs/EVENT_ALLOCATION.md`.
2. **No behaviour change for valid worlds.** Windows that did not reach the reserved ID get the same base and IDs as before; only worlds that
   could not be created before are different (they are now created). Therefore no generation profile change.
3. **Rule for new events:** an event with a fixed ID must be added to the reserved set before the window is chosen; a feature that can add
   many events must be measured with the audit (`DS1TR_AUDIT_EVENTS=1`).

## A chosen game folder wins over detection (desktop 0.19.1)

**Status: ACTIVE.**

Date: 2026-10-06.

1. A folder the person chose by hand and that passed the installation check is saved as machine-local state and used at the next start,
   even when Steam detection finds another copy. Detection is only the fallback (nothing saved, saved folder gone or no longer valid).
   An automatically detected copy is never saved, so a later Steam change is followed.
2. "Change game folder" updates the saved choice once the new folder passed the check. An invalid or vanished saved folder is kept (a
   disk that is temporarily offline wins again when it returns) but not used.
3. The choice is not part of any Seed Code, preset or configuration.


## Legacy-style sampling is the default of new configurations (Part G, desktop 0.26.0)

**Status: ACTIVE.**

Date: 2026-10-07.

1. **Decision.** A new configuration (first start, "Restore defaults", the base of a new preset) uses `sampling-v1` with the legacy defaults. Reason: Parts A-F made the sampler complete for the safe subsets, the legacy defaults are what people expect from the original tool, and the classic permutation stays one click away ("Classic permutation").
2. **Nothing existing is reinterpreted.** What a record without the key means is the classic permutation, forever. Seed Codes, presets, saved settings and history keep the algorithm they state; only "nothing saved" starts from the default. The test worlds have their own frozen base. No generation profile change (`docs/SEED_FORMAT.md`, "Defaults and old records").
3. **No dead controls.** A control that cannot do anything on the chosen algorithm is not shown (the classic permutation hides the sampling options); the "planned" placeholder is removed.
4. **Order of the planners is a contract**, locked by tests (`docs/ENEMY_PLACEMENT_MODEL.md` 10.10): items, boss plan, class tables, hostile NPC types, regular sampler, roaming pass, own rows and events; every draw comes from a named stream, a neutral option draws nothing.
5. **The placement validation summary is recorded** in the run manifest (`enemyPlacement.validation`), outside the placement hash.
6. **Status wording.** "Enemy Placement core complete with documented safe-subset deviations": E2 (three boss encounters), F (hostile NPCs only), E1 (supported single-body bosses) and the frozen classic quirks. Part F, E2 Capra and the extended worlds remain not verified by playing.

## Release trust: unsigned until the owner supplies a trusted certificate (desktop 0.26.0)

**Status: ACTIVE.**

Date: 2026-10-07.

1. **Primary download is the installer** (per-user NSIS, no administrator, `requestedExecutionLevel asInvoker`); the portable executable is the secondary download. The installer is not claimed to prevent antivirus reports.
2. **Signing is architecture, not a claim.** `npm run package:win -w @ds1tr/desktop -- --release` is the only mode that signs; it refuses to run without credentials from the environment (`CSC_LINK` / `CSC_KEY_PASSWORD`, or Azure Artifact Signing variables) and without `DS1TR_EXPECTED_PUBLISHER`, and it verifies every DS1TR executable (application, DsrDataTool, FogHost), the installer and the portable with `tools/release/release-verify.mjs --require-signature`. No certificate, key or password is ever stored in the repository. The pipeline was exercised with a throwaway certificate in a scratch folder (results: TEST-SIGNED, never trusted; nothing from it was kept).
3. **Helpers are published as an uncompressed single file** (a compressed bundle is one 34 MB block of 7.8 bits-per-byte data, the profile antivirus heuristics associate with packers, and it decompresses at every start: DsrDataTool started in 1,054 ms against 373 ms uncompressed, FogHost in 315 ms against 384 ms). No UPX, no obfuscation, no elevation helper in the package.
4. **No automatic uploads** of any build to an online scanner; no telemetry; no network use besides the one-time world data download.
5. See `docs/RELEASE_TRUST.md` and `docs/SECURITY_AND_PRIVACY.md`.

## Soul items Transposed and the boss reward catalog (Part H, backend 0.38.0 -> 0.39.0, contracts 0.25.0)

**Status: ACTIVE.**

Date: 2026-10-07.

1. **Boss rewards belong to the encounter, not to the body.** They are awarded by the shared common event 970 (a trigger flag, three item lots), never by an NPC row. The scan records them as `bossRewards` (27, with the chain of rows awarded with each lot, the map that sets the trigger flag and the DLC flag) and fails with a typed scan error when event 970 changes shape or an NPC row names a reward lot. Boss sampling, roaming bosses, encounter bodies, the Second Gargoyle and Pinwheel Chaos cannot move, duplicate or delete a reward: the data tool never writes event 970 or its initialisations (asserted on every generated package, `SmokeVerify lots`).
2. **Transposed = the legacy's behavior.** The twelve soul rows join the item pool only with Soul items Transposed; each soul with a recipe has a 75% chance (stream `soul-items-transposed`) to become a weapon of its boss (a family drawn uniformly, then a reinforcement level), then the whole pool is shuffled. The recipes are game data and equal the legacy lists for every soul. Shuffled and Replaced are byte-identical to before (the boss souls stay), so no Seed Code changes; `transposed` is the third value of the existing `items.soulItems`.
3. **Recorded deviations** (all in `docs/ITEM_PROGRESSION_MODEL.md`): the two list partitions (Ornstein, Artorias), no Sunlight Spear for Gwyn's soul (a talk-script exchange, not game parameters), the boss souls stay put in the two older modes, a global permutation instead of the legacy's difficulty-ordered fill.
4. **DLC.** The DLC boss rows carry `m12_01_00_00`, so the existing rule (no progression, Titanite, Ember or other restricted item in the DLC) holds for them.
5. **includeDlc stays a fixed `true`** (decision C, section 7 of `docs/ITEM_PROGRESSION_MODEL.md`): no source has such an option; excluding the DLC is a separate phase.

## Key placement, Lordvessel and Lord Souls (Part H; backend 0.40.0, contracts 0.26.0, desktop 0.28.0, FogHost project 0.6.0)

**Status: ACTIVE.** References to FogHost 0.5.0 are historical (retired in 1.0.0).

Date: 2026-10-07. Full description: `docs/ITEM_PROGRESSION_MODEL.md` sections 5 to 8.

1. **One model of the world: FogMod's own graph.** There is exactly one reachability model. FogHost exports it (`progression-model`, FogMod's graph built with every randomization option off, `ds1tr-progression-model-1`), the backend caches it beside the world data and refuses one of another annotation or commit, and the combined engine only *evaluates* it (`keys.js`, a closure over edge conditions). Rejected: a hand-written list of key rules in JavaScript (a second world that would drift from FogMod's), and calling FogMod from inside the item shuffle (the engine stays a Node module with no process dependency). The two evaluations are a hard gate: `progressionDifferential.mjs` compares them with FogMod's `GraphChecker` on 3000 assignments, and every swept package is read back by FogMod's own item reader.
2. **Assumed fill, not random retries.** A key is placed only where the player can already be with every unplaced key assumed in hand; the finished world is checked as a whole. Bounded (32 attempts, streams `item-keys:<n>`), deterministic, typed on failure. Displaced items go to the freed key pickups from their own stream (`item-keys-fill`), DLC rule respected.
3. **Destinations are certain pickups only.** World and boss lots with exactly one entry, covered by the model, not in the DLC. Never a shop, an enemy drop or a gift (a drop can be missed, a shop needs souls, a gift needs an NPC who can die or leave). This deliberately differs from the legacy (keys may land in shops).
4. **Extension fields, no new generation profile.** `items.keyPlacement` (`vanilla`), `items.randomizeLordvessel` (`false`), `items.randomizeLordSouls` (`false`) are stored in a Seed Code only when non-neutral; presets are version 14; the pinned `HostVersion` of FogHost stays `0.5.0` (only the project version moves). The UI default is `vanilla` although the legacy default is Shuffled: the neutral value of a new option must be the behavior of every earlier world.
5. **Lordvessel and Lord Souls are switches inside Key placement.** Off = fixed in the graph at the vanilla place; on = part of the fill. Lord Souls are boss rewards: ownership stays with the encounter flag (event 970 untouched), only item lots change. The Lordvessel gift event (lot 1090) is untouched and holds another pool item. **No event is rewritten**, so the hard stop for broad event rewriting never applied.
6. **Not built, with a reason.** Race Mode and Race Mode+ (UNSUPPORTED: they need per-mode candidate location sets that FogMod's model does not have), the legacy Difficulty classes (I3), keys in shops (deliberate), Orange Charred Ring / Broken Pendant / Crest of Artorias / Residence Key / Crest Key / Archive Tower keys (their pickups are not certain lots the model covers).
7. **Failure handling.** `KEY_PLACEMENT_UNSATISFIABLE` and `KEY_PLACEMENT_FILL_IMPOSSIBLE` are retryable with a new combined seed; the structural codes are not. With the fog randomizer on, a layout it cannot solve around the shuffled keys is retried (bounded) and then reported as `FOG_KEY_CONFLICT`; the exact reason stays in the log and the manifest.
8. **A guard that also stays.** `FogHost progression-check --game` checks the **vanilla world graph** against the written lots. With the fog randomizer on the played world is another graph; there the guarantee is FogMod's own generation (it fails rather than write an unsolvable layout). The documents say so.

## Race Mode, Race Mode +, item difficulty and the Laundromat Mixup (Part I; backend 0.41.0, contracts 0.27.0, desktop 0.29.0)

**Status: ACTIVE.**

Date: 2026-10-07. Full description: `docs/RACE_MODE.md`, `docs/ITEM_DIFFICULTY_MODEL.md`, `docs/LAUNDROMAT_MIXUP.md`.

1. **The modes are strategies of one planner, not a second engine.** `KEY_PLACEMENT_STRATEGIES` (`keys.js`) says, per mode, which destinations are allowed, which model variant the fill reasons over and whether the race items are held to the race destinations; the assumed fill, the pairing of the displaced items, the typed failures, the final check and the streams are shared. A world that needs the skips of Race Mode + is produced by evaluating the *same* graph with the skip edges added (`FogHost progression-model --variant race-plus`, one more option of the one model), never by a second reachability implementation.
2. **Race destinations are derived from the game data, never copied from the legacy list.** Boss rewards, treasure chests (the objects of the map's treasure events with the chest model, read by the scan) and the vanilla pickups of keys and embers, intersected with the existing rule (certain, model-covered, non-DLC world or boss lot). Excluded with a reason: Black Knight drops and the other enemy drops (a drop belongs to whatever body stands in the slot), the Ingward, Andre and Undead Merchant gift / drop / shop rows, the Duke's Archives Golem drop, the DLC boss drops, the Orange Charred Ring reward (an event, not a lot). The embers, the Rite of Kindling, the Sewer Chamber Key and the Mystery Key (which the legacy places "as keys" in Race modes) are race items with a location restriction only.
3. **Race Mode + is a SAFE SUBSET.** FogMod's glitched logic models part of the legacy skip list; only the edges that correspond to a skip of that list are used (Capra, Lower Burg, Annex, Seal and Four Kings, the Purple Coward's Crystal wrong warp and Kiln edge). The skips FogMod does not model are not assumed, so no world needs an unlisted skip; the prison check stays (stricter than the legacy). The crystal itself has no item lot the data tool can move (the game awards it by an event), so it stays where the game puts it. With the fog randomizer on, Race + is made as Race Mode: FogMod, which assumes no skips, is the authority for the played world (a measured failure otherwise, `docs/FOG_ITEM_TRACKING.md`). Race + with an item difficulty other than Fair is refused, as the legacy GUI forces Fair.
4. **Item difficulty: the policy is exact, the tiers are ours.** The ordered groups of location tiers per item tier are reimplemented (Fair has none: it is the neutral value, zero draws, byte-identical). The legacy's per-lot item and location ratings are hand-made data under no license (AGENTS.md forbids copying), and the game has no field that reproduces them (prices are flat; rarity explains 28% of the legacy item classes). DS1TR derives its tiers from the game's data (keys, souls, equipment parameters, rarity, depth in the world graph); they agree with the legacy on about 40% of the lots both know. This is declared a SAFE SUBSET everywhere; difficulty only orders locations, the key validity check does not depend on it, so no mode can make a world unwinnable (hard stop 4 never applied).
5. **Laundromat Mixup is a SAFE SUBSET built from the clean game.** NPC characters (CharaInitParam rows from 6000, grouped by face) wear pieces some NPC already wears in the same slot, so every written id is one the game already loads on an NPC model at the level it was worn; hollowed variants are left alone; the data tool checks every row against the scan before it writes, and `SmokeVerify laundromat` compares every NPC cell with the clean game. Rejected: porting the legacy's list of NPCs and its armor sets (hand-made, unlicensed, and "usable on an NPC" is a judgement no data answers).
6. **Compatibility.** No new generation profile; every value is an extension (`race`, `race-plus` are new values of an existing enumeration, `itemDifficulty` neutral `fair`, `laundromat` neutral off); presets are version 15; all earlier golden worlds regenerate byte for byte.
7. **Typed outcomes.** `RACE_LOCATION_INVALID`, `RACE_PLUS_LOCATION_INVALID` (internal guards), `DIFFICULTY_POLICY_UNSATISFIED` (retryable), the existing `KEY_PLACEMENT_*` and `FOG_KEY_CONFLICT`; plain messages in `userMessages.ts`.
8. **Hint-sheet data** (`core/hintData.ts`): one record per placement (item, kind, importance, original and new location with the acquisition type and the semantic owner), tested for readiness; no hint sheet is built.

## Language, hint sheet, diagnostics and the support bundle (desktop 0.32.x, backend 0.44.x, contracts 0.30.x)

**Status: SUPERSEDED (in part).** The interface languages (English and Polish only) were replaced by the 24-language decision at the top of this file. The hint sheet, diagnostics, support-bundle and installer-language decisions remain ACTIVE.

1. **i18next + react-i18next, resources bundled, English canonical.** Reasons: mature plural rules (Polish one/few/many/other), typed keys, runtime switching, no server. Resources are files per area bundled as one namespace so keys are type-checked.
2. **Language lives in the presentation layer only.** Not in the Seed Code, settings, hashes, run manifest identity or history identity (a stored status enum is rendered at display time). Consequence: the in-game text language of FogMod stays a separate world setting, relabelled *In-game text language*.
3. **Codes, not sentences.** The backend keeps its English text as fallback/log but every user-visible failure has a stable code; the renderer translates by code; unknown codes show a localized generic message with the technical text expandable. Plan lines carry keys.
4. **Game content names stay English** (no trustworthy localized source); they are parameters of translated sentences so a later localized lookup is possible.
5. **Hint data is built once, outside the package.** `hints.json` next to the run; old history entries are rebuilt only from placements that still exist, otherwise the action is disabled (no fabricated data). Spoiler levels are a pure filter in the contracts; the three levels do not invent ambiguity (the engine's area is per map).
6. **Exports are made in the interface, saved by the main process.** Single source for labels (the interface resources); the renderer cannot choose a path or a file type outside a short list. HTML carries a CSP that allows nothing but inline style and escapes every dynamic value.
7. **Support bundle by allowlist + redaction + leak scan.** Named entries only; refuse rather than send when a known identifier survives; deflated ZIP written in-house (no archive dependency); size caps documented. Correlation ids are diagnostics-only.
8. **Installer languages** limited to English and Polish (`nsis.installerLanguages`), chosen by the Windows display language; no language dialog.

## DLC content switch (backend 0.45.0, contracts 0.31.0, desktop 0.33.0)

**Status: ACTIVE.** Profile names in this entry (`ds1tr-gen-v1`) are those of the time; profile v1 was retired in 1.0.0 (`docs/GENERATION_COMPATIBILITY.md`).

Date: 2026-10-08. Full audit: `docs/DLC_AUDIT.md`.

1. **"DLC off" means "DS1TR neither uses nor writes DLC content"; it never removes or edits the DLC in the game.** The DLC is one map (`m12_01_00_00`). With the switch off its enemies, bosses, pickups, boss rewards, DLC-only enemy drops and DLC-exclusive starting equipment are not candidates, sources or destinations; their game files and param rows stay byte-identical to the clean game (SmokeVerify `dlc-untouched`).
2. **Done by filtering the catalog, not by changing the engine.** `excludeDlcFromCatalog` (`apps/backend/src/adapters/dlcExclusion.ts`) removes the DLC records from the data the combined engine reads, once, before `generate`. The vendored engine is unchanged; with the switch on the function is not called, so every earlier world is generated exactly as before (all 47 golden fixtures byte-identical).
3. **One new scan field.** `dlcOnly` on enemy drop lots (fork patch 0025): every enemy awarding the lot stands in the DLC map and no other enemy or event awards it. Omitted otherwise, so no other record changes.
4. **Fog randomizer + DLC off is refused, not emulated.** FogMod has no DLC option and its graph always contains the DLC areas and warps. Validation refuses the combination (`Excluding DLC content needs the fog randomizer to be off`), the interface locks the switch on while the fog randomizer is on and turning the fog randomizer on puts the DLC back. Revisiting this needs a FogMod change, not a flag.
5. **No new generation profile.** `output.includeDlc` was already part of the canonical settings (always `true` until now), so every earlier Seed Code, preset and history entry means DLC on and keeps its exact text; a document that lacks the field is read as DLC on. Turning the switch off is a different world and a different Seed Code.
6. **Hints and diagnostics follow the plan.** A DLC-off plan names no DLC content, so no hint does; the world summary (hint sheet, diagnostics) states "DLC content: off" only for such a world, and the world summary chips show a DLC chip only then.
7. **Shops and gifts of the DLC are DLC content (found by the audit of the release candidate; backend 0.45.2).** The first version of the exclusion treated every shop and gift as base-game; the DLC has merchants (shop rows 1581-1584, 6410-6426, 6500-6507, 6600-6611) and NPC gifts (Hawkeye Gough 1510, Elizabeth 1520), so a DLC-off world with the shop or gift pools on still wrote into them. They are now left out too. Ownership is not in the scan: shops are recognized by the DLC sell-condition flag area (1121xxxx) with their neighbouring rows and by the row ranges the DLC's own talk script opens (6500, 6600); the gifts by their NPCs (the models c4090-c4190 stand only in the DLC map). Every rule errs on the side of leaving a shop or gift as the game has it. The verifier compares those rows, and `dlcVerifierControl.mjs` proves it fails on a DLC-on world. The unreleased `ds1tr-gen-v1.dlc-off.json` fixtures were recorded again for this reason (two of four worlds change); no earlier fixture was touched.
8. **The DLC's drop tables are left out of "Guaranteed enemy drops" (backend 0.45.3).** With the DLC off the 100% scaling of drop chances no longer touches the DLC-only lots or the reward rows of DLC bosses (`dlcExcludedDropLots`, patch 0026); the verifier compares the chance cells. A correctness fix of the unreleased DLC-off feature: no new generation profile, DLC-on worlds are unchanged (`GENERATION_COMPATIBILITY.md`, "Recorded exception 3").

## UI / UX product cleanup (desktop 0.35.0, contracts 0.32.0, backend 0.45.4; 2026-10-08)

**Status: SUPERSEDED (in part).** The Basic / Advanced two-view layout was replaced by "Main view: category tabs and conditional reveal (2026-11-08)". The settings registry, the option help and the other decisions here remain ACTIVE.

Full description: `docs/UI_ARCHITECTURE.md`; every option: `docs/SETTINGS_INVENTORY.md`.

1. **One registry describes every option.** `packages/contracts/src/settingsRegistry.ts` is the single source for the interface, the tests and the generated inventory: the field, the kind, the section, the Basic placement, when an option is available and why not, and the resets that belong to a change. The generation never reads it; the backend validates the same combinations on its own. Labels and help are translation resources under the same id, so a new option without a name, a help text and every choice explained in both languages fails a test.
2. **Basic and Advanced are two views of one configuration.** The Basic view never rewrites an advanced value; when advanced values differ from the recommended ones it says so and offers the way to them. The chosen view is a preference of the window (local storage), not part of the settings, a preset, a Seed Code or a history entry; switching view or language consumes no randomness and changes no value (tested).
3. **Options that do nothing are not drawn; their fields stay.** `items.guaranteeEarlyWeapon` and `items.balancedEarlyLoot` are read only by the older prototype path of the combined engine; the extracted-data path ignores them (the real pipeline writes identical files with them on and off). Showing a switch that does nothing is a lie, resetting the stored value would silently reinterpret an old Seed Code or preset. So the controls are not drawn, the fields stay in the configuration, in presets and Seed Codes, and the documentation says what happened. `items.randomizeProtectedItems` stays refused by validation. No generation change, no new profile.
4. **A disabled option is never silent.** Unavailable options stay visible, keep their value and show the reason (19 reasons, both languages); `?` works on them. Sampling-only options are shown disabled with "Only used with the placement method ..." instead of being hidden.
5. **Build channel.** `build-info.json` carries `channel: public | internal`, independent of signing. A public build hides the internal test worlds; an internal build shows them; Ctrl+Shift+Alt+F12 toggles them for a session. It decides only what the interface shows and is not a security boundary (the backend endpoints are the ordinary ones). A packaged app that cannot read its build information is public. A signed release must be a public-channel build (`release-verify.mjs`).
6. **The button is "Generate world" / "Generuj świat"** (it was "Randomize / Losuj świat"); the backend's plain-language messages that name the button were changed with it (text only). Config keys, enums and serialized values are unchanged.
7. **The brand mark that sat in the header is withdrawn** (file, import, styles, documentation); the application icon is the burning-sword artwork from the approved asset sheet (clean crop, ICO 16-256 px).

## Early-weapon / balanced-early-loot audit (2026-10-08; no code change)

**Status: HISTORICAL.** An audit with no code change; the findings moved to `docs/FEATURE_PARITY.md`, section 9.

Full evidence: `docs/FEATURE_PARITY.md`.

1. **They are not legacy features that were lost.** Neither the Item Randomizer (`f7cabbd`) nor the Enemy Randomizer (`83f008d`) has an early-weapon or early-loot option. The flags come from the vendored engine (`f120efe`), which implements them only for its placeholder data set (`randomizeItems`, a toy catalog with a `sphere` per location); with real game data it never reads them, in upstream's own product too.
2. **No behavior is restored and nothing is invented.** The condition for a port (legacy code proves meaningful behavior that DS1TR lacks) is not met. Both flags default to true in every configuration, preset, Seed Code and golden fixture, so making them functional would change every world and need a new generation profile; a new early-game guarantee would be a new feature designed from real item and area data, not a port.
3. **The controls stay hidden, the fields stay.** Classification: LEGACY DEAD / NO-OP. `apps/backend/src/adapters/combinedEarlyOptions.test.mjs` pins the fact (identical placements and hashes for all four combinations on real-data-shaped catalogs; flags read only by the placeholder function), so changing it must be deliberate.

## Bosses only (2026-10-08, backend 0.45.5)

**Status: ACTIVE.** Profile names in this entry (`ds1tr-gen-v1`) are those of the time; profile v1 was retired in 1.0.0 (`docs/GENERATION_COMPATIBILITY.md`).

Full evidence: `docs/ENEMY_PLACEMENT_MODEL.md`.

1. **There is no limit on the number of roaming bosses of a map.** The cap of ten (E1) was a guardrail, not a game constraint, and the legacy tool has none; the limits that remain are the real ones: distinct models per map (the model budget, which counts models, never instances) and the candidates a destination can take. At 100% "Bosses only" gives every eligible ordinary destination a boss; a destination that cannot take one stays as it is, with a counted reason, and is never given an ordinary enemy (legacy `canBeNormal=False`).
2. **Ordinary dragon-class enemies are ordinary destinations.** Titanite Demons, Drakes and the other dragon-class bodies without linked parts take bosses in the roaming modes; the dragon plan keeps the bridge Hellkite, the Anor Londo gargoyles, the hydras and everything with linked parts, and with the ordinary modes it is unchanged.
3. **Easy Asylum is explicit and local.** It keeps the Undead Asylum as it is (bosses are not "easy"), and nothing else; it never gives the Asylum an ordinary enemy under Bosses only.
4. **A pre-public correctness exception, not a new profile.** Four fixtures change (`GENERATION_COMPATIBILITY.md`, "Recorded exception 4"); Seed Codes, presets and `ds1tr-gen-v1` keep their identity.
5. **The diagnostics are internal.** Per-map counters (destinations, protected by reason, selected, boss, normal draw, unchanged by reason, distinct boss models) live in the run manifest and the log line, not in a screen.

## Unit participation: the large regular enemies obey Replacement chance and "Nothing" (2026-10-09, backend 0.45.6)

**Status: ACTIVE.** Profile names in this entry (`ds1tr-gen-v1`) are those of the time; profile v1 was retired in 1.0.0 (`docs/GENERATION_COMPATIBILITY.md`).

1. **One decision per logical unit, taken at its root.** The dragon-class units, the hydras and the Mass of Souls groups take part in their exchange when the mode lets an ordinary enemy replace an ordinary enemy (`normals`, `both`) and the first draw of the root slot's stream is within the Replacement chance: the draw the regular sampler and the roaming pass already make. No new stream, no extra draw, so nothing else moves. Parts and helper records follow the root.
2. **The structural planners stay.** The exchange, the parts, the synthetic heads, the static bridge and the Titanite Demon rule are unchanged; only who takes part changed. A unit that does not take part is reserved (never an ordinary enemy of the regular pool) and emits nothing.
3. **A lone unit keeps itself; a Titanite Demon that a subset cannot place stays.** Both are counted. They are the honest limits of exchanging whole units (the Mass of Souls pair exchanges only when both groups take part).
4. **A pre-public correctness exception, not a new profile.** Twelve fixtures in seven files change (`GENERATION_COMPATIBILITY.md`, "Recorded exception 5"); Seed Codes, presets and `ds1tr-gen-v1` keep their identity. Chance 100 with `normals` or `both` is byte for byte unchanged.
5. **The help states it.** "Nothing" and Replacement chance now say that the large regular enemies follow them (EN and PL), and the limits of "Bosses only" name the units with linked parts.

## Offline Fog annotation model (in progress, 2026-10-11; baseline 0.39.0 retained)

**Status: HISTORICAL.** An in-progress design of the Compact catalogs (profiles v3 to v6); profile v7 takes its Fog data from the original FogMod instead.

1. **Keep the proven FogMod graph and writer; adapt in memory.** The project-owned typed catalog will create a fresh `AnnotationData.Annotations` DTO per run. This keeps FogMod's established graph and output behavior while YAML is removed from production input.
2. **Model warps and ordinary entrances separately.** Their active fields differ by section and side: warps use cutscenes and player/region destinations, while ordinary entrances use event flags, action regions, boss triggers and custom geometry. Separate types prevent unused fields from entering authored policy.
3. **Separate verified game facts from project policy.** A root verifier gates reads of pristine DSR map and GameParam facts. The catalog records logical-area map membership and policy explicitly; once cut over, the pinned reference file will remain only as a development oracle. The catalog will have its own profile and fingerprint, distinct from the old `fog.txt` SHA.
4. **No production switch or release yet.** The typed model and fact index are foundations only. A complete catalog, FogHost/backend migration, new-vs-reference generation proof and cold-offline validation remain required before removing the downloader, changing the external data manifest, bumping to 0.40.0, or publishing.
5. **Classify graph links separately from physical transitions.** `Entrance` and `Warp` remain the models for physical randomized transitions. An ordinary static `Area.To` route must stay within one verified map; only an explicitly classified `CrossMapGlitch` route may cross maps, and it must carry the consumed `hard` tag, have a rationale, and resolve both map endpoints. Same-map hard routes are valid static links because `hard` describes availability, not the route mechanism. Conditions are checked against known project area IDs and resolved key-item records whose game IDs exist in pristine GameParam. This permits a project-owned cross-map route when gameplay evidence supports it without allowing an unmarked physical crossing to be authored as a graph shortcut. The classification exists only in reconstruction policy and is not emitted to FogMod.
6. **Use explicit Area tag defaults and omit inactive scaling overrides.** Untagged Areas are ordinary progression nodes unless a verified boss or authored optional/trivial rule overrides that default. The project leaves every `ScalingBase` unset: the shipped DS1TR option contract does not enable FogMod's debug-only `scalingbase`/`dumpdist` flags, and a graph test verifies that these overrides are ignored under shipped options. A reference-only scaling-base difference is therefore behavior-equivalent for production generation and is not imported as balancing policy.

## Fog project-policy authoring V1 (in progress, 2026-10-13; desktop 0.39.0 retained)

**Status: HISTORICAL.** An in-progress authoring policy of the Compact catalogs (profiles v3 to v6); profile v7 supersedes it for new runs.

1. **Policy membership and values are project-owned.** Pristine MSB/EMEVD/GameParam/English FMG facts validate authored values; `fog.txt` is consulted only after the project inventory is fixed. A mismatch with the reference is not by itself a reason to remove a valid project rule.
2. **Promote boss collision mappings only with explicit stable anchors.** `DefaultFlagCols` entries name the expected completion event and declare whether the anchor is the same-collision boss enemy, the encoded negative `PlayRegionID`, or both. The resolver validates the unique event-970 completion flag. The 3 independently anchored project-only collision cases are retained as intentional B policy; no event is guessed when an anchor is ambiguous.
3. **Separate item identity from progression placement.** A typed identity with exact GameParam ID, FMG name, and pristine possession-check events is useful progress, but does not make a full Fog `KeyItem`; default Area and required/random-only/hard intent are separate authored fields. ESD/ObjAct progression inventory remains open.
4. **Keep Area V1 complete as a per-ID policy record while exposing unknown routes.** All 131 stable IDs receive a map-family owner, classification, rationale and at least a map-membership anchor. Existing boss, start, gate and static-link anchors are added where established. The current two `Area.To` links are explicit; an empty link collection is not treated as proof that a physical route does not exist. Unresolved transition ownership stays explicit until the Entrance/Warp families are authored.
5. **No production catalog or compatibility switch follows from these foundations.** The `FogProjectAreaPolicyV1` and item identities are development policy inputs; they do not change the current catalog profile, generation semantics, Seed Codes, backend projection, downloader or public behavior. Production migration remains gated on complete consumers, progression matrix, deterministic reruns, understood semantic B cases and compatibility review.

## Nexus generation preflight and frozen Fog profiles (2026-10-14)

**Status: HISTORICAL.** Profiles v1/v2 and the frozen FogHost 0.5.0 were retired in 1.0.0.

1. `/api/world-data/prepare` resolves the generation profile from a supplied Seed Code; without one it uses the current profile. This keeps prerequisite preparation aligned with the exact Fog data/provider selected for the run.
2. Nexus does not download upstream Fog data. The current v3 path reconstructs its 58 inputs from the verified local DSR snapshot. Legacy v1/v2 still require their hash-verified Fog data cache.
3. Keep the v1/v2 FogHost compatibility gate at 0.5.0. Golden verification found output drift with 0.6.0, so the newer host must not be admitted under frozen Seed Codes. The current Nexus package contains only 0.6.0; legacy Fog support is a release blocker until a separately verified compatible host path is packaged. Do not rewrite fixtures or disguise a changed host as 0.5.0.

## Frozen FogHost runtime routing (2026-10-15)

**Status: HISTORICAL.** The frozen FogHost 0.5.0 was retired in 1.0.0; routing among supported hosts is described in `docs/FOGHOST_INTEGRATION.md`.

1. Keep the exact historical FogHost 0.5.0 tree as a pinned build input, not as a hand-maintained source fork. The source identity is commit `b2ba7d6148810b367bd01d955688364cad30c845`, subtree `tools/fog-host`, tree `438b66455982060760419a755283acaa23997979`; `tools/fog-host-legacy/source-pin.json` is the versioned identity record.
2. Select the generation executable and wire schema from the frozen Seed Code profile components. `ds1tr-gen-v1/v2` use 0.5.0/schema 2 and the legacy 59-file world data plus legacy item tracking. `ds1tr-gen-v3/v4` use 0.6.0/schema 3 and Compact data plus Compact item tracking. Missing selected hosts fail closed; there is no cross-version fallback.
3. FogHost 0.5.0 predates `progression-model`. For key-placement runs only, 0.6.0 may export the read-only model from the legacy data root. The generation executable remains 0.5.0, and this helper does not write or transform Fog outputs. The package still requires both hosts; Compact reconstruction and Compact projection remain on 0.6.0.
4. Nexus does not download or bundle legacy Fog data. A v1/v2 Fog run there requires a complete hash-verified local 59-file cache. V3 remains independently reconstructable from the player's verified DSR files with zero downloads.

# Owner-authored roaming boss minimum fit classes (2026-10-15)

**Status: ACTIVE.**

1. Keep the existing class-based fit model and interpret a boss class as its minimum destination class. The owner sets Artorias, Capra Demon, Pinwheel, and Dark Sun Gwyndolin to class 0, and Taurus Demon to class 2. No other boss classification or explicit exclusion changes; Moonlight Butterfly keeps its authored class-3 override.
2. The old local classification and its real-catalog before/after evidence (`docs/placement-audits/boss-fit-*-2026-10-15`) were removed from the tree after the profile-scoped `legacy-v1` rule made them redundant; they remain in Git history. Do not treat that pre-Nexus snapshot as a generation input.
3. Pinwheel Chaos remains an arena encounter option. Its gate still applies to arena boss sources, but roaming boss candidate construction includes Pinwheel independently of that gate.
4. Gwyndolin uses the generic roaming implementation: destination-team override, scaled NpcParam, cloned destination-perception ThinkParam, generated wake-up event, ordinary soul scaling and stay-dead policy. No arena EMEVD or arena object dependency was found in the output path. In-game movement/collision safety is unproven until owner QA.
5. No geometry engine is introduced. No Seed Code or profile encoding changes; the RNG salt is unchanged. Since this is before the first Nexus release and the old fit behavior has no external Nexus users, the current worktree applies the corrected classes without retaining the old local output as a compatibility mode.

# Separate executable telemetry calibration from gameplay session identity (2026-10-29; QaTelemetry 0.5.0)

**Status: HISTORICAL.** Owner-only Ceaseless QA tooling (`tools/qa-telemetry`), not a product feature; the Ceaseless gameplay trace belongs to profile v5.

1. Calibrate exact-build memory fields only in the pinned clean QA runtime, using vanilla Asylum-to-Firelink progression. Do not use the randomized Ceaseless package to calibrate base map, coordinate, transition, or flag semantics.
2. A reusable executable telemetry profile is compatible by exact executable SHA-256, telemetry-definition hash (signature patterns plus candidate pointer/field structures and flag layout), tool version, and completed owner calibration evidence. Calibration provenance records the clean manifest hash. The profile does not bind gameplay runtime, package, run manifest, or Seed Code.
3. Each Ceaseless gameplay trace remains independently fail-closed against its case ID, exact Seed Code, package tree and run-manifest hashes, package-applied runtime digest and manifest hash, process image path/hash/PID/start time, and executable profile ID plus profile SHA-256. Import checks the same identity before classifying the trace.
4. `steam_appid.txt` is an explicit launch sidecar allowed only in the clean QA root for calibration or package-applied QA root for Ceaseless. It is exact-byte/hash/link checked and excluded only from that isolated runtime's immutable tree identity. Never create it under Steam's installed DSR path.

# GitHub build provenance attestations for future releases (2026-11-01)

**Status: ACTIVE.** Delivered in the 1.0.0 and 1.1.0 releases; the procedure is in `docs/RELEASING.md`. The remark that the updater is unchanged is historical: the in-app updater was removed ("The in-app update check is removed (2026-12-08)").

1. The release workflow attests the six staged release files with `actions/attest` v4.2.2 (pinned to full SHA `1e69f48acb82d1966a394da916b4c1698aa569d6`; GitHub's current recommendation, `attest-build-provenance` v4 being a wrapper around it) after verification and staging and before the draft is created, only when `create_draft` is true. Free for this public repository; no certificate, subscription, secret or third-party service is added.
2. Job permissions grow from `contents: write` to `contents: write`, `id-token: write`, `attestations: write`. Workflow-level permissions stay `contents: read`. `artifact-metadata: write` is not requested: storage records exist only with `push-to-registry` (container images).
3. The single-job workflow is kept on purpose: the first real run is the next release, and splitting build and attestation across jobs would add untested artifact hand-offs. **Accepted limitation / follow-up:** the attesting job also runs `npm ci` and the build, so the attestation proves workflow, repository and commit, not that the dependency tree was benign. Moving attestation to a separate job without build dependencies is a recorded hardening option.
4. Attestation is provenance, not Authenticode signing, not an antivirus verdict and not SmartScreen reputation; releases remain described as unsigned. v0.40.0 and earlier are not attested; the updater is unchanged (still `latest.yml` sha512).
5. Verification instruction: `gh attestation verify <file> --repo avoydan/DS1-Multi-Randomizer --signer-workflow avoydan/DS1-Multi-Randomizer/.github/workflows/release.yml`; maintainers add `--source-digest <commit>`. `--source-ref refs/tags/...` is not used because the workflow runs on a branch and the tag is created at publish.

# Nexus Mods readiness, trust presentation and SBOM (2026-11-01)

**Status: ACTIVE.** The mod has a Nexus Mods page (https://www.nexusmods.com/darksoulsremastered/mods/1621) that the owner maintains by hand (`docs/RELEASING.md`, section 5). Superseded parts: the statements that the GitHub distribution checks GitHub for updates (no edition does since the in-app update check was removed on 2026-12-08) and that legacy v1/v2 Fog Seed Codes are refused (the profiles are retired). Building and attesting the Nexus package in the workflow stays DEFERRED.

1. Nexus Mods hosts only the **Nexus distribution** (`package:win:nexus`): no updater is loaded, no network request is made, nothing is downloaded (legacy v1/v2 Fog Seed Codes are refused there). The GitHub distribution, which checks GitHub for updates, is never uploaded to Nexus. No code was changed for this: the Nexus mode already existed; this work audited it (code review, local package, 42 s live connection observation) and corrected documents that still said Fog data is downloaded "when needed" (true only for legacy v1/v2 GitHub builds).
2. Nexus files are uploaded as plain ZIPs (Setup = Main file, Portable = Optional file) because Nexus recommends ZIP or 7z; the executable inside must be byte-identical to the one whose SHA-256 is published. No RAR, no password, no nested archive.
3. The Nexus package is built locally and is **not covered by the GitHub attestations**. Building and attesting it in the release workflow is the recommended follow-up (deferred: it changes the release workflow and cannot be tested before a real run). Until then the page says so.
4. SBOM deferred (see RELEASE_TRUST.md): `npm sbom` covers only 18 npm components, is not deterministic and omits Electron, .NET and NuGet; a partial SBOM would overstate trust.
5. Signing remains an owner decision; the brief is in CODE_SIGNING.md. The first Nexus release may be unsigned if the page says so. EV is not recommended for SmartScreen reasons.
6. `SECURITY.md` uses GitHub private vulnerability reporting when enabled (it is currently disabled) and otherwise an issue that carries no details; no email address is invented.

# Generation profile ds1tr-gen-v6: fix the start trap at its root, retire the Ceaseless route check (2026-11-01)

**Status: ACTIVE.**

1. The original Fog hard-lock was a start trap, not a Ceaseless post-boss problem: the Asylum starting hallway's only randomized exit (`o8952_0000`) paired with a dead-end pocket, and the project's own v1/v2 catalog gave the hallway two unconditional fixed exits (to the Asylum exterior and to Firelink) that upstream FogMod does not have, so the solver accepted it. Evidence and numbers: `docs/COMPACT_FULL_FOG_V3.md`.
2. A new profile, not an edit: V6 adds annotation source `compact-v3`, catalog `ds1tr-compact-full-fog-v3` (the hallway exits are conditioned on the interior, the hallway-owned Firelink route is removed), and the `StartReachabilityValidator` postcondition (every Area reachable from the start; retryable `FOG_SEED_UNSOLVABLE`). V1-V5, their fingerprints, world data ids and goldens are untouched; V5 keeps its frozen Ceaseless validator.
3. The rule lives in the graph. A runtime predicate stricter than the graph would be invisible to FogMod's connector (100 repair tries) and could only reject. The validator therefore only re-asserts reachability.
4. The Ceaseless fixed-route proof is retired for V6 only. This relies on the topology argument (boss completion is a persistent flag; the pocket is a leaf; the lava route belongs to main Demon Ruins) and is not game-verified.
5. `Program.HostVersion` stays `0.7.3` (no earlier allow-list changes; a v6 request is refused by an older host as an unknown annotation source); FogHost project version `0.8.0`. Fog retry bounds are unchanged.
6. Residual risk, recorded and not fixed here: 11 other fixed Area routes are unconditional where upstream has a condition, and 157 project-only fixed routes were not cross-checked.

# V6 in place: lava crossing and Sen's cage (2026-11-02)

**Status: ACTIVE.**

1. The 11-route audit found two release-blocking model defects in the V6 catalog: both Lost Izalith lava entries were unconditional although upstream gates them on the Orange Charred Ring, and the Sen's cage was unlocked and chained `sens_mid` to `sens_upper` (a list-order artifact of `AddLocalSequence`). V6 is unreleased, so they are corrected in place (new catalog fingerprint, V6 goldens re-recorded), not in a V7. V1-V5, their fingerprints and goldens are untouched.
2. Ring: modeled as the key `orange_charred_ring` required on both lava entries (exits stay free), found in `demonruins_centipede` (lot 2670 is awarded when the whole Centipede Demon encounter, collision `h0062B1`, is dead; lot 4030 is a dormant relief treasure). Cage: `sens_mid > sens_cage` needs `cage_key_goods_2003`, found in `sens_upper` (lot 1500150, a treasure on a roof collision); the cage keeps its way back and loses both links to the roof.
3. Physical necessity of the ring is not proven from game data (no accessory param layout); the correction only restricts layouts. The cage-to-roof transit is removed because no data supports it (upstream, the project's own gate-pair policy and the key's pickup collision all contradict it), not merely because upstream models the area differently.
4. Not changed: the upper Burg residence route (key lot and area data inconclusive; low severity), the F2 west route (a deliberate stand-in for the unrandomized Asylum Demon door; conditioning it recreates the start trap), the other audited routes (no layout of 1000 depends on them) and the 157 project-only routes.

# V6 in place: boss arenas have no free way back in (2026-11-02)

**Status: ACTIVE.**

1. The owner's V6 world (Fog seed 4038375671, catalog fingerprint `6849fb69...`) was accepted although the only route onward went through the back of Quelaag's boss fog with Quelaag alive. Cause: `AddLocalRoute` is two-way, so every boss Area that owns a post-encounter route also got the unconditional reverse link from that neighbour back into the arena, against the policy that "an ordinary Area.To edge cannot bypass its entrance". Demon Ruins reached the bell room by a fixed route, the bell room walked into the arena, and the arena's randomized boss-side fog led to the world. The catalog the owner's build ran is the one of the commit before this correction, so the trap was not already fixed.
2. V6 is unreleased, so the correction is made in place in catalog v3 (new fingerprint, V6 goldens re-recorded), not in a V7. V1-V5, their fingerprints and goldens are untouched; the retry budget and the frozen V5 Ceaseless validator are untouched.
3. Rule: the twelve back-entry links carry the condition "the arena Area has been reached". For the twelve Areas the only other unconditioned way into the arena is the boss's own fog (checked against the built catalog), so the link works after an arrival through the gate and never before; the link out of the arena stays free. Forward-only encounter routes (Gwyndolin, the hard Gaping Dragon drop) have no reverse link and are not touched. The rule is in the graph, not in the validator, so the connector repairs toward valid layouts.
4. A boss-completion condition was not usable: Quelaag's boss-side entrance carries trigger-volume metadata and no matched completion fact, and giving it the default landing that the v5 completion rule requires would change the generated game events. "Arena reached" is the existing, weaker condition that needs no new facts.
5. Scope: only Quelaag is confirmed in the game (owner observation). The other eleven share the construction and the project's policy and were restricted for that reason; in 300 raw Fog seeds without the rule, 290 accepted layouts used at least one of the twelve links before the arena had been reached otherwise. With the rule all 300 are accepted and none depends on one. Not established: whether the fog opens when Quelaag is killed after walking in from the bell room.
6. Versions are not bumped, as for the lava and cage correction: the correction belongs to the unreleased 0.41.0 and changes no release-note-visible version identifier (`Program.HostVersion` stays 0.7.3).
7. Residual at the time, fixed in the Gaping entry below: the Gaping Dragon Area can be entered through the traversable wall `o1420_0000` and by the hard drop, while its boss-side fog exit stays unconditional, so the same class of trap is possible there by a different construction; Gwyndolin (forward-only fixed link) and the Pinwheel (major PvP gate) also have another way in. None is established in the game. A layout that depends on this was not looked for beyond the owner's world.
8. The owner's applied package was not compared byte for byte with a regeneration: its digest differs from the regeneration of the same Seed Code, and the owner's run carries the owner-optional Skill Issue Mode loadout, which the Seed Code does not encode. The pristine snapshot id is identical (`1742ab1e...`), and the old-catalog graph for Fog seed 4038375671 reproduces all 44 randomized connections of the owner's `foghost.log`, which is the evidence that the owner's world is the one analyzed.

# V6 in place: the Gaping Dragon arena is entered through its own fog (2026-11-02)

**Status: ACTIVE.**

1. The residual of the boss-arena rule was real. The project's v1 segmentation labelled the far side of the Depths wall `o1420_0000` as `depths_gaping`; upstream FogMod has both sides in `depths`. The wall is on collision `h0035B0`, about 25 m from the arena collision `h0074B0` (boss fog `o1400_0000`, the Gaping Dragon), so arriving through it does not put the player in the arena. The graph nevertheless counted the arena, the Depths key inside it and the arena's boss-side fog exit (flag 2) as reached; 131 of 300 accepted layouts depended on that. The boss-side exit is not traversable before Gaping dies (upstream annotation flag 2, enforced by the generated events).
2. V6 is unreleased, so the correction is made in place in catalog v3 (both wall sides `depths`, new fingerprint, V6 goldens re-recorded), not in a V7. V1-V5 are untouched; retries and the frozen V5 Ceaseless validator are untouched. The visible-fog actionability of `o1400_0000` and its completion rule are unchanged.
3. Chosen over a directional boss-exit rule in the checker: the wall labelling was the cause, the correction is one field in the catalog (so the connector repairs layouts during connection), and with the arena entered through its own fog the boss-side exit only leads back to the arrival partner. The hard-logic drop stays (off by default, deliberate glitched route). Gwyndolin and the Pinwheel PvP gate are upstream's own extra ways in and are not changed.
4. The bug class is closed for this release: Quelaag (owner-confirmed), the twelve back-entries and the Gaping Dragon arena. No further arena search is planned.

# V7 takes the physical Fog model from the original FogMod, not from map metadata (2026-11-05, approved by the owner)

**Status: ACTIVE.**

1. **Upstream is the source of truth.** The pinned `dist/fog.txt` defines Areas, links, Entrances, sides, Warps, conditions and key items for generation profile `ds1tr-gen-v7`. No transition may count toward solvability because of `ConnectCollision`, `Area.To` alone, a matching map name or map adjacency. V1-V6 stay frozen.
2. **Thin adapter.** FogHost source `upstream-v7` loads the file unchanged (hash-pinned), runs FogMod's own graph, connector and checker, skips the Compact event reconstructions, and adds only the start-reachability check and the solver witness with provenance.
3. **Distribution (decided).** V7 works offline in both the GitHub and the Nexus distribution with no cache, download or earlier run. Only files whose redistribution is verified are bundled: `dist/fog.txt` (directly authored upstream metadata, Apache-2.0 verified) is bundled unmodified; every other upstream file (layouts, events, talk scripts, game data) is rebuilt or copied locally from the player's installation by the existing offline reconstructors, never from Compact's physical model.
4. **Item model (decided).** The full upstream model: every KeyItem and LotLocations entry read from `fog.txt` at run time. The Items randomizer may change where an item is, never the route, the key identity, directionality or warp semantics; the witness marks a moved item `project-combined-overlay`. The Compact "required 9" projection and the frozen legacy snapshot are not the V7 source of truth.
5. **A rejected impossible world is better than an accepted fake one**: nothing is relaxed to raise acceptance, and one connector exhaustion in 300 raw seeds is not treated as a defect.

# Fog runtime parity with the original generator, and history cleanup scope (2026-11-05)

**Status: ACTIVE.**

1. **Fog runtime comes from FogMod's writer.** The original generator is `GameDataWriter` (vendored, unmodified by V7); there is no FogMod code that derives its `dist` inputs from a pristine game, so those inputs are rebuilt locally and the rebuild is measured against the original files with a harness that runs the frozen original generator and V7 on the same Fog seed and compares every written file. The V7 rebuild follows FogMod's own layout (`--upstream-layout`); the Compact rebuild is not changed.
2. **Packaging versus behavior.** A difference that is only the DCX compression encoder is documented as packaging; any other difference in a Fog-owned file is a defect.
3. **History cleanup removes only what a run owns** (its record and its run folder) and keeps the applied run; shared data and the pristine snapshot are never part of it.

# The Solver Route is internal QA only (2026-11-08, owner decision after the full V7 playthrough)

**Status: ACTIVE.**

1. **Not a product feature.** The route is a complete spoiler of the world and a developer aid. A normal build does not show, serve, write or bundle it (`docs/INTERNAL_QA.md`): no menu items, viewer or Copy; no `/api/solver-route/get`; no `solverRouteAvailable` field; no `solver-witness.json`/`solver-route.md` in the run folder; no FogHost sidecar; no route entries in a support bundle (they are outside `BUNDLE_ALLOWLIST`; a public bundle refuses them).
2. **It is not only the file.** FogMod prints a predecessor listing ("From X (gate) to Y", per Area) unconditionally into the host log, which is a route too. The listing in the vendored `GraphConnector.cs` is now behind the same switch (a marked change to the Apache-2.0 file; nothing else in it changed). Hiding it with CSS would have left it in `foghost.log`.
3. **Switch.** `DS1TR_INTERNAL_QA=1` on a non-public build (packaged build-info `channel` is not `public`; any doubt is public; from source the variable alone). Decided by the backend, reported to the renderer via `GET /api/capabilities`, passed to FogHost by the backend (never inherited from the player's environment). No Settings option.
4. **Generation is untouched.** The accepting search runs in both builds; only the writing of diagnostics is conditional. Same Seed Code, same world, same package, same replay (goldens V1-V7 verify with and without the switch). The solvability check stays in every build.

## Main view: category tabs and conditional reveal (2026-11-08)

**Status: ACTIVE.**

Decision (owner request, mockup-based redesign): the main view shows **one category at a time** behind six header tabs, the Basic / Advanced mode switch is replaced by a collapsible "Advanced options" block per category, the sidebar loses its redundant entries (Seed Code and Import / Export become one *Settings transfer* view, Presets become *Saved settings*), and **options that cannot do anything are not drawn** instead of being shown disabled with a reason.

Why: the long accordion was tiring; most disabled rows were noise; the combat section is the pattern for the rest.

What stays: the settings registry, `settingState` and `applySetting` (rules, resets, help, reasons), the configuration, Seed Codes and generation are untouched; an undrawn option keeps its value; a group that is hidden names the option that unlocks it; a custom value inside a collapsed block is counted on its header and opens it. This reverses the earlier rule "nothing is hidden without a word" in `docs/UI_ARCHITECTURE.md`: it is now "nothing is hidden without a word *where it matters*": the reason is shown as one line for the group, not as a disabled row for each option.

How to apply: keep the layout in `apps/desktop/src/ui/layout.ts` (a view of the registry, never a second registry) and extend `layout.test.mjs` when an option is added.

# QA drivers start the application detached, and a stop leaves it running (2026-12-11, owner decision)

**Status: ACTIVE.**

1. **Decision.** The QA driver for start/close cycles (`apps/desktop/scripts/startCloseCycles.mjs`, library `qaStartClose.mjs`) starts the application *detached*. Reason: Node puts an ordinary child in a job object that ends it when the driver exits, so an application could not be left running for inspection by a driver that ends by itself. Measured on synthetic processes: an attached child is gone after its parent exits, a detached one is alive (also through the runner, a shell and the driver).
2. **Scope.** QA tooling only. The application's own launch of its backend and of any other process is unchanged and is not covered by this decision.
3. **Representativeness limits (not to be forgotten when reading a result).** The driver no longer assigns the application to its own job object; that is the operation the historical Windows stall dumps showed, so a detached run does not exercise it from the QA side. The application's own backend spawn still does. A detached launch is closer to starting the program from Explorer, but it is not the topology of the runs that froze, and a pass of the driver says nothing about the earlier stalls. A start launched by hand from Explorer is a separate scenario of the release QA (Portable especially).
4. **Consequences.** A stopped run records the ids of what it left running, never kills it, and opens an incident (the persistent STOP lock, `docs/RELEASE_GATE.md`). `packagedStorageQa.mjs` (stages 3 and 6) follows the same rule: it starts the application detached, ends it only by a controlled close request (`qaAppControl.mjs`) and, when the application does not end or the run times out, is interrupted or crashes, leaves it running with an incident. The start/close tool no longer reports PASSED with a failed check: the close request, the end of the application process and the end of the backend process (by its own id) are separate checks, none of them weakened.

# A pristine snapshot is trusted only through a reference or the person's confirmation (2026-12-12, owner decision)

**Status: ACTIVE.** Extends "One backend-owned activation/restore authority" (the transaction, journal and package binding are unchanged). Full model: `docs/GAME_REFERENCE.md`.

1. **Decision.** The restore point is saved by itself only when the installed files equal a bundled reference of a known original build (`apps/backend/data/game-references/`, metadata only, nothing read from the internet). Any other case needs the person's conscious confirmation in the "Original game files" card, and a modified install of a known build (Steam says the same build, or the executable is known, but files differ) cannot be confirmed at all: verify in Steam first. A silent snapshot of whatever is installed is gone.
2. **Separate facts.** Provenance (`reference` / `user-confirmed` / `unverified`), copy integrity, current file state, version match with the restore point and generator compatibility are independent. A confirmed restore point never unlocks generation for an unsupported version; `snapshotId` and its algorithm are unchanged.
3. **Existing restore points.** Those made by 1.0.0 and 1.1.0 that equal a reference are `reference` with no migration and no write; others are `unverified` (Generate and Apply closed until verified against a reference or confirmed; Restore stays open) and a snapshot of a known build whose files differ is `mismatch` (everything closed until a Steam verification and a new save).
4. **Updates.** A changed executable, or changed Steam depot manifests, reads `version-changed`. Restore never writes older files over a newer version. A data-only update that Steam reports as a build no reference knows is a `new-build`, not a modified old one. The dead end "Restore recommended, Restore refused" is removed.
5. **Saving again** is one crash-safe transaction (`txn.json`, candidate in `pristine.new/`, idempotent swap, roll-forward recovery) that keeps one previous generation in `archive/previous/` and, when the managed files unambiguously equal the original, retires a stale `active` journal (the history is updated in the same step). A real applied world or an ambiguous mix blocks with a repair instruction.
6. **The application never deletes** files of other tools; it lists them and says what to do. "Verify in Steam" opens `steam://validate/570940` through one fixed IPC; the click is never treated as a confirmation. The Steam app manifest is read only for the Build ID and the installed depot manifest ids, never the depot cache.
7. **Limits (not to be forgotten).** The shipped reference comes from one acquisition machine and Valve's own manifests as cached by the Steam client; its two manifest ids could not be looked up publicly. It is a cross-check, not an independent certification. Regional depots are not covered and need a confirmation. Not run on a real installation by the automated tests (synthetic data only).

# The backend runs in an Electron utility process and stops in control (2026-12-12; in the 1.2.0 candidate since 2026-12-13)

**Status: ACTIVE; part of the 1.2.0 candidate by the owner's decision of 2026-12-13.** Its runtime checks are the stages of `docs/RELEASE_GATE.md`; their results are in the local release record of the commit they ran on. Supersedes the part of "Windows system stalls: no cause is established and no fix is claimed" that kept the backend on Node `spawn` and deferred `utilityProcess`. It was developed on the branch `experiment/norton-compat`; the published releases up to 1.1.0 start the backend with `spawn`.

1. **Decision.** The packaged main process hosts the backend with `utilityProcess.fork` instead of a synchronous Node `spawn` of its own executable. Reason: measured on one machine, the synchronous call stood for about half a minute when something held the process creation back, the main thread stood with it, and Chromium's Network Service ended itself after 15 seconds without a connection; the window stayed black. A utility process is requested without blocking the main thread.
2. **The alternative that was compared** is to keep the old `spawn` and only create the window before the backend. It is one line and it did reach a usable window in its one start. It was not chosen as the direction because the main thread still stands for the whole held process creation (now behind a window that is shown and cannot answer), because it works only as long as every Chromium child happens to be started before that call, and because the held creation itself (about 28 seconds in that start) stays; with the utility process it was about 5 seconds in the three starts on record. It stays the fallback if the utility process is refuted by runtime evidence. Process count, the loopback API, the token, the helpers of the backend and the window's security settings are the same in both.
3. **What is NOT claimed.** That the application stall is solved (four starts on one machine are not a validation). That the change is unrelated to the system stall of 2026-12-12, or that it caused it: the crash analysis found insufficient evidence for a mechanism, and the anomaly began before the application's code ran (`docs/DIAGNOSTICS.md`, section 7).
4. **The stop is part of the decision** (`docs/ARCHITECTURE.md`, "Stopping the backend"): windows first, then the stop request, then quit; the backend refuses new requests, closes idle connections, lets a request in flight finish, cuts the rest after 1.5 seconds, ends its helpers, and exits with code 0. The main process's limit stays 3 seconds and the forced end of the process tree stays as the last resort, logged as a failure. Every end of a child process is logged; a requested stop hides none of them. **A forced end of the backend fails a QA cycle.**
5. **Unchanged.** `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, the navigation guards, the per-session token, the loopback-only backend, the single-instance lock, the start order (backend, then window). `NetworkServiceInProcess`, a custom Electron/Chromium build and any weakening of the sandbox stay REJECTED. No generator, Seed Code, overlay or restore-point code is touched.
6. **Runtime validation.** The owner took the change into the 1.2.0 candidate on 2026-12-13 together with the other accepted compatibility work (the publisher text, the logging of every end of a child process, the QA launch gate and its detector). Its runtime validation goes through the launch gate, first as the plain start and then by the stages of `docs/RELEASE_GATE.md`. If runtime evidence refutes the utility process, the fallback of item 2 is taken by a new decision.

# Every start of the application by a QA tool goes through one launch gate (2026-12-12, owner decision)

**Status: ACTIVE.** Extends "QA drivers start the application detached, and a stop leaves it running" (still in force: detached, never killed, an incident for what is left). Rules and details: `docs/RELEASE_GATE.md`, "The launch gate".

1. **Decision.** One module (`apps/desktop/scripts/qaLaunchGate.mjs`) creates the application's process for every QA tool, keeps one persistent ledger of every start, and waits at least 90 seconds after the **complete end of the previous attempt** before **every** start. The gap is a constant with no parameter; a different driver, folder, user-data folder or experiment does not get around it. An experiment is one start.
2. **Why.** A driver ran three starts 1.3 seconds apart although 90 seconds between starts had been agreed, and reported two of them as passed although the application had ended its backend by force. The third start coincided with a whole-system stall. The agreement was in a conversation; it is now in the code and in tests.
3. **What blocks a start:** a STOP file, any open incident, an earlier attempt without a confirmed complete end (released only by the owner's resolution of the incident that names it), a damaged or shortened ledger, a user-data folder still in use. The gate removes no STOP file and resolves no incident.
4. **What a PASS requires now:** besides the earlier checks, the backend stopped on request by itself with exit code 0, the application logged no failure, and the end of the backend and of every other process of the application was confirmed by their own ids. A forced end of the backend is a failed cycle. An end that cannot be confirmed is an incident.
5. **The security product's text logs are read passively** (read-only tails; no process listing, no database, no setting, no contact with the product). The stop condition is a scan of the executable under test that the product's detection log reports as **started and does not report as finished within 90 seconds** (amended after the second system stall of 2026-12-12, owner decision; this replaces both earlier wordings of this item): a `scan started` line with an identifier is PENDING, the `finished` line with the same identifier makes it COMPLETED when it comes less than 90 seconds after the start, and a scan without it 90 seconds after its start (or with a later one) is TIMEOUT, which stops the run, writes a STOP file and blocks later starts. Scans are followed one by one by their identifier, so simultaneous analyses, a restart of the process that writes the log, a start line that has left the log and a log that cannot be read are handled without guessing: an analysis whose end can no longer be confirmed stays on its clock. "The executable under test" means every file of the attempt (amended 2026-12-12, owner decision, after it was found that a Portable start was followed by its launcher's path only): the started executable, the files in its application folder, and in the temp folder the attempt is started with a file that has one of the attempt's executable names or that the product names the started executable as the source of; no other program is looked at (`docs/RELEASE_GATE.md`, "The launch gate"). Both earlier wordings read the result text of the automatic-sandbox log and both were wrong. "Stops the run at once on `Sandboxing`" stopped a normal start two seconds after it began. "`Sandboxing` not completed to `Sandboxing (no custody)` within 60 seconds" relied on a text that the product's saved history does not bear out (analyses that ended normally also keep the bare `Sandboxing`) and on a limit below the longest normal analysis (about 61 seconds). That text is now recorded as context only. Measured on the saved history (`docs/DIAGNOSTICS.md`, section 7): 707 scans, 692 finished and 15 never did, and a limit of 90 seconds raises no alarm for a scan that finished. **TIMEOUT is a warning and a lock on further starts, not a protection:** it cannot prevent or end a stall of the machine, it is a correlation and not a diagnosis, and the 90 seconds apply to this detector only. **A log without such a line proves nothing**: it can be late, missing or unreadable.
6. **Limits.** The gate governs starts made by the tools; what it does about a start it did not make is item 7. The dynamic debugging port removes collisions between drivers and is not claimed to remove every conflict. The stop signal reaches the STOP file within seconds of the entry being written, which may be too late to prevent anything: its use is to make sure nothing **else** is started.
7. **Starts the gate does not make (added 2026-12-13, owner decision).** The 90 seconds apply to every start that involves the application or an Electron process on the machine, not only to the gate's own. A headless development Electron of a test and the installer's test program take their turn through the gate's `external` call (they wait like a start and are on the ledger). A start of the installed application by hand is read from the application's own start-up log of its default user-data folder: while it runs, every start is refused; afterwards it is on the ledger and the gap counts from its end. A start that leaves no such trace (the Setup, an uninstaller) is declared with `final-qa.mjs record-external`. The runner asks the gate before every stage. A driver analyses only the start-up log lines of the present start of a folder. What the gate cannot see and nobody declares is not counted.

# Electron 45.7.0 for 1.2.0, and the comparison of Electron versions is closed (2026-12-13, owner decision)

**Status: ACTIVE.** Replaces the Electron version of the candidate (`44.7.0`, in use since 0.38.4). Compatibility notes: `docs/RELEASE_TRUST.md`, "Electron 44 to 45 compatibility notes".

1. **Decision.** 1.2.0 is built with the latest stable Electron, `45.7.0` (Chromium 156, Node 24.23.0), checked to be the latest stable release on the day of the change. The reason is a current, supported runtime and nothing else: the comparison of versions (`docs/DIAGNOSTICS.md`, section 7) showed no gain of 45.7.0 over 44.7.0 against the stalls and no loss either, and there is no evidence that staying on 44.7.0 lowers the risk of a stall.
2. **What is NOT claimed.** The update is not a fix for the Windows system stalls and is never presented as one; its effect on them is not known. The stalls stay unexplained ("Windows system stalls: no cause is established and no fix is claimed"). The Electron version is not ruled out as a risk factor either.
3. **The comparison of Electron versions is closed.** Four single starts of a minimal probe confirmed that the versions differ in how many processes they create at a time. That this difference changes how often Windows stalls was not confirmed. The probe is started again only for a new, concrete hypothesis. The probe, its records and the branch `experiment/electron-version-matrix` are kept; none of it is part of the application, of the candidate branch or of a published artifact.
4. **Unchanged.** No downgrade and no unsupported Electron version in the product. Chromium's network-service sandbox and `detached` spawning stay as they are (DEFERRED); a custom Electron build stays REJECTED. No code-signing certificate is bought now, so the builds stay unsigned. The reproducible-build experiment is not integrated. `electron-builder` (26.15.3), Koffi (2.16.4) and every other dependency are unchanged. The version stays 1.2.0.
5. **Owed at the next Electron update.** The synchronous `safeStorage` calls are deprecated in 45 and removed in 46; the changed `kill()` of a utility process; and the standing checks of `docs/DIAGNOSTICS.md`, section 7 (libuv PR #5458, the network-service sandbox).

# The Setup never leaves a silent mix of two versions: a clean reinstall with rollback when the previous uninstaller cannot be started (2026-12-13, owner decision, "variant A")

**Status: ACTIVE.** Behaviour, rules and limits: `docs/RELEASING.md`, section 6. Code: `apps/desktop/build/installer.nsh` (hooks of electron-builder's NSIS template; the template itself is not changed).

1. **The problem.** When the previous version's uninstaller cannot be started (blocked or ended by security software, missing, damaged), electron-builder's template prints one line and installs over the old files. Files the new version no longer has stay behind, and nobody is told. Seen once on one machine: a library of 1.1.0 stayed in the folder of the 1.2.0 candidate.
2. **Decision.** The normal update is unchanged. In that one case the Setup verifies that the folder is, beyond doubt, the application's own program folder in a safe place, asks the person (default "No"), sets the whole folder aside by one rename, installs into an empty folder, checks the result and only then deletes the set-aside folder. A failed check removes the new files, renames the folder back and restores the installation entries of the registry. Anything that is not verified, a refusal, a file in use or an earlier unfinished run stops the installation with a message, exit code 2 and nothing changed.
3. **The alternatives that were not chosen.** B: stop with a message in every such case and change nothing (safe, but the person is left with no way to update except an uninstallation that the same block may prevent); it remains the behaviour of a silent installation and of every unverified case. C: keep the template's behaviour and only warn (it keeps the mix of two versions).
4. **What it never does.** It never starts the blocked uninstaller in another way or again, never gets around a quarantine or a detection, never touches user data, history, restore points, settings or game files, never deletes recursively through a link, never overwrites an existing rollback folder, and never reports success over a state it knows to be inconsistent (exit code 3 and a message that names both folders).
5. **Transactionality is not assumed.** The template has hooks before the files are copied and after the registry entries and shortcuts are written, and none in between. A Setup that is ended, or gives up, while it copies files runs no rollback; the previous version then stays complete in the rollback folder and the next run stops and says so. A rollback restores the earlier state of the installation; it does not repair an installation that was damaged before.
6. **Silent installations.** `/S` behaves like alternative B. The switch `--accept-clean-reinstall` is the same consent on the command line; it exists so that the path can be tested automatically and for unattended installations.

# Update and uninstallation checks have three outcomes, and CI runs the installation test (2026-12-13, owner decision)

**Status: ACTIVE.** Details: `docs/RELEASE_GATE.md`, "Setup: update and uninstallation".

1. **Three outcomes.** A local update or uninstallation of the Setup build ends as PASS, as FAIL (a defect of the application's installer or uninstaller) or as BLOCKED BY EXTERNAL SECURITY SOFTWARE (the security product's own log shows that it ended or blocked the program, and the earlier installation is still complete). A blocked attempt is never recorded as PASS and is not a defect of the installer; its evidence is kept and nothing is done to get around the block.
2. **The independent check** is the installation test of the release workflow (`tools/release/installer-ci-test.mjs`) on the workflow's own disposable machine: a first installation, the normal update, the update with a previous uninstaller that cannot be started (without consent, with consent, over an earlier unfinished run) and the uninstallation, compared file by file with the unpacked build. The script refuses to run on a person's computer. The installer's own functions are also run against a scratch folder by `tools/release/installer-harness.mjs`, locally and in the workflow.
3. **A required test that was skipped has not passed.** The real-DPAPI test runs only through its gated program, which fails when the test was skipped or could not run; the same rule applies to the installer's test program (a run that did not reach its end is INTERRUPTED, never a pass).

# Stages 4 and 7 of the 1.2.0 release gate are accepted on the owner's earlier manual tests (2026-12-13, owner decision)

**Status: ACTIVE for the 1.2.0 release only.**

1. **Decision.** Stage 4 (Challenge Overlay, by a person with the game) and stage 7 (a normal usage session with the game) are recorded as PASS by the owner's decision, on the basis of the owner's own manual tests on earlier builds of 1.2.0. They are not repeated by hand on a later candidate commit.
2. **What the record says.** An owner acceptance of earlier results. It is never worded as a manual test executed on the final commit, and no document claims one.
3. **What still runs on the final commit.** Every automatic check: the real Koffi load, the backend and generator tests, the .NET tests, the real Golden regeneration, the packaged start/close and storage checks.
4. **Reopening.** Only for a concrete regression found in one of the two areas.

# An unanswered look at the backend is accepted only during a proven, bounded and finished preparation of the world data (2026-12-13, owner decision)

**Status: ACTIVE.** QA tooling only; no application code is changed. Details: `docs/RELEASE_GATE.md`, "An unanswered look at the backend".

1. **What was found.** At a first start with a fresh profile and an original, reference-verified game the interface asks the backend to prepare the world data (`/api/world-data/prepare`). In the one measured start the request ran 11.6 seconds, and the backend answered no other request in that time; the start/close check "the backend answered every look" failed on two of eight looks. Nothing else failed, and the backend answered again when the request had ended.
2. **Decision.** The check accepts a look without an answer only when the application's own log of the present session proves that the preparation of the world data was running while the look waited, the request finished within a fixed limit (30 seconds), and a look asked after its end was answered. Every other unanswered look fails the check. The accepted looks are written into the record as an observation.
3. **What is not changed.** The other checks of the cycle, the phase limits, the stop signals and the detection of stalls and of a blocked close. The limit is not a claim about how long the preparation may take on other machines; a longer one fails the check and is looked at.
4. **Known performance limit.** A backend that answers nothing else for the length of this request is recorded as a known performance limit of 1.2.0 (`docs/IMPLEMENTATION_STATUS.md`), to be considered after the release. It is not changed in 1.2.0 (feature freeze).

# 1.2.0 is the Known Good reference version (2026-12-13, owner decision)

**Status: ACTIVE.**

1. **What it is.** Release 1.2.0 (commit `271a6ef2abdc94fa2f73ef731ce8d29656675a9e`, tag `v1.2.0`, published 2026-12-13) is the stable reference of the project: the baseline a later version is compared with, in behaviour and in compatibility with the security product of the test machine (Norton).
2. **What it consists of.** Electron 45.7.0; the backend in an Electron utility process; a controlled stop of the backend and of its child processes when the application closes (the backend ends by itself with exit code 0, and a forced end is a logged failure); generator profile `ds1tr-gen-v7` with Golden 13/13 (`docs/RELEASE_HISTORY.md` says on which commit).
3. **What was observed** on the day of the release, on the owner's computer with the security product active and no new exclusion: the start/close cycles of the unpacked and the Portable build, the storage checks and the engine runs all passed; every scan the product logged for them ended; no Windows stall was observed during those runs or during the owner's own acceptance of the installed version.
4. **What it does not mean.** It is a practically verified baseline, not a guarantee that the earlier system-wide stalls are gone: their cause is not established (`docs/DIAGNOSTICS.md`, section 7).
5. **Reference files.** The six published files, their sizes and SHA-256 are in `docs/RELEASE_HISTORY.md`, and their build provenance attestations are on GitHub. When a later version behaves differently under the same conditions, it is compared with this one first.

# The fog randomizer's texts exist in every game language (1.2.1, 2026-12-13)

**Status: ACTIVE.**

1. **Rule.** FogMod's four own texts are present in the menu file of every game language of a generated world, each in that language, with the place and menu names the game itself uses there. FogHost adds them (`FogLocalizedMessages`); the vendored FogMod writer is not changed.
2. **Compatibility.** No generation profile was added. Every file an existing Seed Code produced keeps its bytes, including the file of `fog.language`, which stays FogMod's own; the twelve added files are outside the recorded identity of a world. Rule, proof and the remaining limit: `docs/GENERATION_COMPATIBILITY.md`, "Fog texts in every game language".
3. **Wording.** The texts are project translations, not game text; only the names are the game's. They name a place in its dictionary form (for example "Return: place"), so no language needs an inflected name. Every character used occurs in that language's own game text. They were not read in the game in each language.
