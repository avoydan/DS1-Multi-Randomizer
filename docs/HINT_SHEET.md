# Hint sheet

Status labels: **AUTOMATED VERIFIED**, **STATICALLY VERIFIED**, **GAMEPLAY UNVERIFIED**, **PARTIAL**, **DEFERRED**, **UNSUPPORTED**.

A read-only report of where this world put things: **Items** (where the items went) and **World / Fog** (which fog gate leads where). **It never influences generation**: it is built from placement data the generator already wrote, after the world exists, and reading or exporting it changes nothing. Seed Code, generation profile (`ds1tr-gen-v7`), Fog topology, package and game files are the same with or without it (section 7).

Three kinds of spoiler-bearing material exist, and they are kept apart (section 9): the **Hint Sheet** (this document, what a person is meant to read), the **raw logs** (Diagnostics), and the **Solver Route** (internal QA only, `docs/INTERNAL_QA.md`). Reading the first two is recorded by **Spoiler Integrity** (section 8).

## 1. Where it is

* After a world exists (generated, applied, loaded from a Seed Code, regenerated): **… → View hints** next to the main buttons (secondary action, not a main button), and in each **Run history** row menu: *View hints*, *Export hints*. Apply is not needed. For an old entry whose hint data cannot be rebuilt the actions are disabled with a reason. The first time a world's hints are opened a confirmation asks first (section 8).
* The viewer is a dialog: header (Seed Code, generation profile, creation time), a collapsible **world settings** summary (items/enemies/bosses/fog on or off, key placement, item difficulty, soul items, Laundromat, enemy algorithm, in-game text language), the tabs **Items | World / Fog**, and **Export**. The Items tab has the **spoiler level** switch, a **search** and the sections; the World / Fog tab is section 7.
* The Run history menu no longer has *View spoiler file*: the raw combined spoiler is a Diagnostics artifact (section 9).

## 2. Spoiler levels (names exist only in the translation resources)

| Level | English / Polish | Shows | Does not show |
|---|---|---|---|
| `low` | Low spoilers / Mało spoilerów | only the important progression items (keys, Lordvessel, Lord Souls, race items), each with the **broad area** (the map-level area for a world pickup) or just the **kind of place** (a boss reward, an NPC gift, an enemy drop, a shop) | which slot (the clean-game item of a boss reward, gift, drop or shop slot), the item that lay there, map ids, the source, key names |
| `progression` | Progression / Progresja | **every progression item** (those plus the fog-tracked and other progression-critical items) with the **exact named place**: area and the item that lies there in the clean game for a world pickup; for a boss reward, NPC gift, enemy drop or shop slot, the slot named by the item it holds in the clean game | the clean-game source of the item, map ids |
| `full` | Full spoilers / Pełne spoilery | **every hintable placement**: destination, **source** (where it lay in the clean game), acquisition type, item category, progression marker, key name, the soul a transposed weapon was made from, map id | nothing is hidden |

Nothing is invented: the engine names a boss-reward, gift, drop or shop slot by the item that lies there in the clean game (it does not record the boss or the NPC), so those slots are described exactly that way ("the boss reward that holds Blighttown Key in the clean game"); and it records an area per *map* (e.g. "Undead Burg / Undead Parish", "Depths"), so a world pickup is named by that area plus the item that lay at the pickup in the clean game; Low spoilers is exactly that area (or only the kind of place for non-world acquisitions). No ambiguity is fabricated. Switching level is a **pure filter** (`filterHints`): no regeneration, the records are not touched (AUTOMATED VERIFIED: levels nest, Low leaks no owner/clean-game/map/key name, Full contains every record, the input is unchanged).

Sections: **Key items**, **Lordvessel and Lord Souls**, **Other progression items**, **Boss souls**, **Other items** (the last two only in Full).

## 3. Data

* `generation` writes **`hints.json`** once, next to the run (`<run folder>/hints.json`, **never inside the package**, which is hashed and applied to the game; the golden fixtures are unchanged). Built by `core/hintStore.ts` from `randomizer.json` (`placements`) via `core/hintData.ts` (`HintRecord`: item, kind, importance, original/randomized location, key name, transposedFrom, `placedAt`).
* `RunHistoryEntry.hintsPath` (additive) points at it; `hintsAvailable` is computed when the history is listed.
* **Old entries** (no `hintsPath`): rebuilt from the `randomizer.json` the run folder still holds (looked for only inside the run root); if it is gone, the hint sheet is unavailable and says so. Nothing is made up.
* Fog-only worlds (no combined stage) have no item placements: the sheet states that.
* `schemaVersion` 1 for `hints.json` (`ds1tr-hint-data`); the export (`ds1tr-hint-sheet`) is at 2 (it adds `fogConnections`, section 7, and changes nothing else); an unknown/newer schema is not guessed at.

## 4. Exports

Made in the interface with the **export language** you pick (current app language, English or Polski) at the level shown. Saved through a main-process save dialog (`file:save`); the renderer never chooses a path. Names: `DS1TR-<short-seed>-hints-<level>.<ext>` (`short-seed` = letters and digits only).

* **HTML** – one self-contained file: a `Content-Security-Policy` that allows nothing but inline style, **no script, no remote resource, no link, no network**; responsive (`viewport`), light/dark, printable (`@media print`), Seed Code, spoiler level, language, generation profile, creation time, the world settings, the sections; **every dynamic value is HTML-escaped** (`escapeHtml`; test with `<script>`, `&`, quotes, backticks and an `<img onerror>` in item names, areas, seed, profile, version).
* **TXT** – human readable top to bottom (headings, one `* item: where` line per hint, an indented "In the clean game: …" line in Full), not a JSON dump.
* **JSON** – `{ format: "ds1tr-hint-sheet", schemaVersion: 2, seedCode, generationProfile, spoilerLevel, language, createdAt, appVersion, settings, placements[], fogConnections }` with **stable, non-localized ids** (`world-pickup`, `boss-soul-weapon`, …). The placements are identical in English and Polish exports. `fogConnections` is `{ state: "available" | "disabled" | "unavailable" }` and, when available, `mode`, `scope`, `oneWayOnly`, `acceptedAttempt` and either `connections[]` or `areas[]` (ids and flags only, never a translated word). Version 2 only **adds** `fogConnections`; a reader of version 1 that ignores unknown keys still works.
* **Fog in HTML and TXT** – an extra section *World / Fog connections* in the view the person chose (connections or areas, scope, one-way filter), one `Source area / gate → Destination area / gate` line per connection (`↔` for a connection that can be crossed back), or the one-line reason when there is nothing to list.
* **Any export of hints is a reveal** (section 8): it asks first, and the world is SPOILED before the file is made.
* No game file, parameter table or copyrighted data is exported: only names of items/areas/bosses the generator already wrote, and counts.

## 5. Tests

`backend/src/core/hintSheet.test.mjs` (levels, sections, search, world summary, file names, exports in both languages with the real resources, HTML security and escaping, JSON schema, text readability), `hintStore.test.mjs` (persistence, damaged/foreign/newer files, old entries, run-root containment), `hintData.test.mjs`, `restoreCreateWorld.test.mjs`, `electron/saveFile.test.mjs` (safe names, accepted kinds).

## 6. Limits

* **PARTIAL:** "fog-tracked progression" is whatever the generator flagged `progression` (docs/FOG_ITEM_TRACKING.md); the hint sheet does not compute reachability.
* **GAMEPLAY UNVERIFIED:** that the statements match what a player finds in the game is the generator's contract (the same placements that become the spoiler log); the hint sheet adds no check of its own.
* **DEFERRED:** localized game-content names; hints for DLC toggles (not implemented in the product).

## 7. World / Fog connections

The second tab shows the **final accepted** Fog graph of the world: for each connection, the source area and gate and the destination area and gate (`Anorlondo Main / To Gaping Dragon → Depths Main / …`). It answers "where does this fog gate lead", nothing else.

* **Source of the data.** FogHost writes `fog-connections.json` next to its log in the attempt folder **after the generator accepted the graph** (after the Fog validators, before the game data is written; `tools/fog-host/src/FogConnections.cs`, `HostRunner.WriteFogConnections`). It is built from the graph object, **not parsed from `foghost.log`**, and only for the accepted attempt: a rejected attempt writes no file the application uses, so its connections never leak. The backend copies the accepted attempt's file to `<run folder>/fog-connections.json` with the Seed Code, profile, app version and attempt numbers (`core/fogConnectionsStore.ts`). It is **never inside the package**.
* **What a record holds**: `from` / `to` gate (`area`, `id`, `text`), `twoWay` (the same gate can be crossed back and that way is connected back; one record stands for both directions) and `fixed` (part of the fixed world, not shuffled). Nothing else: no route, cost, scaling, order, predecessor, reachability or witness, and **no key or boss condition** (tested: the file and every export are free of those words, and a record has exactly those four fields).
* **Views.** *Connections* (gate to gate) and *Area hints* (area to area only, the gates left out); a scope filter *Randomized* (default) / *Fixed* / *All*; a *One-way only* filter; a search that matches an area or a gate on **either side**. Technical ids appear only in an expandable *Technical* line of each connection and in the JSON export.
* **Old worlds.** A world generated before this version has no accepted-graph file; the sheet says "Fog connection data is not available for this older world." and offers nothing else. **Nothing is regenerated automatically** and nothing is guessed from `foghost.log`. *Regenerate files* creates the same world again, now with the file. A world made without Fog says "Fog/world-transition randomization was not enabled for this world." A Fog-only world has an empty Items tab (with the reason) and the whole content in World / Fog.
* **No effect on the world** (AUTOMATED VERIFIED: `FogConnectionsTest.cs`, `fogConnectionsStore.test.mjs`; golden verify, section 10). The file is a side product written outside the staging folder that becomes the package, from a graph that is already final; `ds1tr-gen-v7`, the Seed Code, the seed derivation, the retries, the Fog topology and the package digest are untouched. FogHost's reported version is unchanged because its output is.

## 8. Spoiler Integrity

An **application-level trust indicator** for challenge and race runs, not a cryptographic proof, DRM or anti-cheat. It answers "has anyone opened the spoilers of this world in this installation of the application", per **Seed Code**, and shows the answer honestly: it can be wrong (another machine, a copied file, deleting the application's data), it never claims a world is "proven spoiler-free", and it does not stop anyone from reading the files on their own disk.

* **Identity.** The full canonical Seed Code, whitespace removed and upper-cased. The same code is the same world: Regenerate files, Apply, Restore, an application restart, deleting the history entry and *Clear history* all leave the status alone.
* **Statuses.** `UNSPOILED` (the world was generated here and no spoiler of it was opened), `SPOILED` (a spoiler was opened; **permanent**, with `spoilerFirstViewedAt` in ISO UTC that never changes afterwards, the last view and the surface it was first opened through), `UNKNOWN` (see *Legacy and damaged ledger*). Shown as text, never colour alone: Run history rows get a badge (`UNSPOILED`, `SPOILED · first viewed <date>`, `UNKNOWN`), and *View settings* of a world has a *Spoiler integrity* block with the status, when and through what it was first opened, and what the status means.
* **The ledger.** `<state>/spoiler-integrity/spoiler-integrity.json` (`format: "ds1tr-spoiler-integrity"`, `schemaVersion: 1`), separate from the run history and the run folders, written atomically (temporary file, flush, rename) and serialized (`core/spoilerIntegrity.ts`). It is not part of a package, a Seed Code or a support bundle.
* **What opens a spoiler (and marks the world).** Hints of any level (items), World / Fog connections, the raw combined spoiler file, the FogHost log, and **any export of hints**. **What does not**: Run history itself, *View settings*, Generate / Apply / Restore / Regenerate, the Seed Code and the plan summary, the status checks, the normal Diagnostics view and the run manifest, a support bundle (it carries no spoiler data, section 9).
* **The confirmation flow.** Before the first reveal a dialog says "This will reveal information about this randomized world. Once revealed, this world will be permanently marked as Spoiled in DS1 Multi Randomizer. This cannot be undone from the application." with *Cancel* and *Reveal spoilers*. **No spoiler data is loaded or rendered behind it.** On *Reveal spoilers* the application first asks the backend to **record SPOILED** (`POST /api/spoiler/reveal`); **only after the record is on disk** does it ask for the data. If the record cannot be written, nothing is revealed and the dialog says so. A world that is already SPOILED opens straight away. A world with nothing to reveal (items and Fog both off) opens with no prompt and is not marked.
* **Enforced by the backend, not only by the dialog.** `/api/hints/get`, `/api/history/spoiler` and the artifact endpoint for the raw spoiler and the FogHost log answer `SPOILER_NOT_REVEALED` unless the world is SPOILED, so a request that skips the dialog gets nothing; `/api/spoiler/reveal` is the only place a world becomes SPOILED. A failed read is never read as "unspoiled".
* **Legacy and damaged ledger.** The first time this version starts, the ledger is created with **every world already in the history as `UNKNOWN`**: those worlds may have been read before and the application cannot tell. They are **never** promoted to UNSPOILED (not by regenerating, not by deleting the entry and generating the same code again); revealing one makes it SPOILED. A Seed Code the installation has not seen before becomes `UNSPOILED` at its first generation. If the ledger file is **unreadable** (an I/O error) every world is `UNKNOWN`, nothing is written and revealing is refused until it can be read; a **damaged or foreign** file is copied to `spoiler-integrity.json.damaged-<time>` and replaced by a *degraded* ledger in which the known worlds and every later one are `UNKNOWN`. A read error **never** resets anything to UNSPOILED. If the ledger is deleted by hand, the next start treats the worlds in the history as UNKNOWN again.
* **Per installation.** The record lives in this installation's data. The same Seed Code on another computer starts as UNSPOILED there; reading a spoiler shared by a friend, or a file on disk, is not seen. A Seed Code that this installation generated and removed from its history **before** this version existed cannot be told from a new one: no record of it is left, so it starts as UNSPOILED. A challenge organiser who needs more has to ask for a screen recording or the log of a run.
* **Challenge receipt: DEFERRED.** A signed, exportable "this world was not spoiled" receipt is not implemented: a statement the same installation signs for itself adds nothing a person cannot already read in the world's details.

## 9. Hint Sheet, raw logs, Solver Route

| Material | Where | Meaning |
|---|---|---|
| **Hint Sheet** (Items and World / Fog) | *View hints*, *Export hints* | what a person is meant to read; a reveal (section 8) |
| **Raw combined spoiler** (`spoiler.txt` of the engine), **FogHost log** (`foghost.log`), run manifest | *Diagnostics → Generation artifacts* of a world | technical artifacts for finding a problem; the first two are a reveal (the same confirmation, the same record) and are not in the regular Run history menu; the manifest is not |
| **Solver Route**, **Solver Witness**, route to Gwyn, the predecessor tree | internal QA builds only (`docs/INTERNAL_QA.md`) | **never public**: not rendered, not routed, not written and not in a support bundle in a public build; unchanged by this work |

* Diagnostics as a whole is **not** a spoiler and marks nothing; only opening the two artifacts that tell where things are asks first and records the reveal.
* The public Fog list (section 7) is not the Solver Route: it names the connections of the final graph and says nothing about how to reach the end.
* A support bundle contains no spoiler file and no ledger entry (`supportBundle.test.mjs`, `server.spoiler.integration.test.mjs`).
* **The manifest names where the keys went.** A real run manifest holds `keyPlacement.summary.keyAreas` (the area of every key item and Lord Soul). The manifest artifact, Diagnostics and the support bundle are therefore made from a copy without that field (`core/manifestRedaction.ts`, `docs/DIAGNOSTICS.md`); the file in the run folder and the package is the generator's and is not touched. What the application shows without the confirmation carries no placement; files on the person's own disk are theirs to read, so Spoiler Integrity is an indicator, not a lock.
* **The FogHost log of a public build** (`foghost.log`, checked on a real v7 world) holds host messages and no route listing; it is still offered only behind the reveal, because older profiles print connection lines in it (for example the v5 post-boss route event).

## 10. Tests

AUTOMATED VERIFIED: `tools/fog-host/tests/FogConnectionsTest.cs` (the sidecar is built from the final graph, unnamed in-map edges are left out, two-way once, order-independent, no forbidden word, written after the validators and not behind the internal QA switch), `fogConnectionsStore.test.mjs` (accepted attempt, rejected attempts ignored, run-level copy, old runs), `fogHints.test.mjs` (filters, search on either side, area hints), `spoilerIntegrity.test.mjs` (statuses, atomic writes, restart, legacy worlds, unreadable and damaged ledger, concurrent reveals, write failure refuses the reveal), `server.spoiler.integration.test.mjs` (no data before the reveal, restart, delete and *Clear history* keep SPOILED, the surfaces that must not mark do not, support bundle, no Solver Route in a public build), `hintSheet.test.mjs` (the Fog part of every export, escaping, no solver words, both languages), `apps/desktop/src/i18n/locales.test.mjs` and `tools/i18n/validate.mjs` (all 24 languages carry every new text). The golden verify (`node apps/backend/scripts/goldenCompatibility.mjs verify`) shows that the packages of every recorded world are unchanged.
