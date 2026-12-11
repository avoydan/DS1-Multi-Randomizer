# Pre-Nexus licensing and provenance audit

Date: 2026-11-08. Scope: static audit only (documents, source, GitHub metadata, the installed 0.42.2 package read in place). The application was not run and nothing was built, published or uploaded. Nexus policy pages were re-read through a delegated web check (its summaries were produced by a small model, so anything load-bearing must be re-read on the live page on upload day). This is an engineering audit, not legal advice.

## 0. Result

| Item | Result |
|---|---|
| Licensing | **OWNER ACTION**: every upstream licence permits what is done (GPL-3.0, Apache-2.0, MIT); three packaging gaps in the shipped notices must be fixed before any public Nexus upload (section 5, code/packaging change, **reported, not implemented**); permissions from the two licence-less legacy authors are not needed as long as no code is copied, but are recommended (section 6) |
| Provenance | **PASS**: every vendored upstream is pinned to an existing commit, blob identities verified; one residual (behaviour port of the legacy enemy randomizer, section 3.4) |
| README upstream credits | **PASS** (section added in this change) |
| THIRD_PARTY_NOTICES.md | **PASS** for the repository document (rewritten in this change); the packaged application does not yet carry it (gap G1) |
| Nexus policy | **OWNER ACTION** (new AI policy page of 2026-11-05, fork/credit rules, permission fields, AI tags, source-code request, Donation Points decision) |
| AI disclosure | **AI-Generated Content** (code and the AI-generated icon) **+ AI Media** (AI-drafted page text and the AI-generated icon art); AI Assisted is not supportable (section 7) |
| Icon and interface art provenance | **RESOLVED**: AI-GENERATED PROJECT ASSETS (OpenAI / ChatGPT, generated for this project at the owner's request); recorded in `apps/desktop/assets/branding/PROVENANCE.md` |
| Release gate | **At the date of this audit: NOT SAFE TO RELEASE** (recurring system stall, `docs/incidents/2026-11-08-system-stall.md`). **Overridden by the owner on 2026-12-08**: later releases are published with the stall unexplained and the limit stated (`docs/DIAGNOSTICS.md`, section 7). The Nexus upload has not happened |

## 1. Upstreams: facts verified on 2026-11-08

| Upstream | Licence as published | Verified |
|---|---|---|
| kellernz1/ds-randomizer | Root `LICENSE` is a 510-byte notice: `SPDX-License-Identifier: GPL-3.0-only`, `Copyright (C) 2026 kellernz1`, GPL v3 terms by reference to gnu.org (GitHub reports "NOASSERTION" because the full text is not in the file). Identical at the pin and at current `main`; our vendored copy is byte-identical to it. Also `THIRD_PARTY_NOTICES.md` (SoulsFormats). README: "Licensed under the GNU GPL v3". Contributors: kellernz1 (3 commits), `codex` (2). Nexus page: `darksoulsremastered/mods/1430` (named in its README). Its README does not mention HotPocketRemix, everKalle, FogMod or any other randomizer. | pin `f120efe` exists (2026-08-20); upstream pushed 2026-11-06, pin kept |
| thefifthmatt/FogMod | Standard Apache-2.0 text. At the pin (`6e6dc78`) it is the root `LICENSE` (blob `e454a52…`, identical to our `tools/fog-host/vendor/FogMod/LICENSE`); on current `master` the file moved to `FogMod/LICENSE`, so GitHub's licence detection shows none. No NOTICE; no copyright line in the licence text or source headers (the licensor is the repository owner by authorship: all commits Matthew Gruen) | pin exists (2020-01-21) |
| thefifthmatt/SoulsIds | Apache-2.0 (GitHub-detected); root `LICENSE` at the pin has the same blob `e454a52…` | pin `e31a6fd` exists (2022-02-15) |
| JKAnderson/SoulsFormats; juicermv/SoulsFormats; NuGet `JuicerMV.SoulsFormats` 0.1.3 | GPL-3.0; the package's nuspec declares `GPL-3.0-only`, authors "Joseph Anderson, JuicerMV", source commit `c3f1009…` | consistent |
| HotPocketRemix/DarkSoulsItemRandomizer | **No licence file, no licence text in the README.** Owner HotPocketRemix, 11 commits, last on master 2018-08-08. | checked at `f7cabbd` |
| everKalle/Dark-Souls-Enemy-Randomizer | **No licence file, no licence text in the README.** Owner everKalle (Kalle Ever), 26 commits, last on master 2019-02-24. README credits HotPocketRemix for bnd unpacking/repacking code and event scripting tools, Wulf2k, Meowmaritus, Metal Crow and others. | checked at `83f008d` |

Consequence: the two legacy randomizers are "all rights reserved" by default. This project took no code from them (section 3.4).

## 2. What is derived from each (files, data, code)

- **kellernz1/ds-randomizer**: `engines/combined/vendor/` (LICENSE, notices, NuGet.Config, two install scripts, `DsrDataTool.csproj` and `Program.cs`, `src/core/{config,generator,output,rng}.js`, `src/data/prototype-data.js`, plus a repository-authored `package.json`); the full list with upstream paths and blob ids is `engines/combined/vendor/UPSTREAM_PIN.md`. Local work on top: 32 entries in `engines/combined/vendor/patches/` (the generation core is modified through numbered patches) and repository-authored modules (`placement.js`, `sampling.js`). Not vendored: CLI, server, Electron UI, share links, catalog/detection, tests, README, `dsr-catalog.json` (gitignored; extracted game catalogs are never committed). GPL-3.0 §5(a) notices exist for the modified `Program.cs`.
- **FogMod**: ten files under `tools/fog-host/vendor/FogMod/` (LICENSE plus nine sources; five modified with Apache-2.0 §4(b) notices, changes listed in `tools/fog-host/vendor/UPSTREAM_PIN.md`; `Randomizer.cs` is compiled but not called), and `dist/fog.txt` unmodified (blob `83beace…` re-verified against GitHub's tree). Not bundled: every other `dist` file (events, talk scripts, layouts, game-derived maps); the player's machine rebuilds them from the player's own game. GitHub edition only: legacy generation profiles v1/v2 download 40 SHA-256-verified FogMod data files from FogMod's own repository at the pinned commit; the Nexus edition downloads nothing.
- **SoulsIds**: unmodified sources and LICENSE under `tools/fog-host/vendor/SoulsIds/`.
- **SoulsFormats**: NuGet dependency only (DsrDataTool, FogHost, smoke-verify).
- **Libraries**: sections 2 of `THIRD_PARTY_NOTICES.md`. Production npm closure (desktop, backend, contracts) computed offline: 25 packages, 20 MIT, 2 ISC, 1 BlueOak-1.0.0, 1 Python-2.0, 1 first-party GPL-3.0-only: all permissive and GPL-compatible. No web fonts, no third-party images.

## 3. Compliance checks

### 3.1 Is redistribution/modification permitted?
GPL-3.0 (kellernz1, SoulsFormats): yes, with the same licence for the combined work, corresponding source, preserved notices. Apache-2.0 (FogMod, SoulsIds): yes; Apache-2.0 is one-way compatible with GPLv3; §4 obligations (licence copy, notices, "changed files carry notices", no NOTICE to propagate) are met in the repository. MIT/ISC/BlueOak/Python-2.0: yes with notice. This project is GPL-3.0-only, a valid combination of the above; kellernz1's grant is GPL-3.0-only, so "or later" is not available, which matches this project's choice.

### 3.2 README / notices / provenance
README now names the original randomizers, their authors, their repositories and Nexus page, what is used, and under which licence. `THIRD_PARTY_NOTICES.md` is rewritten (pins, blobs, modifications, licences, residuals). Provenance is traceable to exact commits for every vendored source; blob identities were re-verified for FogMod's and SoulsIds's `LICENSE` and `fog.txt`.

### 3.3 No game assets
No tracked file has a Dark Souls container extension; the largest tracked file is the 1.1 MB icon source; the installed 0.42.2 package contains none either; the only tracked fixtures are generation fingerprints (`apps/backend/fixtures/golden`, 568 KB). Game-derived data is created only on the player's machine.

### 3.4 Legacy randomizers: copying check (residual risk)
A non-executing screen compared 297 distinctive identifiers (`def`/`class` names of 8 or more characters) and 1,226 string literals of 28 or more characters from the two legacy repositories with 358 tracked source files. Hits: Dark Souls vocabulary (item, parameter and file names such as `Soul of Gwyn, Lord of Cinder`, `GameParam.parambnd`, `ItemLotParam`, `NpcParam`, `ShopLineup`), generic words (`Location`, `Parameter`, `Instruction`, `Randomizer`) and substring false positives (`ITEM_DIF` inside `ITEM_DIFFICULTY_MODEL`). Two comments in `engines/combined/prototypes/enemy-placement-sampler.mjs` name legacy functions (`GetEnemyFromListWithRetry`, `getDifficultyList`) to describe behaviour being reproduced, and `docs/ENEMY_PLACEMENT_MODEL.md` / `docs/FEATURE_PARITY.md` describe legacy behaviour in detail ("exactly like legacy", "legacy order"). No copied code or table was found, and the model states that classes and tables are authored independently. Limits: the screen finds verbatim identifiers and strings, not paraphrased structure; the legacy source was read to describe its behaviour, so this is a documented "behaviour reference", not a clean-room reimplementation. Risk: **low to medium**, and removable by permission (section 6). The prototype is not used by production generation or packaging.

## 4. Nexus policy (re-read 2026-11-08; the 2026-11-01 matrix in `docs/RELEASING.md` stays valid except as noted)

Changes since 2026-11-01 (as relayed): File Submission Guidelines updated 2026-11-04; a new page **"AI Policy Changes 2026"** (`help.nexusmods.com/article/180-ai-policy-changes-2026`, updated 2026-11-05); AI disclosure mandatory for new uploads since 2026-11-03 (grace period for existing mods to 2027-01-02). Unchanged or unchecked: Moderation Policy (2025-07-16), Terms of Service (2026-05-12), Best Practices (2024-08-05). The Dark Souls Remastered game page was again HTTP 403, so DSR-specific rules are **unknown**.

| Topic | Rule (relayed) | Status for this project |
|---|---|---|
| Executables/tools | Pages "should contain only functional mod files, modding tools or modding guides"; every file is virus-scanned; self-extracting files may be flagged; ZIP or 7z strongly recommended, no password, no nested archives | OK in principle (a modding tool); upload ZIPs of the **Nexus** Setup (Main) and Portable (Optional); expect a possible quarantine |
| Internet | Files that connect to the internet are prohibited unless crucial; auto-update does not qualify; staff may request source code | Nexus edition makes no network request and loads no updater (verified earlier, `docs/RELEASING.md`) |
| Third-party / copyrighted content | No game files; credit is "no substitute" for permission; only the original author sets permissions | No game files; upstreams used under their open licences |
| **Forks / derivatives (new page)** | Hosting a fork needs explicit authorisation or an open permission; derivatives must credit the whole chain of original creators and link the original source mod, clearly in the main description; "platform permissions do not override valid copyleft licences (such as GPL)", moderation follows the licence | This project is a GPL fork of a mod that is itself on Nexus (kellernz1, mods/1430): the GPL is the open permission, but the **page must link kellernz1's Nexus page and GitHub, FogMod/SoulsIds and SoulsFormats** in the main description; courtesy contact recommended |
| New permission fields | "AI Training/Tool Usage" and "Forks/Parallel Versions" default to "Ask Me" | Owner chooses consciously at upload; GPL-3.0 already grants fork/derivative rights |
| AI tags | AI-Generated Content, AI Media, AI Assisted (definitions in section 7); wrong or missing tags may lead to moderation | See section 7 |
| Donation Points | Own original work or work cleared for commercialisation; assets without permission only with the asset authors' explicit permission; external donation links allowed but not to sites discussing mod monetisation; no perks for donations | Upstream GPL code is arguably "assets you don't own": **do not opt in** unless the upstream authors agree; external links stay optional |
| Terms of Service | Non-exclusive, irrevocable, transferable licence to Nexus over uploads; uploader warrants rights and EULA compliance | No direct conflict with GPL-3.0 found (non-exclusive); owner reads s.22 and s.24 before accepting; DSR's EULA position on modding is not something the repository can prove |
| Multiplayer | Files "disruptive to any persistent multiplayer environment" are prohibited | Offline-play warning stays prominent (other DSR randomizer pages say the same) |
| Offline/network | Nexus edition: none | OK |

## 5. Packaging gaps found (REPORT ONLY: no packaging or runtime change was made)

Checked on the installed 0.42.2 package (`resources/runtime/licenses`, `app.asar`) and `apps/desktop/scripts/package-win.mjs`.

| # | Gap | Obligation | Suggested fix (next packaging change) |
|---|---|---|---|
| G1 | The package contains **no copy of the project's own GPL-3.0 text and no `THIRD_PARTY_NOTICES.md`**. `combined-engine-GPL-3.0.txt` is kellernz1's 524-byte notice that points to gnu.org. The README of the licences folder says "GPL-3.0-only" but ships no full text | GPL-3.0 §4/§6: recipients get a copy of the licence with the conveyed work | Copy root `LICENSE` and `THIRD_PARTY_NOTICES.md` into `runtime/licenses/` (and into the Nexus ZIP root, which the dossier already plans for `LICENSE`) |
| G2 | **.NET runtime notices** are not shipped although the helper executables are published self-contained (README.txt says so) | MIT notice for the runtime and libraries | Ship the .NET `THIRD-PARTY-NOTICES.TXT` of the SDK/runtime pack used |
| G3 | **MIT notices of renderer-bundled packages** (i18next, react-i18next, html-parse-stringify, @babel/runtime, use-sync-external-store) are not shipped; only React, ReactDOM and Scheduler are (the bundle keeps React's banners) | MIT: notice with copies | Copy their `LICENSE` files or generate a combined notice file at build time |
| G4 | SoulsFormats/JKAnderson GPL notice exists only as one sentence in README.txt and in kellernz1's short notice | GPL licence copy (covered by G1) and attribution | Add the explicit attribution block from `THIRD_PARTY_NOTICES.md` (covered by G1) |
| G5 | The **Nexus ZIP** does not exist yet; its planned contents (`LICENSE` + hash) lack the notices above | as G1 | Include `THIRD_PARTY_NOTICES.md` and a short `SOURCE.txt` (repository URL and the release tag; GPL source offer) |
| G6 | Corresponding source for the exact Nexus build: the Nexus package is a local build, not CI-built | GPL §6 source for the conveyed binary | Tag the commit of the uploaded build and say so on the page (already in the open-gaps list of `docs/RELEASING.md`) |

None of these changes runtime behaviour; they were not made because this task forbids touching installers and packaging. They are one small packaging change plus a rebuild.

**Status 2026-12-08 (release 0.43.0): G1 to G4 are fixed.** The package carries the full GPL-3.0 text (`LICENSE-GPL-3.0.txt`), `THIRD_PARTY_NOTICES.md`, the .NET runtime licence and notices and the MIT notices of the renderer-bundled packages in `resources/runtime/licenses`; the verifier requires them. G5 and G6 concern the Nexus package and stay open.

## 6. Outstanding permissions and contacts

**Required upstream permissions missing: none.** Everything below is classified OPTIONAL COURTESY unless noted; Nexus's own fork page states that valid copyleft licences such as GPL-3.0 are honoured over its platform defaults, so the kellernz1 relationship is **not blocked** by the absence of personal permission.

1. **kellernz1** (upstream of the vendored engine; GPL-3.0-only): **OPTIONAL COURTESY** (not a required permission): a message and, if kellernz1 agrees, a link exchange; the GPL covers the vendored material, which this audit found to be covered by it.
2. **HotPocketRemix** and **everKalle**: **OPTIONAL COURTESY**, not a legal prerequisite, because no copyrightable material from their projects is distributed (section 3.4). They are described everywhere as behavioural reference and inspiration, never as incorporated code. A credit/contact message is welcome (their GitHub accounts; their Nexus pages are named in everKalle's and FogMod's READMEs).
3. **thefifthmatt**: Apache-2.0 suffices; OPTIONAL COURTESY.
4. **Nexus staff**: **contact not required.** The Nexus guidance asks for staff contact when a mod actually needs network access; the Nexus edition is offline by design (no updater, no update check, no telemetry, no download, no crash reporting), so there is nothing to ask. The suggested support request in `docs/RELEASING.md` is superseded.

## 7. AI disclosure recommendation

Nexus tags (as relayed, 2026-11-05): **AI-Generated Content** (AI produced most of the code, UI, text or assets), **AI Media** (AI-made promotional material outside the mod: page descriptions, thumbnails, videos), **AI Assisted** (developer-led work with limited AI involvement; needs the tools named, what the AI produced, version-control evidence and demonstrated understanding).

Facts: `AGENTS.md` records ChatGPT, Codex and Claude as working on the repository; 218 of 296 commits carry a `Co-Authored-By: Claude` trailer and 2 are authored by Codex; the page text in `docs/RELEASING.md` was AI-drafted; the vendored upstream itself lists a `codex` contributor. The application icon (`apps/desktop/assets/branding/ds1tr-icon-source.png`, converted to `icon.ico`, and the sidebar mark derived from it) was **generated for this project by ChatGPT/OpenAI at the owner's request** (owner statement, 2026-11-08; recorded in `apps/desktop/assets/branding/PROVENANCE.md`). The redesign's interface artwork (header, category headers, tab icons, decorations) has the same provenance. All of it is AI-generated visual material shipped inside the application.

Recommendation: **AI-Generated Content** (AI wrote a substantial or majority share of the code under human direction and review, and the application icon is AI-generated; AI Assisted requires "limited AI involvement") **plus AI Media** (AI-drafted page text and the AI-generated icon art, which may also appear as page art), and a plain public statement of the tools. The owner decides the final tags honestly.

## 8. Owner actions before any upload

1. Decide the packaging fix (G1-G3, G5) and approve a rebuild; the audit changes none of it.
2. Contact kellernz1 (and optionally the other authors); record any reply in the repository.
3. Confirm the icon's origin and the AI tags; set the two Nexus permission fields; do not opt into Donation Points.
4. Re-read Nexus article 28, article 180, the ToS and the DSR game page on the day of upload.
5. Publish nothing until the owner has done these; nothing has been uploaded or published.
