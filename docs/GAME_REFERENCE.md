# Original game files: references, restore point and trust

How the application knows that the files it saves as the restore point ("pristine snapshot") are the original game, and what it does when it cannot know. The authority is `apps/backend/src/core/gameState.ts` (`GameStateAuthority`, decision in `docs/DECISIONS.md`: "Verified pristine snapshot"); the matcher is `apps/backend/src/core/gameReference.ts`; the shared types are `packages/contracts/src/gameFiles.ts`. The card the person sees is "Original game files" in "Your game" (`apps/desktop/src/ui/GameFilesCard.tsx`).

## 1. Four separate facts

A correct SHA-256 of our own copy proves the copy, never that the game was original. The application therefore keeps these apart and never merges them into one "verified" flag:

| Fact | Values | Meaning |
|---|---|---|
| Provenance | `reference`, `user-confirmed`, `unverified` | Where the restore point comes from. |
| Copy integrity | `intact`, `damaged`, `unchecked` | Every stored copy still matches its recorded SHA-256 (checked by the full check, not on every state read). |
| Current file state | `known`, `known-modified`, `partial`, `new-build`, `unknown` | What is installed now, compared with the bundled references. |
| Generator compatibility | `supported`, `unsupported` | Whether the generators may use this game version. Only a `reference` restore point of a reference with `generationCompatible: true` is supported. A restore point the person confirmed never unlocks generation. |

`snapshotId` (SHA-256 of the executable and every stored file with its hash) is unchanged: the same content always gives the same id, so Seed Codes, world history and packages keep working across a re-save. A package is applicable only when its `pristineSnapshotId` equals the current snapshot's.

## 2. References

A reference is a JSON file in `apps/backend/data/game-references/` (shipped in the package as `runtime/apps/backend/data/game-references/`). It holds metadata only: the SHA-256 of the executable and of every file under the managed roots (`event`, `map/MapStudio`, `msg`, `param/GameParam`, `paramdef`, `script`, `sfx`), the Steam depot and manifest ids, aliases (Build IDs), the sources and the limits of the acquisition. No game file is shipped and nothing is read from the internet at run time.

- `id` is `dsr-` plus the first 12 hex characters of SHA-256 of `<exeSha256>\n` followed by the sorted `path:sha256` lines. The loader recomputes it and rejects a file whose id or managed roots do not match; a bad file is skipped and logged, never fatal.
- Several references may be present at once. A Steam Build ID is only an alias (it changes whenever any depot of the app changes); the identity is the content.
- `gameVersionLabel` is `null` on purpose: the executable's PE version resource is `1,0,0,0` and carries no usable version.
- Shipped: `dsr-55ea3c5bd887` (Steam Build ID 10943698, depots 570941 and 570943).

### Adding a reference

1. Take the files from an installation immediately after Steam "Verify integrity of game files", with no mod or randomizer file present (the application's own check shows no extra, missing or changed file).
2. Hash the executable and the managed files, cross-check them against the Steam depot manifests the client cached locally (names, sizes, SHA-1 where Steam lists it), and record the manifest ids and the sources.
3. Write the file with `generationCompatible: false` until the generators have been checked on that version; keep the previous reference.
4. Add a case to `gameReference.test.mjs` (matcher) and `gameStateTrust.test.mjs` (update path).

### Sources and limits of the shipped reference

- Source: one Steam installation after a Steam verification, cross-checked with the Valve depot manifests cached by the Steam client (6013 of 6013 files and 104 of 104 directories by name and size, 205 SHA-1 values equal, no mismatch). Files outside the managed roots were compared by name and size only.
- Earlier witnesses in the repository (the pinned executable hash in the QA telemetry tool, 19 map files and the game parameter archive pinned for the Fog host from an earlier clean install) are identical to it.
- The public listing confirms that depots 570941 and 570943 belong to app 570940. The two manifest ids could not be looked up publicly (the listing refuses automated requests), so they are not independently confirmed.
- One acquisition machine. The Valve SHA-1 values come from the local Steam cache and are not cryptographically authenticated by this project. This is a cross-check, not an independent certification, and the application never claims otherwise.
- The regional depot (570942) exists and its content is not covered: an installation with an unlisted installed depot is treated as `new-build` and needs the person's confirmation.

## 3. Recognition of the installed files

`matchInstallation` uses the executable hash, every managed-file hash and, when it is reliable, the local Steam app manifest (`appmanifest_570940.acf`: Build ID and the installed depot manifest ids; read only when the app is fully installed and the Build ID equals the target Build ID, otherwise ignored).

| Installed files | Result | What the application does |
|---|---|---|
| Equal a reference | `known` | Saves the restore point by itself (`reference`). |
| Steam says the same build, but files differ | `known-modified` | No override: verify in Steam first. |
| Steam names depot manifests no reference knows | `new-build` | Not a modified old version; a restore point only after confirmation, never supported for generation. |
| No Steam information, executable known, data differs | `known-modified` | No override. |
| Data equal to a reference, executable not known | `partial` | Not imported automatically; confirmation. |
| Anything else | `unknown` | Confirmation. |

Backup (`*.bak`) or temp files of other tools in the managed roots always refuse a restore point. A modified install without `.bak` files is no longer accepted silently.

## 4. Provenance levels and gates

- `reference`: the restore point equals a reference. Computed from the content, so restore points made by 1.0.0 and 1.1.0 are recognized with no migration and no write.
- `user-confirmed` (`provenance.json`): the person declared the files original after a fresh install or Steam verification. Nothing independent proves it.
- `unverified`: no trustworthy origin (an older snapshot that equals no reference). Generate and Apply stay closed until the person verifies it against a reference or confirms it consciously.
- Verdict `mismatch`: the restore point belongs to a known build but its files differ from the original. Generate, Apply and Restore are closed; the way out is a Steam verification and "Save original files again".

| Action | Closed when |
|---|---|
| Restore | verdict `mismatch`, game running, a half-finished snapshot replacement |
| Apply | `unverified`, `mismatch`, replacement problem |
| Generate | as Apply, and an unsupported game version |

Restore never writes older game files over a newer game version, also when the executable is unchanged: the Steam depot manifests recorded with the restore point are compared with the installed ones, and a change reads `version-changed` (the old "Restore recommended but refused" dead end is gone: the person is sent to "Original game files").

## 5. Saving the restore point again

"Save original files again" (`POST /api/game/recreate`, `GameStateAuthority.recreateSnapshot`) is one transaction:

1. The decision is made before copying (the candidate is hashed first and checked again after the copy: `GAME_CHANGED_DURING_SAVE`).
2. The candidate is built in `pristine.new/` and hash-verified; `snapshot.next.json` and `provenance.next.json` are written; `txn.json` records the phase (`building`, then `swapping`).
3. The swap is a list of idempotent steps with a persisted step counter: the previous generation moves to `archive/previous/` (one generation is kept), the candidate becomes `pristine/`, provenance and finally `snapshot.json` commit it.
4. After the swap the retired activation is reported to the application (`onActivationRetired`: the history marks the world as restored) and `txn.json` is removed.
5. Recovery runs under the state lock before any state read or mutation: `building` is discarded, `swapping` is rolled forward, an unreadable record blocks with `SNAPSHOT_INCONSISTENT`.

An `active` journal does not block a new restore point when it is stale: after a Steam verification the managed files equal the original. The rule counts the files whose current hash equals the package hash recorded in the journal: none means stale (the journal is retired and the history updated; a hash identical to vanilla never counts as applied), all means a world is applied (`ACTIVE_WORLD_PRESENT`), a mix means `GAME_STATE_AMBIGUOUS` with a repair instruction. World history, profiles, presets and Seed Codes are never touched.

The application never deletes extra files of other tools. The card lists changed, missing and extra files and tells the person to verify in Steam and delete the extra files by hand.

## 6. Interface

The card shows: the state chip (reference verified, confirmed by you, unverified, does not match, no restore point, copy damaged), the installed game (recognition, Steam Build ID, counts of matching, differing, missing and extra files), the restore point (source, reference id, Build ID, date, size), the copy integrity, whether the version equals the restore point's, whether the randomizers support it, and the buttons Check files, Restore original files, Verify in Steam and Save original files again.

"Verify in Steam" opens `steam://validate/570940` through one fixed IPC (`game:verify-in-steam`); the renderer cannot choose the URL. Starting it is never treated as a finished or successful verification: the files are compared again when the person presses Check files. A manual instruction is shown next to it. A restore point from files nobody can check needs a ticked "I confirm these files are original" and says so in the dialog; the application checks the other conditions itself (game closed, no world applied, no backup files of other tools).

## 7. State directory

The per-install state lives under `<state root>/installs/<sha256 of the lower-cased game path, first 16 hex>/` with `snapshot.json`, `pristine/`, `activation.json`, `provenance.json`, `txn.json` (only during a replacement), `archive/previous/` and the lock. The packaged application sets the state root to `state` inside its user data folder (`DS1TR_STATE_DIR`); the history lives in the same root. Uninstalling does not delete it.

Lost application data and a moved game are handled by the same recognition: a state without a snapshot never accepts modded files as original (it needs a reference match or the person's confirmation), and a moved vanilla game is recognized again.

## 8. Tests

`apps/backend/src/core/gameReference.test.mjs` (matcher, loader, shipped reference, Steam manifest parser) and `apps/backend/src/core/gameStateTrust.test.mjs` (clean install, modified without backup, missing and extra files, good and bad existing snapshot, active world, stale journal, lost app data, moved game, executable update, data-only update, unknown version, damaged copy, failed save, interrupted swap at each step, package compatibility). All run on synthetic data in a temporary folder; no real installation or snapshot is touched. The manual scenarios on a real installation are in `docs/RELEASE_GATE.md`.
