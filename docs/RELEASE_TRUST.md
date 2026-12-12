# Release trust and Windows security

## Current status

- Public Windows releases are **unsigned**. No code-signing certificate or signing service is in use ([CODE_SIGNING.md](CODE_SIGNING.md)).
- An unsigned download can show “Unknown publisher” in Windows SmartScreen and can receive heuristic antivirus warnings. A checksum match establishes file integrity against the published checksum; it does not authenticate the publisher or certify that the program is safe.
- We do not advise disabling antivirus, adding exclusions, bypassing SmartScreen, packing/obfuscating executables, or using UPX.

## Distribution variants (desktop 0.39.0)

`distribution` is a build-time capability separate from the public/internal `channel`. The GitHub distribution is published as a GitHub release (draft first); the Nexus distribution is built for the public channel, remains unsigned and carries no GitHub release metadata (no `app-update.yml`). Neither distribution contains an update mechanism: the application does not check for, download or install updates and makes no request of its own for them (docs/RELEASING.md). Both variants keep the same `appId`, product identity, and Electron user-data path, so settings, history, presets, and worlds stay in the existing user profile. Older `settings.json` files that still hold the removed update preferences are read without error and the keys are ignored.

Valid legacy `build-info.json` records without a `distribution` field resolve to `github`. Missing or malformed metadata, or a present but unknown distribution value, resolves to `unavailable`. The distribution is build metadata (logs, release verification, the Nexus page link) and has no effect on runtime behavior: no build of either distribution downloads anything. An unknown value still keeps an unidentified package from being treated as a GitHub build. The distribution setting does not change Electron 44.7.0 or the unsigned status.

## What is distributed

The source of truth is [`tools/release/release-policy.json`](../tools/release/release-policy.json). Paths below are relative to the installed/unpacked app unless noted.

| File | Origin and role | Present signing status | Signing note |
| --- | --- | --- | --- |
| `DS1 Multi Randomizer.exe` | Electron executable with this app's name, icon, and resources; Electron itself is upstream | Unsigned in current public builds | Based on upstream Electron; not a first-party binary. If a signing identity is ever added, prefer an upstream signature where packaging can preserve one. |
| `resources/runtime/engines/combined/vendor/tools/DsrDataTool/DsrDataTool.exe` | .NET tool built from the selectively vendored GPL `kellernz1/ds-randomizer` code plus project changes | Unsigned | Modified-upstream binary (GPL notices and source stay with the package). |
| `resources/runtime/tools/fog-host/FogHost.exe` | Project host compiled with selected, modified FogMod sources and SoulsIds sources | Unsigned | Modified-upstream binary (Apache-2.0 notices and the change notice stay with the package). |
| `DS1-Multi-Randomizer-<version>-Setup-x64.exe` | Project's electron-builder/NSIS installer | Unsigned | Project package; signing the wrapper would not sign the executables embedded in it. |
| `DS1-Multi-Randomizer-<version>-Portable-x64.exe` | electron-builder portable wrapper/package | Unsigned | Project package; same limitation as the Setup. |
| `Uninstall DS1 Multi Randomizer.exe` | Generated as part of the NSIS installation | Unsigned | Generated executable; would have to be signed before it is embedded. |
| Electron/Chromium and DirectX runtime DLLs | Upstream runtime files; Microsoft signs `d3dcompiler_47.dll` and `dxil.dll`; Electron's `dxcompiler.dll` is an unsigned Dawn custom build | Retained as provided by Electron; no project signing | Never sign third-party binaries with this project's certificate. Preserve any upstream signature. |

The package also includes source notices and license texts for GPL-3.0-only code, Apache-2.0 FogMod/SoulsIds, and MIT NuGet dependencies. The combined engine and FogHost pin documents list pinned commits, modified files, and third-party terms. Dark Souls Remastered files and FogMod's game-derived `dist/` data are not included. Every generator profile that remains (v3 to v7) works from files in the package and the user's verified game snapshot: v3 to v6 reconstruct their 58 Fog inputs locally, v7 uses the bundled, unmodified `fog.txt`. No build ever fetches upstream Fog data. See [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md), [`docs/LICENSING.md`](LICENSING.md), and the two `UPSTREAM_PIN.md` files.

## Runtime and installer behavior checked in source

- The installer is per-user and does not request elevation. It creates shortcuts and a per-user uninstall entry. There are no services, scheduled tasks, startup entries, drivers, firewall changes, or hidden persistence.
- The portable build extracts to a temporary folder when it starts. This is an electron-builder behavior and can attract heuristic attention; it remains available as a secondary download, while the installer is recommended.
- The backend starts DsrDataTool and FogHost with fixed paths and argument arrays, without a shell. The app also uses fixed `reg query` (game discovery, in the backend), `tasklist` (once before Apply and Restore, in the backend) and `taskkill` (only when the backend does not stop by itself) commands. It does not call PowerShell, `cmd.exe`, `wscript`, `mshta`, `rundll32`, or `certutil`. (The former optional free-cursor helper, a global keyboard hook with a periodic `tasklist` watcher, was removed in 0.43.0; docs/DECISIONS.md.)
- **No build makes an automatic outbound Internet connection** (docs/NETWORK_AUDIT.md; `release-verify.mjs` checks the built package for it). GitHub builds up to 0.43.0 could download 40 pinned legacy data files from `raw.githubusercontent.com` when a v1/v2 cache was absent or invalid; that download was removed, and 1.0.0 retires the v1/v2 generator profiles and the legacy FogHost 0.5.0 altogether (a v1/v2 Seed Code is recognised and refused with an explanatory message; docs/GENERATION_COMPATIBILITY.md). Every remaining profile (v3 to v7) needs no upstream file. There is no update traffic in either distribution. No application data is uploaded to the project.
- Applying a generated world replaces managed game data only after the user chooses **Apply to game**. The app imports a pristine snapshot for **Restore original game**. Those game-file writes, large self-contained .NET helpers, lack of a signing identity, and portable extraction are expected product behavior, not AV workarounds to remove.

## Dependency audit and renderer boundary

Before the 0.38.4 change, `npm audit --package-lock-only` on 2026-10-10 reported 14 advisories in the lockfile (2 critical, 4 high, 8 moderate), including Electron `34.5.8`. After the upgrade it reported 17 (2 critical, 12 high, 3 moderate); the increase is in the build/development dependency tree. `npm audit --package-lock-only --omit=dev` reported 0 production dependency advisories. The post-upgrade full-lockfile report has no Electron runtime advisory. These counts describe the lockfile and npm's advisory data at the time of the run; they do not establish that the application is secure.

The packaged Electron version is now `44.7.0`, the current stable supported line on the [official release schedule](https://releases.electronjs.org/schedule) as of 2026-10-10. `electron-builder` remains `26.15.3`; the upgrade did not change the app ID, package name, user-data path, or signing setup. (The `electron-updater` library that was part of this line was removed in 0.43.0.)

## Electron 34 to 44 compatibility notes

- Electron 42 stopped downloading the Electron binary during npm `postinstall`; the packaging command now invokes the Electron CLI and downloads the exact lockfile-pinned runtime as part of packaging. The Windows package completed with Electron `44.7.0`.
- Electron 43 changed the native folder dialog's default path behavior. The game-folder picker now passes an explicit starting folder (saved game path or Documents) and remembers the last visited parent during repeated selections. The selected game path and settings format are unchanged.
- Electron 44 no longer exposes the Electron clipboard module to renderer code. The renderer already uses the standard `navigator.clipboard` API, so no adaptation was needed.
- Electron 44 statically links ANGLE and no longer includes `libEGL.dll` or `libGLESv2.dll`. Those files were removed from the release inventory. The same runtime includes `dxcompiler.dll` (unsigned Electron/Dawn custom build) and `dxil.dll` (valid Microsoft signature); both are now explicitly inventoried.
- The Windows x64 product does not use the removed Windows ia32 target; the macOS 12 minimum-version change is outside this Windows-only product.

The packaged window keeps `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`. Its preload continues to expose only the existing narrow IPC boundary. Window-open, navigation and redirect guards remain in place. On `main` the backend child uses the `ELECTRON_RUN_AS_NODE=1` launch path; on the branch `experiment/norton-compat` it is an Electron utility process and that variable is no longer set for it (`docs/ARCHITECTURE.md`, "The backend process"). No Electron fuse or updater behavior changed.

The app's packaged window uses `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`; it loads the bundled local `index.html`, exposes a narrow Promise-returning preload API, and does not register custom protocols, use `<webview>`, or install permission handlers. The GPL license link was the one external page requested in a child window. v0.38.3 now sends only that exact URL to the system browser, denies every Electron child window, and blocks renderer navigation or redirects away from the app document. Unit tests cover the URL policy and that guards are installed before loading content.

The remaining full-lockfile findings are in build/development tools, including `concurrently`/`shell-quote`, Electron Builder's `app-builder-lib`/`@electron/get` chain, and Vite/PostCSS dependencies. They are not included in the production dependency tree. They were not bulk-updated as part of this runtime migration; no `npm audit fix` was run.

## File metadata and integrity checks

The application and helpers use truthful project metadata: `DS1 Multi Randomizer` product name, file descriptions, version, and copyright. The publisher text of the application and its installer (the executable's company name, the Publisher shown in the Windows list of installed programs) is `aVoydan`, the publisher name the owner chose (the name of the GitHub account that publishes the releases); the two helper programs (`DsrDataTool`, `FogHost`) and the copyright lines keep `DS1 Multi Randomizer project`. No game publisher is named as the software publisher. `release-verify.mjs` checks the executable metadata and expected product versions. The publisher text is plain metadata: it is not a digital signature and claims none, and neither name is claimed to be a registered company.

The release workflow builds from the matching source commit and checks the release owner/repository, tag/version, package files, `latest.yml` against the installer, manifest hashes, and release assets. `SHA256SUMS.txt` is generated from the final staged files. `latest.yml` carries the installer SHA-512; this is integrity checking, not a publisher identity check, and the application itself does not read it (it has no in-app updates).

Use [ANTIVIRUS_FALSE_POSITIVES.md](ANTIVIRUS_FALSE_POSITIVES.md) for checksum instructions and vendor submission steps. The current release is not represented as signed or antivirus-cleared.

## Build pipeline and permission review

`.github/workflows/release.yml` runs only by manual `workflow_dispatch` on a GitHub-hosted Windows runner. Workflow-wide `GITHUB_TOKEN` permission is `contents: read`; only the release job raises it: `contents: write` to create a draft and upload its assets, plus `id-token: write` and `attestations: write` for the provenance attestation step (see "Build provenance attestations" below). The workflow uses `npm ci` with `package-lock.json`, Node 24, .NET 8, runs backend tests, desktop typecheck/tests, builds the public unsigned package, runs the release verifier, and stages hashes from the finished package. The five GitHub Actions in this workflow (checkout, setup-node, setup-dotnet, upload-artifact and `actions/attest` v4.2.2) are pinned to full commit SHAs and a workflow test enforces that. The .NET selector is `8.0.x`, so the SDK patch version follows Microsoft's current 8.0 servicing release; the current manifest does not record the exact SDK patch, and no NuGet `packages.lock.json` was found in the helper projects. Treat those as provenance limits to resolve before adding a signing workflow. Builds are not claimed byte-for-byte reproducible.

The workflow does not print signing secrets because it has no signing secrets and signing is not configured. The optional release-repository token is not needed for this single-repository setup. No secrets are embedded in the app. The release repository is named in the `publish` block of `electron-builder.yml`, and the workflow compares it with the repository it is about to upload to.

## Build provenance attestations (free, from the release after v0.40.0)

From the first release built after v0.40.0, the release workflow attests the six staged release files (Setup, Setup blockmap, Portable, `latest.yml`, `release-manifest-X.Y.Z.json`, `SHA256SUMS.txt`) with GitHub's [`actions/attest`](https://github.com/actions/attest) (SLSA build provenance, signed with a short-lived Sigstore certificate; free for public repositories). The step runs after the release verifier and asset staging and before the draft is created, on exactly the files that are then uploaded, and only when a draft is requested (a dry run writes no public attestation). **v0.40.0 and earlier releases have none** and are not attested retroactively.

What it shows: GitHub's records say that these exact bytes (by SHA-256) were produced by `.github/workflows/release.yml` in `avoydan/DS1-Multi-Randomizer`, for a stated commit and ref. What it does not show:

* It is **not an Authenticode signature.** Windows does not read it; SmartScreen and antivirus products ignore it, so it does not remove warnings or build SmartScreen reputation. Only a trusted code-signing certificate does that ([CODE_SIGNING.md](CODE_SIGNING.md)); the release stays "unsigned" and is described that way.
* It is **not a scan or a safety review.** It does not say the code or its dependencies are benign: the attestation job also runs `npm ci` and the build, so a compromised dependency or workflow change would be attested like honest code. The mitigation (attesting from a separate job that holds no build dependencies) is a recorded follow-up, not done.
* It does not change how a user installs a release: the application has no in-app updates, and a new version is downloaded and installed by hand.
* Public attestations are Sigstore transparency-log entries and cannot be deleted with a draft; a draft that is deleted and rebuilt leaves its earlier attestations behind.

Permissions: `id-token: write` lets the step request the Sigstore certificate with the run's OIDC token, `attestations: write` stores the attestation. `artifact-metadata: write` is not requested because storage records are created only with `push-to-registry` (container images). The workflow is dispatched from a branch and the tag is created at publish time, so the recorded ref is the branch: verify with the repository and signer workflow (and, for maintainers, the commit), not with `--source-ref refs/tags/...`.

User check (needs the GitHub CLI; details in the README): `gh attestation verify .\DS1-Multi-Randomizer-X.Y.Z-Setup-x64.exe --repo avoydan/DS1-Multi-Randomizer --signer-workflow avoydan/DS1-Multi-Randomizer/.github/workflows/release.yml`. Maintainers checking a draft add `--source-digest <full 40-character built commit> --deny-self-hosted-runners`.

For the signing status and the options considered, see [CODE_SIGNING.md](CODE_SIGNING.md). No signing is configured, and the unsigned release workflow is the only path.


## Local Nexus hardening checkpoint (2026-10-14)

The fresh local Nexus 0.39.0 Setup and Portable pass the release verifier and are unsigned staging artifacts; neither was uploaded. Both artifacts were hash-checked against the generated local manifest. The 168-file unpacked inventory contains the three authored helpers and shipped notices, with no DSR executable, fog.txt, upstream Fog dist, updater metadata, detected secrets, QA fixture data, or pristine game snapshot. Electron is 44.7.0. Production-only npm audit reported zero advisories at the time of the run; development/build-tool findings remain in the full lockfile. These checks are inventory and dependency evidence, not a claim that the application is secure or signed.

(Historical; the v1/v2 profiles and the legacy FogHost were retired in 1.0.0, which removes this blocker.) Release readiness was blocked then by frozen v1/v2 Fog compatibility: the available golden comparison had 16 v1 Fog output mismatches with FogHost 0.6.0, while the package contains no verified 0.5.0 legacy host. Nexus v3 offline generation and QA-copy Apply/Restore passed. No GitHub release, upload, or signing action was performed.

## SBOM assessment (2026-11-01): deferred

Question: would an SBOM materially improve trust without fragile complexity? **Not yet, so it is deferred.** `npm sbom --omit=dev --sbom-format cyclonedx -w @ds1tr/desktop` works with the installed npm (10.8.2) and needs no new dependency, but (1) it listed only 18 production npm components of the desktop workspace at that date (12 today, `THIRD_PARTY_NOTICES.md`): it does not describe Electron/Chromium (the largest part of the package), the .NET runtime inside the three helper executables, the NuGet packages (`JuicerMV.SoulsFormats`, `YamlDotNet`, `Newtonsoft.Json`, `ZstdSharp.Port`, none of which have lockfiles in this repository) or the vendored engine sources; (2) two consecutive runs differ in `serialNumber` and `metadata.timestamp`, so it is not deterministic without post-processing; and (3) a partial SBOM presented as complete would overstate the trust story. `THIRD_PARTY_NOTICES.md`, the packaged `licenses/` folder and the pinned-source documents already give a more accurate inventory. Revisit when NuGet lockfiles exist and the exact .NET SDK is recorded; then generate the SBOM in the release workflow, post-process the volatile fields, and attest it with `actions/attest` (`sbom-path`) as one more subject.
