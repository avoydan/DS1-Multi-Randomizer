# Releases and distribution (no in-app updates)

**DS1 Multi Randomizer has no built-in mechanism for checking for or installing updates.** The application makes no request of its own to find a newer version, shows no "Updates" section, keeps no update settings and ships no updater library. A new version is downloaded by hand from the official distribution page (the Nexus Mods page for the Nexus edition, the project's GitHub releases page for the GitHub edition). Install it over the old one (the installer keeps settings and history) or replace the portable file.

This file keeps its name because other documents and the release workflow link to it. It used to describe an automatic update checker (GitHub Releases, `electron-updater`); that feature was removed on 2026-12-08 (docs/DECISIONS.md, first entry) because the shipped application is meant to be offline-only for updates, and a checker that contacts GitHub contradicts that and the Nexus Mods network rule (see [NEXUS_MODS.md](NEXUS_MODS.md)). The previous design is in the git history before the commit "remove in-app update checks". The removal does not claim anything about Nexus policy beyond what [NEXUS_MODS.md](NEXUS_MODS.md) and [PRE_NEXUS_AUDIT.md](PRE_NEXUS_AUDIT.md) already record.

Short checklist for every release: [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md); for the public launch also [PUBLICATION_CHECKLIST.md](PUBLICATION_CHECKLIST.md). Signing and trust: [RELEASE_TRUST.md](RELEASE_TRUST.md).

## 1. What the application does and does not do

* It does not look for, download or install updates, at start or later, manually or automatically. There is no timer, no IPC call, no setting, no screen.
* Old `settings.json` files may still contain the removed `updates` object; it is ignored when the file is read and is not a reason to rewrite the file (`REMOVED_SETTING_KEYS` in `apps/desktop/electron/settings.ts`).
* The one remaining outbound request of the shipped runtime is not an update check: the GitHub edition may download FogMod static data for the legacy generation profiles v1 and v2 (`apps/backend/src/adapters/worldData.ts`, hash-verified, only when the files are missing). The Nexus edition never does. See [SECURITY_AND_PRIVACY.md](SECURITY_AND_PRIVACY.md).
* Two editions are built from the same sources (`distribution` in `build-info.json`, see [RELEASE_TRUST.md](RELEASE_TRUST.md)): GitHub (installer and portable, published as a release) and Nexus (staged locally, no GitHub release metadata).

## 2. The GitHub release flow (unchanged)

Only the application's updater was removed. The way a GitHub release is built, verified and published is the same as before.

* The repository the releases are published to is named in the `publish` block of `apps/desktop/electron-builder.yml` (`provider: github`, owner, repo); `node tools/release/update-source.mjs` prints `owner/repo`, and the workflow refuses to upload anywhere else.
* electron-builder still writes `latest.yml` and the installer's `.blockmap` next to the installer and `resources/app-update.yml` into the GitHub package. **Nothing in the application reads any of them any more**: they are inert release metadata. `release-assets.mjs` still cross-checks `latest.yml` against the installer (version, file name, size, sha512) and requires the blockmap, so a release whose metadata does not match its installer is still refused. The Nexus package must not carry `app-update.yml` (the verifier fails if it does).
* Decision left open for the owner: whether to drop the `publish` block (and with it `latest.yml`, the blockmap and `app-update.yml`) and simplify the workflow and `release-assets.mjs`. That would change the release process and was not done here.
* `release-verify.mjs` fails a package whose `main.js`, source or `app.asar` holds any trace of an update mechanism (`findUpdaterTraces` in `tools/release/update-lib.mjs`: the updater library, `autoUpdater`, `checkForUpdates`, `updates:` IPC channels, the GitHub API host) or the updater library itself.

### The release workflow (`.github/workflows/release.yml`)

* **Trigger:** only `workflow_dispatch` (Actions > Release (draft) > Run workflow). No push, pull request, schedule or tag starts it.
* **Inputs:** `version` (X.Y.Z, must equal `apps/desktop/package.json`), `golden_attestation` (the first 7 characters of the commit whose golden fixtures **you** verified), `create_draft` (untick for a dry run that only keeps the files as a workflow artifact).
* **Runner:** `windows-latest`, Node 24 with the npm cache, .NET 8 for the helper programs, `npm ci` (exactly the lockfile).
* **Steps:** request check > checkout (no stored credentials) > version/repository agreement > `npm ci` > backend build and tests > typecheck > desktop build and tests > `package:win:github --channel=public --unsigned-release` (which runs the release verification) > `release-verify.mjs --publication --tag vX.Y.Z` > `release-assets.mjs` (stages and cross-checks the six files) > upload as workflow artifact > attest the six staged files (only when a draft is requested) > create the **draft** release.
* **Permissions:** `contents: read` for the workflow; the single job adds `contents: write`, `id-token: write` and `attestations: write`. Nothing else.
* **Secrets:** none for the single-repository setup (`GITHUB_TOKEN` suffices). Only `RELEASE_REPO_TOKEN` (and the variable `RELEASE_REPOSITORY`) for a separate release repository.
* **Golden fixtures cannot run on a hosted runner** (they need a clean Dark Souls Remastered copy); the workflow forces the step by requiring the commit hash in `golden_attestation` (a human gate, not a proof).
* **Action versions** are pinned by full commit SHA.

### The assets of a release

| File | What |
|---|---|
| `DS1-Multi-Randomizer-X.Y.Z-Setup-x64.exe` | the NSIS installer (the recommended download) |
| `DS1-Multi-Randomizer-X.Y.Z-Setup-x64.exe.blockmap` | the block map of that installer (release metadata) |
| `latest.yml` | release metadata generated by electron-builder from the same build as the installer (not read by the application) |
| `DS1-Multi-Randomizer-X.Y.Z-Portable-x64.exe` | the portable build (secondary download) |
| `release-manifest-X.Y.Z.json` | what the release verification recorded: hashes, versions, provenance (commit, clean tree, toolchain) |
| `SHA256SUMS.txt` | sha256 of the five files above |

## 3. One-time setup (owner)

1. Create the public release repository on GitHub.
2. Write its owner and repository name into the `publish` block of `apps/desktop/electron-builder.yml`; commit. Until then the project builds, but nothing can be released.
3. Pushing the repository is a release action; it is not done by the assistant.
4. Settings > Actions > General > Workflow permissions: "Read repository contents and packages permissions" is enough (the workflow requests its own `contents: write`). Leave "Allow GitHub Actions to create pull requests" off.
5. Separate release repository only: a fine-grained personal access token limited to that repository (Contents: read and write) as the Actions secret `RELEASE_REPO_TOKEN`, and the Actions variable `RELEASE_REPOSITORY` set to `owner/repo`.
6. Turn on two-factor authentication for the account and consider branch protection for `main`.

## 4. Normal release procedure and when something goes wrong

See [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md): bump the versions and commit, verify the golden fixtures locally, run the workflow with the version and commit hash, review the draft, then publish it as a prerelease by default; publish stable only when explicitly requested.

* **A bad release was published:** do not edit the files; delete the release (or mark it as a prerelease) and publish a fixed version with a higher number.
* **A draft is wrong:** delete the draft and run the workflow again (it refuses to run when a release with the same tag exists).
* **Unsigned builds:** the installer is not Authenticode-signed (see [RELEASE_TRUST.md](RELEASE_TRUST.md)); `latest.yml` and `SHA256SUMS.txt` check integrity, not publisher identity.
