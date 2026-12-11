# Seed Codes, run history and saved settings

A **Seed Code** names one exact world: it contains everything needed to generate it again, on any machine, offline, in any later
version of the application that still supports its generation profile (`docs/GENERATION_COMPATIBILITY.md`).

```
DS1TR1-06NWCQQ3-K2HXEE79-Z4WJJR09-VQ985RMJ-MBAC8Q6X-JAHCS0MW-TK8GMT5M-08DAV026-5EG62M81-040CE0GZ-GC
```

(A code of the current profile `ds1tr-gen-v7`; it is the first world of the golden fixture `apps/backend/fixtures/golden/ds1tr-gen-v7.upstream-fog.json`. A broad configuration with a custom enemy pool is about 200 characters. Codes of the retired profiles v1 and v2, for example the earliest ones shown in old notes, are refused with `RETIRED_PROFILE`.)

## What a code contains

| In the code | Why |
|---|---|
| seed format version (the `1` of `DS1TR1`) | the container itself can evolve without breaking old codes |
| generation profile id (`ds1tr-gen-v7` for new worlds) | selects the exact deterministic behavior (engines, seed derivation, retries) |
| internal master seed | the named seed derivation runs from it unchanged: the `combined` and `fog` streams and the `combined-retry:<n>` / `fog-retry:<n>` retry streams of `docs/ARCHITECTURE.md` |
| the **complete resolved settings** | every generation-affecting option, explicitly; **not** a difference from today's defaults |
| checksum | detects typos and truncation before any work is done |

Settings are the canonical set (`packages/contracts/src/generation.ts`): all item options, all enemy options including the
sampling placement options and the custom pool, all world randomizer options including the Fog message language, and `includeDlc`.

### Not in the code (and why)

| Field | Reason |
|---|---|
| `gamePath` | machine specific; the world does not depend on where the game is installed |
| `generateSpoilerLog` | only decides whether `spoiler.txt` is written; every placement is identical with or without it |
| UI language, window state, run folders, backup state | not part of generation; never stored |
| application version | deliberately not an input of generation |

`GENERATION_FIELD_POLICY` lists **every** leaf of `RandomizerConfig` as `seed`, `envelope` or `excluded: <reason>`. The test
`seedCode.test.mjs` fails when a new option is added to the configuration without a decision, so a setting that changes the
world cannot be forgotten in the Seed Code.

## Encoding (format 1) — frozen

1. Envelope JSON, fixed key order: `{"profile":..., "masterSeed":..., "settings":{items, enemies{... placement{...}}, fog, output{includeDlc}}}`.
   All keys of the settings are present in a fixed order (`canonicalSettings.ts`); the custom enemy pool is a list of stable model
   ids sorted lexicographically (`null` = full pool). Same configuration, same bytes, whatever order the UI or a preset built it in.
   **Extension keys.** An option added after format 1 existed (the first ones are `enemies.placement.bossReplacement` and
   `uniqueBosses`, Part D; then `bossChanceInNormalSlots` 10, `roamingBossSouls` 50 and `roamingBossesStayDead` false, Part E1, then `bossChanceInBossSlots` 90, Part E2, then `hostileNpcs` false, Part F1, appended in
   this order; `normalReplacement` itself is a base key that gained the values `bosses` and `both`, and `bossReplacement` gained `normals` and `both`) is complete in memory, in history and in the settings file, but a Seed Code stores it **only when it
   differs from its neutral value**, appended after `customPool` in a fixed order (`CANONICAL_PLACEMENT_EXTENSION_KEYS`). The neutral
   value is "what the world did before the option existed" and is frozen forever. So every code made before the option keeps its exact
   text, decoding fills the neutral value back in, and re-encoding gives the identical code. A code that uses a non-neutral extension
   value is refused by an application that does not know the option ("settings cannot be used"), never silently reinterpreted.
   **Item extension keys (Part H).** `items.keyPlacement` (neutral `"vanilla"`; the other value is `"shuffled"`), `items.randomizeLordvessel` (neutral `false`)
   and `items.randomizeLordSouls` (neutral `false`) follow the same rule (`CANONICAL_ITEM_EXTENSION_KEYS`): complete in memory, in history, presets and the settings file, but in a Seed
   Code only when they differ from the neutral value, appended after `startingItems` in that order. So every code made before key placement existed keeps its exact text and
   decodes to the neutral values (the code of a world that does not use the option is byte for byte what it was), and stating the neutral values or leaving them out is the
   same code (`seedCode.test.mjs`). Soul items gained its third value `transposed` in the same way (an extension of an existing enumeration, no new key). Presets are version 14;
   versions 1 to 13 import with the neutral values and a document below 14 that states them is refused.
   **Part I.** `items.keyPlacement` gained the values `"race"` and `"race-plus"` (an extension of an existing enumeration: no old record contains them, and `"shuffled"` keeps its meaning).
   Two more item extension keys follow the three above, in this order: `items.itemDifficulty` (neutral `"fair"`; `"unfair"`, `"very-unfair"`) and `items.laundromat` (neutral `false`).
   They are stored only when non-neutral, so every earlier code keeps its exact text, and Fair is the legacy default and DS1TR's neutral value, so a Fair world is the same world as before the option
   existed. `race-plus` with a difficulty other than Fair is refused (the legacy GUI forces Fair under Race Mode +). Presets are version 15; versions 1 to 14 import with the neutral values.
2. `deflate-raw` (level 9) with a fixed preset dictionary (`SEED_DICTIONARY`, part of the format; it only makes codes short).
3. Bytes = `[0x01 format][deflated envelope][first 4 bytes of SHA-256 of the preceding bytes]`.
4. Crockford base32 (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`) in groups of 8, prefix `DS1TR1-`.

The decoder is tolerant about transport only: upper/lower case, spaces and line breaks (also in place of dashes), missing
dashes, and the Crockford look-alikes (`O`=`0`, `I`/`L`=`1`). Inflated size is capped at 64 KB. A decoded code is re-encoded
canonically, so equal worlds always display the same code.

Errors (plain wording for the person, exact reason in `technical`):

| Code | Meaning |
|---|---|
| `MALFORMED` | not a Seed Code / unreadable payload |
| `CHECKSUM` | invalid or damaged (a character was changed or lost) |
| `UNSUPPORTED_FORMAT` | made by a newer container format: "update the app" |
| `UNSUPPORTED_PROFILE` | the profile is unknown to this application: "needs a newer version" |
| `RETIRED_PROFILE` | the profile is known but was retired in 1.0.0 (`ds1tr-gen-v1`, `ds1tr-gen-v2`): the code is read, refused with a plain message, never generated under another profile (`docs/GENERATION_COMPATIBILITY.md`, "Retired profiles") |
| `INVALID_SETTINGS` | the settings cannot be used (for example a removed option value) |

A change to any of the format-1 definitions above (dictionary, alphabet, key order, checksum, layout) would break every existing
code. Such a change is a new **format** (`DS1TR2-...`), with format 1 still decoded forever.

## Randomize, Load seed and the master seed

* **Randomize** — the backend makes a fresh internal master seed *when the run starts* (never at startup, never on import) and
  freezes it with the current settings into a Seed Code; the code is returned with the result and shown with a Copy button.
* **Load seed** — decodes the code, puts its settings into the controls (the loaded code is authoritative) and generates exactly
  that world. The machine's game path is never touched.
* Changing any generation setting after loading ends the loaded seed's identity: the next Randomize makes a new world and a new
  code. The spoiler preference does not count as a change.
* The master seed is shown only in *Advanced*. Configurations that carry an explicit master seed (older presets and scripts) keep
  working; a preset stores settings, a Seed Code stores the exact world.

## Run history

`<state>/history/runs.json` (schema 1, newest first, at most 200 entries, atomic writes, a damaged file is set aside).
Each entry: timestamp, Seed Code, profile, master seed, settings snapshot, status `generated | applied | restored`, package /
manifest / spoiler paths and a `packageExists` flag computed when the list is read. The list is collapsed by default. Quick actions:
Apply to game (Launch game for the applied world), Copy seed, and a menu (View settings, View spoiler log, Delete from history).
**Regenerate files** uses only the stored Seed Code, so it works after the run folder was cleaned up; it is offered as the main
action only when the files are gone. It is not a new run: **generating a Seed Code that is already in the history (Regenerate files,
or Load seed of a known code) refreshes that entry** (same id, Seed Code and creation time; new files) instead of adding another.
The spoiler log of a world randomizer run is the one of its item/enemy stage (recorded by path, never copied into the package).

## Saved settings

`<state>/settings/ui-settings.json` (schema 1): the canonical settings and the spoiler preference, saved by the backend when the
person changes them and loaded on start. The game path is machine state and is managed separately. A missing file is normal; a
damaged, invalid or newer-than-this-app file is replaced by the defaults with the plain note "Your saved settings could not be
read (...) and were reset to the defaults.". A later schema adds its migration in `settingsStore.ts` before validation.

## Defaults and old records (Part G, desktop 0.26.0)

The **default** of a new configuration changed: a first start, "Restore defaults" and the base of a new preset now use legacy-style sampling (`enemies.placement.algorithm = sampling-v1` with the legacy defaults). **Nothing that already exists was reinterpreted:**

* **A Seed Code states its algorithm.** The placement options are extension keys, stored only when they differ from the neutral value; the neutral value of the algorithm is the classic permutation (`permutation-v1`) and it never changes. A code made before sampling existed has no algorithm key and decodes to the classic permutation; a sampling code has the key and decodes to sampling. Re-encoding either gives the identical text.
* **Presets** always write the algorithm; a preset from before the placement section (version 4 and older) imports as the classic permutation.
* **Saved settings** keep the algorithm they were saved with; only a missing settings file starts from the new default. A saved classic setting stays classic until the person changes it.
* **Run history** keeps the Seed Code of each run; Load seed and Regenerate files use the code alone.
* **Test worlds** (`docs/SMOKE_TESTS.md`) are built from their own frozen base (`SMOKE_TEST_BASE_SETTINGS`), not from the product default, so their codes do not move.
* The UI names are "Sampling (recommended)" and "Classic permutation"; the serialized values (`sampling-v1`, `permutation-v1`) are unchanged. The sampling-only controls are shown only with sampling.

No generation profile changed by that default change: a default is not part of a code. `apps/backend/src/core/placementDefault.test.mjs` pins all of the above.

### What a run owns and what the cleanup never touches

| Where | What | Owned by the run |
|---|---|---|
| `<state>/history/runs.json` | one record: id, time, Seed Code, profile, master seed, settings, status, `appVersion` (since 0.42.0), paths | yes |
| `<state>/runs/<uuid>/` | the run folder: the package (`fog-N-M/game`, `run-manifest.json`), the attempt folders (`combined-N`), the encrypted spoiler data, `hints.json`, `failed-manifest.json` of a failed attempt (and in Internal QA builds only `solver-witness.json`, `solver-route.md`; `docs/INTERNAL_QA.md`) | yes |

Never touched by a cleanup: `<state>/installs/<id>/pristine`, `snapshot.json` and `activation.json` (the one backup authority; **Restore needs only these**), `<state>/world-data/`, the Dark Souls installation and its saves, the user's settings and Skill Issue preferences, support bundles, release artifacts, the application and its logs.

**Actions** (`apps/backend/src/core/historyCleanup.ts`, tested on real folders in `historyCleanup.test.mjs`):

- **Clear history** asks the backend for a preview (how many entries go, how many stay, how many run folders nobody points at), confirms with those numbers, and only then removes every unprotected entry, the run folders those entries own, and the folders no entry points at (failed or interrupted runs older than ten minutes, so a generation still writing is never touched).
- **Remove old runs** (shown only when such runs exist) is the same restricted to runs whose profile is not the current one; folders without a record are left alone.
- **Delete from history** removes one record and its run folder (kept if another record still points into it).

**The applied run is protected:** an entry is protected when its status is `applied` or its package is the one an installation's activation journal names (or lies inside its run folder). A clear never removes it and a single delete is refused ("Restore the original files first"), so Restore can never be affected.

**Safety properties (each is a test):** nothing changes before the person confirms; a folder is deleted only when it is a direct child of the run root (a record pointing elsewhere loses its record but never an outside folder); the record is removed first, so an undeletable folder never leaves a dead record; shared data is identical before and after.

Each run in the list shows the application version it was made with (older entries: "version unknown") and the generation profile, with a quiet "older profile" label that does not mean the Seed Code is invalid: older profiles replay as before.
