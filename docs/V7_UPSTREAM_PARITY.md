# V7: the Fog world model comes from the original FogMod, not from our reconstruction

Status: **implemented** as generation profile `ds1tr-gen-v7` (desktop 0.42.0, 2026-11-05). V7 is registered and is the profile for new worlds; V1-V6 are frozen and unchanged (goldens 68/68). The first host-side step (commit `c03887b`) added the `upstream-v7` annotation source; the owner then approved the distribution and item-model decisions (below) and the profile was registered, tested and sampled.

## Why

Gameplay confirmed that the Compact catalog contains player-traversal edges that FogMod does not have. The latest one: Seed `DS1TR1-06NWCQQ3-K2GXEE76-2RKED9N6-GR36D8RN-SSM8ACWM-58EE9B2F-B5PG6BHQ-8SNSMRAH-TC00004E-NW40`, Asylum fog to the Priscilla arena (boss side), then the modelled `paintedworld_priscilla -> anorlondo_main` fixed route: the jump kills the player.

## Phase 1: where the V6 (Compact v3) transitions come from

Measured by comparing the Compact v3 annotations (`FogCompactCatalogBuilder.BuildV3(...).CreateFreshCandidateAnnotations()`) with the pinned upstream `dist/fog.txt` (FogMod `6e6dc78`, SHA-256 `77a10b40...`). Both are `AnnotationData.Annotations`, so the comparison is row by row.

| | Upstream | V6 | A identical | B adapted | C/D project-made | E unknown |
|---|---|---|---|---|---|---|
| Areas | 131 | 131 | 131 (names and tags equal) | 0 | 0 | 0 |
| `Area.To` links | 85 | 183 | 5 | 24 | 154 (37 `ConnectCollision` only, 117 other) | 0 |
| Entrances | 109 | 99 | 45 | 33 (20 differ only in side flags/ids, 13 in Area/tags/conditions) | 21 (20 DLC township PvP doors, `o1309`) | 0 |
| Warps | 15 | 7 | 0 | 7 (3 flags only, 4 sides moved or flags removed) | 0 | 0 |
| **Transitions** | 209 | **289** | **50** | **64** | **175** | **0** |

So **17 percent of V6 transitions are upstream-identical, 39 percent come from upstream, 61 percent are our own reconstruction.** V6 also leaves out 55 of 85 upstream links, 31 of 109 entrances and 8 of 15 warps.

The 175 project-made transitions:

- 37 exist only because of a `ConnectCollision` anchor (`MapRoute` in `FogAnnotationPolicy`). 17 of them have an upstream Entrance or Warp joining the same two Areas, 20 have nothing upstream. Examples: `paintedworld_priscilla > anorlondo_main`, `firelink > catacombs_start`, `firelink > newlondo`, `blighttown_upper > parish_andre`, `dukes_* > anorlondo_start`, `sens_irongolem > anorlondo_start`.
- 117 are in-map adjacency inferred from the shared map: 41 are backed by an upstream Entrance/Warp between the same Areas, 20 are the reverse of an upstream link, 56 have no upstream counterpart (all in one map family). They include `blighttown_bell > blighttown_quelaag [blighttown_quelaag]`, the shape of the Quelaag back-entry defect.
- 21 Entrances are not in upstream.

Of the 24 adapted links, 8 dropped an upstream condition (`burg_upper > burg_upperresidence` and `burg_lower > burg_lowerresidence` lost `residence_key`, `dlc_hallway > dlc_gough` lost `crest_key AND dlc_artorias`, `dlc_township > dlc_townshiphidden` lost `cast_light`, `anorlondo_painting > anorlondo_chandelier` lost `anorlondo_rafters`, `newlondo_drakes > newlondo_drakesbeatrice` lost `newlondo_fourkings`, `dukes_library > dukes_crystalgolem` lost `darkroot`, `asylum_prebalcony > asylum_f2west` lost `undead_asylum_f2_west_key`) and most of the others lost the `drop`/`shortcut`/`door` tags upstream uses for routing.

### Why V6 diverged

Compact Fog was introduced to remove the dependency on FogMod's `dist` (59 files, FromSoftware-derived, supplied or downloaded by the user): it rebuilds the 58 inputs from the player's own DSR files and ships a project-authored catalog (`docs/COMPACT_FULL_FOG_V3.md`, DECISIONS "Compact Fog"). Without `fog.txt` there was nothing to say which map-to-map moves are real, so the catalog **inferred** them from `ConnectCollision`, map membership and adjacency. FogMod's own graph is deliberately sparse (85 links): the rest of the connectivity is in Entrances, Warps and `trivial` Areas that its checker does not require. The catalog made every Area required and filled the gaps with inferred links, and each inference is a place where the model can differ from the game.

## Phase 2: what upstream already encodes

All in `dist/fog.txt` (`AnnotationData.Annotations`) and in the vendored engine:

| Concern | Upstream structure |
|---|---|
| Areas, which are required | `Areas[].Name`, `Tags` (`trivial`, `optional`, `boss`) |
| In-map links, directionality | `Areas[].To[]` with `Cond`, `Tags` (`drop` one-way, `shortcut` bidirectional via `Graph.Construct`, `door`, `hard` glitched, `temp` ignored) |
| Fog gates, both sides | `Entrances[]` with `ASide`/`BSide` (`Area`, `Cond`, `Flag`, `TrapFlag`, `EntryFlag`, `BossTrigger`, `ExcludeIfRandomized`), `Tags` (`boss`, `pvp`, `major`, `world`, `door`, `lordvessel`, `unused`) |
| Doors and gates | `DoorCond`, `door` tag (one per unordered Area pair, `Graph.Construct`) |
| Scripted transports | `Warps[]` with `ASide.WarpFlag`/`Cutscene`/`Cond`, `BSide.BeforeWarpFlag`/`DestinationMap`, tags `unique` (connected by the connector's UNPAIRED silo), `norandom`, `unused` |
| Progression conditions | `KeyItems[]` and `LotLocations` (`ItemReader` reads the staged lots), `Cond` expressions parsed by `ParseExpr`, `Option lords/lordvessel` handling in `Graph.Construct` |
| Solver | `GraphConnector.Connect` (bounded tries by seed offset) and `GraphChecker.Check` |

Nothing is rewritten: the vendored `Graph`, `GraphConnector`, `GraphChecker`, `ItemReader` and `GameDataWriter` run on the unmodified annotations (the project's changes to them are inert for non-Compact sources, `vendor/UPSTREAM_PIN.md`).

## Phase 3: architecture

```
dist/fog.txt (pinned, hash-verified)  ->  FogMod Graph / Connector / Checker   (physical semantics, unchanged)
Items randomizer's ItemLotParam       ->  ItemReader                            (where each key item is)
FogHost `upstream-v7` adapter         ->  start-reachability check, solver witness with provenance, events merge
```

Implemented in FogHost (HostVersion stays `0.7.3`: `upstream-v7` is its own annotation source, so no earlier profile's allow-list changes):

- `HostRequest.UpstreamV7Annotations = "upstream-v7"`: accepted request source; the fingerprint is the SHA-256 of `fog.txt`, and the host refuses any other file.
- `HostRunner`: loads `dist/fog.txt` unchanged, requires the full verified data root, **skips every Compact event reconstruction** (the upstream writer works on upstream data, as `0.5.0` did: its hook was only `merge.Merge`), runs the start-reachability search with the witness observer.
- `SolverWitness`: every transition carries `source` (`upstream-fogmod`); a key item the Items randomizer moved out of its upstream Area is `project-combined-overlay`; `project-verified-route` exists for future use and is never produced. The route text prints `SOURCE:` / `LOCATION SOURCE:` lines.

The combined Items randomizer is the one legitimate place where the project adds logic: the physical route and its condition names stay upstream; only the Area of the item changes (`ItemReader` already reads the staged lots), and the witness says so.

## Priscilla

- V6: Painted World exit modelled as the fixed route `paintedworld_priscilla > anorlondo_main` from `ConnectCollision h0041B0_0000`, unconditional. The upstream warp 1512500 was kept but its A side was moved to `paintedworld` and its `WarpFlag 5302` removed.
- V7: no in-map link leaves the arena. The only way out is the upstream unique warp `1512500` (A side `paintedworld_priscilla`, `WarpFlag 5302`, B side `anorlondo_painting`), which the connector joins like any unpaired exit (`VerifyPriscillaExitIsTheUpstreamWarp`).

## Results

FogHost tests: 192 passed, 0 failed (182 before, 10 new in `UpstreamV7Test.cs`):

- the graph FogMod builds from `fog.txt` equals the topology derived independently from the file's rows (with and without glitched logic): every link present, no invented in-map edge, every Entrance on its sides' Areas, every Warp exiting on its A side and entering on its B side, unique warps unpaired;
- historical regressions on the V7 graph: Asylum (no unconditional hallway exit, no `ConnectCollision` link), Quelaag (no in-map link into or out of the arena, `o4950_0000` carries the boss trigger), Gaping (`o1420_0000` is a Depths wall, the arena is entered by `o1400_0000` only, plus the hard drop when glitched logic is on), Priscilla (above);
- witness: deterministic bytes on every connection for the historical seeds and a sample, every transition `upstream-fogmod`, none project-verified, no fixed route out of the Priscilla arena;
- transition inventory under the default Triple options: **182 transitions** (69 in-map links, 102 entrances, 11 warps): **149 direct upstream, 33 upstream plus combined-mode condition overlay** (conditions naming a key item), **0 project-specific verified, 0 unsupported**.

Raw-seed acceptance with FogMod's own connector, upstream annotations, Triple Fog options (`world boss warp lords scale`), vanilla item lots, seeds 1-300: **299 accepted, 1 exhausted (seed 180, "Couldn't solve seed"), 0 rejected by the start-reachability search.** The connector's internal tries per accepted seed ranged from 1 to 28 (median 8).

## Distribution and upstream data policy (owner decision 2026-11-05)

V7 works **offline in both the GitHub and the Nexus distribution**: install the application, have a valid Dark Souls Remastered installation, and V7 works. No legacy FogMod cache, no earlier V1/V2 run, no runtime download, and the Nexus build stays offline, updater-free and network-disabled. (Proof: a first V7 generation on an empty state folder built the data set from the installed game alone; `upstreamV7.test.mjs` prepares a data set with a fetcher that fails if it is ever called.)

Classification of the 59 files FogMod reads (`docs/FOG_DATA_PROVENANCE.md`):

| Files | Provenance | V7 handling |
|---|---|---|
| `dist/fog.txt` | A: directly authored upstream metadata, Apache-2.0 verified | **bundled**, unmodified (`tools/fog-host/upstream/`, hash-pinned) |
| 4 layouts, 18+1 event files, 17 talk scripts | B: derived from game data / scope unclear | **rebuilt locally** from the installed game by the existing offline reconstructors |
| 18 maps + `GameParam` | C: game data | **copied** from the verified pristine snapshot |

Bundled redistributable files: `tools/fog-host/upstream/fog.txt` (+ `PROVENANCE.md`, `.gitattributes`). Locally rebuilt/read from DSR: the other 58 inputs (19 copied from the game, 39 rebuilt). Unclear or unresolved: none that is bundled; the equivalence of 73 rebuilt talk scripts to upstream is **not proven** (see "Open items").

The local rebuild is the file-level reconstruction that the Compact profiles already use, and it is not Compact's physical model: measured against the upstream originals it reproduces all 1281 events instruction for instruction (id, bank/id/arguments, parameters; only the parameter record order and the byte serialization differ), and V7 does not run any Compact event reconstruction, catalog, 64-entrance or 7-warp assumption, `ConnectCollision` or `Area.To` inference.

## Item model

V7 uses the full upstream item model: `KeyItems` (27, of which 25 constrain placement) and `LotLocations` (440 lots), read from `fog.txt` at run time by `FogHost upstream-projection` and handed to the combined engine as its tracked items (`trackedItemsFromUpstreamProjection`). The Compact "required 9" projection is not used. The frozen legacy snapshot (profiles v1/v2) is checked to be equal to this projection (`upstreamV7.test.mjs`), so `fog-item-tracking-v1` could only ever have been a transport of the same data; V7 does not use it. The Items randomizer places progression items; FogMod's own `ItemReader` then finds where each key item ended up in the staged lots, and the solver uses that Area for the unchanged upstream requirement. The witness marks such an item `project-combined-overlay`. The physical route, the key identities, upstream directionality and upstream warp semantics are never touched.

## Registration and identity

- Profile `ds1tr-gen-v7`: annotation source `upstream-v7`, item tracking `upstream-fog-item-tracking-v7`, host `0.7.3` (schema 3), seed derivation, retry bounds, combined engine and roaming-boss policies as V6.
- World data identity `82f7a04c33a2e42c` = SHA-256 of (profile, upstream data version, local reconstruction version `ds1tr-local-fog-data-v1`, pinned commit, every file hash). The profile also pins the `fog.txt` hash `77a10b40...`; a different `fog.txt`, data set, host or engine refuses the run (`checkProfileComponents`).
- Seed Codes name the profile, so a V7 Seed Code replays V7 and a V6 code replays V6.

## Results

- **Raw Fog** (FogMod's own connector, upstream annotations, Triple Fog options, vanilla item lots, seeds 1-300): 299 accepted, 1 exhausted (seed 180, the connector's "Couldn't solve seed"), 0 rejected by the start-reachability search. Unchanged; one connector exhaustion is not treated as a defect and retry semantics are not changed to reach 300.
- **Triple, 100 master seeds** (`v7-triple-1` to `v7-triple-100`, the real combined pipeline: Items ON, Enemies/Bosses ON, Fog ON, V7 defaults, glitched logic OFF): **100 accepted, 100 on the first combined and Fog attempt, 0 pipeline retries, 0 exhausted, 0 failures.** (FogMod's connector makes its own internal tries inside the first Fog attempt, from 1 to 28 on the raw seeds; they are not pipeline retries.)
- **Goldens:** all 68 cases pass (65 existing, unchanged, none re-recorded; 3 new V7: Triple defaults, Fog alone, shuffled progression items with Lord Souls).
- **Gate** (`gate-v7`): typecheck clean; backend 646 tests (645 passed, 0 failed, 1 skipped); desktop 150 (148 passed, 0 failed, 2 skipped, apart from the release-verifier test that checks the previously built package and passes on a fresh build); FogHost 194/194; golden verify PASS.
- **Priscilla** (V7 equivalent of the owner's hard-lock): raw Fog seeds 140, 243, 265 have the Asylum hallway paired with the boss side of Priscilla's fog. In all three the only way the solver leaves the arena is the upstream unique warp `1512500` (`WarpFlag 5302` preserved, source `upstream-fogmod`), and no in-map link leaves the arena. No gameplay proof is claimed: the owner has to play it.

## Fog runtime parity (2026-11-05, overnight)

**Why.** Gameplay showed a Fog gate that the V7 witness called traversable but that did not let the player through. The suspicion was that the runtime files V7 writes are not what original FogMod writes.

**The original pipeline (traced).** FogMod's `GameDataWriter.Write(options, annotations, graph, gameDirectory, DS1R)` is the only thing that produces the Fog runtime: from `fog.txt`, the connected graph and its `dist` it writes
- the common event (`common.emevd`): one `InitializeEvent(5700, mode, ...)` per Entrance (mode 0 action-driven warp, 1 vanilla door or PvP gate, 2 flag-driven warp, 3 fixed world gate; the warp dispatcher event `5700` itself, and `5690/8900/8901/8950/8960` are inputs from `dist`), the boss-fog and boss-trigger rewrites in the map events, the player and region parts of the map MSBs, the scaled `GameParam`, and the Fog texts (`15000280-283`) into `msg/<language>/menu.msgbnd`;
- the talk archives: **copied unchanged** from `dist/DS1R/script/talk`.
Everything the writer reads from `dist/DS1R` (event archives, talk archives, layouts) is the FogMod author's edited game data. No FogMod code derives those files from a pristine game: they are inputs, not products. V7 runs the vendored writer unchanged and rebuilds those inputs on the player's machine, as before (39 files: 18 event archives, 17 talk archives, 4 layouts).

**What was different, and the fix (V7 only; Compact profiles untouched).** Measured against the original files, the previous V7 rebuild had every event instruction right (1281 of 1281) and 73 talk scripts whose state machines matched but whose bytes did not. The remaining differences were all packaging of the author's tool:
1. event placement and parameter order: the rebuild appended the author's added events to the end of six archives, upstream puts them next to a neighbour (21 anchors, event identifiers only), and the author's tool writes parameter records by (source byte, instruction) where the project builders wrote them by instruction;
2. talk scripts: the author's compiler writes no script name, writes the constant-true condition as `41 A1` (2336 conditions; the rebuild wrote an int32 token), and writes every use of a condition or command out (the game's own scripts share entries and SoulsFormats' writer stores a shared entry once).
`reconstruct-compact-data --upstream-layout` (V7 only) now applies exactly these four rules. Result against FogMod's own `dist`: all 18 event archives have the same events in the same order with the same instructions and parameter order; all 178 talk scripts are byte-identical; the 17 talk archives are byte-identical after the DCX layer. The only remaining difference of the rebuilt inputs is the DCX compression of the talk archives (a different deflate encoder than the author's 2019 environment); FogMod copies the archive through, and the decompressed bytes are equal.

**Parity harness** (historical: `apps/backend/scripts/fogRuntimeParity.mjs` was removed in 1.0.0 together with profile `ds1tr-gen-v2` and the frozen FogHost 0.5.0 it compared against; the result below is the recorded outcome). Same master seed, Fog-only settings, so the same Fog seed and options: A is profile `ds1tr-gen-v2` (the frozen original generator, FogHost 0.5.0 on FogMod's real `dist`), B is `ds1tr-gen-v7`. Every written file is compared.

| Fog-owned output | files compared | byte-identical | identical after DCX | different |
|---|---|---|---|---|
| events | 90 | 90 | 90 | 0 |
| talk / ESD | 85 | 0 | 85 | 0 |
| maps | 90 | 90 | 90 | 0 |
| params (`GameParam`) | 5 | 5 | 5 | 0 |
| messages (`menu.msgbnd`) | 5 | 5 | 5 | 0 |
| **total** | **275** | **190** | **275** | **0** |

(5 seeds: 3 with the default Triple Fog options, 2 with the PvP, Lordvessel gates on; the same Fog seed and the same attempts in A and B every time.) A direct run of both generators on the Fog seed of the owner's QA world (`2842915877`, explicit seed and options): events 18/18 and maps 17/17 byte-identical, messages 1/1 and params 1/1 byte-identical, talk 17/17 identical after DCX, **0 differences**. Before the fix the same comparison showed 6 event archives and 17 talk archives different.

**The gate `o2920_0000` ("Between Gough's stairway and Artorias").** In the QA world it is a fixed PvP fog (`dlc_hallway` to `dlc_postartorias`). Its runtime is the event-5700 mode-1 initializer in the common event 0 (`InitializeEvent(5700, mode 1, m12_01, 1211986, 1211987)`), which FogMod's writer emits for every non-randomized PvP gate; in the original generator's output and in V7's output this instruction is **byte-identical**, and so is every other file (above). So the gate's runtime is original FogMod's. What the player saw is what that runtime does:
- the text id `15000281` is FogMod's own message "Sealed in New Londo Ruins" (`GameDataWriter`), shown by event 5700 mode 2 when the destination side of a flag-driven warp has an `EntryFlag` that is not set (in `fog.txt` only the lower New Londo sides `o6605_0000` and `o6606_0000`, flag `11600100`); FogMod writes it into `msg/<fog.language>/menu.msgbnd` only, so up to 1.2.0 a game language other than the Seed Code's `fog.language` made the game print `?ActionEventInfo? ID: 15000281` instead of the text (from 1.2.1 FogHost adds FogMod's four texts to the other game languages; `docs/GENERATION_COMPATIBILITY.md`);
- mode 1 (this gate) contains no prompt at all: it only maintains the gate object according to the multiplayer state.
So a prompt with that id comes from an entry-blocked warp (a randomized gate whose far side is a sealed New Londo side), not from the mode-1 PvP wiring of `o2920_0000`; it could not be reproduced here because the broken run was not available. **This is a structural statement: no gameplay result is claimed.** The remaining owner action is to check the in-game language against the Seed Code's Fog language and to note which side the gate leads to.

**Overlays.** The combined engine's item and enemy output is merged into the Fog staging before the writer runs (FogHost's `EmevdMerge`, the same merge the original-generator profile uses); Skill Issue Mode and the manifests are added after Fog. The harness above has no combined files; the Triple goldens (V7 fixtures) exercise the merge, and V1/V2 (original generator with the same merge) are unchanged.

**Distribution.** Bundled: only `tools/fog-host/upstream/fog.txt` (+ provenance note). Never bundled: any event, talk, layout, map or `GameParam` file, original or modified; the rebuilt inputs are generated locally into the application cache and nothing is downloaded (Nexus included).

## Open items

1. **Talk archive compression.** The 17 rebuilt talk archives are identical to FogMod's after DCX decompression, not as compressed bytes (a different deflate encoder). FogMod copies them unchanged and the game reads the decompressed content.
2. **Item lots in the witness.** For V7 the route says "no lot (default area)" for an item because the witness's lot lookup reads the Compact lot table; the Area is correct, the lot id is not shown.
3. **The broken gate run.** The run in which the owner saw `?ActionEventInfo? ID: 15000281` was not available; the statements above were made from the QA world and the harness. Nothing was played in the game.

## Appendix: how the pinned FogMod consumes the annotation fields

Source-level audit of the pinned FogMod (`6e6dc78`) as called by FogHost, kept as reference for the annotation fields of `fog.txt` (merged from the former `V7_UPSTREAM_PARITY.md`; the 2026-10 reconstruction log is in Git history). Provenance categories A to D follow `docs/FOG_DATA_PROVENANCE.md`.


| Field | Consumer and runtime effect | Required / optional | Provenance for a replacement |
|---|---|---|---|
| `Areas` | `Graph.Construct` creates graph nodes keyed by `Area.Name`, reads `Area.Tags` and `Area.ScalingBase`, and builds static edges from `Area.To`. `GraphChecker` treats `optional` areas specially; `GraphConnector` reads `boss`/`optional`; `trivial` changes node cost. | Required; non-empty and all referenced area IDs must resolve. | Logical subdivisions, classification/tags, static adjacency and scaling policy are project-owned semantics. Names/positions alone do not define these relationships. |
| `Area.Name` | Stable graph key; referenced by conditions, key items, entrances, costs, enemy groups, lot locations and starts. | Required and unique. | Project-owned stable ID. |
| `Area.ScalingBase` | Copied into graph nodes when scaling-distance diagnostics are requested; `GraphChecker` delays visiting an area until its base is reached. | Optional per area; required only for areas whose scaling is gated. | Project-owned scaling relationship, validated against area IDs. |
| `Area.To[]` | Adds static graph exits/entries. Each `Side.Area` names the other area; `Cond` gates traversal; tags `temp`, `hard`, `shortcut` alter construction. | Optional per area; each target area must exist. | Project-owned topology and conditions. These are semantic rules, not directly derivable from map geometry. |
| `Area.Tags` | `optional`, `boss`, and `trivial` change reachability acceptance, balancing, and graph node cost. | Optional syntactically; the consumed classifications must be explicit. | Project-owned policy. Other tokens have no current DS1 consumer. |
| `KeyItems` | `Graph.Construct` creates item nodes; `ItemReader.FindItems` locates key items in ItemLot rows, assigns areas, and computes the item hash; progression commands emit the model and run reachability checks. Backend `fogItemRules` separately uses the item IDs and required/random-only classification. | Required for progression; IDs/names must be unique and area references valid. | Item type/ID and ItemLot rows can be validated/derived from pristine GameParam. Logical name, default area, and classification are project-owned policy. |
| `Item.Name` | Graph item key, explanation output and deterministic item-hash input. | Required and unique. | Project-owned stable semantic ID. |
| `Item.ID` | Matched against ItemLot entries as normalized `category:itemId`. | Required; must match the pinned lot category convention and DSR rows. | Derived/validated from pristine GameParam; the curated subset is policy. |
| `Item.Area` | Fallback for `randomonly` entries, expected/default area for item hashing, and progression-model baseline. | Required for every item currently in the catalog. | Project-owned baseline placement/classification; validate against area IDs. |
| `Item.Tags` | `randomonly` permits the item to be absent from scanned lots and excludes it from the randomized-item hash; `hard` allows a missing item when hard mode is off. Backend reads the required/random-only intent. | Optional syntactically; consumed tags must be explicit. | Project-owned progression policy. Unconsumed tags should be omitted. |
| `Warps` | `Graph.Construct` adds paired warp edges. `GameDataWriter` maps fixed/randomized warp destinations, cutscene regions, player destinations and warp events. | Required collection; every active warp has two sides; unused entries may be intentionally incomplete. | Object/region/map IDs and cutscene references should be verified from pristine MSB/EMEVD. Pairing, eligibility, direction, and exceptions are project-owned semantics. |
| `Entrance.Name` | Edge identity, ignore-pair key, event labels, and duplicate detection. For ordinary non-door entrances it is also the source MSB object lookup key; warp names are not object lookups. | Required for active entrances; IDs must be unique by edge name. | Object names derive from MSB; entrance identity and grouping are catalog policy. |
| `Entrance.ID` | Selects the gate object by name-derived event placement/warp ID; generated event arguments use this ID and `ID + 1`. | Required for active entrances/warps; must be valid and collision-free. | Derive/check against DSR entities and event conventions. |
| `Entrance.Area` | Names the map passed to writer lookup for the entrance object, default destination map, and generated warp event; `kiln` has a special fixed-entrance rule. | Required for active entrances; must resolve to a known Fog map key. | Map relationship is DSR-verifiable; whether an entrance is assigned to a logical area is project policy. |
| `Entrance.Text` | Diagnostic dump text and generated MSB region names. It does not participate in graph or warp decisions. | Optional for mechanics; retained only for legible generated region metadata/diagnostics. | Project-owned display text. |
| `Entrance.Comment` | No read in the pinned DS1 runtime or host. | Unused. | Do not recreate. |
| `Entrance.DoorCond` | Parsed by `Graph.Construct` for fixed door traversal requirements. | Optional; required for a door when a condition is needed. | Project-owned condition semantics, validated against area/item IDs. |
| `Entrance.ASide`, `Entrance.BSide` | Define graph endpoints and, for active entrances/warps, the two generated actions/destinations. | Required for active two-sided entrances and warps; one-sided non-door entrances are supported. | Project-owned side semantics with numeric references checked against DSR. |
| `Entrance.Tags` | For ordinary entrances, `unused`, `door`, `lordvessel`, `world`, `boss`, `pvp`, and `major` determine eligibility, fixed behavior and event mode. For warps, `unused`, `norandom`, and `unique` affect graph pairing and output. The `minor` option is selected from `pvp` without a `minor` annotation tag. | Optional syntactically; every behavior-affecting classification must be explicit. | Project-owned classification policy. Unconsumed tokens are excluded by collection. |
| `Side.Area` | Graph endpoint and key used for boss-trigger association. | Required for every used side; must resolve to an area ID. | Project-owned mapping to logical area. |
| `Side.Cond` | Graph traversal requirement, parsed into area/item expressions. | Optional; all names in an expression must resolve. | Project-owned progression semantics. |
| `Side.Flag`, `TrapFlag`, `EntryFlag`, `BeforeWarpFlag`, `WarpFlag` | On ordinary entrances, written into generated warp event arguments for exit, trap, entry, pre-warp and warp-trigger behavior. Not read on `Warps`. | Optional when zero; required for entrances needing those vanilla event gates. | Numeric flags should be derived/verified from DSR EMEVD; assignment to a side is project-owned. |
| `Side.BossTrigger`, `BossTriggerArea` | On ordinary entrances, adds/associates boss start trigger regions and their geometry with generated entrance actions. Not read on `Warps`. | Optional; when geometry is supplied the trigger must match the unique area trigger. | Trigger IDs/regions from EMEVD/MSB where possible; association and custom geometry are project-owned exceptions. |
| `Side.Cutscene` | On `Warps`, selects a cutscene target for the destination. Ordinary entrances do not use this field. | Optional; required for cutscene-based warps. | Derive/verify from DSR event/map data. |
| `Side.CustomWarp` | On ordinary entrances, selects a curated map position rather than computing a point beside the entrance. Not read on `Warps`. | Optional. | Project-owned exception keyed to stable entrance IDs; coordinate must be checked against pristine MSB. |
| `Side.CustomActionWidth` | On ordinary entrances, overrides generated action-region width; zero selects the default width. Not read on `Warps`. | Optional. | Project-owned geometry tuning. |
| `Side.ActionRegion` | On ordinary entrances, reuses an existing MSB region instead of creating an action region. Not read on `Warps`. | Optional; nonzero values must exist in the destination map used by the side. | Derive/verify against pristine MSB. |
| `Side.ExcludeIfRandomized` | Suppresses a side when the named entrance is randomized, avoiding unwarpable transitions. | Optional; referenced entrance must exist. | Project-owned relationship, validated against entrance IDs. |
| `Side.DestinationMap` | Overrides the entrance map for generated action/warp placement. | Optional; must resolve to a supported map key. | Map IDs derive from DSR; cross-map placement is project-owned. |
| `Side.Col` | Read only under a literal `if (false && colDesc != null)` experiment in `GameDataWriter`; has no current runtime effect. | Unused in the pinned active path. | Do not recreate unless the experiment is deliberately re-enabled in a separate reviewed change. |
| `Side.Tags` | For `Area.To`, `temp`, `hard`, and `shortcut` alter graph construction. For entrance sides, `dnofts` affects door conditions, `higher` adjusts ordinary entrance warp height, and `player` selects a warp destination; `temp` skips an A-side warp edge. Other combinations have no active effect in the pinned DS1 path. | Optional syntactically; consumed tags must be explicit for the section and side position where read. | Project-owned classifications. |
| `CustomStarts` | `GraphConnector` selects one by seed when random-start is enabled. `GameDataWriter` resolves its respawn against the spawn-point and region records. | Required when random start is enabled; list must be non-empty and all references valid. | Respawn/map/region references derive from pristine MSB. Eligibility, stable ID, display label, progression exceptions, and logical start area are project-owned. |
| `CustomStart.Name` | Copied to the selected start object and used by `GameDataWriter` in the in-game `Return to …` message (FMG entry 15000280). | Required for a legible return message. | Project `DisplayName`; it is separate from the typed catalog ID. Labels are project-owned presentation text. |
| `CustomStart.Area` | Sets the graph start area used for reachability. | Required; must resolve. | Project-owned logical mapping. |
| `CustomStart.Respawn` | Parsed as map key plus spawn-point entity ID; map spawn and referenced region must exist. | Required for every selectable start. | Derived and validated from pristine MSB. |
| `DefaultCost` | `GraphConnector` sorts costs, aligns them to randomized visit order, and computes per-area HP/damage scaling ratios. | Required for every area that should receive authored scaling; missing entries use default ratio 1. | Balancing policy, not a game fact. Can be changed only with generation equivalence evidence. |
| `Enemies` | `GameDataWriter` maps map/collision groups to logical areas when applying enemy scaling. `Includes` resolves collisions shared by enemies in different logical areas. | Required when scaling is enabled; at least one default mapping per used map; collision mapping can be absent for a map only if no scaling entity needs it. | Map/collision/enemy names derive from pristine MSB; assignment of logical area and include precedence are project policy. |
| `Enemies.Col` | One token sets a map default; two tokens select a map/collision override. | Required; must use a supported map and valid collision for specific overrides. | Game IDs derive from MSB; mapping is project-owned. |
| `Enemies.Area` | Selects the logical area whose scaling ratio is applied. | Required; must resolve. | Project-owned policy. |
| `Enemies.Includes` | Matches specific MSB enemy part names to one of multiple mappings for a shared collision. | Optional; only needed for collisions with ambiguous logical-area assignment. | Part names derive from MSB; the selected group is project-owned. |
| `LotLocations` | `ItemReader` scans listed ItemLot IDs and their contiguous rows to locate key items; backend uses the same lot-start mapping for ownership/tracking rules. | Required for every annotated lot family used to discover a tracked item; lot IDs must exist or be intentionally skippable and all areas must resolve. | Lot rows/IDs derive from GameParam; selecting a start row and assigning it to an area is project-owned. |
| `DefaultFlagCols` | Maps map/collision pairs to boss flags; `GameDataWriter` assigns negative play-region IDs and creates corresponding event handling. | Optional per collision; required only for collisions whose play region is tied to a boss flag. The `firelink_h0017B2_0000` reference row is shadowed by an earlier special-case branch before dictionary lookup and has no active effect. | Collision identity derives from MSB. Event flags may derive from EMEVD; association to a collision is project policy and must be tested. |
| `Options` / `ConfigAnnotation` (`Opt`, `TrueOpt`) | `Annotations.Options` is not read in the active DS1 host path. `ConfigAnnotation.UpdateOptions` exists but has no caller in the pinned source/host. | Unused. | Do not recreate. |
| Runtime-only fields (`Taggable.TagList`, `Entrance.IsFixed`, `Side.Expr`, `Side.Warp`) | Constructed/derived during graph setup and output generation; not source annotation data. | Computed at runtime. | Keep out of the source catalog; calculate in the existing Fog pipeline. |

## Architecture consequence

The replacement needs only the active semantic projection above. A single C# provider should compose typed project-owned policy with facts read from the verified pristine DSR root, validate all references, and adapt the result into a **fresh** `AnnotationData.Annotations` object per run. The adapter keeps the proven Graph/GameDataWriter code in place while removing YAML as the runtime architecture. Facts must not be inferred from the randomized staging directory.

The model's input order is part of the compatibility contract wherever FogMod iterates a list before seeded shuffles or chooses an indexed custom start. `Areas`, their `To` lists, `KeyItems`, entrance/warp lists, `CustomStarts`, and lot ranges must preserve authored order. Do not alphabetically sort lists merely to produce a canonical hash. The catalog fingerprint should use a versioned canonical encoding that preserves behavioral order, float values, conditions, tags and null/default distinctions; only sets proven unordered may be normalized.

The development oracle currently contains 131 areas, 27 key items, 15 warps, 109 entrances, 16 custom starts, 127 default costs, 392 enemy scaling rules, 440 lot starts and 108 default collision flags. These are scope measurements only, not values copied into the project model. They show why the production provider must combine game-derived indexing with compact authored policy instead of serializing the YAML as a new literal blob.

The audit exposes two existing non-FogMod consumers that also need migration before offline generation can be claimed: backend `fogItemRules.ts` parses `KeyItems` and `LotLocations` from `fog.txt`, and backend progression-model validation binds to the file's SHA-256. The upstream downloader remains in place until the new catalog has passed the reference comparison and cold-offline gates.

The same provider should expose a small versioned host projection for the backend's tracked item IDs, required flags and lot starts. This avoids a second copy of those rules in TypeScript and makes them available before combined item generation. Progression-model cache identity must move from the legacy annotation file digest to the catalog profile/fingerprint as one coordinated producer/consumer change; the old file digest must not be reused as the new catalog identity.

The fact index retains each `ItemLotParam` row and its non-empty item slots, plus every positive value in all five MSB treasure slots. It exposes slot 1 separately because the pinned SoulsFormats reader documents that only the first slot appears functional; it keeps slots 2-5 as audit facts and never uses them to derive item locations. Against the byte-verified clean map and GameParam set, the index finds 534 positive slot-1 references: 421 resolve to `ItemLotParam`, while 113 distinct IDs have no matching row. Nine positive values occur in slots 2-5. A development-only check confirms that none of those 113 unmatched IDs is in the pinned Fog oracle's active `LotLocations`; the reference reader therefore does not use them for item discovery, and they are not candidates for the project-owned item-location model. Production fact reading does not load the oracle. These orphan map facts remain preserved for audit and outside the consumed annotation model. In the verified QA copy, the geometric index retains 3,755 regions (2,123 Point, 1,191 Box, 177 Cylinder and 264 Sphere) and resolves unique part transforms for 427 of 558 treasure events and 407 of 534 slot-1 ItemLot references.

`FogDsrFacts.Read` can also take the clean DSR game directory and read item display names from its English FMG tables. This is used to identify item IDs from game facts rather than copying `KeyItems.ID` values; the real-data test confirms that goods `3:384` resolves to “Peculiar Doll”. Enemy facts now retain pristine MSB world transforms; a development audit uses them with spawn-region, boss-event, and nearby gate-object facts for area-boundary review. The fact reader still does not assign items to logical areas; that is project policy and requires the area/lot provider.

### Limits of this table

- This audit identifies what the current code reads; it is not proof that every read is used for every option profile.
- `GameDataWriter` contains an intentionally disabled collision-connect experiment (`Side.Col`); that field is excluded from the active catalog contract.
- Textual YAML parity is not a target. The comparer must normalize only active behavior fields and separately classify project-owned policy differences.
- No annotation field is considered complete until its provenance has category A, B, or C and its references validate against pristine DSR; unresolved category D values block release.

## Implemented validation foundation

`tools/fog-host/src/FogDsrFacts.cs` reads and verifies the supported external data root, then indexes the 17 pristine map files and pristine GameParam. It records object/entity IDs and transforms, collision play-region data, enemy parts and parameter IDs, region IDs, transforms and shape dimensions for Point, Box, Cylinder and Sphere regions, spawn-point references, treasure-part transforms and treasure-to-ItemLot references, the four item parameter tables, and ItemLot rows and contents. `FogDsrFacts.Validate` can check a typed catalog's area maps, entrance objects/action regions, warp destination entities, starts, enemy/collision references, lot IDs, and item IDs. `FogDsrFactsTest` verifies the index against the local QA data and validates a synthetic catalog built from indexed game facts, including rejection of a nonexistent start and synthetic entrance/warp sides whose project area omits the endpoint map. The development-only `tools/fog-reconstruction/AnnotationSemanticComparer.cs` reports category hashes and marks unreviewed differences unresolved. Its synthetic tests pass, but it has not been run against a complete project policy. This does **not** validate the reference annotations or a complete project policy: those references remain unverified until the project-owned catalog is authored and wired into the host.

`FogAnnotationPolicyResolver` now supplies two small fact-backed projections: key-item policy resolves a semantic item name plus English DSR name/category to a unique GameParam ID, and custom-start policy resolves a map plus spawn-region name to one unique spawn-point ID. Both keep authored order and fail on missing or ambiguous facts. A project-owned 16-entry custom-start policy now resolves named DSR spawn regions and validates as a partial catalog. Its location set, order, and owning area IDs match the development oracle exactly. All 16 start areas are declared as graph nodes and their spawn maps validate against pristine MSB facts. Six start-area records have complete consumed fields; ten still have unresolved static links. All 16 area tag and scaling-base fields now match the comparison reference. The Lost Izalith pre-lava `trivial` tag is a project rule anchored to the pristine spawn region, boss-defeat enemy, boss-room entrance region, and post-encounter wall objects; the reference is used only to confirm field parity. The provider is still not wired into production; complete key-item and lot-location policies are also missing. A fact-backed enemy-scaling resolver validates authored collision areas and included enemy names against pristine MSB facts and reports unassigned collision groups, but no complete enemy policy has been authored. A development-only comparison found 286 map/collision groups among treasure sources: 273 map to one reference area, 11 map to multiple areas and 2 have no reference-area annotation. These counts guide authored exceptions; the values were not added to production policy. A development-only query matched all 108 `DefaultFlagCols` entries to DSR collisions, but none of the boss flags equal the source `PlayRegionID` or `DisableBonfireEntityID`; all 108 source play-region IDs are below 10, so those MSB fields alone do not derive the flag association. `FogDsrFacts` now indexes direct positive `SetEventFlag` writes from the verified per-map and common EMEVD archives; the shared Darkroot MSB resolves to its owning `m12_00_00_00` event archive. Direct map-archive `SetEventFlag` scanning found same-map writers for 25/27 raw map/flag pairs (106/108 collision rows). The `firelink/h0017B2_0000` row uses sentinel `69696968` but is shadowed by the writer special case, leaving 25/26 active pairs (106/107 active rows) with same-map writers. `asylum/h0016B1` → `11810900` has no literal `SetEventFlag` writer. The clean-source trace links its collision enemy to `HandleBossDefeat` event `11810900`; common event 0 passes that ID to event 970, whose mapped conditions read the parameter as an event flag before its item-lot award instructions. This association is implemented and tested as project policy; see the C classification below. The dev-only spatial index supports box, cylinder, sphere and point containment for authored area-region analysis; geometric containment alone does not assign a game object to a Fog logical area. In the verified QA copy, a report covered 543 positive treasure slots: 412 have part transforms, 216 positioned references match no region volume, 72 match multiple regions, and one reference matches 10 regions; the remaining 124 positioned references each match one region. This confirms that region volumes are useful candidates but cannot replace authored per-area policy.

## Measurable annotation inventory (2026-10-12)

Counts below use the pinned oracle only to establish category totals and to compare semantics. `Derived` counts entries whose game-identity facts are currently resolved from pristine DSR; `Project policy` counts entries with an authored semantic rule; `Unused` counts reference entries proven not to affect the active DS1 path; `Unresolved` counts entries with at least one active consumed field still open. Columns can overlap because one entry may have a resolved game anchor while its policy is unresolved.

| Category | Total | Derived | Project policy | Unused | Unresolved |
|---|---:|---:|---:|---:|---:|
| Areas | 131 | 40 | 131 | 0 | 98 |
| CustomStarts | 16 | 16 | 16 | 0 | 0 |
| Entrances | 109 | 2 | 2 | 0 | 109 |
| Warps | 15 | 0 | 0 | 0 | 15 |
| KeyItems | 27 | 0 | 0 | 0 | 27 |
| LotLocations | 440 | 0 | 0 | 0 | 440 |
| DefaultFlagCols | 108 | 108 | 1 | 1 | 106 |
| Enemies | 392 | 0 | 0 | 0 | 392 |
| DefaultCost | 127 | 0 | 0 | 0 | 127 |
| Options | 11 | 0 | 0 | 11 | 0 |

### Current canonical difference classification

`E` means the consumed behavior is equivalent, `R` is a representation-only difference, `B` changes behavior, and `U` still needs a semantic decision. Areas and CustomStarts have current per-entry audit classes; the other category rows remain inventory classifications and have not been compared against a complete project catalog. The combined fixed-profile transition graph is reported separately below. The one unused `DefaultFlagCols` sentinel is excluded from these four classes; `Options` is `E` because the pinned runtime does not read any of its 11 rows.

| Category | R | E | B | U |
|---|---:|---:|---:|---:|
| Areas | 31 | 0 | 0 | 100 |
| CustomStarts | 2 | 14 | 0 | 0 |
| Entrances | 0 | 0 | 0 | 109 |
| Warps | 0 | 0 | 0 | 15 |
| KeyItems | 0 | 0 | 0 | 27 |
| LotLocations | 0 | 0 | 0 | 440 |
| DefaultFlagCols | 0 | 1 | 0 | 106 |
| Enemies | 0 | 0 | 0 | 392 |
| DefaultCost | 0 | 0 | 0 | 127 |
| Options | 0 | 11 | 0 | 0 |

The 2026-10-13 development-only DefaultFlagCols candidate audit independently derived 22 unique collision/flag candidates from same-collision boss event flow and same-map negative PlayRegion event anchors, then compared them with the oracle: 19 E, 3 candidate-only B, and 88 active U; one Firelink sentinel is unused. This is candidate evidence, not 19 newly committed runtime policies: the project catalog still contains only its previously authored flag policy, and the 3 behavior-different candidates remain unresolved.

The per-entry Area audit currently reports 33 complete records and 98 unresolved records. It classifies 31 as R and 100 as U: 98 have unresolved Area fields, while two complete Pinwheel-area records await comparison through their shared Entrance boundary. The dedicated whole-category comparer has not run against a complete project catalog. The combined fixed-default/fixed-hard graph comparison reports B in both profiles, with route gaps described in the current checkpoint note below.

Custom-start source locations, authored order, and logical-area assignments now match 16/16 reference rows. Every spawn point resolves by its named pristine MSB region, and all 16 project start areas exist as graph nodes with the corresponding source map. In FogMod, the selected area's graph traversal begins at the start area, and the resolved DSR spawn point supplies the runtime respawn position. There are no per-start event or flag prerequisites. One area-specific progression rule is explicit: starting at the Depths bonfire sets ObjAct entity `11000120`'s ObjActParamID to `-1`, bypassing its entry-key requirement; the other 15 starts keep the normal requirement. This matches the existing FogMod writer behavior. FogMod also uses a start display name in its in-game `Return to …` message; the project adapter now supplies that label instead of dropping it. Two project labels clarify the Anor Londo building start and expand Painted World to Painted World of Ariamis; these are text-only representation differences (R), while IDs, areas, respawns, and order remain exact. CustomStarts comparison by entry: E=14, R=2, B=0, U=0. The catalog fingerprint includes display labels and the Depths exception; catalog profile, consumed-fingerprint, and comparison-report formats are now v2 because `CustomStart.Name` is consumed. The start category is closed; within `Areas`, six start nodes have complete consumed records, all 16 tags and scaling-base states match, and 16 static links across ten start nodes remain unresolved.

For `DefaultFlagCols`, all 108 map/collision identities resolve against pristine DSR; one Firelink sentinel row is shadowed by an earlier special case and is counted as unused. Of the 107 active associations, 106 have a same-map direct flag writer, which is correlation rather than proof that the collision-to-flag assignment is derivable. The Asylum association is now a project-policy resolution; 106 active associations remain unresolved. `Options` has 11 informational entries and is not read by the pinned runtime.

**Pristine EMEVD source correction (2026-10-12):** `FogDsrFacts.Read` now distinguishes the verified Fog reference from a clean game install. When `DS1TR_PRISTINE_DSR_ROOT` is supplied, all 17 map files and `GameParam.parambnd.dcx` must match the pinned fact source byte-for-byte, while EMEVD facts are read from that clean game directory. Without it, the exposed source is `VerifiedFogReference`, not pristine. The prior direct-writer investigation had read FogMod-modified EMEVD and is superseded by the clean-source results.

The `asylum/h0016B1` → `11810900` association is classified **C (project-owned semantic rule)**. In clean DSR, event `11810900` contains `HandleBossDefeat` for an enemy on collision `h0016B1`; common event 0 passes `11810900` to common event 970, whose parameter mapping feeds event-flag conditions. The project rule resolves a collision only when its DSR enemy entity, `HandleBossDefeat` event ID, and common-event flag-read all agree. No literal `SetEventFlag(11810900, ...)` is present; the rule records the game’s boss-completion association without claiming a literal script write.

The area graph remains the active priority. The latest area catalog audit reports 33 complete project-owned Area records, 98 unresolved records, 40 with resolved DSR identity facts, and explicit project tag policy for all 131 nodes. Its per-area comparison is R=31/E=0/B=0/U=100; U includes two complete Pinwheel-area records whose combined Entrance behavior is still open. A separate combined fixed-profile graph audit reports B for both fixed-default (288 reference routes, 4 project routes) and fixed-hard (300 reference routes, 6 project routes), with no node differences or unlinked named endpoints. That combined result is the current topology gap; it is not a populated-category equivalence claim. The area audit still emits counts only and does not expose or import reference edge targets or conditions.

The current combined transition inventory is 2 authored static routes, 3 evidence-backed Entrance candidates (2 Entrance DTO policies and the Pinwheel physical-boundary candidate), 0 Warp policies, 23 no-static Area dispositions, 104 unresolved Area transition-owner dispositions, and 0 duplicate project physical owners. Entrances remain category-incomplete: 109 reference-scope records, no full-category comparison, two project-owned key-door DTOs whose key-item policy is open, and one Pinwheel boundary whose consumed Entrance fields are open. Warps remain 0/15 authored. KeyItems and LotLocations have not started as complete catalogs; a required item referenced by the Blighttown door does not count as a complete KeyItems catalog entry. The reference comparison is not used as a source of project endpoint or condition values.

Pristine Darkroot facts separate two nearby boundary candidates. Action region `1202500` is placed on key-gate object `o2908_0000` (entity `1201986`). Map event 0 initializes the paired `11200100`/`11200110` interaction scripts; the second script also references a distinct gate object (`1201990`, region `1202501`). In clean event `11200100`, instruction `3[4]` checks Goods `3:2002`, Crest of Artorias. The paired action in event `11200110` resolves to region `1202500`. Project policy now assigns the fixed Crest gate from `darkroot` into `darkroot_forest` to a two-sided `FIXED_KEY_DOOR` Entrance and verifies that FogMod constructs the key-gated edge. This does not resolve the separate static Area relation owned by `darkroot`. Event `11200090` is another distinct boundary: it consumes CP1 regions `1202600`/`1202601` and uses paired player short-warps. Its logical Area endpoints remain open.

A focused pristine-MSB pass covered the other start maps with unresolved area links. It found paired boss/fog-wall regions in Depths and Sen's Fortress; a temple-door activation pair plus fog-wall candidates in Demon Ruins; a shortcut-door warp-point pair and CP2 wall in Painted World; a CP1 wall in Tomb of the Giants; prison-door and CP2 regions in Duke's Archives; and seven name-marked candidates across the DLC map. The audit now reports region dimensions/yaw and nearby-object yaw to help trace boundaries. These 74 candidate regions across seven maps are evidence anchors only: they are not assumed to be the 16 static graph links, and none has been assigned a project-area endpoint. The remaining start-area links still require independent logical-area endpoint classification.

Clean event-reference tracing rules out several marker hits as direct area-edge evidence: Demon Ruins regions `1412200`/`1412201` feed action checks in events `11410340`/`11410341`; Duke's Archives region `1702410` is used by prison-state events `11700530`/`11700532`; Painted World region `1102090` participates in short-warp event `11100030`. These establish local event behavior but do not identify the logical areas on either side. Event-backed interaction behavior and static graph adjacency therefore remain separate classifications.

The Demon Ruins start anchors also confirm why the categories must stay separate. `demonruins_izalithprelava` spawns at `(227.5,-383.5,89.5)`; the Centipede Demon (`HandleBossDefeat` event `11410901`) is at `(204.0,-383.7,51.5)`, and its post-boss wall object is `o4970_0000` / entity `1411986`. Event `11415380` tests the same boss flag and runs the wall's action/animation path. The pre-lava connector is independently tagged `trivial`, but this boss-gate evidence alone cannot be counted as its static `Area.To` link because it may instead be an `Entrance`. Its one comparison-only link count therefore remains unresolved until the static relation is independently identified.

The development-only transition-name audit now indexes 249 candidate regions across the 17 verified maps (including `darkroot` 47, `parish` 48 and `anorlondo` 34). Its name filter intentionally catches fog-wall, action-region, gate, door, and navmesh labels; these are candidate evidence with known false positives, not 249 graph boundaries. No topology is generated from proximity or Japanese labels alone.

The typed model now separates project `FogAreaId` values from `FogModAreaName` projection keys and rejects empty or duplicate mappings. The projection resolves area references consistently in links and conditions, scaling bases, key items, starts, entrance/warp sides, default costs, enemy rules, and lot locations. Synthetic tests use intentionally different project IDs and engine names to guard this boundary. This is model infrastructure only; it has not been connected to production generation.

### Combined transition continuation (2026-10-12)

The project-owned fixed-key-door family now covers the Depths Blighttown-Key gate and the Darkroot Crest gate. The Darkroot entry is anchored to pristine object `o2908_0000` / entity `1201986`, key-check event `11200100`, and the event-parameter-resolved action region `1202500`; the project sides are `darkroot` and `darkroot_forest`. A clean-source test verifies the key identity and action anchor, and a real FogMod graph test checks fixed bidirectional edges with the Crest condition. The Darkroot static Area relation remains separate and unresolved.

The short-warp evidence reader was corrected to decode `IssueShortWarpRequest` as three aligned Int32 arguments at offsets 0, 4 and 8. The prior offset 5 fabricated large destination IDs. The regression fixture is grounded in pristine Sen's Fortress event `11500102`, whose player short-warp destination resolves to object `o5301_0000` / entity `1501011`. Across the current clean-data report, 62 unique player short-warp targets were indexed: 39 type-1, 23 type-0; 59 resolve to a unique MSB region/object, and three have destination ID 0. This is evidence for rule-family classification, not 62 authored Warp policies.

The combined project inventory currently contains 2 static Area routes, 3 Entrance boundary entries including the Pinwheel candidate, 0 authored Warps, 23 no-static-link Area dispositions and 104 unresolved Area dispositions; no physical owner duplicates were found. Phase 1 remains open, and Phase 2 has not started.

### Current area-link continuation (2026-10-12)

The independently authored Depths route `depths -> depths_gaping` is now a `hard` graph edge with no item condition, separate from the arena fog-gate Entrance. Its destination is verified against clean DSR `HandleBossDefeat` event `11000001` and MSB enemy part `c5260_0000`. The area audit compares the endpoint, condition, and consumed tags; it classifies the record as R because the reference also contains an unconsumed `drop` tag, which is omitted from project policy. Current Areas audit: 7 complete, 124 unresolved (`R=7/E=0/B=0/U=124`), with 59/59 authored area-tag identities matching.

`FogAreaLinkPolicy` now distinguishes ordinary `Static` routes from explicitly classified `CrossMapGlitch` routes during reconstruction. Static routes must stay within one verified map; a CrossMapGlitch route must actually cross maps, carry the consumed `hard` tag, and resolve both maps in pristine DSR. Same-map hard routes remain valid static links. Conditions are checked for valid operators and nonempty terms; area references must be known project IDs with verified maps, and key-item references must be present in resolved `FogKeyItem` records whose DSR game IDs exist. This policy-only classification is not projected to FogMod; physical transitions remain Entrances or Warps. The documented Purple Crystal wrong-warp is used only as a synthetic resolver fixture, not yet authored as a catalog edge. Race+ continues to filter its own hard-edge whitelist.

All 131 Area tag states now resolve under explicit special-tag rules plus an ordinary-progression default; the comparison reports 131/131 active tag sets matched. `ScalingBase` is intentionally unset in project data because the shipped FogHost option contract excludes FogMod's debug-only `scalingbase` and `dumpdist` switches. A real `Graph.Construct` test confirms that the upstream graph nodes ignore the field under the product's enabled scaling option. The area audit reports a scaling-base-only discrepancy as E for production behavior and includes the policy rationale per entry. The complete Area category remains open because 98 records still need a resolved topology or transition owner.

### Compact Area Warps continuation (2026-10-14)

This section supersedes the earlier development-only conclusion that the Area Warp pool was empty and that event `11210849` had an unresolved zero destination. A clean DSR EMEVD/MSB pass found 27 `PlayCutsceneAndWarpPlayer` event families, 62 player-target `IssueShortWarpRequest` instruction anchors, and one direct `WarpPlayer` event: 90 player-relocation anchors total. Exactly six are project-owned Area Warps; the remaining 84 are classified `NOT_RANDOMIZABLE`. The separate 261 actor/NPC short-warp anchors are excluded from the player count and remain non-randomizable.

The six project directions form three reciprocal connections: Firelink crow <-> Asylum, Anor Londo painting <-> Painted World, and Catacombs coffin <-> Tomb of the Giants coffin. Each uses a literal pristine `PlayCutsceneAndWarpPlayer` (`2002[4]`) cutscene, destination map, and destination region; each destination region resolves uniquely in the corresponding destination MSB. The records are projected through the existing `FogWarp` DTO. Area-Warp graph construction now connects all six edges; fixed-seed shuffle is deterministic.

Event `11210849` has no event parameters. Its caller `11210700` supplies an unused zero argument, while the direct `WarpPlayer` instruction has the nonzero literal destination `1218146` on `m12_01`. It is a same-map arena disband/system return and therefore `NOT_RANDOMIZABLE`. The prison event `11705100` only sets a respawn point and saves; it has no immediate player relocation.

FogHost verification now passes all 117 tests; all 14 graph profiles, 16 random starts, deterministic Warp shuffle, and a 1000-seed Warp/Lord-Soul progression stress pass. A real-generation preflight was attempted with candidate DTOs and clean DSR staging, but FogMod `GameDataWriter` stops before writing because its Anor Londo path unconditionally requires Entrance `o5869_0000`, absent from the Compact candidate. That Entrance-policy gap is outside this Warp-only change. Compact production projection and cold-offline generation therefore remain gated; runtime still consumes the existing `fog.txt` path.
