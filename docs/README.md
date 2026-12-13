# Documentation index

This folder is the project's documentation. The repository is the source of truth; Git history is the archive of everything removed. Start with the README in the repository root for what the application is, then use the sections below.

Documents marked *(generated)* are produced by a script and checked by a test; edit the generator, not the file.

## Getting started

- [README](../README.md): what DS1 Multi Randomizer is, how to install it, the two engines it is built on.
- [SEED_FORMAT.md](SEED_FORMAT.md): Seed Codes, run history and saved settings.
- [SUPPORT_BUNDLE.md](SUPPORT_BUNDLE.md) and [DIAGNOSTICS.md](DIAGNOSTICS.md): what to collect when something goes wrong.
- [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md): the current state of the project in one page (not a log).

## Architecture

- [ARCHITECTURE.md](ARCHITECTURE.md): layers, the generation lifecycle, seeds and profiles, backup and restore.
- [GAME_REFERENCE.md](GAME_REFERENCE.md): the original game files: references, the restore point, trust levels, saving it again.
- [UI_ARCHITECTURE.md](UI_ARCHITECTURE.md): the interface as a view of the configuration.
- [FOGHOST_INTEGRATION.md](FOGHOST_INTEGRATION.md): the FogHost verification log.
- [EVENT_ALLOCATION.md](EVENT_ALLOCATION.md): event IDs the randomizer authors.
- [WORKSPACE.md](WORKSPACE.md): repository and workspace layout.
- [DECISIONS.md](DECISIONS.md): decisions and their reasoning, each marked ACTIVE, SUPERSEDED, HISTORICAL, DEFERRED or REJECTED.

## Generator and compatibility

- [GENERATION_COMPATIBILITY.md](GENERATION_COMPATIBILITY.md): generation profiles `ds1tr-gen-v3` to `v7`, what each freezes, retired profiles, golden fixtures.
- [COMPACT_FULL_FOG_V3.md](COMPACT_FULL_FOG_V3.md): the Compact Fog catalogs of profiles v3 to v6.
- [V7_UPSTREAM_PARITY.md](V7_UPSTREAM_PARITY.md): profile v7 and the original FogMod model.
- [FOG_DATA_PROVENANCE.md](FOG_DATA_PROVENANCE.md) and [FOG_ITEM_TRACKING.md](FOG_ITEM_TRACKING.md): Fog data provenance and key-item tracking.
- [ENEMY_PLACEMENT_MODEL.md](ENEMY_PLACEMENT_MODEL.md), [ITEM_PROGRESSION_MODEL.md](ITEM_PROGRESSION_MODEL.md), [ITEM_DIFFICULTY_MODEL.md](ITEM_DIFFICULTY_MODEL.md): the placement models.
- [FEATURE_PARITY.md](FEATURE_PARITY.md) and [DLC_AUDIT.md](DLC_AUDIT.md): options against the original tools, and the DLC switch.
- [GENERATION_GUARD_AUDIT.md](GENERATION_GUARD_AUDIT.md): the audit of generation guards (historical record).

## Features

- [HINT_SHEET.md](HINT_SHEET.md): hints, the spoiler ledger and reveal rules.
- [CHALLENGE_OVERLAY.md](CHALLENGE_OVERLAY.md): the Challenge Overlay, its window tracker (Koffi) and Spoiler Integrity.
- [RACE_MODE.md](RACE_MODE.md) and [LAUNDROMAT_MIXUP.md](LAUNDROMAT_MIXUP.md): key placement modes and the Laundromat Mixup.
- [SOLVER_WITNESS.md](SOLVER_WITNESS.md): the solver witness (internal QA only).
- [I18N.md](I18N.md), [I18N_STYLE_GUIDE.md](I18N_STYLE_GUIDE.md), [I18N_GLOSSARY.md](I18N_GLOSSARY.md): the 24 interface languages.
- [SETTINGS_INVENTORY.md](SETTINGS_INVENTORY.md) *(generated)*: every setting and where it lives.

## Security and privacy

- [SECURITY_AND_PRIVACY.md](SECURITY_AND_PRIVACY.md): what the application does with your data, and what it never does.
- [NETWORK_AUDIT.md](NETWORK_AUDIT.md): why the shipped application makes no outbound connection.
- [RELEASE_TRUST.md](RELEASE_TRUST.md), [CODE_SIGNING.md](CODE_SIGNING.md), [ANTIVIRUS_FALSE_POSITIVES.md](ANTIVIRUS_FALSE_POSITIVES.md): unsigned builds, verification and false positives.
- [../SECURITY.md](../SECURITY.md): how to report a vulnerability.

## Testing and QA

- [RELEASE_GATE.md](RELEASE_GATE.md): **the one consolidated runtime-QA and release plan for 1.2.0** (runs on the owner's main computer through `tools/release/final-qa.mjs`; the results are in the local record of the commit they ran on).
- [INTERNAL_QA.md](INTERNAL_QA.md): the internal QA mode and what stays out of public builds.
- [SMOKE_TESTS.md](SMOKE_TESTS.md) *(generated)* and [FINAL_GAMEPLAY_QA.md](FINAL_GAMEPLAY_QA.md): test worlds and the owner's playtest checklist.
- [DIAGNOSTICS.md](DIAGNOSTICS.md), section 7: the open investigation of Windows system stalls.
- [incidents/2026-11-08-system-stall.md](incidents/2026-11-08-system-stall.md): the redacted record of that incident.

## Development

- [ARCHITECTURE.md](ARCHITECTURE.md) and [WORKSPACE.md](WORKSPACE.md): layout and workspace policy. The working rules for the AI agents (`AGENTS.md`) are an internal file that is not part of the repository ([DECISIONS.md](DECISIONS.md), 2026-12-12).
- [DESKTOP_PACKAGING.md](DESKTOP_PACKAGING.md): how the Windows package is built.
- [../tools/diagnostics/README.md](../tools/diagnostics/README.md): diagnostic scripts.

## Release and distribution

- [RELEASING.md](RELEASING.md): the release procedure, repository settings and the prepared (not published) Nexus edition.
- [NEXUS_PAGE.md](NEXUS_PAGE.md): the prepared (not published) description text of the Nexus Mods page.
- [RELEASE_HISTORY.md](RELEASE_HISTORY.md): published releases and their provenance records.
- [release-notes/](release-notes/): the notes of each published version (`v<version>.md`; the release workflow reads them).
- [PRE_NEXUS_AUDIT.md](PRE_NEXUS_AUDIT.md): the licensing and provenance audit made before the Nexus edition.

## Licensing and provenance

- [LICENSING.md](LICENSING.md): the licence policy and what a distribution must carry.
- [../THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md): third-party components and their licences.
- [../LICENSE](../LICENSE): GPL-3.0-only.
- [FOG_DATA_PROVENANCE.md](FOG_DATA_PROVENANCE.md): where each Fog data file comes from.
- Upstream pins and local modifications: [../engines/combined/vendor/UPSTREAM_PIN.md](../engines/combined/vendor/UPSTREAM_PIN.md) and [../tools/fog-host/vendor/UPSTREAM_PIN.md](../tools/fog-host/vendor/UPSTREAM_PIN.md).
