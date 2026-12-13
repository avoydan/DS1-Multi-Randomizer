# Nexus Mods page description

The text for the mod page of the Nexus edition (`docs/RELEASING.md`, section 5). The page is https://www.nexusmods.com/darksoulsremastered/mods/1621; the owner maintains it and decides the AI-usage tags, the permissions fields and the final wording. Keep it in step with the README and the release notes of the version; it states no claim they do not make. Written for Nexus Mods visitors who may not know the project; the text between the lines is the page.

---

# DS1 Multi Randomizer

Item, enemy, boss and Fog/world-transition randomization for Dark Souls Remastered in one Windows application: one configuration, one world.

## One Master Seed. One Seed Code. One World.

Separate randomizers each have their own seed and settings, so sharing a world means passing on all of them. DS1 Multi Randomizer uses **one Master Seed** for the whole world: items, enemies, bosses, and fog gates and world transitions. You do not generate, remember or share separate seeds for each of them.

**Share the whole world with one code.** A **Seed Code** contains the Master Seed, the complete generation settings (every enabled option of every randomizer) and the generator compatibility profile. Send it to another player: they import it and get the same randomized world, without recreating your configuration by hand. Ideal for community challenges, races and challenge runs. The same supported Seed Code gives the same world in every display language.

| Identifier | What it is |
| --- | --- |
| **Master Seed** | Controls the randomization of the entire world. |
| **Seed Code** | The Master Seed, the complete generation settings and the generator profile in one code: everything needed to reproduce the world. |
| **Seed Fingerprint** | A short, deterministic fingerprint of the Seed Code (`W-XXXX-XXXX`) for recognizing a world during play, streams and recordings. It cannot reconstruct a world on its own. |

A Seed Code is the whole world: in a race, share it when the race starts.

## What it does

- One interface for items, ordinary enemies, bosses and Fog/world transitions. The application runs the stages in the right order, validates the result and retries recoverable failures within defined limits. A world is offered for **Apply to game** only after every enabled stage succeeded.
- **Generate** works in a separate workspace and does not touch your game files. **Apply to game** changes the managed game files; **Restore original game** puts the original files back from the pristine snapshot the application keeps.
- Run history and presets, a Hint Sheet (item hints at three spoiler levels and the fog connections) and a local Spoiler Integrity indicator for challenge runs (not a proof and not anti-cheat).
- An optional, off-by-default **Challenge Overlay** (windowed or borderless windowed): a small card above the game window with the application name and version, the Spoiler Integrity status, the Full Seed Code or the Seed Fingerprint (your choice) and small tags for the randomizers active in the world (Items, Enemies, Bosses, Fog), in three layouts.
- 24 languages (AI-assisted translations, not all reviewed by native speakers).

## Requirements and safe use

- 64-bit Windows and your own installed copy of Dark Souls Remastered. No game files are included.
- Back up important saves. **Play offline** while randomized game data is active. Unofficial: not affiliated with FromSoftware or Bandai Namco Entertainment.
- No telemetry, account or automatic update check; no automatic outbound Internet connections during normal use.
- **The build is unsigned.** Windows SmartScreen or antivirus software may warn about it. Verify the SHA-256 in the file description before running it, and do not disable protection to run it.

## Credits and licence

Built on the work of other Dark Souls modders: the DSR Randomizer engine (kellernz1) for items, enemies and bosses, and FogMod (thefifthmatt) for fog gates and world transitions; the other projects it draws on are credited in the README and the third-party notices in the download. Licensed GPL-3.0-only; the source of each release is in the GitHub repository at its tag.
