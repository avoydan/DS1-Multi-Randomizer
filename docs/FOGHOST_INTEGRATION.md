# FogHost integration: verification log

A log of how the FogHost (the C# host of FogMod) integration was audited and verified, kept for its evidence and numbers. The current design is in `docs/ARCHITECTURE.md` and `docs/V7_UPSTREAM_PARITY.md`; this file is not an instruction set.

> **1.0.0 note:** the generation profiles `ds1tr-gen-v1` / `ds1tr-gen-v2`, their golden fixtures and FogHost 0.5.0 cited in this log were retired and removed in 1.0.0 (`docs/GENERATION_COMPATIBILITY.md`, "Retired profiles"); `DS1TR_FOG_DATA_ROOT` is read only by the C# test harness. This document is kept as the historical record of that work.

## Night Shift harness and Compact V2 differential results (2026-10-26)

### Process-safety audit

The earlier aborted suite was reported to have created about 1,136 FogHost.exe processes. The exact historical cause cannot be assigned from retained evidence: there is no saved process snapshot, invocation environment, or FOGHOST_EXE value from that run. The previous test launcher started child processes directly without a shared concurrency cap, timeout/tree termination, or rejection of the test runner as its own executable. No intentional full-suite parallel fan-out, retry-driven process multiplication, or unawaited launch was found in the test sources. The current launcher rejects recursive self-targeting, caps children at four, drains both streams concurrently, kills and reaps process trees after a three-minute timeout, disposes handles, and verifies no new same-path process remains. Self-targeting is a credible failure mode, not a proven explanation for the historical 1,136 count.

Final full-suite telemetry: 155 passed, 0 failed, 0 skipped; 47 FogHost children spawned; peak 4/4; 0 owned children and 0 new same-path processes remained; 0 executable-path read failures. The Windows QA DSR root was read-only. Pinned upstream and Compact data roots were separate and read-only. No live Steam DSR path was used.

### Differential method

tools/fog-host/tests/FogDifferentialTest.cs runs the pinned FogMod commit 6e6dc7886d0f8bcc53c1800d95c9e859d1f2f87f and project-owned Compact V2 in-process, for identical raw uint32 Fog seeds and option flags. It does not compare Seed Codes, does not launch FogHost once per seed, and does not use upstream dist data as production input. Core profiles each used seeds 0-9,999; extended profiles each used 0-1,999. Full case records are compressed JSONL in local Temp and are not committed because they include game-derived graph facts.

### Core matrix: 40,000 cases

| Profile | Options | MATCH_ACCEPT | MATCH_REJECT | COMPACT_ONLY_ACCEPT | UPSTREAM_ONLY_ACCEPT |
|---|---|---:|---:|---:|---:|
| A | disconnected off; Lord Souls required | 560 | 2 | 0 | 9,438 |
| B | disconnected on; Lord Souls required | 476 | 0 | 0 | 9,524 |
| C | disconnected off; Lord Souls not required | 549 | 4 | 0 | 9,447 |
| D | disconnected on; Lord Souls not required | 453 | 0 | 0 | 9,547 |
| Total | 10,000 per profile | 2,038 | 6 | 0 | 37,956 |

All 37,956 upstream-only accepts were Compact V5 rejections at the post-boss physical-route validator or its required boss-completion-edge check. No Compact-only accepts and no unexplained solvability divergences occurred.

### Extended matrix: 12,000 cases

| Profile | MATCH_ACCEPT | MATCH_REJECT | COMPACT_ONLY_ACCEPT | Expected V5 UPSTREAM_ONLY_ACCEPT |
|---|---:|---:|---:|---:|
| Major PvP | 36 | 0 | 0 | 1,964 |
| Minor PvP | 100 | 0 | 0 | 1,900 |
| Major + Minor PvP | 55 | 0 | 0 | 1,945 |
| Lordvessel gates | 110 | 1 | 0 | 1,889 |
| Random Start | 115 | 0 | 0 | 1,885 |
| Glitched Logic | 103 | 0 | 0 | 1,897 |
| Total | 519 | 1 | 0 | 11,480 |

Across the combined 52,000 cases, 49,436 upstream-only accepts were explained by the same V5 physical post-boss route policy; there were 0 unexplained solvability divergences. Compact-owned graph inputs/pools differed from the pinned upstream annotation inputs in 51,993 graph-connected comparisons; input-order divergences were 0 and unexplained topology divergences were 0. Exact topology matches counted: 0. This is a solvability classification and an explicit authored-input divergence report, not evidence of topology equality for differing catalogs.

### Targeted owner QA seed

The following Seed Code round-trips to profile ds1tr-gen-v5 and the current complete default settings:

DS1TR1-06NWCQQ3-K1HD8E66-2S3AD5N6-CTHZBKB8-FMSNNQWC-TRVW78NY-040F30XX-F0

- Master seed: 13825956.
- Fog attempt 0: raw seed 3674583767, expected V5 safety rejection.
- Fog attempt 1: raw seed 1588105375, expected V5 safety rejection.
- Fog attempt 2: raw seed 6843, accepted by Compact V2 and pinned upstream in the targeted differential.
- PvP settings: Major and Minor off; disconnected off; Lord Souls required.

At raw seed 6843, the graph records:

- Gaping outside side o1400_0000, depths -> totg_nito; source side is available before Gaping is defeated.
- Artorias exit o2916_0000, dlc_artorias -> blighttown_upper, condition boss_defeated_11210001.
- Ceaseless o4961_0000 sides connect demonruins <-> demonruins_ceaseless; the V5 physical route to lava remains boss-defeat gated by 11410410.
- The confirmed Capra landing route is o5865_0000, anorlondo_main -> burg_lower, with the corresponding o1413_0000 side burg_lower -> anorlondo_main.
- Parish/Andre and the Firelink dual elevator remain fixed when PvP is off; the real-format writer and candidate tests verify this policy.

The fingerprint gate and full backend package generation have since passed, but this Seed Code is not released for manual QA: the measured 1,000-master success rate is 24.8%, and the physical-itinerary safety decision remains open. If that gate is resolved, the suggested manual test order is: (1) at Gaping's outside physical gate before the fight, confirm the action prompt and cross it; (2) after entering and defeating Artorias, confirm o2916 offers a prompt and exits to its randomized destination; (3) defeat Ceaseless and verify the physical lava route opens; (4) inspect Parish/Andre and both directions of the Firelink elevator; (5) cross the Anor Londo o5865 side paired to o1413, and record the player landing position for under-map regression.

An end-to-end backend generation was attempted for this Seed Code with the read-only QA DSR. The pipeline stopped before the combined engine with GENERATION_PROFILE_MISMATCH: its Compact projection fingerprint was 73f3c842d51490d45a836a489105b37f57d702eaa2ffda084f42781e5aaef00f, while the V5 profile requires 774ed7c1ecaaad006646eaaf0dd6bef86aafe033a3881076d9cd3bda7ffcd36c. This reproduced both when the older audit data root was supplied and when the application rebuilt its Compact world data offline from the pristine snapshot. No package was produced and the source game state remained vanilla. Therefore this code is a raw-graph QA candidate, not ready for owner gameplay until the profile/catalog mismatch is resolved. The generated MSB/EMEVD writer path is separately covered by the real-format test matrix.

### Version and regression tiers

FogHost project/file version 0.7.4 is the implementation version. Program.HostVersion=0.7.3 is the generation compatibility identifier; it is not the JSON wire version. The request/response DTO uses schemaVersion=3. No boundary changed, so both identifiers remain pinned. Backend version at this Night Shift checkpoint was 0.46.3; the fingerprint reconciliation task below bumps it to 0.46.4.

Regression tiers: normal CI should use a small deterministic differential smoke set (50 seeds per core profile plus named regressions); pre-release should use at least 2,000 per core and extended profile plus real-format writer tests; 10,000 per profile and larger remain manual deep QA. Do not run the 40,000+ matrix on every CI invocation.
# FogHost integration design

## V5 fingerprint reconciliation and rejection sample (2026-10-26)

The backend profile was reconciled to the deterministic project-owned Compact V2 projection (`73f3c842d51490d45a836a489105b37f57d702eaa2ffda084f42781e5aaef00f`; world-data id `ef625777d6aa5abf`). The full semantic diff and deterministic export proof are in `docs/COMPACT_FULL_FOG_V3.md`.

To investigate the dominant end-to-end rejection, 20 distinct failed raw Fog seeds were selected at evenly spaced positions from the 4,241 Ceaseless rejections in the 1,000-master study. Each was run through pinned FogMod commit `6e6dc7886d0f8bcc53c1800d95c9e859d1f2f87f` and project Compact V2 with the same raw seed and options. The read-only upstream checkout was a temporary local clone; `git rev-parse HEAD` matched the pin and its status was clean. Upstream files were evidence only, never runtime inputs.

Sample raw seeds: `2523019318, 1419856727, 1601858271, 1921150979, 2881388170, 2148038623, 2504885823, 2863148536, 1403912807, 1423837092, 825675921, 3853363190, 838554256, 487350443, 3904732990, 838461611, 2980667340, 630547729, 1691606682, 590893233`.

Classification: all 20 are `INTENTIONAL_V5_POLICY` divergences because the project rule requires a fixed post-boss route; whether any individual case is physically unsolvable or a false-positive rejection is unproven. Results: 20/20 were `UPSTREAM_ONLY_ACCEPT`, 20/20 were rejected by the expected V5 post-boss physical-route rule for event `11410410`, and there were zero unexplained solvability or topology differences. The exact Compact rejection says the exit `o4961_0000` from `demonruins_ceaseless` leads to a destination that cannot reach `demonruins_lava` using fixed physical routes; another randomized entrance would be required. Relevant comparison evidence was pinned `dist/fog.txt`, `FogMod/Graph.cs`, `GraphChecker.cs`, and `GameDataWriter.cs`. The upstream graph checker does not establish actual physical landing/actionability, so upstream acceptance alone is insufficient to call these cases safe or validator false positives.

The compressed differential sample was kept only on the developer's machine, outside the repository (SHA-256 `79E0BAC7A206CB9A9C2552175B88CC25B8613DCF68198E66D0DD678234EDCE56`). It is not committed because it contains game-derived graph facts. The 1,000-master logs and their hashes are recorded in `docs/IMPLEMENTATION_STATUS.md`.


## V5 visible boss fogs without a prompt (2026-10-25)

The supplied V5 run was FogHost `0.7.3`, backend `0.46.3`, Compact V2,
PvP off, `bossFogs` on, attempt 0, Fog seed `2098234880`. Its Seed Code was
`DS1TR1-06NWCQQ3-K2HDEE79-Z4WJJR09-VPHFSMMJ-AKEY5N64-MBJ0RQD3-T7X6FD7Y-36PQYHQB-KXGN3ZR0-01B27F77`.

The two observations are different lifecycle directions:

| Observation | Exact side | Required source state | Required source action |
|---|---|---|---|
| Before Gaping Dragon | Depths, outside → arena: `o1400_0000`, entity `1001990`, `m10_00_00_00`, ASide `depths` | No boss-completion flag (`Flag=0`) | Available before the fight |
| After Artorias | Arena → randomized destination: `o2916_0000`, entity `1211892`, `m12_01_00_00`, ASide `dlc_artorias` | Event/flag `11210001` completed | Available after Artorias is defeated |

**Cause in the reported package:** both physical fog objects remained in their
generated MSBs, but neither entrance was represented in Compact V2's active
boss graph. FogMod's writer only creates its action region, player entry and
Event 5700 mode-0 initializer for projected, non-ignored sides. The package
therefore had no randomized pair or destination for either reported side, no
generated action region for either object, and no mode-0 dispatcher keyed by
entity `1001990` or `1211892`. The original boss-start event checks are not a
randomized transition. Neither completion event deactivates the observed fog
object. This was an annotation-coverage/visible-object mismatch; the old graph
did not treat either omitted side as a usable transition, so it was not a
GraphChecker edge that the writer failed to realize. Destination entry gating
was never reached in those two cases.

**Compact V2 correction:** the project-owned catalog now resolves both gates
from pristine DSR object, event and boss-flag facts and matches their pinned
FogMod records:

- `o1400_0000` has ASide `depths`, `Flag=0`, so the outside entrance is
  actionable before the fight. BSide is `depths_gaping`, `Flag=2`, with the
  verified Gaping encounter-start event `11005391`; the inside source remains
  gated until completion. The pristine `11005391` action-button check targets
  region `1002998` and line-segment entity `1001990`.
- `o2916_0000` has ASide `dlc_artorias`, `Flag=11210001`, a boss-completion
  condition and the upstream `higher` landing tag. BSide is
  `dlc_postartorias`, `Flag=0`, `higher`, with upstream
  `ExcludeIfRandomized=o2920_0000`. That exclusion can suppress only the
  post-arena BSide when `o2920_0000` is randomized; the reported arena ASide
  remains available after Artorias dies. PvP was off in the reported run, so
  the exclusion was inactive.
- The separate Artorias entrance `o2915_0000` remains distinct: entering from
  `dlc_forest` uses its flag-0 side; leaving `dlc_artorias` uses the
  `11210001` side. Its pristine event `11215011` action check targets region
  `1212898` and line-segment entity `1211890`.

Pinned FogMod `dist/fog.txt` contains the same Gaping and post-Artorias side
flags/tags/exclusion. Pinned `GameDataWriter.cs` creates the side action
regions and mode-0 warp dispatchers from those entries. In the FogHost
real-format writer tests, generated common event 0 has one mode-0 dispatcher
per active boss side with the expected source flag; generated MSBs contain
the matching `FR:`/`BR:` region; and the Gaping/Artorias source EMEVD action
checks and completion-object persistence remain intact.

The complete Compact V2 audit covers 24 active boss gates / 48 sides. The
boss-enabled, PvP-off graph test confirms every side remains eligible in the
graph. Real-format seeds `42` and `56` each passed the writer audit for all 24
gates, both action regions/dispatchers per gate, and the Ceaseless and Capra
default landings. No unexplained missing interaction remained. The exact old
owner seed and the previous landing seed now fail closed with typed,
retryable `FOG_SEED_UNSOLVABLE` at `solve-graph` because their randomized
Ceaseless exit cannot reach the newly boss-gated lava route; they do not emit
partially usable packages. This is the existing general post-boss validator,
not a seed-specific rule.

Verification used the read-only QA DSR source and supplied Fog data root;
the live installation was not accessed. FogHost is `0.7.4`; backend remains
`0.46.3`. The generation protocol `HostVersion` remains `0.7.3` because the
request/response schema is unchanged; the FogHost project/file version is
`0.7.4`. The updated outputs still require manual gameplay QA; no new Portable
was built. V1–V4 generation paths and fixtures were not modified.

## Compact V2 physical-world audit update (2026-10-25)

FogHost `0.7.3` established the V5 Compact V2 PvP-off and landing policy;
FogHost `0.7.4` retains it and adds the boss-gate actionability correction
documented above.
When a PvP category is off, its gate identities leave the randomized graph and
the corresponding vanilla Area links stay fixed. Because those removed
annotation records would otherwise also remove FogMod's Event 5700 mode-1
initializers, `FogCompactV2PvpPolicy` restores the solo initializers for
unprojected physical PvP gates. The observed Parish-to-Andre and
Parish/Firelink dual-elevator gates match pinned FogMod's initializer and
pristine object transform. With a category enabled, its eligible entrances use
the normal graph/writer path.

The 194-side real-format landing audit matched 144 sides to pinned FogMod
output (130 object-relative, 2 custom warp, 3 destination-map override, 9
special-tag offset). The 42 unmatched sides belong to project-owned `o1309`
and the 20 `o2780_*` arenas; eight door sides intentionally have no generated
player. There were no unexplained placement mismatches. The full coordinate
CSV remains a local Temp artifact because it contains game-derived MSB data.
This placement audit is separate from the boss-fog actionability finding
documented above and the confirmed Capra landing correction in
`docs/IMPLEMENTATION_STATUS.md`.

Task 9. Design of the dedicated C# host around FogMod's callable engine, the
JSON process boundary Task 10 implements, and the concrete MSB/EMEVD/GameParam
overlap with the combined Items + Enemies engine that Task 11 must bridge.

**Implemented (FogHost v1, 2026-09-28):** `tools/fog-host` (FogHost 0.1.0) around
FogMod **`6e6dc78`** (not `28711c3`, see below), backend 0.16.0. The sections below
are the design; where FogHost v1 differs, the "FogHost v1 implementation" section at
the end is authoritative. Pins and patches: `tools/fog-host/vendor/UPSTREAM_PIN.md`.

## Audited source

> **Superseded pin (2026-09-28):** FogMod `28711c3` cannot generate DS1R
> (its DS3 update broke entrance keying and the DS1 connector loop; verified
> at runtime). The host must use `6e6dc78`, whose `dist/DS1R` and
> `GameDataWriter.cs` logic and line numbers match the audit below. See
> `tools/fog-host/vendor/UPSTREAM_PIN.md`.

- FogMod: `https://github.com/thefifthmatt/FogMod`, commit
  `28711c3f8b1f7f8c1f329ef9a7f4d9c1e55ce526` ("DS3 update", current `master`
  at audit time). The DS1R path is still present and separate from the DS3
  path at this commit.
- `FogMod/FogMod.csproj`: .NET Framework 4.6.1 WinExe, NuGet `YamlDotNet`
  7.0.0, and **sibling project references** `..\..\SoulsFormats` and
  `..\..\SoulsIds` with no revision pin.
- Engine files (no WinForms dependency): `Randomizer.cs`,
  `RandomizerOptions.cs`, `AnnotationData.cs`, `Graph.cs`,
  `GraphConnector.cs`, `GraphChecker.cs`, `ItemReader.cs`,
  `GameDataWriter.cs`, `GameDataWriter3.cs`, `EventConfig.cs`,
  `GenerateConfig.cs`, `Util.cs`.
- UI/entry files (excluded from the host): `Program.cs`, `MainForm*.cs`,
  `MainForm3*.cs`, `*.resx`.

## Why not the existing CLI

`Program.cs` parses `ptde`/DS1R and then unconditionally executes
`game = FromGame.DS3;` before calling `Randomize`. It also derives the game
directory from `SoulsIds.GameSpec.ForGame(game).GameDir` (a developer
default) and writes in place into it. It cannot be used as the boundary. The
host never calls `Program.Main`.

## Engine call facts that shape the host

`Randomizer.Randomize(RandomizerOptions opt, FromGame game, string gameDir, string outDir)`:

1. Reads `dist\fog.txt` (DS1) **relative to the process working
   directory**, deserializes `AnnotationData`, builds the `Graph`.
2. `ItemReader.FindItems(...)` loads `ItemLotParam` from
   `gameDir\param\GameParam\GameParam.parambnd.dcx` and locates key items
   only in the lots listed in `fog.txt` `LotLocations`.
3. `GraphConnector.Connect(...)` solves the entrance graph using
   `new Random(opt.Seed)`, `new Random(opt.Seed - 1)` (custom start) and
   `new Random(opt.Seed + tries)`.
4. `opt["dryrun"]` returns after the graph solve, before any write
   ("Success (dry run)"). `opt["bonedryrun"]` returns earlier.
5. DS1 write: `new GameDataWriter().Write(opt, ann, g, gameDir, game)` —
   **`outDir` is ignored for DS1; all output is written into `gameDir`.**
6. All diagnostics go through `Console.WriteLine`; failures are plain
   `System.Exception` with a message string.

`GameDataWriter.Write` (DS1R) reads and writes:

| Input | Source |
|---|---|
| Base MSBs, layouts, base params | `dist\DS1R\...` (FogMod's bundled copies, CWD-relative) |
| Game MSBs (`map\MapStudio\*.msb`, only maps annotated in `fog.txt`) | `gameDir` |
| Game params (`param\GameParam\GameParam.parambnd.dcx`) | `gameDir` |
| `msg\<lang>\menu.msgbnd.dcx` (`Event_text_`) | `gameDir` |
| Game EMEVD (`event\<map>.emevd.dcx`, for each file in `dist\DS1R\event`) | `gameDir` (read for carry-over only) |
| FogMod EMEVD templates | `dist\DS1R\event\*.emevd.dcx` |
| FogMod talk ESDs | `dist\DS1R\script\talk\*.talkesdbnd.dcx` |

| Output (all written into `gameDir`) |
|---|
| `event\common.emevd.dcx` + 17 `event\m*.emevd.dcx` (FogMod's template plus carry-over) |
| 18 `map\MapStudio\m*.msb` (including `m12_00_00_01`) |
| `param\GameParam\GameParam.parambnd.dcx` |
| 17 `script\talk\m*.talkesdbnd.dcx` (plain copy from `dist`) |
| `msg\<lang>\menu.msgbnd.dcx` |
| the same four texts in `msg\<other language>\menu.msgbnd.dcx` for each other game language staged (written by FogHost's `FogLocalizedMessages`, not by FogMod; `docs/GENERATION_COMPATIBILITY.md`, "Fog texts in every game language") |
| `.bak` next to every file matching a `dist\DS1R` base file (`SFUtil.Backup`) |

## Host design

### Project

`tools/fog-host/` (name per `docs/ARCHITECTURE.md`): a console project that
**compiles the pinned FogMod engine sources directly** (the engine file list
above; never `Program.cs` or `MainForm*`) plus a small `FogHost` entry point.
It does not reference `FogMod.exe`, WinForms or `System.Windows.Forms`.

- Target framework: to be fixed when the host is built. FogMod targets
  net461; `DsrDataTool` targets .NET 8. A .NET 8 console host is preferred
  (one runtime for both tools) if the pinned SoulsFormats/SoulsIds build
  there; otherwise net48.
- Do **not** enable checked arithmetic (`<CheckForOverflowUnderflow>` stays
  off): FogMod relies on unchecked `opt.Seed - 1` / `opt.Seed + tries`.
- `System.Random(int)` with an explicit seed is the legacy deterministic
  algorithm on both .NET Framework and .NET 8; determinism is still verified
  empirically (see Verification).
- `CultureInfo.InvariantCulture` is set on the thread before any engine call
  (as `Program.Main` does).

### Dependencies (two SoulsFormats lines in one pipeline)

FogMod's code uses the older SoulsFormats API (`PARAM.Layout`,
`GameEditor.LoadLayouts`, `SoulsIds.GameSpec`). `DsrDataTool` uses
`JuicerMV.SoulsFormats` 0.1.3 (`PARAMDEF`). Assume two different SoulsFormats
builds touch the same MSB/EMEVD/param files:

- the SoulsFormats and SoulsIds revisions used by FogHost must be pinned to
  exact commits when the host is vendored (the upstream csproj pins none);
- SoulsIds is Apache-2.0 (verified 2026-09-28; pin `e31a6fd`, see
  `tools/fog-host/vendor/UPSTREAM_PIN.md`);
- because MSB/param round-trips cross libraries, Task 11 must re-verify the
  combined enemy placements (MSB `ModelName`/`NPCParamID`/`ThinkParamID`,
  model declarations) after FogHost writes.

### Process boundary

```text
FogHost.exe generate --request <request.json> --response <response.json>
```

- The backend owns the timeout and kills the process on expiry.
- The host writes the response to `<response.json>.tmp` and renames it.
- **Exit code 0 means the response file is authoritative** — for success
  *and* for a typed failure. A non-zero exit, or exit 0 without a response
  file, means the host crashed (`FOG_HOST_CRASHED`).
- Before calling FogMod, the host redirects `Console.Out` (and
  `Console.Error`) to the request's `logPath`. FogMod text is **never**
  parsed as protocol. The host emits its own progress lines on the saved
  original stdout, one JSON object per line:

  ```json
  {"type":"progress","stage":"load-annotations","message":"..."}
  ```

  Stages: `validate-request`, `load-annotations`, `read-key-items`,
  `solve-graph`, `write-game-data`, `hash-outputs`. Unknown stdout lines are
  treated as log text by the backend.

### Working directory and data root

FogMod resolves `dist\fog.txt` and `dist\DS1R\...` relative to the CWD. The
request carries `fogDataRoot`: the directory **containing** `dist` (i.e.
`<fogDataRoot>\dist\fog.txt` must exist). The host sets
`Environment.CurrentDirectory = fogDataRoot` before the engine call and
restores it afterwards. The host verifies `dist\fog.txt`,
`dist\DS1R\event`, `dist\DS1R\map\MapStudio`, `dist\DS1R\param\GameParam`,
`dist\DS1R\script\talk` and `dist\DS1R\Layouts` exist before running.

### Staging directory (workspace output)

Because DS1 `Write()` writes into `gameDir`, the host's `gameDir` **is** a
per-attempt staging directory owned by the backend:

- one fresh staging directory per Fog attempt; never reused across attempts;
- built by the backend (Task 11/12) from pristine files overlaid with the
  combined package's `mod/` output. It must contain every file FogMod reads:
  `param\GameParam\GameParam.parambnd.dcx`, `msg\<lang>\menu.msgbnd.dcx`,
  every `event\*.emevd.dcx` present in `dist\DS1R\event` (including
  `common`), every annotated `map\MapStudio\*.msb`, and an existing
  `script\talk\` directory;
- the host refuses a staging directory that contains
  `DarkSoulsRemastered.exe` (`FOG_STAGING_UNSAFE`) — it must never be a live
  installation;
- (v1: the patched writer makes no backups at all; the host still deletes
  any new `*.bak` defensively.) After a successful `write`, the host deletes every `*.bak` created in the
  staging directory. FogMod's `.bak` files are never a backup authority
  (`AGENTS.md` backup policy).

### Request (schema version 1)

The examples below show the Task 9 v1 shape. The implemented contract is
**schema v2** (`fogHostProcess.ts`): `schemaVersion: 2` in request and
response, plus the `compatibility` object described under "Compatibility
bridge (Task 11)".

```json
{
  "schemaVersion": 1,
  "game": "DS1R",
  "mode": "dryRun",
  "seed": 3141592653,
  "options": {
    "traversableFogs": true,
    "bossFogs": true,
    "areaWarps": true,
    "majorPvpFogs": false,
    "minorPvpFogs": false,
    "lordvesselGates": false,
    "randomStart": false,
    "disconnectedFogs": false,
    "noFallBedOfChaos": false,
    "scaling": true,
    "glitchedLogic": false,
    "requireLordSouls": true,
    "pacifistMode": false
  },
  "language": "ENGLISH",
  "fogDataRoot": "C:\\...\\fog-data",
  "stagingDirectory": "C:\\...\\workspace\\fog\\attempt-0\\game",
  "logPath": "C:\\...\\workspace\\fog\\attempt-0\\foghost.log",
  "compatibility": {}
}
```

- `game`: only `"DS1R"` is accepted (`FOG_REQUEST_INVALID` otherwise).
  The host sets `opt.Game = FromGame.DS1R` and passes `FromGame.DS1R`
  explicitly; nothing is derived from `GameSpec` defaults.
- `mode`: `"dryRun"` sets FogMod's `dryrun` flag (graph solved, nothing
  written) — this is the Fog dry-run stage of the retry flow in
  the original FogMod analysis (Git history). `"write"` runs the full writer.
- `seed`: uint32 (`DerivedSeeds.fog`, or the Fog retry derivation). Cast
  unchecked to `int` for `opt.Seed`, as `Program.cs` does; `opt.DisplaySeed`
  echoes it back as uint.
- `options`: exactly the keys of `FogOptions` in
  `packages/contracts/src/index.ts` minus `enabled` and `language`. Unknown
  or missing keys are rejected. Mapping to FogMod flags (from
  `MainForm.Designer.cs` control names read by `Graph`/`GameDataWriter`):

  | Contract key | FogMod flag |
  |---|---|
  | `traversableFogs` | `world` |
  | `bossFogs` | `boss` |
  | `areaWarps` | `warp` |
  | `majorPvpFogs` | `major` |
  | `minorPvpFogs` | `minor` |
  | `lordvesselGates` | `lordvessel` |
  | `randomStart` | `start` |
  | `disconnectedFogs` | `unconnected` |
  | `noFallBedOfChaos` | `bboc` |
  | `scaling` | `scale` |
  | `glitchedLogic` | `hard` |
  | `requireLordSouls` | `lords` |
  | `pacifistMode` | `pacifist` |

  `v4` stays enabled (the `RandomizerOptions` default at `6e6dc78`;
  `28711c3` used `v5`). Debug/diagnostic
  flags (`dryrun`, `bonedryrun`, `dumpgraph`, `explain`, `debuglots`,
  `msbinfo`, `dumpcols`, …) are never settable through `options`; `dryrun`
  is set only via `mode`.
- `language`: one of `FogLanguage`; sets `opt.Language`.
- `compatibility`: the Task 11 bridge inputs. Task 11 bumped request and
  response `schemaVersion` to **2**; see "Compatibility bridge (Task 11)".

### Response

```json
{
  "schemaVersion": 1,
  "ok": true,
  "hostVersion": "0.1.0",
  "fogModCommit": "28711c3f8b1f7f8c1f329ef9a7f4d9c1e55ce526",
  "annotationSha256": "<sha256 of dist/fog.txt>",
  "mode": "write",
  "seed": 3141592653,
  "fogOptions": "boss lords scale v5 warp world 3141592653",
  "keyItems": { "randomized": true, "hash": "01234" },
  "files": [
    { "path": "event/common.emevd.dcx", "size": 123, "sha256": "..." }
  ],
  "error": null
}
```

- `fogOptions` is `opt.ToString()` for the manifest (options + display seed).
- `files`: every file the writer produced, staging-relative, forward
  slashes, sorted ordinally, with SHA-256; `.bak` files excluded. Empty for
  `dryRun`.
- No absolute paths or timestamps in the response (Task 8 finding 4), so
  two runs' responses compare byte-for-byte.

Failure (`ok: false`, exit code 0):

```json
{ "schemaVersion": 1, "ok": false, "error": {
  "code": "FOG_UPSTREAM_INCOMPATIBLE",
  "stage": "read-key-items",
  "retryable": true,
  "retryScope": "combined",
  "message": "Couldn't find Lordvessel in item lots"
} }
```

### Error mapping

The host catches exceptions per stage and classifies FogMod's known throw
sites by message prefix. Everything unrecognized is non-retryable.

| FogMod message (source) | Code | `retryScope` |
|---|---|---|
| `Couldn't find … in item lots` (`ItemReader.cs`) | `FOG_UPSTREAM_INCOMPATIBLE` | `combined` |
| `Item … found in both … and …` (`ItemReader.cs`) | `FOG_UPSTREAM_INCOMPATIBLE` | `combined` |
| `Couldn't solve seed …` (`GraphConnector.cs`) | `FOG_SEED_UNSOLVABLE` | `fog` |
| `Bad seed: Can't find edge to self-link…` (`GraphConnector.cs` at `6e6dc78`; the former `No swappable edge…` row exists only at `28711c3`) | `FOG_SEED_UNSOLVABLE` | `fog` |
| `Could not find edge into unreachable areas…` (`GraphConnector.cs`) | `FOG_SEED_UNSOLVABLE` | `fog` |
| `Ran out of eligible edges` (`GraphConnector.cs`) | `FOG_SEED_UNSOLVABLE` | `fog` |
| request/data-root/staging validation | `FOG_REQUEST_INVALID` / `FOG_DATA_MISSING` / `FOG_STAGING_UNSAFE` | none |
| file I/O and format errors | `FOG_IO_FAILED` | none |
| anything else (`Internal error…`, `Unknown map…`, …) | `FOG_ENGINE_FAILED` | none |
| process crash / timeout (backend-side) | `FOG_HOST_CRASHED` / `FOG_HOST_TIMEOUT` | none |

`retryScope: "combined"` means the combined stage is retried as one unit;
`"fog"` means only the Fog seed advances
(`SHA256(master + ":fog-retry:" + attempt)`). Retry bounds and manifest
recording belong to the pipeline (Task 12).

## Overlap with the combined engine

The combined package (Task 8) contains 54 patched files under `mod/`:
18 MSBs, 17 EMEVDs, 17 Lua bundles (`script/*.luabnd.dcx`),
`sfx/FRPG_SfxBnd_CommonEffects.ffxbnd.dcx`, and `GameParam`. FogMod writes
18 MSBs, 18 EMEVDs, `GameParam`, 17 talk ESDs and `menu.msgbnd`.

**Stock FogMod is lossy on combined output.** Three hard incompatibilities:

### 1. EMEVD — combined event changes are discarded

FogMod does not edit the game's EMEVD; it writes its own template from
`dist\DS1R\event` and carries over only specific events from the game file
(`GameDataWriter.cs`, event loop near the end of `Write`):

- whole events whose ID is in the hardcoded legacy-Enemy-Randomizer set
  `enemyRandoEvents` (`11x09000 ± 200` per map, plus `11211600`,
  `11505600`, `11515600`, `11700800`);
- instructions of the events in `copyRandoEvents` (`11205382`, `11015382`,
  `11015396`, `11705396`, `11415392`, `11415397`, `11410250`, `11305100`);
- trailing event-0 init instructions — walking **backwards** from the end of
  event 0 and **stopping at the first** instruction that is not `2004[02]`
  or a `2000[00]` for an `enemyRandoEvents` ID;
- `11810310` (Asylum Demon intro): a legacy-specific heuristic removes
  `2003[18]`/`2004[41]` if the game copy lacks `2003[18]`.

The combined engine (`PatchBossNames` in `DsrDataTool/Program.cs`) instead:

- adds custom events at `10_000_000 + map*100_000 + 19_900` upward (e.g.
  `11019900…` for m10), plus a floor event near `11419980`, via
  `FindFreeCustomEventRange`, which **shifts IDs on collision** — so the
  real IDs must be read from the produced package, not assumed;
- registers each custom event by appending `2000[00]` to event 0;
- removes/inserts instructions in vanilla events (model-specific enemy
  instructions, portable boss lifecycle, backread `2004[29]` for the
  Daughter of Chaos, boss health-bar names, animation/standby fixes);
- edits `11810310` itself when the Asylum Demon slot is randomized.

Result with stock FogMod: none of the custom events survive (IDs not in
`enemyRandoEvents`), the appended event-0 registrations are dropped (the
backwards walk stops immediately), and every edit to a vanilla event is
replaced by FogMod's template. `11810310` is a known both-sides conflict.

### 2. GameParam/NpcParam — combined scaled rows are deleted

Unconditionally (with or without `scale`), `GameDataWriter.Write`:

- for every MSB enemy whose `NPCParamID >= 1000` is not a vanilla row
  (FogMod's `dist` params) and not in the legacy `enemyRandoBossCopies`
  list, tries to restore a "base" ID (a `pcAttr*` hint, or the vanilla
  map's enemy of the same name **and same model**), otherwise leaves it;
- then deletes every `NpcParam` row that is not vanilla and not in
  `enemyRandoBossCopies`.

The combined engine adds scaled `NpcParam` rows (`AddScaledNpcRows`, IDs
from `scaledNpcParamId`) and points MSB enemies at them. Randomized enemies
change model, so FogMod's restore fails and the enemy is left referencing a
**deleted row**; unrandomized-model cases are silently reverted to unscaled.
Also: `GameAreaParam` is replaced by FogMod's vanilla copy and
`SpEffectParam` rows `7200–7399` are cleared — the combined engine touches
neither (no references in `DsrDataTool`), so these are safe today but must
stay on the bridge's watch list. `NpcThinkParam` custom rows
(`AddCustomThinkRows`) are not touched by FogMod.

Option rule (resolved by Task 11, see "Compatibility bridge"): the two
scaling mechanisms compose and are not mutually exclusive.

### 3. Key items — FogMod only looks in annotated item lots

`ItemReader.FindItems` (DS1) scans only the `ItemLotParam` rows listed in
`fog.txt` `LotLocations` and throws `Couldn't find <item> in item lots`
for any key item not found there (unless tagged `randomonly`/`hard`).
Combined placements in shops, starting equipment, gifts outside annotated
lots, or enemy drops therefore fail the Fog run, and FogMod's key-item
logic cannot see where the combined engine put progression items. This is
the original analysis gate 4 ("pass explicit key-location data"; Git history).

### Safe pass-through

| File class | Combined | FogMod | Overlap |
|---|---|---|---|
| `script/*.luabnd.dcx` (AI) | writes | — | none |
| `sfx/*.ffxbnd.dcx` | writes | — | none |
| `script/talk/*.talkesdbnd.dcx` | — | overwrites from `dist` | none |
| `msg/<lang>/menu.msgbnd.dcx` | reads `item.msgbnd` only | writes `Event_text_` | none |
| `map/MapStudio/*.msb` | enemy parts, model declarations | loads the game MSB, removes/adds regions, players, objects, collisions; rewrites `NPCParamID` (see 2) | shared file, edits largely disjoint except `NPCParamID` |
| `event/*.emevd.dcx` | edits | replaces (see 1) | **conflict** |
| `GameParam` | ItemLot, ShopLineup, CharaInit, NpcParam, NpcThinkParam | NpcParam, SpEffect, GameArea | **conflict on NpcParam** |

### Final-package rule (for Task 12)

- combined-only files (Lua bundles, FFX) come from the combined package;
- shared files (MSB, EMEVD, GameParam) come from the post-bridge Fog output
  (FogHost `write` on the staging directory);
- Fog-only files (talk ESDs, `menu.msgbnd` of `fog.language` and, from 1.2.1, of the other game languages) come from the Fog output.

## Decision: FogHost carries a minimal FogMod patch set

Because of incompatibilities 1–3, FogHost cannot run FogMod unmodified on
combined output. The host compiles the pinned FogMod engine sources with a
patch set **confined to `GameDataWriter.cs` and `ItemReader.cs`**, driven
by the request's `compatibility` object (Task 11 defines the exact inputs
and rules). Apache-2.0 §4(b) requires a prominent change notice in each
modified file; the upstream license and notices are preserved
(`docs/LICENSING.md`). Recorded in `docs/DECISIONS.md`.

Host-side handling that needs **no** FogMod edits: explicit DS1R, CWD/data
root, staging-directory writes, `.bak` cleanup, console redirection, error
classification, output hashing.

The current fog probe in `apps/backend/src/core/pipeline.ts`
(`vendor/FogMod/Randomizer.cs` / `vendor/FogMod.exe`) and
`engines/fog/README.md` are superseded by this design; they are left
unchanged here and replaced by Task 10.

## Verification the host must pass (when built)

- DS1R forced: the response echoes DS1R-only behavior; a request with any
  other `game` is rejected.
- Determinism: two **separate host processes** with the same request and
  identical staging inputs produce byte-identical `files` hashes and
  responses. Include boundary seeds `0`, `0x7FFFFFFF`, `0x80000000`,
  `0xFFFFFFFF` (FogMod computes `Seed - 1` and `Seed + tries`).
- `dryRun` writes nothing to the staging directory.
- No write outside `stagingDirectory` and `logPath`; no `.bak` left behind.
- Each mapped error code is reachable by a fixture (e.g. a staging
  GameParam with a key item moved out of annotated lots →
  `FOG_UPSTREAM_INCOMPATIBLE`).

## Blockers and open items (not blocking Task 9)

1. **Resolved by FogHost v1** (`tools/fog-host`). Original: **No task builds or vendors the C# FogHost.** Task 10 is the
   backend-side process adapter, Task 11 the bridge, Task 17 only checks
   FogHost availability. Building `tools/fog-host` (vendoring FogMod at the
   pinned commit, pinning SoulsFormats/SoulsIds, the Program replacement) is
   unassigned. The plan needs a task for it, or Task 11 must absorb it.
2. **Resolved by FogHost v1:** user-supplied, hash-verified, never bundled. Original: **FogMod `dist/` is game-derived data.** `dist\DS1R` contains
   FromSoftware MSBs, EMEVDs, GameParam, talk ESDs and `menu.msgbnd` with
   FogMod edits. Apache-2.0 covers FogMod's code, not that data, and
   `docs/LICENSING.md` forbids shipping maps/events/params. These files are
   FogMod's own variants and cannot be regenerated from the user's install.
   How users obtain them (e.g. pointing at a locally downloaded FogMod
   release) is an open packaging/licensing decision; the contract therefore
   takes `fogDataRoot` as an input path.
3. **Resolved:** SoulsIds `e31a6fd`, `JuicerMV.SoulsFormats` 0.1.3. Original: **Dependency pins**: SoulsIds is pinned to `e31a6fd` (Apache-2.0); the
   SoulsFormats revision is still to be chosen
   (`tools/fog-host/vendor/UPSTREAM_PIN.md`).
4. **Legacy-modified installs** (Task 8 finding 1) also affect FogMod: its
   carry-over code actively imports legacy Enemy Randomizer events from the
   game EMEVD. Staging must be built only from verified pristine data.

## Compatibility bridge (Task 11)

Implemented backend side in `apps/backend/src/adapters/fogCompatibility.ts`
(pure, no I/O) and `fogHostProcess.ts` (schema v2). The host-side rules
below are the specification for FogHost's `GameDataWriter.cs` patch set;
they cannot be compiled or tested until the host is built (open item 1).

### Schema v2 `compatibility`

```json
{
  "baseDirectory": "C:\\...\\workspace\\fog\\c0-f0\\base",
  "combinedFiles": [
    { "path": "event/m10_00_00_00.emevd.dcx",
      "baseSha256": "<pristine>", "combinedSha256": "<combined output>" }
  ],
  "preservedNpcParams": [ { "id": 910000, "baseId": 223000 } ]
}
```

- `combinedFiles`: the MSB, EMEVD and GameParam entries of the combined
  `patch-manifest.json` (`patchedMaps`, `events`, `gameParam`). Lua and FFX
  entries are not shared with FogMod and are excluded. `source` must be a
  game-relative forward-slash path and `output` must equal `mod/<source>`.
  Entries are sorted ordinally and unique, with lowercase hashes.
  `generatedAt` and `outputDirectory` are never copied, so the object is
  stable across reruns.
- `preservedNpcParams`: every numeric `scaledNpcParamId` in the placements
  file's `enemies` and `bosses` lists. `baseId` is the placement's
  `sourceNpcParamId`, i.e. the **destination slot's vanilla** NpcParam row.
  `AddScaledNpcRows` copies that row's non-combat fields and, when scaling
  is not `vanilla`, its combat fields. A scaled ID that maps to two base
  rows is rejected. Scaled rows also exist with `enemyScaling: "vanilla"`
  (drop, team and tangibility overrides), so the list is not gated on the
  scaling option.
- `baseDirectory`: holds the pristine copy of every `combinedFiles` path,
  which is the three-way merge base.

### Staging (per attempt)

`planFogStaging` builds `<attempt>/game`, which is FogMod's `gameDir`:

- the FogMod read set (`fogReadSet`), copied from verified pristine data:
  GameParam, `msg/<lang>/menu.msgbnd.dcx`, every `dist/DS1R/event` file
  and every annotated MSB;
- overlaid with `mod/<path>` for each combined file. Combined shared files
  outside the read set are staged too;
- an empty `game/script/talk`.

It also plans `<attempt>/base/<path>`, a pristine copy of each combined
file. `buildFogCompatibility` takes that base directory as an input, so the
caller (Task 12) computes `<attempt>/base` before it builds the
compatibility object; it does not need a finished staging plan for that.

**Final package (refines the Task 9 rule):** a `combinedFiles` path that is
missing from the response `files` (FogMod did not rewrite it) is taken from
staging. Staging holds the combined output, which the host has
hash-verified. The attempt directory must not overlap the pristine directory or the
combined package. The copying itself and the retry loop belong to Task 12.

### Host rules

The host validates inputs first, and fails with `FOG_REQUEST_INVALID` if:

- a `combinedFiles` path does not hash to `combinedSha256` in staging or to
  `baseSha256` in `baseDirectory`;
- a `baseId` is not a vanilla NpcParam row.

**EMEVD: three-way merge.** It applies only to event files listed in
`combinedFiles`; other files keep stock FogMod behavior. Let B be the base,
C the combined file in staging, and T FogMod's output for that file after
its stock carry-over. Events are compared by ID and full content
(instructions, parameters, rest behavior).

1. **Custom event** (in C, not in B, e.g. `11019900…`): append it to T in
   C's order. If T already has that ID with different content, fail with
   `FOG_MERGE_CONFLICT`.
2. **Deleted event** (in B, not in C): `FOG_MERGE_CONFLICT`. The combined
   engine never deletes events, so anything else is unsupported.
3. **Edited vanilla event** (in both, C ≠ B):
   - T's copy equals B's (FogMod did not change it): T takes C's event.
   - T's copy equals C's: keep it.
   - Otherwise both sides edited the event. **FogHost 0.2.0** attempts an
     instruction-level merge (`tools/fog-host/src/InstructionMerge.cs`) and
     reports `FOG_MERGE_CONFLICT` unless every rule below holds. Instruction
     classes come from the DS1 EMEDF (DarkScript3 `ds1-common.emedf.json`,
     used as a reference only):
     - banks 0–999 are conditions and register into condition groups;
     - banks 1000–1999 are control flow (WAIT/SKIP/END);
     - banks 2000 and up are commands.

     DS1 has no labels or GOTO. Positional control flow is the "skip N lines"
     family: `1000[01/03/05/07]`, `1003[01/03/05/07]`, `1005[01]`, where the
     first argument byte is the line count.

     Merge rules:
     1. B, C and T have the same rest behavior.
     2. Each side's edit script is the LCS diff against B, as hunks of
        deleted base lines plus inserted instructions. The earliest and
        latest alignments must agree; otherwise the alignment is ambiguous
        (for example, repeated instructions) and the merge is refused.
     3. No base instruction or insertion point is touched by both sides.
        Hunks may not overlap or be adjacent.
     4. Neither side inserts, deletes or modifies a control-flow instruction.
     5. At most one side changes condition instructions.
     6. No hunk that changes the line count may touch the lines a skip
        covers, or the line right after them: `[p+1, p+n+1]` for a skip at
        base `p` with count `n`. A count-preserving replacement keeps every
        position and is allowed.
     7. Event parameters are unchanged on both sides after re-indexing, and
        no parameterized instruction is deleted. Merged parameters are B's,
        re-indexed.

     **Derived skip-count adjustment (FogHost 0.3.0).** Skips are aligned
     while ignoring only their line-count byte. A skip whose count changed is
     accepted as a mechanical consequence of that side's own edits, not as a
     control-flow edit, only when all of these hold:
     - the opcode, the other arguments and the layer are unchanged;
     - every one of the side's hunks that touches the base range
       `[p+1, p+n]` lies wholly inside it. A pure insertion right after the
       last covered line counts as inside only if the new count covers it.
     - the adjusted skip covers exactly the surviving base lines of the range
       plus the side's own inserted lines, which also proves the count delta;
     - the other side has no edit in `[p+1, p+n+1]` and does not change that
       skip's count;
     - the alignment is unambiguous;
     - the count is not taken from an event parameter.

     The merged event takes the adjusted skip. Rules 3 and 6 then ignore only
     the hunks accounted for by that validated adjustment. Any other change to
     a skip, and every other control-flow edit, is still refused (rule 4).

     **FogHost 0.4.0 refinements (provable; measured on Bosses + Fog):**
     - *Ambiguous alignments.* Earliest and latest alignments are both tried,
       and the result is accepted when all of these hold:
       - the other side does not edit the span where the alignments disagree,
         so every alignment in between interleaves the same way;
       - at least one interpretation passes every rule;
       - every passing interpretation yields the identical merged event.

       Semantics depend on content, not on which identical line is called the
       original.
     - *Skip range = covered lines `[p+1, p+n]`.* An edit starting at `p+n+1`
       does not change what the skip covers, so it is no longer refused. This
       applies to rule 6 and to the other side in derived adjustments.
     - *Event 0 initialization removal.* The combined engine may remove
       `2000[00]` initializations, for example the Bed of Chaos floor events,
       when FogMod's event 0 has the identical instruction. It is removed there
       too, and the resulting event 0 must be written exactly. If FogMod
       changed or dropped the initialization (for example with `bboc`), or if
       event 0 has parameters, the merge is a conflict.

     The merged event is B with both hunk sets applied, in base order.
     Invariant 4 then requires it to be written exactly. All files are
     examined before failing, so the error lists every conflicting event.
4. **Event 0**: every instruction in C₀ that is not in B₀ must be a
   `2000[00]` initialization. These are appended to T₀ in C's order,
   skipping any already present. Any other event-0 difference is a
   `FOG_MERGE_CONFLICT`.

The merge and conflict check also run in **`dryRun`**. There, T is computed
in memory (FogMod's template plus the stock carry-over) and FogMod's
`Write()` is never called. A successful `dryRun` therefore guarantees that
`write` hits no merge conflict.

**NpcParam and MSB**

- FogMod's "restore base NpcParam ID" pass skips every MSB enemy whose
  `NPCParamID` is a preserved `id`.
- FogMod's "delete non-vanilla NpcParam rows" pass keeps every preserved
  `id`.
- ~~With FogMod `scale`, each preserved row receives exactly the change
  FogMod's scaling applies to its `baseId` row.~~ **v1:** preserved rows are
  never scaled (see "FogHost v1 implementation").

**Key items: no patch.** `ItemReader` stays stock and finds key items
wherever the combined engine placed them among the annotated lots. A key
item outside those lots (shop, starting gear, gift, unannotated drop)
raises `FOG_UPSTREAM_INCOMPATIBLE` with retry scope `combined`.

**Post-write invariants** are checked in `write` mode before outputs are
hashed. Any violation is `FOG_COMPATIBILITY_VIOLATED`:

1. Every enemy part from a combined MSB that still exists in the output
   keeps its `ModelName` and `ThinkParamID`, and its model stays declared.
   **v1:** it keeps its `NPCParamID`, except that a part whose input row is
   not preserved may move to a FogMod scale clone (a row absent from the
   input whose `pcAttr` hint encodes the input row). A removed part is a
   violation.
2. `ItemLotParam`, `ShopLineupParam`, `CharaInitParam` and `NpcThinkParam`
   are identical to the staging input.
3. **v1:** each preserved NpcParam row exists and is cell-identical to the
   input, with or without `scale`.
4. Every event merged by rules 1, 3 and 4 is present and identical in the
   written EMEVD.

### Scaling rule

> **Withdrawn by FogHost v1.** FogMod does not scale non-vanilla rows and
> re-points parts to clone rows; the composition below never happened. v1 rule:
> FogMod never rescales combined rows (see "FogHost v1 implementation").

The two scaling mechanisms compose; they do not double-scale.

- In `DsrDataTool`, `area` and `progressive` behave identically. Any
  non-`vanilla` value copies the **destination slot's vanilla** combat
  fields and SpEffects into the scaled row (`AddScaledNpcRows`). This
  normalizes a replacement to the strength of the enemy it replaces.
- FogMod's `scale` then re-tiers enemies by their fog-graph position
  relative to their vanilla area.
- The `baseId` mapping makes FogMod treat each scaled row as the vanilla
  row it stands in for.

No option combination is rejected. **This is a hypothesis on the FogMod
side:** FogMod's `scale` code has not been read (open item 8).

### Retry and rejection

`decideFogRetry` is the single retry authority. It maps host error codes
through a backend table and ignores the host's own `retryScope` field:

| Code | Action |
|---|---|
| `FOG_SEED_UNSOLVABLE` | retry Fog: `fogAttempt + 1`, same combined attempt |
| `FOG_UPSTREAM_INCOMPATIBLE` | retry combined: `combinedAttempt + 1`, `fogAttempt` resets to 0 |
| `FOG_MERGE_CONFLICT`, `FOG_COMPATIBILITY_VIOLATED`, all others | fail, no retry |

Merge conflicts are not retryable. `FindFreeCustomEventRange` picks IDs
from the base EMEVD, so every combined attempt produces the same custom
IDs; retrying a structural conflict would only burn the retry budget.
Bounds are passed in by the caller. The suggested default is 3 combined ×
5 Fog attempts; Task 12 owns the final values and the manifest record.

Attempt seeds come from `deriveAttemptSeeds(master, c, f)`:

- attempt 0 is exactly `deriveSeeds()`;
- attempt n > 0 uses the named streams `combined-retry:<n>` (32 hex
  characters) and `fog-retry:<n>` (uint32 LE);
- the Fog seed depends only on the Fog attempt.

### Open items added by Task 11

(Status as of FogHost v1: 5 measured; 6 resolved; 7 measured; 8 resolved. See
"FogHost v1 implementation".)

5. **`11810310` and other events edited on both sides** fail with
   `FOG_MERGE_CONFLICT` until a verified per-event rule exists, which needs
   the FogMod template diff. As a result, **boss randomization combined with
   Fog is unproven** until the host exists and the conflict set has been
   measured.
6. ~~It is unverified whether FogMod removes enemy parts from MSBs.~~
   Resolved: it does not (`tools/fog-host/vendor/UPSTREAM_PIN.md` §9).
7. The key-item retry rate is unmeasured. If combined placements often put
   key items outside annotated lots, the combined retry budget runs out.
   The remedy would be to constrain combined key-item locations when Fog is
   enabled, which is a product decision.
8. **Read 2026-09-28: the hypothesis below is wrong.** FogMod skips
   non-vanilla rows and re-points `NPCParamID` to clone rows; see
   `tools/fog-host/vendor/UPSTREAM_PIN.md` §9 for the facts and the
   pending decision. Original text: **FogMod's `scale` mechanism is unread.** The composition rule and
   invariants 1 and 3 assume that FogMod scales by editing NpcParam rows in
   place. If it instead creates tier rows and re-points each part's
   `NPCParamID`, invariant 1 fails on every scale-enabled run, and that is
   the desktop default (Fog on, `scaling: true`). This must be confirmed
   against the FogMod source when the host is built. The fallback is either
   to reject Fog `scale` together with combined scaling other than
   `vanilla`, or to make one mechanism the owner.

## FogHost v1 implementation

`tools/fog-host`, .NET 8, FogHost 0.1.0. Decisions: `docs/DECISIONS.md`, "FogHost v1".

**Differences from the design above**

- **FogMod pin `6e6dc78`.** `28711c3` cannot generate DS1R. The option default
  is `v4`, not `v5`, so `fogOptions` reads e.g. `boss lords scale v4 warp world <seed>`.
- **Host flow.** The host reimplements `Randomizer.Randomize`'s DS1 body:
  annotations, `Graph.Construct`, `ItemReader.FindItems`,
  `GraphConnector.Connect`, then the patched `GameDataWriter.Write`.
- **Deferred writes.** The patched writer defers every write through
  `FogHostHooks`:
  - `dryRun` runs the whole writer, including the EMEVD merge and the
    in-memory invariants, and writes nothing;
  - `write` executes the deferred writes only after the merge and the
    in-memory invariants pass, then re-reads the written files and checks
    the invariants again. SoulsIds swallows BND writer exceptions, so the
    re-read is needed.
- **No backups.** The writer makes no `.bak` files. The host also deletes
  any new `.bak` it finds.
- **`files` lists exactly what FogMod wrote:** 54 files for the pinned data
  (18 EMEVD, 17 MSB, GameParam, `menu.msgbnd`, 17 talk ESDs). FogMod reads
  but never writes the PTDE-era `m12_00_00_00.msb`.
- **Data root.** It must contain exactly the 59 files FogMod reads:
  - `dist/fog.txt`;
  - `dist/DS1R/{Layouts,event,map/MapStudio,script/talk}` and
    `param/GameParam/GameParam.parambnd.dcx`.

  They are SHA-256 verified on every run. `msg/` and `Names/` are not read.
  Any extra file in an enumerated directory is rejected. The backend takes the
  root from `DS1TR_FOG_DATA_ROOT`. `getFogPrerequisites` now receives the Fog
  language, because the read set includes `msg/<language>/menu.msgbnd.dcx`.
  Before this change a non-English run would have staged the wrong file.
- **Staging checks.** Staging must hold the whole read set, and the combined
  and base hashes must match. It must not overlap the data root or the base
  directory, and `logPath` must be outside it.
- **Preserved rows.** Preserved IDs must be non-vanilla rows present in the
  staged GameParam. Their `baseId` must be a vanilla row.
- **Invariant 2 method:**
  - `ItemLotParam` is compared cell by cell;
  - `ShopLineupParam`, `CharaInitParam` and `NpcThinkParam` are not loaded
    by FogMod (they have no layout), so their BND entries must be
    byte-identical.
- **Boss randomization + Fog** is rejected by the pipeline
  (`FOG_BOSS_RANDOMIZATION_UNSUPPORTED`) before any engine runs.

**Verification** (FogHost self-tests 22/22 with the data root; backend 108/108)

- Two-process determinism, dry-run immutability, `.bak` cleanup, boundary
  seeds, and data-root failures: missing, altered, extra, and CRLF-tolerant.
- Combined-row survival with scale on and off, and the merge rules.
- The backend adapter invoking the built host.

**Real-format proof** (`apps/backend/scripts/fogHostE2e.mjs`; temp reconstruction,
live install only read and unchanged)

- **Items + Fog: 7/7 seeds pass.** This includes activating and restoring the
  Fog package on the temp copy and a byte-identical rerun. One seed needed one
  combined retry (`FOG_UPSTREAM_INCOMPATIBLE`).
- **Regular enemies + Fog: 0/5.** Four seeds hit `FOG_MERGE_CONFLICT` on
  `m15_00_00_00` event `11505392`:
  - the combined engine removes one `2004[17]`;
  - FogMod's runtime boss-trigger edit rewrites the same event's `3[02]`;
  - FogMod's template leaves the event unchanged.

  The fifth seed exhausted all three combined attempts on key item
  `peculiar_doll` being outside the annotated lots.

**FogHost 0.2.0** (instruction-level merge, patch 6; 40-seed sweeps)

- Items + Fog: 40/40 seeds pass.
- Items + regular enemies + Fog: 0/40.
  - Every conflict is one of two events: `m15_00_00_00:11505392` (39 seeds)
    and `m16_00_00_00:11600400` (38 seeds). In both, the combined engine
    deletes an instruction inside a SKIP range without adjusting its count.
    That is a `DsrDataTool` bug; see `docs/DECISIONS.md`.
  - `m15_00_00_00:11500001` merges at instruction level.
  - Patch 6 removed 11 `FOG_ENGINE_FAILED` crashes (null area key in
    FogMod's scale pass).
- Key-item retry rate (a key item outside FogMod's annotated lots):
  - Items + Fog: 16.7% of combined attempts; 15% of seeds needed a retry.
  - With enemies: 14.9% of attempts; 12.5% of seeds.

  No seed exhausted the 3-attempt budget in these sweeps, but one earlier
  seed (`e2e-3`) did.

**After the DsrDataTool skip-count fix** (backend 0.16.1, 40-seed sweeps)

- Items + Fog: 40/40.
- Items + Enemies + Fog: 0/40. The combined output is now correct: skip checks
  pass 47/47. FogHost refuses two events under the unchanged rules:
  - `m15_00_00_00:11505392` (40 seeds), by rule 4: the combined engine changes
    SKIP 7 to 6;
  - `m16_00_00_00:11600400` (39 seeds), by rule 3: the corrected skip at base 2
    is adjacent to FogMod's edits at 0–1.

**FogHost 0.3.0** (derived skip adjustments, bridge placements fix; 40 seeds)

- Items + Enemies + Fog: **40/40**, with post-write invariants passing on
  all seeds.
- Instruction-level merges: `11505392` and `11500001` in 40 seeds,
  `11600400` in 39. No conflicts remain.
- Skip verification:
  - combined packages: 47/47;
  - final Fog packages against FogMod's templates: 0 mismatches in combined
    or merged events.
- 11 FogMod-only boss-trigger events have skip ranges changed by FogMod's
  own runtime rewrite. That is stock FogMod behavior, recorded in
  `docs/DECISIONS.md`, and fixed in 0.3.1 below.

**FogHost 0.3.1** (vendored FogMod patch 7; 40-seed sweeps)

- Before FogMod replaces a boss-trigger `3[02]` in place with several
  instructions, `SkipRanges.BeforeReplace` grows every enclosing skip by the
  net line change. It refuses control-flow targets, parameterized counts and
  overflow.
- All 11 events (`11015393`, `11205383`, `11215002/3/12/13`, `11405393`,
  `11415343/383`, `11505393`, `11515393`) now verify with 0 mismatches.
- Items + Enemies + Fog: 40/40. Items + Fog: 40/40. Neither had merge
  conflicts or skip mismatches, in combined packages or in final Fog
  packages checked against FogMod's templates.

**Open**

- Boss randomization + Fog is still rejected (its conflict set is
  unmeasured).
- The key-item retry budget is too small for enemies + Fog on some seeds.
- The boss conflict set (`11810310` and others) is still unmeasured, because
  boss randomization + Fog is rejected.

## Boss randomization + Fog (FogHost 0.5.0)

Supported since backend 0.17.0. Decision and exact rules: `docs/DECISIONS.md`, "Boss
randomization + Fog: a whitelisted boss-event overlay". Code:
`tools/fog-host/src/BossOverlay.cs`.

The 15 boss events edited by both engines, and how each is handled:

| Event | FogMod (control-flow base) | Combined mutations re-applied |
|---|---|---|
| `11005392`, `11415382` | host gate removed; boss trigger rewritten | health-bar name; AI on + re-plan after the bar |
| `11405392` | host gate removed; trigger rewritten | backread removal (skip 3 to 2); bar name; AI off, force animation, AI on, re-plan |
| `11515392` | host gate removed | backread removal; two bar names, each followed by AI on + re-plan |
| `11415342` | removes a whole conditional block (skip 8 to 3); trigger rewritten | backread removal inside the skip (3 to 2); bar name; AI on + re-plan |
| `11815382` | adds a start condition; removes object/SFX | `2004[30]` removal; bar name; AI on + re-plan |
| `11815394` | adds AI on after the bar | bar name; re-plan. **AI on already provided, not duplicated.** |
| `11810310` | removes objects/SFX, warp and force animation | 5 model-specific removals; warp + force animation **already removed by FogMod**; AI on after `Set Character Home`. The anchor moved past a FogMod-removed object command. |
| `11010000` | host gate removed | removal of `2004[05]`/`2004[01]`/`2004[09]`/`2004[15]` (skip 2 to 1) |
| `11210001` | disables two entities inside the skip | removal of both identical `2004[29]` backread lines |
| `11415373` | WAIT 1 frame inserted | `2004[28]` removal inside `1003[05]` (skip 2 to 1) |
| `11600001` | fade-outs removed; WAIT 10 to 1 frame | four `2004[05]` removals |
| `11700000`, `11815390`, `11810000` | event disabled or replaced with END / END IF | model-specific removals (in FogMod's dead code; nothing inserted) |

**Real-format verification** (Items + Enemies + Bosses + Fog, 40 seeds, live install
unchanged):

- 40/40 succeed, with the overlay applied to all 15 events in every seed;
- no merge conflicts;
- post-write invariants pass;
- skip checks: combined packages 50/50, final Fog packages 0 mismatches;
- key items fell outside annotated lots on 10 of 50 combined attempts: 9 seeds needed a
  combined retry, and none exhausted the budget.

Full proofs for seeds `bossfog-2`, `-17` and `-33` (manifest, hashes, byte-identical rerun,
activation and restore on a temp copy) all pass. Regressions: Items + Enemies + Fog 5/5 and
Items + Fog 5/5, clean.

## Second Gargoyle events (11015396 / 11015382): no FogHost overlay

Added with the legacy "Replace second Gargoyle" option (2026-10-05). Earlier notes called these two
events a FogMod rewrite outside the 15-event boss overlay. Reading FogMod and measuring real events
showed that was wrong: **FogMod makes no edit of its own to either event.**

- **Why.** `GameDataWriter` lists `11205382`, `11015382`, `11015396` (and five more) in
  `copyRandoEvents` with the comment "have no modifications in fog rando, so they can be copied over".
  For each file it sets `evt.Instructions = other.Instructions; evt.Parameters = other.Parameters`
  from the **game directory**, i.e. from the combined package. FogMod's own `dist/DS1R` template for
  these two events is instruction-for-instruction the vanilla form (opcodes and argument bytes).
- **Merge path.** For a vanilla event edited by the combined engine, rule 3 of `EmevdMerge` first checks
  `SameEvent(fog, combined)` ("Already identical") and takes it unchanged. Both events take this path
  today and are not listed under `instructionMerges` or `bossOverlays` in any sweep.
- **Rule for the code.** The existing 15-event boss overlay (`BossOverlay.BossEvents`) handles
  combined boss mutations *on top of FogMod's own boss-gate rewrites*. These two events need no such
  layer. They are deliberately **not** added to it, and a test pins the set to the original 15.

Semantic comparison (instruction data from real DS1R dumps; `bank[id]`):

**11015396**, the release of the second Bell Gargoyle body (entity 1010801); it has no SKIP, no
parameters, one condition (`4[02]`), no jumps; initialized once from event 0 (`2000[00]`, slot 0).

| # | Vanilla / FogMod template (A, C before copy) | Legacy template (B) | Combined output for a replaced body (B′ = D) |
|---|---|---|---|
| 0 | `1003[02]` end if flag 3 (multiplayer client) | kept | kept |
| 1 | `2004[01]` AI off | kept | kept |
| 2 | `2004[09]` standby anim 7000 | kept | removed (model-specific) |
| 3 | `2004[15]` invincible on | kept | kept |
| 4 | `2004[30]` hide health bar | kept | removed (portable-boss sanitization) |
| 5 | `4[02]` wait: 1010800 health ratio <= 0.6 | kept | kept |
| 6 | `2004[09]` clear standby | kept | removed |
| 7 | `2004[41]` model-specific (1010801, 1, 1012650) | **removed** | removed |
| 8 | `2003[18]` model-specific animation 7001 | **removed** | removed |
| 9 | `2004[15]` invincible off | kept | kept |
| 10 | `2004[01]` AI on | kept | kept |
| 11 | `2003[11]` boss bar, name 5350 | kept | kept, name rewritten to the new boss |
| - | - | - | plus the new boss's own wake-up instructions where it needs them (`2004[01]`, `2004[20]`, `2003[18]`) |

The legacy template (`ApplyGargoyle2Fix` loads it from `eventTemplates.dkscript` at pin `83f008d`)
is the vanilla event minus rows 7 and 8. The combined engine's generic replaced-entity edit removes
those two (and a few more standby/health-bar rows, as it does for every replaced boss) and keeps the
hold-then-release structure: AI off and invincible, wait for 60% health of 1010800, release, show bar.

**11015382**, the Taurus Demon intro (entity 1010700). The legacy tool applies its template (vanilla
minus the one model-specific `2003[18]`, entity 1010700, animation 9061) together with the Gargoyle
fix; DS1TR does not couple them. The combined engine edits it whenever the Taurus slot is replaced,
independent of the Gargoyle option: it removes the three standby rows, the health-bar row and the
`2003[18]`, and shortens the leading `1003[01]` SKIP from 2 to 1 so it still skips exactly the
following `1000[04]`. Output: 11 instructions instead of 16.

Fog's changes and the Gargoyle change do not overlap because Fog has none: nothing to commute, no
semantic anchor needed, no parameter layout to preserve (parameters: 0 on every side).

Verification (all on real-format data):

- Unit tests (`FogHost.Tests`, 74/74): both events pass through `EmevdMerge` unchanged without the
  overlay; the release event keeps its hold / 60% wait / release order; the overlay set is exactly
  the original 15; five divergent FogMod forms (added control flow, missing anchor, duplicate anchor,
  added parameter, changed threshold) are refused by the normal merge; vanilla forms merge to nothing;
  and a real FogMod run writes both legacy forms out unchanged.
- Proof run (generate, byte-identical rerun, activate, restore): the two events in the final Fog
  package are identical to the combined package's; all checks pass; the live install is untouched.
- Sweeps and `verify-skips`: see `docs/IMPLEMENTATION_STATUS.md`.

## Data root preparation by the application (2026-10-05)

The data root is no longer supplied by the user. `apps/backend/src/adapters/worldData.ts` assembles it in
`<state>/world-data/<id>` and the pipeline passes that folder as `fogDataRoot`; the request schema and FogHost's
verification are unchanged. 19 files (18 `.msb`, `GameParam.parambnd.dcx`) are copied from the verified pristine snapshot;
the other 40 (legacy profiles v1/v2 only) are FogMod data that is not bundled and, since 2026-12-08, never fetched: they are used only from an already present, hash-verified local cache. The per-file inventory, the comparison with a
clean installation and the redistribution decision are in `docs/FOG_DATA_PROVENANCE.md`. `DS1TR_FOG_DATA_ROOT` is a
developer override. FogHost and DsrDataTool are shipped as self-contained single-file executables (`docs/DESKTOP_PACKAGING.md`).

## Progression commands (FogHost project 0.6.0; Part H)

Two read-only commands next to `generate`, used by key placement (`docs/ITEM_PROGRESSION_MODEL.md`). They write no game data, take no request file and change nothing about `generate`; **`HostVersion` stays `0.5.0`**, so every generation profile still matches and only the project version (the file version of the executable) moves to 0.6.0.

* `FogHost progression-model --data-root <world data> --out <file>`: FogMod's graph built with every randomization option off (the vanilla world), written as `ds1tr-progression-model-1` JSON with deterministic bytes: areas, edges with FogMod's own condition tree, the key items with their vanilla area and tags, `LotLocations` (item lot row -> area), the optional areas and the prison rule. It names the FogMod commit and the SHA-256 of the annotation it was built from; the backend refuses a model of another annotation.
* `FogHost progression-check --data-root <world data> (--game <game tree> | --assign <key:area json> | --assign-many <json list>) --out <file>`: asks FogMod's own `GraphChecker` whether the world is completable and the prison can be left. `--game` reads the item lots **of a written package** with FogMod's own `ItemReader` (the same reader `generate` uses), so the answer is about the real lots; `--assign` and `--assign-many` take explicit key areas (used by `apps/backend/scripts/progressionDifferential.mjs` to compare the engine's evaluation with FogMod's on thousands of assignments).

Exit codes: 0 success, 2 usage, 4 a typed host error (`CODE: message` on stderr; the data root is verified against the pinned world data first, so another annotation is refused), 5 any other failure. The output file is written atomically.

## V5 post-boss physical-route validation (FogHost 0.7.2)

Compact V2 invokes the project-owned `BossProgressionValidator` after
FogMod's ordinary graph solver. For each boss-completion-gated destination,
the validator starts at the associated encounter with that completion state
set, allows the encounter's named exit entrance, and then traverses only fixed
physical edges. This prevents an unrelated randomized fog entrance from
standing in for an encounter's physical return route. The optional edge filter
in the vendored `GraphChecker` defaults to allowing every edge, so legacy and
non-V5 callers keep their prior behavior.

For Ceaseless, the lower Demon Ruins route is owned by main `demonruins` and
requires event `11410410`. There is no local edge between
`demonruins_ceaseless` and `demonruins_lava`. A seed that cannot leave the
encounter through its actual `o4961_0000` boundary and fixed routes fails with
retryable `FOG_SEED_UNSOLVABLE` at `solve-graph`; the backend may try the next
deterministic Fog seed. The exact reproduction and real-format evidence are
recorded in `docs/COMPACT_FULL_FOG_V3.md`.
