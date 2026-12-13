# DS1 Multi Randomizer

DS1 Multi Randomizer is a Windows desktop application that combines item, enemy and boss, and Fog/world-transition randomization for Dark Souls Remastered into one guided workflow.

**One application, one configuration, one world.** Instead of configuring and running separate randomizer workflows in sequence, you set up the whole world once, in a single interface. DS1 Multi Randomizer runs the required generation stages in the correct order, passes their results from one stage to the next, validates the generated data, and automatically retries recoverable generation failures within defined limits. A world is offered for **Apply to game** only after every enabled stage has completed successfully.

**Version 1.2.0 adds fog-gate connection hints, a record of whether you have looked at a world's spoilers, encrypted storage of the spoiler data on your computer, and an optional on-screen card for challenge runs** (1.2.1 is a text fix on top of it: the fog randomizer's own texts now exist in every game language; 1.1.0 brought the whole application to 24 languages; the first stable release was 1.0.0). DS1 Multi Randomizer runs locally on your own copy of the game and does not make automatic outbound Internet connections during normal runtime.

## One Master Seed. One Seed Code. One World.

With separate randomizers, every tool has its own seed and its own settings, and sharing a world means passing all of them on. DS1 Multi Randomizer uses **one Master Seed** for the whole randomized world: items, enemies, bosses, and Fog gates and world transitions. You do not generate, remember or share separate seeds for each of them (the application derives the ones its engines need internally, in a fixed way, and records them in the run).

**Share the whole world with one code.** A **Seed Code** contains the Master Seed, the complete generation settings (every enabled option of every randomizer) and the generator compatibility profile. Send it to another player: they import it into DS1 Multi Randomizer and get the same randomized world, without recreating your configuration by hand. That makes worlds easy to share for community challenges, races and challenge runs. The same supported Seed Code gives the same world in every display language. The application language, the overlay preferences and the local conveniences are not part of it. A code made by a newer version asks the other player to update, and a code of a generator profile that was retired cannot be regenerated (the application says so).

| Identifier | What it is |
| --- | --- |
| **Master Seed** | The seed that controls the randomization of the entire world. |
| **Seed Code** | The Master Seed, the complete generation settings and the generator profile in one code: everything needed to reproduce the world. |
| **Seed Fingerprint** | A short, deterministic fingerprint of the Seed Code (`W-XXXX-XXXX`), for recognizing a world at a glance during play, streams and recordings, for example on the optional Challenge Overlay. The same Seed Code always gives the same fingerprint. It is not a replacement for the Seed Code and cannot reconstruct a world on its own. |

A Seed Code is the whole world, so share it when you want the other player to have that world: in a race, only when the race starts.

## Download

[Download the latest release](https://github.com/avoydan/DS1-Multi-Randomizer/releases/latest) from GitHub. That page always shows the current version, with its files and its release notes.

- **Setup** (`DS1-Multi-Randomizer-X.Y.Z-Setup-x64.exe`, where `X.Y.Z` is the version): the installer and the recommended download. It installs for the current user and needs no administrator rights.
- **Portable** (`DS1-Multi-Randomizer-X.Y.Z-Portable-x64.exe`): a single executable that runs without installation. It extracts to a temporary folder each time it starts, which can trigger more antivirus warnings.

The SHA-256 of every file is in `SHA256SUMS.txt` on the release page. What changed in each version is in the release notes on that page and in [docs/release-notes](docs/release-notes/); earlier pre-1.0 builds were withdrawn and are not offered ([release history](docs/RELEASE_HISTORY.md)).

**Nexus Mods:** the mod's official page is [DS1 Multi Randomizer on Nexus Mods](https://www.nexusmods.com/darksoulsremastered/mods/1621). Files offered there are the Nexus edition: the same application, built by the author from the same source, with executables named `DS1-Multi-Randomizer-X.Y.Z-Nexus-Setup-x64.exe` and `DS1-Multi-Randomizer-X.Y.Z-Nexus-Portable-x64.exe`. They are not built by the GitHub release workflow, so `SHA256SUMS.txt` and the attestations described below cover the GitHub files only. The GitHub releases page and that Nexus Mods page are the only official download pages.

## What it does

- **One application, one configuration, one world.** Item, ordinary enemy, boss, and Fog/world-transition randomization are configured together in one interface, not as separate tools that you set up and chain by hand.
- **Automatic orchestration.** You do not need to know in which order the stages have to run or how to carry the result of one into the next: the application runs them in the right order, gives each stage what it needs from the previous one, and checks the result before going on.
- **Validation and bounded retries.** Recoverable generation failures are retried automatically within defined limits (deterministically, so the same Seed Code still gives the same world). If the limits are used up, generation ends with a clear failure message; a partially generated or invalid world is never presented as ready to apply.
- **One master seed, one Seed Code.** One master seed controls the whole world and one Seed Code reproduces it, as explained [above](#one-master-seed-one-seed-code-one-world).
- **A simple, guided interface.** Settings are grouped by purpose, with contextual help explaining what each randomizer option does and how it affects the generated game: click the **?** next to an option. **Advanced options** are there when you want more control.
- **Safe apply and restore.** **Generate** creates the world in a separate workspace and does not change your game files. **Apply to game** is the step that changes the managed game files, and **Restore original game** puts the original files back from the pristine snapshot the application keeps.
- **Run history and presets.** Earlier worlds stay in the run history: load one again from its Seed Code, regenerate its files where available, or apply it again. Settings can be saved as presets and exported or imported.
- **Hint Sheet.** A built-in hint sheet for the generated world: item hints with three spoiler levels (Low spoilers, Progression, Full spoilers) and the World / Fog connections (which fog gate leads where), with search, and export to HTML, TXT or JSON. It never influences generation. Opening spoilers asks first and records the world as Spoiled in the application, a simple trust indicator for challenge runs (not a proof and not anti-cheat). The spoiler data on disk is encrypted with a key of your Windows account.
- Speaks **24 languages** (English, Español, 简体中文, Português (Brasil), Türkçe, Deutsch, 한국어, Polski, Français, 繁體中文, Italiano, Українська, 日本語, Čeština, ไทย, Português (Portugal), Svenska, Suomi, Magyar, Norsk, Nederlands, Tiếng Việt, Română, Dansk). The language follows your Windows settings automatically (*Automatic*) and can be changed in the header selector at any time. The translations were produced with AI assistance and underwent semantic, terminology and UI validation; they have not all been reviewed by native speakers. Dark Souls names follow the official game localization where the game has one.

The **Your game** screen also has an optional, local **Skill Issue Mode** convenience. When enabled, it gives new characters an overpowered starting loadout for exploration. It is off by default, stays on this device, and does not change the randomized world or Seed Code.

## Requirements and safe use

- 64-bit Windows and your own installed copy of Dark Souls Remastered.
- No separate Node.js or .NET installation is needed for the packaged app.
- Back up important saves before using mods. The app edits managed game data only after **Apply to game**; use **Restore original game** to put back the pristine files.
- Play offline while randomized game data is active. The project is unofficial and is not affiliated with FromSoftware or Bandai Namco Entertainment.

## Verify a download

Each release includes `SHA256SUMS.txt` and a versioned release manifest. In PowerShell, calculate a file's hash with:

```powershell
Get-FileHash .\DS1-Multi-Randomizer-X.Y.Z-Setup-x64.exe -Algorithm SHA256
```

Replace `X.Y.Z` with the version you downloaded. Compare the `Hash` value with the line for that exact filename in `SHA256SUMS.txt`. A matching hash shows that the file matches the published checksum; it is not a code signature or a safety certification.

### Verify where a release came from

The release carries a GitHub **build provenance attestation** for the Setup, the Portable build and the other release files. With the [GitHub CLI](https://cli.github.com/) (`gh`; run `gh auth login` first if it asks you to sign in), run this in the folder with the download:

```powershell
gh attestation verify .\DS1-Multi-Randomizer-X.Y.Z-Setup-x64.exe --repo avoydan/DS1-Multi-Randomizer --signer-workflow avoydan/DS1-Multi-Randomizer/.github/workflows/release.yml
```

Replace `X.Y.Z` with the version you downloaded, and repeat the command for `DS1-Multi-Randomizer-X.Y.Z-Portable-x64.exe`. A success means that GitHub's records show this exact file was produced by that workflow in that repository (the attestation names the commit). It is **not** an Authenticode signature, not an antivirus scan and not a safety review, and it does not remove Windows SmartScreen or antivirus warnings.

## Code signing and antivirus

**The release is unsigned.** No code-signing certificate is in use. Windows SmartScreen or antivirus software may warn about the download. We do not recommend disabling protection or adding an exclusion. See [false-positive reporting and verification](docs/ANTIVIRUS_FALSE_POSITIVES.md), [release trust](docs/RELEASE_TRUST.md), and the [code-signing status](docs/CODE_SIGNING.md).

## Privacy and network use

There is no telemetry, analytics, account, crash reporting, or automatic support-bundle upload, and no Dark Souls game files are bundled (the app works on your own installed copy). The application has **no built-in mechanism for checking for or installing updates**: download new versions by hand from the page you got the application from (the GitHub releases page or the Nexus Mods page, see [Download](#download)). DS1 Multi Randomizer runs locally and makes **no automatic outbound Internet connections** during normal runtime, in either edition: nothing is downloaded and nothing is sent anywhere; the only traffic is between the window and the app's own helper process on your computer. Links (the GPL page, the Nexus page, the Steam launch) open only when you click them. Every world is generated from the files in the package and your own game, with no extra data to fetch. **Seed Codes from the retired generator versions v1 and v2 are no longer supported**: the app recognises such a code and says so instead of generating a different world; Seed Codes of generator versions v3 to v7 keep working. See the [network audit](docs/NETWORK_AUDIT.md) and [generation compatibility](docs/GENERATION_COMPATIBILITY.md). The app does not need administrator rights. Read the [trust summary and privacy statement](docs/SECURITY_AND_PRIVACY.md). To report a security problem privately, see [SECURITY.md](SECURITY.md).

## Credits and upstream projects

DS1 Multi Randomizer is built on the work of other Dark Souls modders. They are the original authors; this project is an unofficial combination and is not affiliated with or endorsed by them.

DS1 Multi Randomizer does not run six separate randomizers. Its generated world is built from **two core randomization engines**: the combined **DSR Randomizer** engine (items, enemies and bosses) and **FogMod** (fog gates and world transitions). The other projects listed below are supporting libraries or behaviour references, not additional randomizers that the application runs.

### Core randomizer engines

These two are the engines that actually randomize the game in DS1 Multi Randomizer.

| Engine | Role in DS1 Multi Randomizer | Author | Licence | Upstream and how it is included |
| --- | --- | --- | --- | --- |
| **DSR Randomizer** | **Engine 1: items, enemies and bosses.** One combined engine for item placement, ordinary enemies and bosses, plus starting equipment and shops. | **kellernz1** | GPL-3.0-only | [GitHub](https://github.com/kellernz1/ds-randomizer) · [Nexus Mods page](https://www.nexusmods.com/darksoulsremastered/mods/1430). **Selectively vendored** at commit `f120efe` (2026-08-20), together with its `DsrDataTool` game-data tool, and extended with our own patches. This project is a GPL fork/derivative of that work. |
| **FogMod** ("DS1 Fog Gate Randomizer") | **Engine 2: fog gates and world transitions.** Randomizes the fog gates, warps and the layout of the world. It runs through our own `FogHost` helper program, without FogMod's user interface. | **thefifthmatt** (Matthew Gruen) | Apache-2.0 | [GitHub](https://github.com/thefifthmatt/FogMod). Selected sources vendored at commit `6e6dc78` (2020-01-21) and compiled into `FogHost` (five files carry documented local modifications), plus FogMod's own `dist/fog.txt` annotation file, bundled unmodified. |

### Supporting libraries

These are technical building blocks used by the engines and helper programs. They are not randomizers and do not appear as options in the application.

| Library | What it is | Author | Licence | Upstream and how it is included |
| --- | --- | --- | --- | --- |
| **SoulsIds** | Helper library used by FogMod (and therefore by `FogHost`). | **thefifthmatt** | Apache-2.0 | [GitHub](https://github.com/thefifthmatt/SoulsIds). Vendored unmodified at commit `e31a6fd` (2022-02-15). |
| **SoulsFormats** | Technical library for reading and writing FromSoftware file formats. | **JKAnderson** (Joseph Anderson), distributed as `JuicerMV.SoulsFormats` by **JuicerMV** | GPL-3.0-only | [GitHub (original)](https://github.com/JKAnderson/SoulsFormats) · [JuicerMV fork](https://github.com/juicermv/SoulsFormats) · [NuGet](https://www.nuget.org/packages/JuicerMV.SoulsFormats). Used as the NuGet package `JuicerMV.SoulsFormats` 0.1.3 (not vendored). |

### Behaviour references

These two older randomizers inspired some of the options in DS1 Multi Randomizer. They are **not part of the application**: they are not bundled with it and it does not run them.

| Project | Author | Upstream | Licence | Status |
| --- | --- | --- | --- | --- |
| **Dark Souls Item Randomizer** | **HotPocketRemix** | [GitHub](https://github.com/HotPocketRemix/DarkSoulsItemRandomizer) | none stated in the repository | **Behaviour reference only.** No code, data files or binaries from it are included. Where this project offers comparable options, they were implemented independently. |
| **Dark Souls Enemy Randomizer** | **everKalle** (Kalle Ever) | [GitHub](https://github.com/everKalle/Dark-Souls-Enemy-Randomizer) | none stated in the repository | **Behaviour reference only.** No code, data files or binaries from it are included. Where this project offers comparable options, they were implemented independently. |

These two older randomizers have no licence in their repositories, so no right to copy their code is assumed, and none was taken. No permission from either author is recorded in this repository; if either author prefers a different kind of credit or wants a comparable option removed, open an issue.

### Licences and notices

Other components: Electron and Chromium, .NET (self-contained helper programs), React, i18next, YamlDotNet, Newtonsoft.Json and ZstdSharp.Port, each under its own permissive licence.

Exact versions, licences, pinned commits and local modifications are documented in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The pinned upstream commits are also recorded in `engines/combined/vendor/UPSTREAM_PIN.md` and `tools/fog-host/vendor/UPSTREAM_PIN.md`, and the Fog data provenance is in [docs/FOG_DATA_PROVENANCE.md](docs/FOG_DATA_PROVENANCE.md).

Dark Souls, Dark Souls Remastered and related names belong to FromSoftware and Bandai Namco Entertainment; no game files are included.

## Source and license

The source code for each release is available in this repository at its matching tag. DS1 Multi Randomizer is licensed under [GPL-3.0-only](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) and the [licensing policy](docs/LICENSING.md) for upstream components and distribution terms.

Issues: [GitHub issue tracker](https://github.com/avoydan/DS1-Multi-Randomizer/issues).

## Further information

- [Release notes of every version](docs/release-notes/) and the [release history with hashes](docs/RELEASE_HISTORY.md)
- [Languages and localization (how the 24 languages work, quality statement)](docs/I18N.md)
- [Documentation index](docs/README.md)
- [Releasing and distribution (the application has no in-app updates)](docs/RELEASING.md)
- [Release trust and executable inventory](docs/RELEASE_TRUST.md)
- [Security policy](SECURITY.md)
