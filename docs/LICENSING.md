# Licensing and distribution policy

DS1 Multi Randomizer is licensed under GPL-3.0-only.

## Combined engine

The production integration may use and modify `kellernz1/ds-randomizer` under
GPL-3.0-only. A distributed binary must have corresponding source available for
the exact released version, including our modifications and required build and
installation scripts.

The fork must preserve:

- upstream copyright and license notices;
- Git history where practical;
- `THIRD_PARTY_NOTICES.md`;
- an exact pinned commit in the application manifest;
- a public source tag matching each distributed binary.

## FogMod

FogMod is Apache-2.0 and is compatible with a GPLv3 distribution. When it is
vendored, preserve its license, copyright notices, NOTICE file if present, and
clearly identify modified files.

`dist/fog.txt` of the pinned FogMod commit is bundled unmodified for generation
profile `ds1tr-gen-v7` (`tools/fog-host/upstream/`): it is directly authored
annotation data covered by the repository's Apache-2.0 licence, and its
provenance is recorded in `tools/fog-host/upstream/PROVENANCE.md`. No other file
of FogMod's `dist` is bundled; events, talk scripts, layouts and game data are
rebuilt or copied locally from the player's own installation.

## Legacy randomizers

`HotPocketRemix/DarkSoulsItemRandomizer` and
`everKalle/Dark-Souls-Enemy-Randomizer` do not currently expose an explicit
repository license. Do not vendor, modify, or redistribute their code or
binaries without written permission.

Legacy behavior may be used as a product requirement. Missing behavior must be
implemented independently in the GPL combined fork without copying legacy
source.

## Game data

The repository and releases must not contain:

- Dark Souls Remastered executables;
- maps, events, scripts, params, textures, audio, or other game assets;
- extracted game catalogs containing redistributable game content;
- pre-generated randomized packages containing modified game files;
- DRM or security-circumvention code.

Users must provide their own installation. All extraction and patch generation
must happen locally in a disposable workspace. Releases should include a clear
unofficial-project disclaimer and recommend offline play with modified data.

## Audit record

The upstream licences, pins, derived files, shipped notices and Nexus rules were audited on 2026-11-08: [PRE_NEXUS_AUDIT.md](PRE_NEXUS_AUDIT.md). The README section "Credits and upstream projects" and `THIRD_PARTY_NOTICES.md` are the public statement of which projects this one builds on, who made them, and under which licence or permission.
