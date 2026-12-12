# Releasing and distribution (no in-app updates)

**DS1 Multi Randomizer has no built-in mechanism for checking for or installing updates.** The application makes no request of its own to find a newer version, shows no "Updates" section, keeps no update settings and ships no updater library. A new version is downloaded by hand from the official distribution page (the project's GitHub releases page; a Nexus Mods page for the Nexus edition is prepared but **not published**). Install it over the old one (the installer keeps settings and history) or replace the portable file.

The update checker (GitHub Releases, `electron-updater`) was removed on 2026-12-08 (`docs/DECISIONS.md`) because the shipped application is meant to be offline at runtime. The record of what was published is `docs/RELEASE_HISTORY.md`; signing and trust are `docs/RELEASE_TRUST.md` and `docs/CODE_SIGNING.md`; the end-to-end checks that must pass before the next release are `docs/RELEASE_GATE.md`.

## 1. What the application does and does not do

* It does not look for, download or install updates, at start or later, manually or automatically. There is no timer, no IPC call, no setting, no screen.
* Old `settings.json` files may still contain the removed `updates` object; it is ignored when the file is read and is not a reason to rewrite the file (`REMOVED_SETTING_KEYS` in `apps/desktop/electron/settings.ts`).
* The shipped runtime has no outbound Internet request of any kind. The last one, a GitHub-edition download of FogMod static data for the legacy generation profiles v1 and v2, was removed on 2026-12-08. See [NETWORK_AUDIT.md](NETWORK_AUDIT.md) and [SECURITY_AND_PRIVACY.md](SECURITY_AND_PRIVACY.md).
* Two editions are built from the same sources (`distribution` in `build-info.json`, see [RELEASE_TRUST.md](RELEASE_TRUST.md)): GitHub (installer and portable, published as a release) and Nexus (staged locally, no GitHub release metadata, not published; section 5).

## 2. The GitHub release flow (unchanged)

Only the application's updater was removed. The way a GitHub release is built, verified and published is the same as before.

* The repository the releases are published to is named in the `publish` block of `apps/desktop/electron-builder.yml` (`provider: github`, owner, repo); `node tools/release/update-source.mjs` prints `owner/repo`, and the workflow refuses to upload anywhere else.
* electron-builder still writes `latest.yml` and the installer's `.blockmap` next to the installer and `resources/app-update.yml` into the GitHub package. **Nothing in the application reads any of them any more**: they are inert release metadata. `release-assets.mjs` still cross-checks `latest.yml` against the installer (version, file name, size, sha512) and requires the blockmap, so a release whose metadata does not match its installer is still refused. The Nexus package must not carry `app-update.yml` (the verifier fails if it does).
* Decision left open for the owner: whether to drop the `publish` block (and with it `latest.yml`, the blockmap and `app-update.yml`) and simplify the workflow and `release-assets.mjs`. That would change the release process and was not done here.
* `release-verify.mjs` fails a package whose `main.js`, source or `app.asar` holds any trace of an update mechanism (`findUpdaterTraces` in `tools/release/update-lib.mjs`: the updater library, `autoUpdater`, `checkForUpdates`, `updates:` IPC channels, the GitHub API host) or the updater library itself.

### The release workflow (`.github/workflows/release.yml`)

* **Trigger:** only `workflow_dispatch` (Actions > Release (draft) > Run workflow). No push, pull request, schedule or tag starts it.
* **Inputs:** `version` (X.Y.Z, must equal `apps/desktop/package.json`), `golden_attestation` (the first 7 characters of the commit whose golden fixtures **you** verified), `create_draft` (untick for a dry run that only keeps the files as a workflow artifact; a dry run needs no `golden_attestation` and creates no attestation, draft or tag, and it can be started from a candidate branch).
* **Runner:** `windows-latest`, Node 24 with the npm cache, .NET 8 for the helper programs, `npm ci` (exactly the lockfile).
* **Steps:** request check > checkout (no stored credentials) > version/repository agreement > `npm ci` > backend build and tests > typecheck > locale validation > desktop build and tests > a real Koffi load (`koffi:smoke`) > `package:win:github --channel=public --unsigned-release` (which runs the release verification) > `release-verify.mjs --publication --tag vX.Y.Z` > `release-assets.mjs` (stages and cross-checks the six files) > upload as workflow artifact > attest the six staged files (only when a draft is requested) > create the **draft** release.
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

## 3. Repository settings

The release repository (`avoydan/DS1-Multi-Randomizer`) is named in the `publish` block of `apps/desktop/electron-builder.yml`. Settings > Actions > General > Workflow permissions: "Read repository contents and packages permissions" is enough (the workflow requests its own `contents: write`); leave "Allow GitHub Actions to create pull requests" off; use two-factor authentication and consider branch protection for `main`. Pushing, tagging and publishing are release actions taken by the owner, never by an assistant. A separate release repository would additionally need the Actions secret `RELEASE_REPO_TOKEN` (fine-grained, that repository only, Contents read/write) and the variable `RELEASE_REPOSITORY`.

Open item: **enable GitHub private vulnerability reporting** (Settings > Code security). `SECURITY.md` works without it through its issue fallback, but the private route is preferable. Its state was not re-verified when this document was written.

## 4. Release procedure

1. Bump the desktop version (SemVer; never reuse a published version or tag) and the backend/contracts versions when they changed. Add `docs/release-notes/vX.Y.Z.md` (the workflow publishes that file as the release body; copy the previous one: it opens with Recommended = Setup, Portable secondary, and ends with one sentence on the build provenance attestations and the README's verify section). Commit.
2. Local gates on the release commit with a clean tree: `npm run typecheck`, `npm test -w @ds1tr/backend`, `npm test -w @ds1tr/desktop`, the FogHost tests, and `node apps/backend/scripts/goldenCompatibility.mjs verify` on a **clean game copy** (never the live Steam folder; every case must PASS; 13 at 1.1.0). The remaining pre-release checks are listed once, in `docs/RELEASE_GATE.md`. Optional rehearsal: `npm run package:win:github -w @ds1tr/desktop -- --channel=public --unsigned-release`, then `node tools/release/release-verify.mjs --publication --tag vX.Y.Z --manifest apps/desktop/release/release-manifest.json`.
3. Push the commit to `main` (fast-forward), then run the **Release (draft)** workflow with `version` and `golden_attestation` (the first 7 characters of the verified commit). It tests, packages (public channel, unsigned), verifies, attests the six files and creates a **draft**.
4. Verify the draft (`gh release download vX.Y.Z`): six assets uploaded by `github-actions[bot]`; `sha256sum -c SHA256SUMS.txt`; the manifest shows the built commit, `workingTreeClean: true` and `UNSIGNED`; `latest.yml` sha512 equals the Setup's; `Get-AuthenticodeSignature` shows `NotSigned` (unsigned is stated, never hidden); `gh attestation verify <file> --repo avoydan/DS1-Multi-Randomizer --signer-workflow avoydan/DS1-Multi-Randomizer/.github/workflows/release.yml --source-digest <commit> --deny-self-hosted-runners` for the Setup and again for the Portable. Install the Setup on a test machine and generate once.
5. Create the annotated tag `vX.Y.Z` on the built commit and publish the draft (`gh release edit vX.Y.Z --draft=false`). Stable versus pre-release is the owner's explicit decision; 1.0.0 and 1.1.0 were published as stable.
6. Check the public page anonymously (six assets, `/releases/latest`), then record the release in `docs/RELEASE_HISTORY.md` and update the README download link in a later commit. **Never upload files by hand and never edit or replace a published release.**

An attestation is provenance, not an Authenticode signature, an antivirus verdict or SmartScreen reputation; an unsigned build is never described as signed.

* **A bad release was published:** do not edit the files; delete the release (or mark it as a pre-release) and publish a fixed version with a higher number.
* **A draft is wrong:** delete the draft and run the workflow again (it refuses to run when a release with the same tag exists).

## 5. Nexus Mods edition (prepared, not published)

The Nexus edition is built locally from the same sources (`npm run package:win:nexus -w @ds1tr/desktop`; `build-info.json` says `"distribution": "nexus"`; no `app-update.yml`, no `latest.yml`, `publish: null`). It is **not** built or attested in CI, and nothing has been uploaded to Nexus Mods or submitted, and no Nexus Terms were accepted. Facts to keep when the owner decides to publish:

- Nexus prohibits files that connect to the internet unless crucial, and says auto-update is not crucial: neither edition has any update mechanism or runtime network code path (`docs/NETWORK_AUDIT.md`).
- Upload ZIP (or 7z) files without passwords or nested archives, each with the exe, a `SHA256.txt` and the licence; every file is virus-scanned (unsigned Electron and .NET single-file binaries are false-positive prone, `docs/ANTIVIRUS_FALSE_POSITIVES.md`).
- No Dark Souls game files may be included (none are bundled); proper credit to the original authors is required but is no substitute for permission (`THIRD_PARTY_NOTICES.md`, `docs/PRE_NEXUS_AUDIT.md`).
- The page description ([NEXUS_PAGE.md](NEXUS_PAGE.md)) leads with the same advantage as the README ("One Master Seed. One Seed Code. One World."), then the requirements, offline play, credits and the unsigned/antivirus note.
- Nexus requires AI-usage tags and accurate descriptions; the owner decides the tags. Recommend offline play and state the requirements (64-bit Windows, own Dark Souls Remastered).
- The owner must read the Nexus Terms of Service upload licence against the GPL and the upstream licences, and the game-page rules, personally.
