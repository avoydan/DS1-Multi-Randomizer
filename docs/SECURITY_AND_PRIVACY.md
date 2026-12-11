# Security and privacy

This page describes the network and local-file behavior of DS1 Multi Randomizer. See [Release trust](RELEASE_TRUST.md) and [Code signing](CODE_SIGNING.md) for distribution and signing status.

## Trust at a glance

| Question | Answer (what is technically established) |
|---|---|
| Is the source public? | Yes: https://github.com/avoydan/DS1-Multi-Randomizer, GPL-3.0-only, with a tag for each release. |
| Which commit built a release? | Each release's `release-manifest-X.Y.Z.json` records the commit and whether the working tree was clean; the tag points at it. |
| Checksums | `SHA256SUMS.txt` beside every GitHub release; a match shows the file is the published one, nothing more. |
| Build provenance | The GitHub release carries a GitHub build provenance attestation (`gh attestation verify`, see README); pre-1.0 releases were withdrawn. The Nexus edition is built locally and is **not** covered yet. Provenance names the repository, workflow and commit; it is not a signature, a scan or a safety guarantee. |
| Code signing | **None.** All releases are unsigned; Windows SmartScreen or antivirus may warn, and a signature would not by itself remove first-release warnings. |
| Nexus scan | Nexus scans every uploaded file with VirusTotal and shows the result on the Files tab; a clean result is not a guarantee. |
| Network | **No automatic outbound Internet connection during normal runtime**, in either edition: no update check, no telemetry, no data download. Only loopback traffic between the window and its own backend. Details below and in [NETWORK_AUDIT.md](NETWORK_AUDIT.md). |
| Telemetry | None: no analytics, accounts, crash reporting or automatic uploads in the code. |
| Administrator rights | Not needed: per-user installer (`perMachine: false`, `allowElevation: false`) and the app runs as `asInvoker`. |
| Game files changed | Only the game data files managed by the app (maps, events, parameters and similar) inside the Dark Souls Remastered folder, and only after **Apply to game**. Saves are not touched. |
| Backup and restore | A pristine snapshot is the single restore source; **Restore original game** returns the managed files. Steam's Verify integrity of game files is the manual fallback. |
| Uninstall | Restore the game first, then uninstall in Windows. App data under `%APPDATA%\ds1-triple-randomizer-desktop` is kept until you delete it. |
| Bundled game files | None: the packages contain no Dark Souls files; the helpers read your own installed copy. |
| Reporting a vulnerability | See [SECURITY.md](../SECURITY.md). |

## Network behavior

- **No telemetry, accounts, analytics, crash reporting, or automatic support uploads.** The project has no application server. The app does not send the user's game files, settings, seeds, run history, or support bundle to the project.
- **No update checks.** The application does not look for newer versions, has no update setting or screen and ships no updater library; a new version is downloaded by hand from the official distribution page. (An update checker that contacted GitHub Releases existed in earlier builds and was removed in 0.43.0.) Neither edition has a network code path of its own: the Nexus package has no `app-update.yml`, and the evidence for "no network" is code search, tests and a package scan; the only live observation (a short idle sample of an earlier Nexus build, 0.40.0) is described with its limits in [NETWORK_AUDIT.md](NETWORK_AUDIT.md).
- **Nothing is downloaded, ever.** New worlds (generation profile v7) and v3 to v6 Seed Codes get their Fog data from the files in the package plus a local rebuild from the player's own game files. Seed Codes of the retired profiles v1 and v2 would have needed 40 FogMod data files that cannot be bundled; since 1.0.0 those profiles are retired and the application says so (`RETIRED_PROFILE`) instead of fetching anything (a GitHub edition up to 0.43.0 did download them, from `raw.githubusercontent.com`; that download was removed completely, see [NETWORK_AUDIT.md](NETWORK_AUDIT.md)). The built-in Electron spellchecker is switched off because it would download dictionaries.
- **Links open on your request only.** The GPL licence page, the Nexus page and the Steam launch (`steam://`) open through the operating system when you click them; the application sends nothing of its own with them.
- **Support bundles are user initiated.** Export creates a local ZIP at a location chosen by the user. It is not uploaded by the application.
- **Local state stays on this computer.** Settings, run history, presets, and game path are stored under `%APPDATA%\ds1-triple-randomizer-desktop`. Seed Codes contain settings and a master seed, not personal information.

## Changes to the computer

- Generation uses a separate workspace. The application imports a pristine snapshot and only replaces managed Dark Souls Remastered files when the user chooses **Apply to game**. **Restore original game** uses that snapshot as the single restore source.
- The application does not install services, scheduled tasks, startup entries, drivers, firewall rules, or registry configuration beyond the installer's per-user uninstall entry and shortcuts. It runs as the current user and does not request administrator access.
- The app recommends offline play when the game contains randomized data.

## Process model

The Electron renderer is sandboxed, has context isolation enabled, and has no Node integration. It cannot write game files, start processes, or choose arbitrary network destinations. The backend owns game-file operations and starts `DsrDataTool.exe` and `FogHost.exe` with fixed executable paths and argument arrays, without a shell. It also uses fixed Windows commands (`reg query`, `tasklist`, and `taskkill`) for game detection and child-process cleanup. The application does not invoke PowerShell, `cmd.exe`, or a scripting host.

The local backend API listens on `127.0.0.1` on a random port and checks a per-session token. It is not exposed to other computers on the network.

## Spoiler data on disk

The files that tell where things are (the Hint Sheet data, the Fog connection list, the raw spoiler and the FogHost logs) are **encrypted at rest** with AES-256-GCM. Each installation makes its own random key, protected by Windows DPAPI for the current Windows user (Electron `safeStorage`); it is never shipped, shared, derived from a Seed Code or sent anywhere, and the application needs no server for it. The data is decrypted in memory only when you confirm the spoiler warning, and the decrypted copy is not written back to disk. If DPAPI is unavailable or the key cannot be opened (for example a Portable copy moved to another computer or Windows account), the data is **unavailable** instead of being stored in the clear, and worlds show UNKNOWN. This is a reasonable local protection against reading files by accident or with a text editor. It is not DRM or anti-cheat and protects against neither a modified application, nor someone with access to your Windows account, nor restoring an older copy of the application data. Details: [Hint sheet, section 11](HINT_SHEET.md).

## Releases and verification

Public releases are currently **unsigned**. A valid SHA-256 match proves that a file matches the published checksum; it does not prove who built it or certify that it is safe. The release manifest and `SHA256SUMS.txt` are published beside the files. Follow [the verification instructions](ANTIVIRUS_FALSE_POSITIVES.md) and do not disable security software or add exclusions.

The source repository is public under GPL-3.0-only. The release workflow records the source commit and checks package contents, versions, release repository, and hashes. See [Release trust](RELEASE_TRUST.md) for the current limits of those checks.

## Reporting an issue

Security vulnerabilities: use the private route in [SECURITY.md](../SECURITY.md), not a public issue.

For a suspected tampered release, preserve the file, calculate its SHA-256, and compare it with the checksum for the same version. For a detection that appears incorrect, record the security product, detection name, alert identifier, file version, release URL, and hash, then use that vendor's official submission process. Never share private game files or a support bundle unless you have reviewed it and chosen to do so.
