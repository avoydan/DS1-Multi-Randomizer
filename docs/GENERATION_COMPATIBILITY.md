# Generation compatibility

> **Core project rule.** A Seed Code created today must never silently produce a different world in a future version that
> supports its generation profile. **If a change alters the output of an existing seed, it needs a new generation profile.
> A published profile and its golden fixtures are never edited.**

## Retired profiles (1.0.0)

The generation profiles `ds1tr-gen-v1` and `ds1tr-gen-v2` are **retired** in 1.0.0. The supported profiles are `ds1tr-gen-v3` to `ds1tr-gen-v7`; new worlds use `ds1tr-gen-v7`.

**Why.** A v1/v2 world needed 40 FogMod data files (`fog.txt`, layouts, event and talk scripts) that cannot be bundled (`docs/FOG_DATA_PROVENANCE.md`) and, up to 0.43.0, were downloaded at run time. The owner decided that the application must run fully locally with no automatic outbound connection (`docs/NETWORK_AUDIT.md`), so the only remaining way to serve those profiles was a data folder the player would have to supply. They were removed instead, together with the frozen FogHost 0.5.0 (wire schema 2) that existed only for them.

**This is an intentional Seed Code compatibility break, and it is not hidden or softened:**

- A Seed Code of v1 or v2 is still *read* far enough to identify its profile, and is then refused with the error `RETIRED_PROFILE` (a plain message in English and Polish that names the retired profile). It is deliberately not reported as `UNSUPPORTED_PROFILE` ("needs a newer version"): a newer version will not bring it back.
- There is **no fallback**: such a code is never generated under another profile (that would be a different world under the same code), and nothing is downloaded. Codes of v1/v2 that other players share cannot be reproduced by 1.0.0.
- Run history keeps entries made with v1/v2. They are shown with a "retired" badge, *Regenerate* is disabled for them, and *Apply* and *Restore* of the world already generated keep working.
- Seed Codes of **v3 to v7 are unaffected**: every golden world of those profiles regenerates bit-for-bit (13 cases: v3 1, v4 3, v5 2, v6 4, v7 3; `apps/backend/scripts/goldenCompatibility.mjs verify`).
- The twelve golden fixture files of v1/v2 were deleted (the only legitimate removal; no fixture of a supported profile was edited or re-recorded). Those files were the only goldens that exercised several combined-engine option sets (item modes, soul items, hostile NPCs, DLC off, key placement, event window, encounter bodies); the combined engine itself is unchanged and still shared by v3 to v7, but its golden coverage of those option sets is smaller than before.
- Identifiers that v3 to v7 still use keep their historical names: `seed-derivation-v1`, the roaming-boss fit policy `legacy-v1` (v3), the destination policy `protected-v1`, `compact-fog-item-tracking-v1`, and the `DS1TR1-` Seed Code prefix. Retiring a profile did not rename anything a supported profile depends on.
- `DS1TR_FOG_DATA_ROOT` is no longer read by the application or the backend. The C# FogHost test harness (`tools/fog-host/tests`) still reads it for its data tests, which are reported as skipped without it. A world-data cache folder `f394fa536ba9b66d` left behind on a computer that ran an earlier GitHub build is neither read nor deleted by 1.0.0; it may be removed by hand.

## Fog texts in every game language (1.2.1): added files, no new profile

**Defect.** FogMod writes its four own texts (`Event_text_` entries `15000280` to `15000283`: the bonfire menu line that returns to the start, "Sealed in New Londo Ruins", the online warning and the jail prompt) into `msg/<fog.language>/menu.msgbnd.dcx` only. The game reads the folder of the language it runs in, so with any other game language the entries did not exist and the game printed a placeholder (`?ActionEventInfo?`, cut to `?ActionE` in the bonfire menu).

**Change.** FogHost (project 0.9.1, `HostVersion` still `0.7.3`) adds the same four entries, worded in each language with the game's own place and menu names, to the menu file of the twelve other game languages (`FogLocalizedMessages`); the backend stages those files next to FogMod's read set. A package made with Fog on therefore holds twelve more files.

**What an existing Seed Code keeps.** Every file it produced before, byte for byte: the vendored FogMod writer is untouched, and the file of `fog.language` is still written by FogMod alone (its English wording). The world, the seeds, the attempts and the Seed Code format are not involved; `fog.language` keeps its meaning (the folder FogMod writes) and its place in the code.

**Why no new profile.** The added files decide nothing about the world and replace no recorded file, so no recorded hash changes. They are set aside when a package is compared with a recorded fixture (`isLocalizedFogMessageCopy` in `goldenCompatibility.mjs`: only the copies **outside** `fog.language`; FogMod's own file stays in the digest). No fixture file was edited or re-recorded.

**Proof.** `goldenCompatibility.test.mjs`: for each of the ten Fog fixtures the recorded file list plus twelve added copies gives the recorded digest, and a change of FogMod's own file still breaks it. FogHost test `localized-messages` on a clean game copy: each of the other languages' files gains exactly the four entries and keeps every other byte of every text file, and the writer reproduces the recorded hashes of FogMod's own file in the `ENGLISH` and the `POLISH` folder. **Not run for this change:** the regeneration of the golden worlds.

**Known remaining limit.** A Seed Code whose `fog.language` is not `ENGLISH` keeps FogMod's English wording in that one folder (its frozen file), while every other folder is in its own language. Wording that folder too would change a recorded file and belongs in a new profile.

## Application version vs generation profile

The application version (`0.30.0`, ...) describes the software. A **generation profile** (`ds1tr-gen-v1`, ...) describes the
deterministic behavior that turns *(master seed, canonical settings)* into a world. They are independent:

* the profile id never contains an application version;
* the application version is recorded in the run manifest and **never** read by generation;
* every Seed Code carries its profile id; old profiles stay runnable in newer applications; an application refuses a code only
  when it does not know the profile (explicit "needs a newer version" message), never because of an application version.

## What a profile freezes (`apps/backend/src/core/generationProfiles.ts`)

The supported profiles are v3 to v7 (the table is checked against `generationProfiles.ts`; v1 and v2 are retired, see above). Every supported profile shares: `seed-derivation-v1` (named streams from `SHA256("ds1-triple-randomizer:v1" ...)`, retry attempts included), retry bounds of 3 combined and 5 Fog attempts (every attempt draws different seeds, so the bounds are semantics), combined engine `RANDOMIZER_VERSION` `0.5.66`, and `completeSettings` (options added after a profile get the value that reproduces that profile's behavior).

| Component | `ds1tr-gen-v3` | `ds1tr-gen-v4` | `ds1tr-gen-v5` | `ds1tr-gen-v6` | `ds1tr-gen-v7` (current) |
|---|---|---|---|---|---|
| Roaming-boss destination policy | `safe-handlers-v2` | same | same | same | same |
| Roaming-boss candidate and fit behavior | historical `legacy-v1` | owner-approved `owner-approved-v1` | same as v4 | same as v4 | same as v4 |
| Fog annotation source | `compact-v1` | `compact-v1` | `compact-v2` | `compact-v3` | `upstream-v7` (the original `fog.txt`) |
| FogHost (`HostVersion`) | `0.6.0` or `0.7.3` (byte-identical output proven; see the recorded exception below) | same as v3 | `0.7.3` | `0.7.3` | `0.7.3` |
| Compact catalog (fingerprint) | `ds1tr-compact-full-fog-v1` (`8c03fd3de1cd7c772d5c933753ae54eab35f9e8b70a1aef2954322330d0002d4`) | same as v3 | `ds1tr-compact-full-fog-v2` (`73f3c842d51490d45a836a489105b37f57d702eaa2ffda084f42781e5aaef00f`) | `ds1tr-compact-full-fog-v3` (`f2775c4a80f0ee41e4ccc0bf50fff4ea3714e11da73339c140cb3d6c6fe254a5`) | none (hash-pinned upstream `fog.txt`, SHA-256 `77a10b40...2af6`) |
| World data id | `compact-runtime-offline-v1` | same as v3 | `ef625777d6aa5abf` | `de58b0aaa51c8ce9` | `bb35e3e0b8feeb75` |
| Item tracking for the world randomizer | `compact-fog-item-tracking-v1` | same | same | same | `upstream-fog-item-tracking-v7` |
| FogMod commit | `6e6dc7886d0f8bcc53c1800d95c9e859d1f2f87f` in every profile | | | | |

In short: `ds1tr-gen-v3` added the independent Compact Fog catalog, offline reconstructed data and required-only backend Fog item constraints. `ds1tr-gen-v4` adds owner-approved roaming-boss fit behavior while retaining the v3 Fog contract. `ds1tr-gen-v5` selects the corrected Compact Fog v2 topology and boss-side arrival policy. `ds1tr-gen-v6` fixes the Asylum start trap at its root and retires the Ceaseless route check. `ds1tr-gen-v7` takes the physical Fog model from the original FogMod. Earlier profiles' Fog behavior and fixtures stay unchanged. Seed Code format 1, canonical setting shape, seed derivation, retry bounds and the combined engine `0.5.66` RNG salt are the same in all of them. See [Compact Full Fog](COMPACT_FULL_FOG_V3.md) and [V7 upstream parity](V7_UPSTREAM_PARITY.md).

## Unpublished V5 catalog reconciliation (backend 0.46.4; 2026-10-26)

The V5 projection fingerprint was stale relative to the already-approved Compact V2 boss-gate/actionability data. The profile now pins fingerprint `73f3c842d51490d45a836a489105b37f57d702eaa2ffda084f42781e5aaef00f` and world-data id `ef625777d6aa5abf`. The semantic diff contains four added records, one removed writer-support record, and six changed fields; every difference maps to the Gaping/Artorias actionability work or the previously approved Ceaseless fixed-route rule. There are no unexpected differences or order changes. Independent process exports reproduce the exact fingerprint.

This is an internal correction while V5 remains unpublished. Earlier internal V5 Seed Codes retain their bytes but can produce a different candidate graph under the corrected catalog identity. V1-V4 profiles, code, and golden fixtures remain unchanged. See the detailed semantic diff and generation study in `docs/COMPACT_FULL_FOG_V3.md` and `docs/IMPLEMENTATION_STATUS.md`.

For local owner gameplay QA, new worlds now use `ds1tr-gen-v5` as
`CURRENT_GENERATION_PROFILE`. At promotion time this changed only which
already-defined profile was selected. The later owner-authorized pre-release
Ceaseless correction to V5 is recorded below. A loaded
Seed Code continues to select its embedded profile. Existing v1-v4 Seed Codes
and golden fixtures remain unchanged, including the reported V4 hard-lock
code, which still decodes and re-encodes byte-for-byte as V4. This local QA
promotion and the later correction are not release-readiness or gameplay-success
claims.

## ds1tr-gen-v7 (upstream FogMod world model; desktop 0.42.0, 2026-11-05)

`CURRENT_GENERATION_PROFILE` is now `ds1tr-gen-v7` for newly created worlds. V1 to V6 are frozen and unchanged: their registry entries, the V6 catalog fingerprint `f2775c4a...`, the V6 world data id `de58b0aaa51c8ce9`, the host compatibility identifier `0.7.3` and every golden fixture file (65 cases) are as before; the published V6 Seed Codes (the 0.41.0 smoke code and the owner's later world) still decode, re-encode byte-for-byte and select V6 (`generationProfiles.test.mjs`). No V6 fixture was re-recorded.

V7 differs from V6 in the physical Fog model only (plus the item model that follows from it):

| | V6 | V7 |
|---|---|---|
| Annotation source | `compact-v3` (project catalog; routes inferred from `ConnectCollision`, `Area.To` adjacency, map membership) | `upstream-v7`: FogMod's own `dist/fog.txt`, unmodified, pinned by SHA-256 `77a10b40...` (git blob `83beace0...`) |
| Item model | `compact-fog-item-tracking-v1` (the Compact "required 9" projection) | `upstream-fog-item-tracking-v7`: every upstream KeyItem (27, 25 required) and LotLocations entry (440), read from the file by `FogHost upstream-projection` |
| World data | `de58b0aaa51c8ce9`: 58 locally rebuilt inputs | `bb35e3e0b8feeb75`: the bundled `fog.txt` + the same 58 locally rebuilt inputs (19 copied from the game, 39 rebuilt); nothing downloaded |
| Event writing | Compact reconstructions applied to the output | none: the upstream writer works on the rebuilt upstream events, as `0.5.0` did |
| Start check | start reachability (V6) | start reachability on the upstream graph, after FogMod's own connector |
| Solver witness | no provenance | every transition `upstream-fogmod`; a key item moved by the Items randomizer `project-combined-overlay` |

**Pre-release correction (2026-11-05, before V7 was ever published).** Measured against the original generator on the same Fog seed, V7's locally rebuilt event archives (placement and parameter order) and talk archives (script name, constant-true condition encoding, unshared entries) differed from FogMod's own files in six event archives and all 17 talk archives. They were brought to FogMod's layout (`reconstruct-compact-data --upstream-layout`, V7 only), which changes V7's world data identity (`82f7a04c33a2e42c` to `bb35e3e0b8feeb75`, local reconstruction version `ds1tr-local-fog-data-v1+upstream-layout`) and the written event and talk files, so the three V7 fixtures were re-recorded once. V1 to V6 are untouched (their 65 cases pass unchanged) and no V7 Seed Code had been shared.

Host: `HostVersion` stays `0.7.3`; `upstream-v7` is its own annotation source, so no earlier profile's allow-list changed. Fixtures: `fixtures/golden/ds1tr-gen-v7.upstream-fog.json` (Triple defaults, Fog alone, shuffled progression items with Lord Souls). Design, measurements and open items: `docs/V7_UPSTREAM_PARITY.md`.

## ds1tr-gen-v6 (Compact Fog v3; backend 0.47.0, 2026-11-01)

`CURRENT_GENERATION_PROFILE` is now `ds1tr-gen-v6` for newly created worlds. V1 to V5 are frozen and unchanged: their registry entries, the V5 catalog fingerprint `73f3c842...`, the V5 world data id `ef625777d6aa5abf`, the host compatibility identifier `0.7.3` and every golden fixture file (61 cases) are as before, and a V5 Seed Code (for example the V5 smoke code) keeps selecting V5. V6 differs from V5 in exactly two things: the catalog (the Asylum starting hallway has no unconditional exit, both Lost Izalith lava entries need the Orange Charred Ring, the Sen's cage door needs the Cage Key and no longer bypasses to the roof, and those two keys are found in `demonruins_centipede` and `sens_upper`, the twelve post-encounter links back into boss arenas need the arena to have been reached first, and the Depths wall `o1420_0000` joins `depths` to `depths` as upstream so the Gaping Dragon arena is entered only through its own fog; the lava, cage, boss-arena and Gaping corrections were made before V6's first release, in place; fingerprint `f2775c4a...`, world data id `de58b0aaa51c8ce9`) and the Fog postcondition (general start reachability instead of the Ceaseless post-boss route check). The retry budget (3 combined, 5 Fog attempts) is unchanged. Root cause, evidence, rule and residual risk: [COMPACT_FULL_FOG_V3.md](COMPACT_FULL_FOG_V3.md). New golden fixtures: `ds1tr-gen-v6.compact-fog.json` (the original confirmed hard-lock master seed and settings, the V5 owner smoke master seed and settings, a master seed whose five V5 Fog attempts were all rejected, and the Triple defaults).

## V3/V4 Fog host allow-list (backend 0.46.5; 2026-10-31)

**Defect.** Since `7766d69` (V5 introduction, 2026-10-21) the only Compact-capable FogHost the application ships is the 0.7.x host
(`tools/fog-host`, compatibility identifier `0.7.3`); the 0.6.0 build no longer exists in the package. `ds1tr-gen-v3` and
`ds1tr-gen-v4` listed only `0.6.0`, so every v3/v4 Seed Code with Fog enabled was refused with `GENERATION_PROFILE_MISMATCH`
("FogHost 0.7.3 is not on the list of ds1tr-gen-v3 (0.6.0)"). No v4 golden caught it because all v4 cases have Fog off; the v3
golden (`v3-compact-full-triple`) did. Classification: compatibility refusal, **no output drift**.

**Proof of byte-identical output (before the allow-list was widened).**

* The frozen v3 golden (`dcb3ac2b…`, 73 files, recorded 2026-10-14 with the real 0.6.0 host) regenerated byte for byte with the
  0.7.x host admitted.
* A differential generated 11 worlds twice through the real pipeline: once with FogHost 0.6.0 built from `eaa8b68` (the last
  commit before 0.7.x) and once with the packaged 0.7.x host. 9 `ds1tr-gen-v3` and 2 `ds1tr-gen-v4` worlds: default Fog (two
  masters), Major + Minor PvP, Lordvessel gates without Lord Souls, disconnected + glitched, random start, pacifist + no-fall +
  no scaling, key placement with Lordvessel (progression-model export), a full Triple, a v4 Triple and a v4 PvP + disconnected
  world. All 11: identical per-file package hashes and identical attempt sequences (Fog seeds included). The only scratch shim:
  FogHost 0.6.0 accepts the 7-argument `compact-projection` form, so the harness removed `--catalog-version
  ds1tr-compact-full-fog-v1` for the old host.

**Change.** `0.7.3` was added to the v3 host list (v4 shares it). Nothing else about the profiles changed: Compact catalog
fingerprint `8c03fd3d…`, world-data id, FogMod commit, item tracking and the runtime contract (`0.6.0` / schema 3 / compact-v1)
are untouched. Frozen profile identity and v1-v4 golden files are unchanged. This is the documented "speed-up with proven
byte-identical output" rule applied to an allow-list.

## Pre-release V5 golden refresh after the Compact V2 fixes (backend 0.46.5; 2026-10-31)

The two V5 goldens were last recorded in `daed190` (2026-10-24, FogHost 0.7.2). Three unpublished V5 production changes landed
afterwards and were never followed by a golden refresh: `15e58e9` (PvP-off graph policy, solo initializers, landing parity;
FogHost 0.7.3), `0992b8e` (boss-fog actionability, new active entrances `o1400_0000` / `o2916_0000`; FogHost 0.7.4) and
`abc6a52` (catalog fingerprint `73f3c842…`, world-data id `ef625777d6aa5abf`; the entry above already states that earlier internal
V5 codes "can produce a different candidate graph under the corrected catalog identity"). Verification against the packaged
helpers on the clean QA DSR source then reported two V5 failures (the other 58 of 61 cases passed; the third failure is the V3
allow-list item above).

* `v5-support-reproduction` (master `332055808`, Seed Code unchanged): the same Fog seed `4009337993` now succeeds on attempt 0
  and yields a **different layout**. It no longer drops Asylum into Ceaseless (Asylum cell wall leads to `anorlondo_os`; Ceaseless
  is entered from the Quelaag boundary). The 11410410 post-boss check ran and passed: exit `o4961_0000` leads to
  `greathollow_ashlake`, `fixed-route destinations=[demonruins_lava]`. The frozen layout was the hard-lock shape that attempts 0-3
  rejected; that shape is not what this seed produces under the corrected catalog, so the golden is stale, not the validator
  weakened. Digest `f43eb1df06649f2ba9df12f720a53767fc06a1f54a49a0fe4b0caad41d2f6a3c` -> `427e847ec48aa665a88e4ae635b33cd309bfeeca62f181ed76ffc1db1663e5ec` (55 files; changed
  files: `event/common.emevd.dcx`, 17 MapStudio files, `GameParam.parambnd.dcx`).
* `v5-compact-full-triple` (master `golden-v5-route-search-2`): all five Fog attempts (seeds `2098234880`, `3667276361`,
  `1192827970`, `1573785486`, `1444496450`) are rejected as `FOG_SEED_UNSOLVABLE`, every one by the event-11410410 fixed-route
  rule; attempt 0 still draws the derived seed `2098234880`. This is the accepted conservative policy (about 25% of masters
  accepted under these settings) applied to a changed graph, **not** a regression; neither the validator nor the five-attempt budget
  was changed. The harness has no expected-failure mode, so the case was moved to a deterministic accepted world: master
  `golden-v5-route-search-7`, four rejections (`3755285091`, `3373530305`, `7572447`, `2839939825`) then success on the last
  attempt (`2331940042`), 73 files, digest `d701bfd30e4293307be877153da55d877f7d643f7b2cd3d91b2d996b278b52fb`. Old digest
  `e0057daaee6ee5f01b319825689bd5c90bc8f86650e856046debf02ab5c23b13`.

Both files were re-recorded with the normal recorder after the old file was removed (the recorder refuses to overwrite); the old
content is in git history (`daed190`). The recorded digests were reproduced by independent probe processes and by the final full
`verify` (61/61). v1-v4 fixture files were not modified. This does not claim in-game safety of any V5 world.

## Pre-release V5 Ceaseless landing correction (backend 0.46.1; 2026-10-22)

Owner gameplay QA found that the V5 Ceaseless B-side player landed below the
map. The initial Compact V2 projection used the boss trigger region center as
`CustomWarp`, but pinned FogMod `6e6dc7886d0f8bcc53c1800d95c9e859d1f2f87f`
has no `BossTrigger`, `BossTriggerArea`, `CustomWarp`, or `ActionRegion` on
Entrance `o4961_0000` BSide. Its writer places the player relative to the Fog
object. The project-owned V5 projection now restores that default placement
while keeping the `boss_defeated_11410410` route condition. Encounter-start
event `11415371` remains distinct and validates the trigger relationship.

This changes outputs for the already-recorded V5 Seed Codes, so it is an
explicit owner-authorized pre-release correction to `ds1tr-gen-v5`. The profile
identifier and Seed Codes are retained because V5 has not been released; old
V5 codes now generate the corrected output. V1-V4 code, profile behavior, and
golden fixtures remain unchanged. The two V5 goldens were updated only after
the real-format replays passed. Support reproduction changed from 55-file
digest `4ff13748e6c52ac10b845c6dfb9ba2c253dff8387fb70e5c493627b4a5cdfc34` to
`6bdd3ab7f11e5e1fc4e46d906942cb819b0b5862e739cf7bbcf45e1be3d908a9`; full
triple changed from 73-file digest
`c70b79d3fe7333b83ba7250babf78237d8a1c13d0d8067f95f2a16367c2f6024` to
`52765e667a9d23ff6079e9aa494da981608750b7a171d2be38e7bd79aff72934`.
In each V5 package, the changed file hashes are `event/common.emevd.dcx` and
MSBs `m10_01_00_00`, `m10_02_00_00`, `m11_00_00_00`, `m12_01_00_00`,
`m13_00_00_00`, `m13_01_00_00`, `m14_01_00_00`, `m15_00_00_00`,
`m15_01_00_00`, `m16_00_00_00`, `m17_00_00_00`, `m18_00_00_00`, and
`m18_01_00_00`. Golden verification passed both V5 cases against the
read-only QA DSR source. This does not claim the corrected world passed
in-game gameplay QA. No desktop/public version, tag, or release was changed.

## Pre-release V5 Ceaseless post-boss physical-route correction (backend 0.46.2; 2026-10-23)

The exact owner reproduction revealed that ordinary global Fog graph
reachability could hide a physical hard-lock: after completing Ceaseless, a
destination behind event `11410410` could be reached only by crossing an
unrelated randomized Fog gate. FogHost `0.7.2` now validates boss-gated
destinations from the encounter after setting its completion condition, using
the encounter's named exit entrance and fixed physical routes only. Another
randomized entrance cannot satisfy the condition. Unsolvable seeds return
retryable `FOG_SEED_UNSOLVABLE`; V1-V4 runtime checks and fixtures are unchanged.

This changes pre-release V5 outputs under the existing V5 profile and does not
change the Seed Code format or settings. The project Compact fingerprint is
`e56423307d97617b6198776d349e1dbcb27d0ca37ebc6a26ece5e7a9f01811ff`, with
world-data ID `75a60153e8563574`. The exact real-format support reproduction
rejected Fog attempts 0–3 and passed on attempt 4 (seed `31341427`); a fresh
process repeated the same attempt sequence and 55 manifest-file hashes. Full
evidence and the remaining owner gameplay check are in
`docs/COMPACT_FULL_FOG_V3.md` and `docs/IMPLEMENTATION_STATUS.md`.

## Recorded exception 6: roaming-boss safe destination handling (backend 0.46.0, desktop 0.39.0; 2026-10-12)

The roaming-boss settings were already present in the public 0.38.4 prerelease. Therefore a new run that changes their world output cannot be silently assigned to v1, even though the earlier implementation had been described as pre-public. `ds1tr-gen-v1` and all its golden fixtures remain frozen; `ds1tr-gen-v2` selects the corrected behavior for new runs. This supersedes the compatibility conclusions in recorded exception 4 for these options.

V2 releases the four G-15..G-18 ordinary-slot categories from the boss exclusion list, using the same model-specific event sanitation, ghost grounding/tangibility, Darkroot path activation, and passive-until-attacked handlers already used by supported ordinary replacements. The Parish bonfire Titanite Demon boss also holds its AI until attacked. V1 retains the original four destination protections. For `both` with boss chance 100%, v2 skips the normal assignment pass that would be discarded for every destination, preventing those ordinary models from consuming model-budget headroom before boss placement. The 0.5.66 RNG salt is intentionally unchanged; the profile policy is an explicit config input, and v1 remains runnable.

The new fixture `apps/backend/fixtures/golden/ds1tr-gen-v2.roaming-bosses.json` pins four v2 cases. Its four cases pass. No v1 fixture was re-recorded for this change. A full local golden verification still has environment-dependent failures outside this new fixture: the QA Fog data root differs from pinned Fog fixtures, and the QA copy lacks the progression-model JSON required by some key-placement fixtures. See `docs/ENEMY_PLACEMENT_MODEL.md` for the per-case verification record.

## Recorded exception 7: Compact Fog offline generation (backend 0.46.0, desktop 0.39.0; 2026-10-14)

New runs use `ds1tr-gen-v3` because Compact Fog's project-owned world catalog and item-tracking behavior can produce a different world than the pinned FogMod annotation file. V1 and v2 remain frozen on their 59-file data manifest and `fog-item-tracking-v1`; their Seed Codes still select those paths. V3 uses FogHost `0.6.0`, a 58-file manifest built from 19 verified game files plus 39 deterministic local reconstructions, and no upstream annotation inputs or `fog.txt`.

The Compact catalog has 22 item identities (9 required, 13 random-only, 0 hard-only). Only required identities enter the combined engine's Fog-tracked placement constraints. Random-only items remain visible to Fog's own graph reader but do not constrain the combined pool; this avoids incorrectly forcing world-loot/drop sources into shops. The change is v3-only, so v1/v2 item placement remains unchanged.

Fixture `apps/backend/fixtures/golden/ds1tr-gen-v3.compact-fog.json` pins a full Items + Enemies + Fog run. Cold-cache regeneration from the clean QA DSR source passed with the same 73-file package digest. The real Fog writer matrix passed 18 configurations plus a deterministic repeat; every run wrote and decoded 54 game files. Desktop app version remains 0.39.0 and this task did not create a release.

## Recorded exception 8: profile-scoped owner-approved roaming-boss fit (desktop 0.39.2; 2026-10-15)

The owner-approved boss classifications were initially applied globally in an unpublished release candidate. That changed three existing v2 golden worlds. The compatibility fix restores the original roaming candidate exclusions and fit classes for `ds1tr-gen-v1`, `ds1tr-gen-v2`, and `ds1tr-gen-v3`, and selects the owner-approved rules only for new profile `ds1tr-gen-v4`. V4 keeps v3's Compact Fog host, data, and item-tracking contract; only the roaming-boss fit/candidate policy differs.

The old golden files are not rewritten. The new file `apps/backend/fixtures/golden/ds1tr-gen-v4.roaming-boss-fit.json` pins the three affected boss-only/boss-share cases under v4. The profile-aware pipeline passes its frozen fit policy to the combined engine; this internal routing is not a user setting and does not change canonical settings or Seed Code encoding.

The release gate regenerated all four existing v2 cases, the v3 Compact Fog case, and all three new v4 cases against the clean QA DSR snapshot; every digest matched. Four additional v1 roaming-boss cases matched. Two v1 cases that also require the missing local legacy Fog cache stopped before generation with `WORLD_DATA_LEGACY_UNAVAILABLE`; they did not produce digest mismatches.

Seed Codes created by an unpublished intermediate build that globally applied the owner-approved rules while still labeling them `ds1tr-gen-v3` cannot be distinguished from ordinary v3 codes. V3 now correctly restores its historical behavior. To retain the intermediate world's output, the user must generate and save a new code under v4; the application does not silently relabel existing codes.

### Drift guard

A run made from a profile verifies at run time that the engines it actually used are on the profile's lists (`checkProfileComponents`):
the combined engine version after the combined result, FogHost version and FogMod commit after the Fog answer, the world data id
after the prerequisites. A mismatch stops the run with `GENERATION_PROFILE_MISMATCH` (plain message, exact reason in the log and
manifest) instead of producing a different world under the same code.

## Which changes need a new profile?

| Change | New profile? |
|---|---|
| UI, wording, layout, packaging, installer, logs | no |
| Error text, new error classification of a run that already failed | no |
| Speed-up with **proven** byte-identical output (golden fixtures pass) | no; add the version to the profile's allow-list only after the fixtures pass |
| New *optional* setting whose neutral value reproduces the old behavior | no; it becomes an **extension key**: stored in a Seed Code only when non-neutral (`docs/SEED_FORMAT.md`), old codes keep their text and decode to the neutral value. Proof required before it ships: the golden fixtures, the lock hashes and the sampling pins stay byte-identical with the engine change in place. Used twice: Part D (`bossReplacement`, `uniqueBosses`) and Part E1 (`bossChanceInNormalSlots`, `roamingBossSouls`, `roamingBossesStayDead`, plus the new `normalReplacement` values `bosses` / `both`, which an earlier code cannot contain). Worlds that use a non-neutral value are pinned by their own fixtures (`ds1tr-gen-v1.boss-sampling.json`, `ds1tr-gen-v1.roaming-bosses.json`). |
| Any change of placement, candidate order, RNG consumption or order, seed derivation, retry semantics | **yes** |
| Fog transformation, FogMod/FogHost behavior change, world data change that affects output | **yes** |
| Item placement rules, key item handling, shuffle role assignment | **yes** |
| New default for an existing option | no (codes carry every option explicitly; defaults only affect new runs) |

Making a new profile (`ds1tr-gen-v2`):

1. Add the entry to the registry (copy v1, change what changed); keep v1 untouched, including its engine allow-lists.
2. The code that produces the new behavior must be selectable by profile (profile-keyed branch or a parallel engine path); v1 must
   still select the old behavior. Where the old engine files are replaced, the old engine must remain available.
3. Set `CURRENT_GENERATION_PROFILE` to the new id; new runs and new Seed Codes use it.
4. Record `fixtures/golden/ds1tr-gen-v2.json` with the new tooling; **never touch** `ds1tr-gen-v1.json`.
5. Keep verifying v1 in the golden test; both profiles must pass in the same build.

## Recorded exception: the roaming boss respawn bit (backend 0.35.1, 2026-10-06)

**What changed.** A roaming boss (Part E1) is a copy of a boss NpcParam row, and boss rows carry `disableRespawn = 1`. DsrDataTool only ever *set* the bit (stay dead on), so with
"Roaming bosses stay dead" **off** the rows kept the inherited 1: the option did nothing in the data. The tool now writes the bit for every roaming row from the option
(on = 1, off = 0) and asserts it (`patches/0015-roaming-respawn-bit.patch`).

**What changes, proven.** The same worlds generated with the tool before and after the fix (`ds1tr-gen-v1`, same Seed Codes):

| World | Package |
|---|---|
| roaming bosses, stay dead **off** (`quick-roaming-basic`, `quick-roaming-repeated`, golden `roaming-both-combined`, `roaming-both-boss-sampling-fog`, Part E extended worlds) | **different**: `GameParam.parambnd.dcx` only; inside it only the `disableRespawn` cell of the roaming rows, 1 -> 0 (53 rows in `quick-roaming-basic`, 96 in `quick-roaming-repeated`); every other file and cell is identical |
| roaming bosses, stay dead **on** (`quick-roaming-souls`, golden `roaming-bosses-souls-stay-dead`) | identical |
| no roaming bosses: classic, sampling, boss sampling (Part D), `quick-sampling-asylum`, `quick-boss-asylum-demon`, all 15 earlier golden fixtures | identical |

So **a Seed Code of a roaming world with stay dead off keeps its text and its settings and gets a package that differs in that one cell**; nothing else a Seed Code can express is affected.

**Decision: no new generation profile; a narrow, recorded exception to the rule above.** The rule exists so that a shared Seed Code keeps its world. Here the option never worked as
documented (the world a person got did not match the setting they chose), Part E1 and every roaming world are younger than the day of this fix and have never been public (the
only worlds played are the test worlds), and the bit is the only difference. Because the world before the fix was wrong against its own setting, keeping it byte-stable under a new
profile would preserve a defect. Consequences: the two affected golden cases were re-recorded (the file `ds1tr-gen-v1.roaming-bosses.json` is the only fixture changed; its stay-dead case is
byte-identical to the old record, the 15 older fixtures and the Part D fixtures were not touched), and the played test records say which packages changed after they were played.
**This is not a precedent**: it applies to options introduced after the last public release only; once the app is released, any such change needs a new profile.

## Recorded exception 2: the Darkroot Basin event owner (backend 0.37.1, 2026-10-07)

**What changed.** The Darkroot Basin (`m12_00_00_01`) has no event file; its generated events were dropped. DsrDataTool now resolves the event owner (`m12_00_00_00`) for legacy-style sampling worlds (`docs/EVENT_ALLOCATION.md`, "Event owners";
`patches/0018-event-owners.patch`). Hostile NPCs may now stand in the Basin (their wake-up exists).

**What changes, proven** (the 27 golden fixtures regenerated before and after, same Seed Codes):

| Worlds | Package |
|---|---|
| the classic permutation (`enemies-classic-permutation`, `items-enemies-bosses`, `items-enemies-bosses-fog`, `broad-items-shops-fog`, `second-gargoyle-keep`), items-only, world options, and the three Part E2 fixtures with no Basin placement | **identical** |
| 12 legacy-style sampling worlds (`enemies-sampling-v1`, `custom-enemy-pool`, `custom-pool-model-grace`, `sampling-bosses-fog`, `sampling-bosses-combined-only`, `boss-sampling-fog`, `boss-sampling-unique-combined`, `type-anywhere-relocated-window`, `roaming-both-combined`, `roaming-bosses-souls-stay-dead`, `roaming-both-boss-sampling-fog`, `encounter-body-roaming-both`) | **different in exactly one file**: the owner event file (`event/m12_00_00_00.emevd.dcx`): the events that were missing. Nothing else |
| 5 hostile NPC worlds (recorded the day before; Part F1 is younger than this fix) | different: the Basin may now take a hostile NPC (`m12_00_00_01.msb`, `GameParam`, the AI bundle, the plan) besides the events |

The two Part E2 worlds that were played (`quick-encounter-body`, `body-burg-fights`) have **no placement in the Darkroot Basin** (checked on the engine plan of each), so the fix adds no event to them. The quick worlds that were played in the game (`quick-roaming-*`, `quick-sampling-asylum`, `quick-boss-asylum-demon`) are Asylum worlds; their packages now differ in the Garden's event file only (extra events for Basin parts that the test never visits); the Asylum content is unchanged.

**Decision.** Same reasoning as exception 1: the missing events were a defect against the world's own plan, sampling-v1, Part E and Part F are younger than any public release (there is none), and the change is the missing events and nothing else. The 12 + 5 affected fixtures were re-recorded
(the five classic-family fixtures and the others are untouched, checked per case against the previous record). **Classic stays frozen: its Basin placements keep having no events** (a documented quirk, not fixed because it would change old Seed Codes). **This is not a precedent**: after the first public release any such change needs a new profile.

## Golden fixtures

**Today** the supported fixtures are the 13 golden worlds of profiles v3 to v7 (v3 1, v4 3, v5 2, v6 4, v7 3) in `apps/backend/fixtures/golden/`. The v1 and v2 files were deleted in 1.0.0 together with the profiles. The scenario list below describes the v1 recording and is kept as the description of the scenario families.

`apps/backend/fixtures/golden/<profile>.json` holds, per scenario: the Seed Code, the decoded canonical settings, the profile, the
master seed, the SHA-256 of every package file (and one digest over all of them) and the attempt results. Recorded for
`ds1tr-gen-v1` from a clean Dark Souls Remastered copy:

`items-only`, `enemies-classic-permutation`, `enemies-sampling-v1`, `items-enemies-bosses`, `items-enemies-bosses-fog`,
`broad-items-shops-fog`, `custom-enemy-pool`, `second-gargoyle-keep`, `custom-pool-model-grace` (the one-model grace of the
custom pool, `docs/ENEMY_PLACEMENT_MODEL.md` 10.5) and `world-options` (Polish messages, PvP fogs, Lordvessel gates,
disconnected fogs, glitched logic). Further sets were recorded the day their option appeared and never touched again: `event-window`, `boss-baseline`, `boss-sampling` (Part D),
`roaming-bosses` (Part E1), `hostile-npcs` (Part F1: basic, with Fog, with roaming bosses, with Type replacement, with boss bodies) and `encounter-bodies` (Part E2: basic, with Fog, with roaming bosses and `both`, a Custom Pool edge). **Part F1 changed no earlier world**: all 22 earlier fixtures verify byte for byte with the F1 engine, data tool and presets; the new option is an extension key whose neutral value (`hostileNpcs` false) adds no type, no draw and no stream. **Part E2 changed no earlier world**: all 18 earlier fixtures verify byte for byte with the E2 engine and data tool; the new option is an extension key whose neutral value (`bossChanceInBossSlots` 90, `bossReplacement` `classic`) is the old behavior.

Package digest: SHA-256 over the sorted `path:sha256` list of the package files except `config.json`, `patch-manifest.json` and
`run-manifest.json` (they carry run folder paths and the application version); `randomizer.json` is replaced by the hash of its
placements (it embeds the run folder path). Verified stable across workspaces.

* `apps/backend/src/core/goldenCompatibility.test.mjs` always checks that every Seed Code decodes to its recorded profile, master
  seed and settings and re-encodes to the identical code.
* `node apps/backend/scripts/goldenCompatibility.mjs verify [--app-version X]` regenerates every world **from the Seed Code alone**
  and compares the package hashes. It needs a clean game copy (`DS1TR_GOLDEN_GAME_SOURCE`) and the FogHost/DsrDataTool
  environment of the e2e proofs. `--app-version` simulates another application version and must give the same result.
* The script refuses to overwrite an existing fixture file: fixtures are recorded once. **Never regenerate a fixture to make a
  test pass.** A disagreement means the change belongs in a new profile.

## Proof status (historical: the retired profile ds1tr-gen-v1)

This records how the compatibility of the then-new profile system was proven in 0.30.0. The v1 fixtures it mentions were deleted in 1.0.0; the method is what remains relevant.

* **v1 is the pre-change behavior, not just self-consistent.** The fixtures were recorded by backend 0.30.0, so they were
  cross-checked against the code that existed before profiles: a worktree at `afec8bf` (backend 0.29.1, desktop 0.16.1) built on its
  own, its plain `generateRun({config, workspacePath})` fed with each fixture's decoded settings and master seed, same clean game
  copy and helpers: **10 of 10 package digests are identical** to the recorded ones.
* **Verified from the Seed Codes alone**, also under the simulated application version `99.1.0-future`: identical profile,
  settings, master seed and package hashes, 10/10 (`goldenCompatibility.mjs verify --app-version 99.1.0-future`).
* **The spoiler preference does not change a world** (it is excluded from Seed Codes): the engine's `placementHash` and plan are
  identical with and without it for 30 seed/option combinations (it is only read when the output files are written), and
  `scripts/spoilerIndependence.mjs` shows the package digest of golden cases generated with the spoiler log on equals the
  recorded one once `spoiler.txt` is left out. (The world randomizer packages do not contain `spoiler.txt` at all.)
* **Packaged app:** a fresh profile of the packaged 0.17.0 build, Randomize, restart, Load seed, Apply, Restore through its own UI:
  the Seed Code made by Randomize and the one loaded after the restart produce byte-identical packages.

## Part H: key placement and Soul items Transposed (backend 0.40.0, contracts 0.26.0, desktop 0.28.0)

**No new generation profile.** Every new option is an extension field whose neutral value is "what the world did before the option existed" (`soulItems: transposed` is a new value of an existing enumeration;
`keyPlacement`, `randomizeLordvessel`, `randomizeLordSouls` are new extension keys). A world that does not use them is byte for byte what it was:

* the engine reads the new config keys only when they are non-neutral (`combinedKeyPlacement.test.mjs`: a progression model with `keyPlacement: vanilla` changes nothing; `combinedSoulsTransposed.test.mjs`: the other soul modes are identical to a catalog without boss data);
* the neutral placements carry no new key (`placements.bossRewards` exists only with Transposed, `validation.keyPlacement` only with key placement), so the `placementHash` is unchanged;
* the pinned `HostVersion` of FogHost stays `0.5.0` (the `generate` behavior); the progression commands are separate and bump only the project version to 0.6.0;
* the DsrDataTool additions (boss reward scan, boss reward rows in the item assignments) change no output unless the engine asks for them.

Golden fixtures: all earlier fixtures regenerate from their Seed Codes with the Part H engine and helpers, and two new sets were recorded the day the options appeared and are never touched again: `soul-items` (4 worlds, Transposed) and `key-placement` (5 worlds: items only, Lordvessel + Lord Souls + Transposed, all pools, with Fog, full Triple). Results: section 9 of `docs/ITEM_PROGRESSION_MODEL.md` and `docs/IMPLEMENTATION_STATUS.md`.

## Part I: Race Mode, Race Mode +, item difficulty and the Laundromat Mixup (backend 0.41.0, contracts 0.27.0, desktop 0.29.0)

**No new generation profile.** Every new value is an extension: `keyPlacement: race / race-plus` (new values of an existing enumeration), `itemDifficulty` (neutral `fair`), `laundromat` (neutral off). With
the neutral values nothing about a world changes: the engine reads the new keys only when they are non-neutral (`combinedItemDifficulty.test.mjs`: Fair with and without a model attached, and the plain
config, give the same `placementHash`), the data tool scan only *adds* sections to the catalog (`treasures`, `itemTraits`, `npcArmor`) and writes nothing it was not asked to, and `placements.laundromat` and
`validation.itemDifficulty` exist only with their option. FogHost keeps `HostVersion` 0.5.0 (the progression commands gained a `--variant` option and the model a `variant` field; `generate` is unchanged).
All 31 earlier golden worlds plus the 5 key placement worlds of Part H regenerate from their Seed Codes byte for byte with the Part I engine and helpers. New sets, recorded the day the options appeared and never
touched again: `item-modes` (Race, Race +, Unfair, Very Unfair, Race with Very Unfair, with Fog, the Laundromat Mixup, a full Triple with the high-risk item options).

## Part G: the default changed, no generation did (desktop 0.26.0)

New configurations start with `sampling-v1`. **This is a default, not a generation change:** a Seed Code carries its algorithm, a record without the key still decodes to the classic permutation, and no package of an existing Seed Code differs because of it. Verified: all 27 golden fixtures regenerate from their Seed Codes (classic and unaffected cases byte-identical; the recorded exception 2 above is the only difference, and it predates this part), `placementDefault.test.mjs`, `seedUx.test.mjs`. The classic quirks that stay frozen (a Basin placement of the classic permutation has no events; Vanilla scaling keeps the replacement's drops) are listed in `docs/ENEMY_PLACEMENT_MODEL.md` 10.10.

## Language, hint sheet, diagnostics: no generation change (desktop 0.32.x, backend 0.44.x, contracts 0.30.x)

None of these touches the generation: the interface language is not an input of any seed, setting or hash; the hint data and the operation records are written outside the package; the correlation id exists only in logs and diagnostics. The pipeline events gained an optional `component` tag for log stages only. The golden regeneration (`goldenCompatibility.mjs verify`) is run on the clean game copy at the end of the phase (result in `docs/IMPLEMENTATION_STATUS.md`); no fixture was re-recorded and no profile was added.

## DLC content switch: an existing field, no new profile (backend 0.45.0, contracts 0.31.0, desktop 0.33.0)

`output.includeDlc` has been part of the canonical settings since format 1 and was always `true`: every Seed Code made before the switch existed states `"output":{"includeDlc":true}` and keeps its exact text (`seedCode.test.mjs` pins the serialization), and a settings document without the field is read as `true`. **With the switch on nothing in the generation path runs differently** (the catalog is passed to the engine untouched): all 47 earlier golden worlds regenerate byte for byte. A world with the switch off is a different world with a different Seed Code, generated from a catalog without the DLC records (`docs/DLC_AUDIT.md`); the four new golden worlds of the set `ds1tr-gen-v1.dlc-off.json` freeze it. The fork patch 0025 adds one optional scan field (`dlcOnly` on enemy drop lots) that is omitted unless true; it does not change a single written file. The generation profile stays `ds1tr-gen-v1`.

**Recorded exception 3 (unreleased fixtures only): `ds1tr-gen-v1.dlc-off.json` was recorded three times (backend 0.45.2 and 0.45.3).** The first recording (commit `3350467`) came from the first version of the DLC exclusion, which still randomized the DLC merchants' shops and the DLC NPCs' gifts; the audit of the release candidate found that and the exclusion now leaves them out (`docs/DLC_AUDIT.md`, `docs/DECISIONS.md`). The fixture file had never been part of a release or a Seed Code anyone could have shared with a DLC-off world; two of its four worlds change (the ones with shop and gift pools), the other two are byte-identical, and the 47 fixtures of worlds with the DLC on were regenerated unchanged before and after. A DLC-off Seed Code made before this change would generate a different world: none was published.

The **third recording (backend 0.45.3)** follows the fix of the DLC drop tables (`docs/DLC_AUDIT.md`, "Drop rates of the DLC enemies"): with the DLC off and "Guaranteed enemy drops" on, the DLC's own drop lots were still scaled. Two of the four DLC-off worlds have guaranteed drops (`dlc-off-items`, `dlc-off-triple-without-fog`) and change in `GameParam.parambnd.dcx` only; the other two and all 47 fixtures with the DLC on regenerated byte for byte before the re-recording (49 of 51 PASS, the two differences exactly those), and all 51 after. The file was never part of a release; the previous recording is kept in no Seed Code anyone could hold.

**Recorded exception 4 (historical correctness fix; pre-public label corrected by exception 6): "Bosses only" / "Bosses or regular enemies" worlds (backend 0.45.5).** The E1 modes of "Replace regular enemies with" (`normalReplacement` `bosses` and `both`, in the product since 2026-10-06, publicly available in prerelease 0.38.4) placed at most ten bosses in a map (`ROAMING_BOSS_MAP_CAP`) and left the dragon-class ordinary enemies (Titanite Demons, Drakes) to the dragon plan, which exchanged them for each other. A real world with Bosses only at 100% had about one ordinary enemy in ten replaced and some replaced by another ordinary enemy; the legacy tool has no cap and no such exchange (`docs/ENEMY_PLACEMENT_MODEL.md`). The cap is removed and those slots take bosses. **What changes:** a sampling-v1 world with Bosses only or Bosses or regular enemies whose old plan hit the cap or contained a dragon-class slot that now takes a boss. **What does not:** every world with Regular enemies only, Nothing, the classic permutation, any item, Fog, DLC or boss-arena setting; the Seed Code format, the presets and the profile id. **Fixtures:** 4 of 51 change, each re-recorded in its own file, every other case of those files identical in seed code and digest (`ds1tr-gen-v1.roaming-bosses.json`: `roaming-both-combined` (both, 60%/25%, fits: ten per map was reached, plus a dragon-class slot), `roaming-bosses-souls-stay-dead` (bosses, 40%, anywhere: the cap bound, 166 -> 611 bosses in the representative world), `roaming-both-boss-sampling-fog` (a dragon-class slot); `ds1tr-gen-v1.item-modes.json`: `triple-modes` (both, 100%/15%, boss sampling and Fog on: a dragon-class slot in Anor Londo)). The other 47 verify byte for byte before and after. A Seed Code made with these two modes before 0.45.5 now generates the world the settings always described. Exception 6 corrects the earlier public-availability claim and records the v2 split.

**Recorded exception 5 (pre-public correctness fix): unit participation (backend 0.45.6, 2026-10-09).** Under sampling-v1 the large regular enemies planned as whole units (the dragon-class units: Titanite Demons, Drakes, Bounding Demons, the valley and the painted Undead Dragon, the bridge Hellkite, the Anor Londo gargoyles; the three hydras; the two Mass of Souls groups) ignored Replacement chance and "Replace regular enemies with": with Enemy randomization on they were exchanged among themselves at 0%, at "Nothing" and, in "Bosses only", for each other (`docs/GENERATION_GUARD_AUDIT.md`, G-03; `docs/ENEMY_PLACEMENT_MODEL.md` 10.11). A unit now takes part when the mode is "Regular enemies only" or "Bosses or regular enemies" and the first draw of its root slot is within the chance (the draw the regular sampler and the roaming pass already make: no new stream). **What changes:** a sampling-v1 world with Enemy randomization on and (a) Replacement chance below 100, or (b) "Nothing", or (c) "Bosses only". **What does not:** chance 100 with "Regular enemies only" or "Bosses or regular enemies" (byte for byte), the classic permutation, every item, Fog, DLC, boss-arena and hostile-NPC setting, the Seed Code format, the presets and the profile id. **Fixtures:** 12 of 51 change, in seven files, each re-recorded in its own file with the Seed Code identical and every other case of the file identical in seed code, settings and digest (18 cases); the other 21 cases (four files) were not touched and verify as before. The 12: `ds1tr-gen-v1.json` `enemies-sampling-v1` (60%) and `custom-pool-model-grace` (25%; see below); `boss-baseline` `sampling-bosses-fog` (70%); `boss-sampling` `boss-sampling-unique-combined` (70%); `dlc-off` `dlc-off-enemies-bosses` (80%) and `dlc-off-triple-without-fog` (both, 70%); `encounter-bodies` `encounter-body-roaming-both` (both, 60%); `hostile-npcs` `hostile-npc-fog` (60%) and `hostile-npc-roaming-bosses` (both, 50%); `roaming-bosses` `roaming-both-combined` (both, 60%), `roaming-bosses-souls-stay-dead` (bosses, 40%) and `roaming-both-boss-sampling-fog` (both, 50%). Every one of them has a chance below 100; every sampling-v1 fixture at 100% with "Regular enemies only" or "Bosses or regular enemies" is unchanged. A Seed Code made before 0.45.6 with one of those settings now generates the world the settings always described; none was published. `custom-pool-model-grace` is the one case whose DEFINITION changed: it exists to exercise the one-model grace of a restricted custom pool (`customPoolModelGrace`), and at 25% the world no longer reaches it (the dragon-class units that stayed vanilla ease the Demon Ruins), so the case now uses a chance of 60% and the master seed `golden-v1-grace-3` (found with `goldenCompatibility.mjs grace`; the Demon Ruins use the grace), which `goldenCompatibility.test.mjs` requires. One engine defect was found and fixed on the way (a subset of units made the think-row id of the Parish bonfire Titanite Demon collide with a boss think row: `Conflicting custom NpcThinkParam definition`; the id then comes from the unit's position).


## Nexus release-hardening verification (2026-10-14)

- At that release-hardening checkpoint, the new-run profile was ds1tr-gen-v3; v1 and v2 fixture files were not changed. The 55 available v1/v2 golden cases produced **39 matches and 16 mismatches** when tested with FogHost 0.6.0. All mismatches were v1 cases with Fog enabled and differed in event/common.emevd.dcx and event/m12_01_00_00.emevd.dcx. The v2 cases present in the corpus matched.
- Keep the frozen v1/v2 FogHost allowlist at 0.5.0. The fresh Nexus package contains FogHost 0.6.0 only, so v1/v2 Fog runs fail closed in that package. This is a release blocker; no output drift is accepted and fixtures must not be rewritten to mask it.
- V3 remained deterministic: its compact golden regenerated with the same 73-file package digest. Packaged Setup and Portable each generated the recommended Triple v3 world on the safe QA copy; Apply/Restore completed and all 73 generated target paths returned to their pristine snapshot hashes.

## Legacy FogHost compatibility restoration (2026-10-15; historical, FogHost 0.5.0 was removed in 1.0.0)

- The authentic FogHost 0.5.0 source is the `tools/fog-host` subtree at Git commit `b2ba7d6148810b367bd01d955688364cad30c845`, tree `438b66455982060760419a755283acaa23997979`. Packaging extracts that exact historical tree; the repository stores only its source pin, not a second mutable implementation.
- The 16 previously drifting v1 Fog cases return to their recorded package hashes with that host, the existing legacy 59-file data cache, `fog-item-tracking-v1`, and no fixture changes. The legacy protocol is schema 2; the current Compact host protocol is schema 3.
- Generation routing is selected from the validated profile's host-version, annotation-source, and item-tracking contract: gen-v1/v2 use FogHost 0.5.0; gen-v3/v4 use FogHost 0.6.0. Both executables ship side-by-side and a missing selected executable fails closed.
- The read-only progression-model exporter was added in 0.6.0. Legacy profiles use it only to export a progression graph from legacy data for key placement; the Fog generation request and output remain on 0.5.0. No Compact data is supplied to the legacy host.
- Final gate (2026-10-15): **55/55 v1/v2 cases and 1/1 v3 Compact case** match their frozen package hashes; no fixture was modified. Packaged backend smoke also confirmed the v1/v2 -> 0.5.0/legacy-data and v3 -> 0.6.0/Compact routes. Exact package digests and regression results are in `docs/IMPLEMENTATION_STATUS.md`.

## Availability of the data of profiles v1 and v2 (2026-12-08; superseded)

Superseded the same day by the retirement of both profiles in 1.0.0 (see "Retired profiles (1.0.0)" at the top). Between the removal of the download and 1.0.0 a v1/v2 Seed Code generated only on a computer that already held a complete, hash-verified copy of the 40 FogMod files; otherwise it was refused with `WORLD_DATA_LEGACY_UNAVAILABLE`. That state, the error code and the developer override no longer exist. Profiles v3 to v7 are fully offline.
