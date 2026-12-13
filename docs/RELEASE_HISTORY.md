# Release history and provenance records

The authoritative record of what was published, with sizes and SHA-256 hashes, so that a downloaded file can be checked against the repository. The release notes of the current releases are `docs/release-notes/v1.0.0.md`, `v1.1.0.md`, `v1.2.0.md` and `v1.2.1.md`; the procedure is `docs/RELEASING.md`.

## Current public releases

The commit and tag hashes in this document are the ones recorded when each build was made. The history was rewritten once on 2026-12-12 (`docs/DECISIONS.md`), so the hashes of 1.0.0 and 1.1.0 are no longer hashes of the repository; they stay here as the record of what was built. The hashes of 1.2.0 and 1.2.1 are hashes of the present repository.

All four are stable GitHub Releases built by the `Release (draft)` workflow in CI (not locally), unsigned, with GitHub build provenance attestations for all six files (`gh attestation verify`, see the README). The Nexus edition is built locally and uploaded to the mod's Nexus Mods page by the owner by hand (`docs/RELEASING.md`, section 5); this file records what was built, not what that page offers. The golden fixtures cannot run in CI; the 13/13 PASS of each release (v3 1, v4 3, v5 2, v6 4, v7 3) was run locally on a clean game copy: for 1.0.0 and 1.1.0 on the release commit, for 1.2.0 on commit `33fda61`, from which the release commit differs only in the release workflow, the CI installation test script and one line of `docs/RELEASING.md` (no generator, backend or fixture file). **For 1.2.1 the golden worlds were not regenerated** (the owner's decision; the last run is the one on `33fda61`): since that commit the release changed FogHost (the added texts), the backend's list of staged files and the comparison rule of the golden tool, and what stands in for the run is recorded in `docs/GENERATION_COMPATIBILITY.md`, "Fog texts in every game language" (the vendored FogMod writer is untouched, and the added writer reproduces the recorded hashes of FogMod's own file). The owner checked the fix in the game before publication. Builds are not claimed to be reproducible: the local rehearsal bytes of the same commit differ from the CI bytes, and only the CI bytes were published.

| | 1.2.1 | 1.2.0 | 1.1.0 | 1.0.0 |
|---|---|---|---|---|
| Published | 2026-12-13 (text fix: the fog randomizer's texts in every game language) | 2026-12-13 (fog connection hints, spoiler record and encrypted spoiler storage, Challenge Overlay; **the Known Good reference version**, `docs/DECISIONS.md`) | 2026-12-10 (24-language localization) | 2026-12-09 (first stable release) |
| Release commit | `dc67b7fcdd1c8770becd25eb7bccdc6cf59bc185` | `271a6ef2abdc94fa2f73ef731ce8d29656675a9e` | `5c0be22221826b1e753c2ad0456e8261d02839b7` | `3a70df8df1001685e73e230ae3a3fe08d73ba46b` |
| Annotated tag object | `v1.2.1` = `8d21499d420f3d09ed223d4e56af24c429716711` | `v1.2.0` = `0ceb1473fb8c155f9b475df903e029124d451fb0` | `v1.1.0` = `4561dd9efd2581eec7e8f89eb54b0cec0a6dd4bf` | `v1.0.0` = `e092325fb9124999cd84dc9bad1bc8ebc612f7b8` |
| Workflow run | 49151363477 | 49136675497 | 48467304627 | 48233422851 |
| Setup | 162,434,868 bytes, `1f3bfac2d87fa0f6790983f1be3c9594c3cd2469efe5355598915acb69f2ccc0` | 162,432,128 bytes, `5e255840213f789a3e8c7ab81445170f7f0af0d98b5985ff22152abfaff55b0b` | 160,993,356 bytes, `621f997459683f563d32d00105b6fb4074ecb38825e70156a59bda53ae662644` | 160,551,838 bytes, `30cbeec1b263614b2a57ae0268f29ac31f4212c967555e9a2cd774e1beba5085` |
| Portable | 161,793,285 bytes, `d6159dcdab3572778e690983a834341720d1554d0d26c4688a9a6b84e47c3c0f` | 161,790,538 bytes, `e402245698293738acaa1c608de0174d1290a8a60796a24dd68ee377ddc5eb9c` | 160,356,626 bytes, `3da0d0769c7b9f0864dbbbfa431d682a4a6a7af0307b25ac4c1a496b707320c1` | 159,915,124 bytes, `2f63b4ede5dc1c770850f021b4749f0d8838a53d5d93222d9050c31a1775005a` |

The other four assets of each release are the Setup `.blockmap`, `latest.yml` (inert electron-builder metadata; the application has no updater that reads it), `release-manifest-X.Y.Z.json` (commit, `workingTreeClean: true`, `UNSIGNED`, `ds1tr-gen-v7`) and `SHA256SUMS.txt`.

Verified after each publication (anonymously): `/releases/latest` redirects to the new tag, every asset downloads at its expected size, `sha256sum -c SHA256SUMS.txt` passes, the attestation verifies for all six files, the release body equals the notes file in this repository. No downloaded executable was run. The description of 1.2.0 was revised once after publication, on the same day (text only: the stability summary, a shorter verification status and shorter known limits); the tag, the commit and the six files were not changed, and `docs/release-notes/v1.2.0.md` was brought in line with the published text.

The other four files of 1.2.1: `.blockmap` `729c88f96d5827e95bd1a5738d3c3dfaf00f1e368dcf5eb0e6781318b9bf059d`, `latest.yml` `561dbc4cfcbbddeb35199c52b63c908f97ce04f789ee07330e0ac8d30e36592c`, `release-manifest-1.2.1.json` `9ed41afdf562ced057699dcf2298b729838e92b38fbfb67ac1efd0438fd4f70c`, `SHA256SUMS.txt` `ab853a3f64d02e9df1684617152671a0dd014d07de2358d11661e5e0eb40a1f7`. The manifest records Electron 45.7.0 and electron-builder 26.15.3, as for 1.2.0.

The other four files of 1.2.0: `.blockmap` `4e2b112a4b67f28b68502587cb21213a8e39738ebce12ef061def05ba5657a06`, `latest.yml` `262a06b90ce8382e054839c2346bb2d7dcdc71d642c496ae903fa3036337e14f`, `release-manifest-1.2.0.json` `e0d114102bc0dbdb84ca1df4511d6143bd2c400bfafd529921b7a4a324cee832`, `SHA256SUMS.txt` `0968e5b4e257c4ee62648c9ebcc301c084517c2171bb57dda077315f3854c486`. The manifest records Electron 45.7.0 and electron-builder 26.15.3.

The 1.2.1 Nexus-edition files (built locally from the release commit; not uploaded by this project's tooling, not signed, no attestation): `DS1-Multi-Randomizer-1.2.1-Nexus-Setup-x64.exe` 162,427,568 bytes `cf9e03c5684335cbb0df99d92d35539395e108d537a792a8a341d8756e405059`, `DS1-Multi-Randomizer-1.2.1-Nexus-Portable-x64.exe` 161,785,986 bytes `160635ddbfeeedea293b3bbae70c5f664936f0a08105ba9213c92266cc894afd`.

The 1.2.0 Nexus-edition files (built locally from the release commit; not uploaded, not signed, no attestation): `DS1-Multi-Randomizer-1.2.0-Nexus-Setup-x64.exe` 162,418,077 bytes `c1e5f78ee4bb3cfe6ce6060f01dbf3ff989bf2955b5a493f1392519c5ae61e26`, `DS1-Multi-Randomizer-1.2.0-Nexus-Portable-x64.exe` 161,776,485 bytes `f99008441d92b553a6fe2280c59fc92200b15ce00a4b365882d9b0e71b5709d5`.

The 1.1.0 Nexus-edition files built for rehearsal (not uploaded, not signed, no attestation): `DS1-Multi-Randomizer-1.1.0-Nexus-Setup-x64.exe` 160,979,660 bytes `b84516dc28f1e3b4a489413c72ff82019262a5f66411af6462458cd0d7efbfde`, `DS1-Multi-Randomizer-1.1.0-Nexus-Portable-x64.exe` 160,342,941 bytes `dcf8a5b2dc304b475cc2da6849ab7e282b643f1153999d335ed0243308fd2ef5`.

## Withdrawn pre-1.0 builds

Before 1.0.0 the project published development pre-releases. They were withdrawn: the GitHub Release entries and assets of 0.37.0 to 0.41.0 were removed on 2026-11-08 after v0.42.0 was public; `v0.42.0` (commit `74bc582`; Setup `c41171bc...b411`, Portable `28963370...f7d`) and `v0.43.0` (commit `4d8f7da`, 2026-12-08, Setup 183,763,901 bytes `271429bb6c372cfbea9148c6ac488e54cdc73dee1294e31357220c7365b33229`, Portable 183,127,175 bytes `d683e032b00f20238d32c4ebd9196aeb2efeeba17cf84cbdd61ca196ba18e0ef`) were deleted before 1.0.0 was published. **Every `v0.x.x` Git tag was deleted as well; only `v1.0.0` and `v1.1.0` exist.** History was not rewritten and no force push was used, so the commits are still reachable by hash (they are named in the table below). The earlier per-version notes were removed from the tree; what mattered: 0.37.0 the first published build, with the in-app update checker; 0.38.x layout and update-checker fixes; 0.38.4 Electron 34 to 44; 0.39.2 generation profile v4; 0.40.0 v5 with the Ceaseless route rule (it showed 24.8 % end-to-end success); 0.41.0 v6 start-reachability Fog (the Asylum hard-lock fix); 0.42.0 v7 from the original FogMod annotation; 0.43.0 the redesigned interface, the removal of the update checker and the free-cursor helper (`docs/DECISIONS.md`).

Hashes below are SHA-256 of the assets as originally published (GitHub's own digest) for the withdrawn 0.37.0 to 0.41.0 entries.

| Version | Tag | Commit | Published | Asset | SHA-256 |
|---|---|---|---|---|---|
| 0.37.0 | v0.37.0 | d29c1c7040 | 2026-10-09 | `DS1-Multi-Randomizer-0.37.0-Portable-x64.exe` | `c6dff49260d68cfdeaefc89b8021d1e0878f222e92630dcd4b45b69d6507f2db` |
|  |  |  |  | `DS1-Multi-Randomizer-0.37.0-Setup-x64.exe` | `fda82f4c8018b0e85776e9c2a8e201188c6520c88a8ef28b81a119874d3ad30d` |
|  |  |  |  | `DS1-Multi-Randomizer-0.37.0-Setup-x64.exe.blockmap` | `d75d8f6f4818acf155fc14b4ee1604685374f38bd0fa71eb7829379e62f15ce1` |
|  |  |  |  | `latest.yml` | `a644ae81f8adc2a314cdd831298955e6ee446af455e020f30a40de4abc943757` |
|  |  |  |  | `release-manifest-0.37.0.json` | `f7092608adcf76a43a58131a5573d7c4bc175b27cbedd953eb8e33846d23db10` |
|  |  |  |  | `SHA256SUMS.txt` | `5c9a19cc48e3b1d43ada6d057903abf4326a3a6a117e831971e73cd543dfcd0a` |
| 0.38.0 | v0.38.0 | 1cda4f51e3 | 2026-10-09 | `DS1-Multi-Randomizer-0.38.0-Portable-x64.exe` | `ee10de7ff58d7bba235160c1a010cd29d6c8c3d9cf5ebebf114d6102e28778a1` |
|  |  |  |  | `DS1-Multi-Randomizer-0.38.0-Setup-x64.exe` | `0fccf14c8a2a16b51711844fb43a0ed771b25dc0a67350d18cfdd6ae3d6ba508` |
|  |  |  |  | `DS1-Multi-Randomizer-0.38.0-Setup-x64.exe.blockmap` | `ddcc2c0fd4890dd6070a714b411d99a6b6c23b7754457fddf2ad5da37e4417ca` |
|  |  |  |  | `latest.yml` | `c7c28ba7b3d178bb7a13a6d6b1ca54117fc8af76b0cb13eb69575099c9bd57a6` |
|  |  |  |  | `release-manifest-0.38.0.json` | `96f9997e176971a6a3b6b7c7d967eb00290c5c5c518494de7f910426f1c9a06c` |
|  |  |  |  | `SHA256SUMS.txt` | `feefe6dd269d5b51d310652824a6574f0899d9c39a1b7843fd51f3c9c6b8b853` |
| 0.38.1 | v0.38.1 | 040f071712 | 2026-10-09 | `DS1-Multi-Randomizer-0.38.1-Portable-x64.exe` | `590402a27cdf283f78e433b4b0fe347371c9c524dac0ddff1af99977d7a41774` |
|  |  |  |  | `DS1-Multi-Randomizer-0.38.1-Setup-x64.exe` | `2b2d4589af33ac913252858d247a32454ab7c9830c7decc0bf822f9619fa6094` |
|  |  |  |  | `DS1-Multi-Randomizer-0.38.1-Setup-x64.exe.blockmap` | `ac2ee453de4da80056f96ee7867b14898a1f552c765dbea2548fe27092aaa1d4` |
|  |  |  |  | `latest.yml` | `4a9c1ec1cac25b0ebe1a16e0d130b6cd961ac1ed18fa4c0af2ffe5da0419dd28` |
|  |  |  |  | `release-manifest-0.38.1.json` | `81b9261c7677634e7c2eeae816d1e67b599d2390950dc9e6226a1344a2f9e962` |
|  |  |  |  | `SHA256SUMS.txt` | `d4511659de66e1ec987646cfbc32920400003faed203a7159c09931995e035ce` |
| 0.38.2 | v0.38.2 | f546d4eea0 | 2026-10-09 | `DS1-Multi-Randomizer-0.38.2-Portable-x64.exe` | `627a759993195b6c0bb9cd13d22c8c37cfe72806670d16e6b1d6b92aabd53e1e` |
|  |  |  |  | `DS1-Multi-Randomizer-0.38.2-Setup-x64.exe` | `ef89c7d8546a87cb1f2537497acb5335a59c2894aa5171c465e44f50dd28f36a` |
|  |  |  |  | `DS1-Multi-Randomizer-0.38.2-Setup-x64.exe.blockmap` | `1f604ef018dd7d50e92862636c9762b5a456a1513ab179d460b86fe38f39ab06` |
|  |  |  |  | `latest.yml` | `cfa38386e6e72be9b710122f5ba505984b52e3fff53f17daf5756dba7f227b19` |
|  |  |  |  | `release-manifest-0.38.2.json` | `1d9bb4cea26b11a7ab192973b58c0eebe378263c4edd8795fbc2438a3dfc4ce4` |
|  |  |  |  | `SHA256SUMS.txt` | `d59c25c786faa54b8a7f2490dbbf7fa58c431bfdc9b5a9f30355d9940f4badd3` |
| 0.38.3 | v0.38.3 | f829c2d0ee | 2026-10-10 | `DS1-Multi-Randomizer-0.38.3-Portable-x64.exe` | `9e087cc841fa58ab1dc3df6f38e9098c1b0317c5285b0afa22dec73d0e99d251` |
|  |  |  |  | `DS1-Multi-Randomizer-0.38.3-Setup-x64.exe` | `c45fc4c756aad0be9de823b3f8629c8de1a0ebdfa035cbd16e2ceb9267b0d9b2` |
|  |  |  |  | `DS1-Multi-Randomizer-0.38.3-Setup-x64.exe.blockmap` | `a04b515e9494cac5c082325005548208c242d2b084b528c4d744573a393a9dfe` |
|  |  |  |  | `latest.yml` | `95d0a22f880b4dcdb820f7c9ef6674b3b5d0b0430042b548aae20adc2ebbab33` |
|  |  |  |  | `release-manifest-0.38.3.json` | `302fa7f5703295837d95eb076644cb8bcf152953ce93b1a0f05a52031cecad39` |
|  |  |  |  | `SHA256SUMS.txt` | `647c257610f7411d938884e345a34da50ae10f25dca397e87c47fe8fc1af8b5e` |
| 0.38.4 | v0.38.4 | baffdb4e90 | 2026-10-10 | `DS1-Multi-Randomizer-0.38.4-Portable-x64.exe` | `95aa683be7d6191f64fc3baaf715074485d443b769f7da758d841cd3f06f5420` |
|  |  |  |  | `DS1-Multi-Randomizer-0.38.4-Setup-x64.exe` | `a7426bebbb59dbb0d3ca5f77a80257d4efecbe9d7b16795e832c2db951ccd8a6` |
|  |  |  |  | `DS1-Multi-Randomizer-0.38.4-Setup-x64.exe.blockmap` | `3104dc1c6c1b98d37c1473b3bd7452a04cd37c69cff76281b775166f1d3c4544` |
|  |  |  |  | `latest.yml` | `62db00d5667d6d7c960ad3aac56056810d6a40381717265debd7d10c4144af17` |
|  |  |  |  | `release-manifest-0.38.4.json` | `c53ecc6ce15402ae2e35adff080a1c0d8c6285bc913b9d29f27d515602f3f915` |
|  |  |  |  | `SHA256SUMS.txt` | `13de8928807208b0befb80cdbaa8489aff8c992badf2e753318a45b1f6cfbb8c` |
| 0.39.0 | v0.39.0 | feb0499c27 | 2026-10-10 | `DS1-Multi-Randomizer-0.39.0-Portable-x64.exe` | `fcfed2cd01a623a479e8f7d8805bc7f0f87652101b136d7549326f410f377502` |
|  |  |  |  | `DS1-Multi-Randomizer-0.39.0-Setup-x64.exe` | `a1384ab5c11be40c3c4c731e084788bf840f7da071bc4ed2c4adecd4668f57ba` |
|  |  |  |  | `DS1-Multi-Randomizer-0.39.0-Setup-x64.exe.blockmap` | `fac3f90240d16233cce3022a094e280c93294cbb8f234c070462e042eb486301` |
|  |  |  |  | `latest.yml` | `9dd9f62d2aeba2496d106aaff90355bc7f29303d2f416aa56ede5bf02626a5ff` |
|  |  |  |  | `release-manifest-0.39.0.json` | `96e82dec804f50bc9caf50f96318802fd3d0ea9f22d746755a127953bf21452b` |
|  |  |  |  | `SHA256SUMS.txt` | `38f8094bc76ca7d1ec09cb9e70c72aa5e08b4533d829daa92699169e13c61e51` |
| 0.39.2 | v0.39.2 | 8ab421c45a | 2026-10-15 | `DS1-Multi-Randomizer-0.39.2-Portable-x64.exe` | `18cdf905e1f4e025b6fb2cdad70fd7a5f0c8008fb656880c60b731654f345608` |
|  |  |  |  | `DS1-Multi-Randomizer-0.39.2-Setup-x64.exe` | `14be5502af3355442600fa41f774d1b48f0f37d1716271710600f07784a8452d` |
|  |  |  |  | `DS1-Multi-Randomizer-0.39.2-Setup-x64.exe.blockmap` | `cfbc2de19729fed68a764e219ea2c99c571065ebabcb4b632b6941fdf2b469fa` |
|  |  |  |  | `latest.yml` | `d098effba8106de04a79dddfe4fbc7240d16463f7ddf76206ad102f35a8794f7` |
|  |  |  |  | `release-manifest-0.39.2.json` | `d807613349a565913bcbab5bafd289a83dd71834bad39bdf684e511ed5b932eb` |
|  |  |  |  | `SHA256SUMS.txt` | `4e0f28858bb7fb3667ab246701a292c6da5ffc11308ff76babf572e5404e4da5` |
| 0.40.0 | v0.40.0 | 170b1c74f6 | 2026-10-31 | `DS1-Multi-Randomizer-0.40.0-Portable-x64.exe` | `54a0f42b8ce17426012d535982809cbab42464c781766df8fe7ec79034899382` |
|  |  |  |  | `DS1-Multi-Randomizer-0.40.0-Setup-x64.exe` | `2fee532ed249d345b7e57bbc9eee7c1ce2cc59b39a2d9f74f535650a7d7a7ebc` |
|  |  |  |  | `DS1-Multi-Randomizer-0.40.0-Setup-x64.exe.blockmap` | `b47b9f19f07994dcc414ec0712ea17cdadf98e8a833f988810b510fe0ebc29d6` |
|  |  |  |  | `latest.yml` | `bdb9effca504bc0598bc58bf0c4a81cc0808c1fcdab2f82988fb930af1c779da` |
|  |  |  |  | `release-manifest-0.40.0.json` | `1bdb18832ad6d64576a8a492bd6960cad4f0984be9e4900df78fc1be6d77cca0` |
|  |  |  |  | `SHA256SUMS.txt` | `c6acee954dee33838522fac7e977fa4bd5f38988393ff98640d56749695804fe` |
| 0.41.0 | v0.41.0 | d76781efc6 | 2026-11-03 | `DS1-Multi-Randomizer-0.41.0-Portable-x64.exe` | `4bdf551ac4b914cbbdb29dbcb7d54b3ab3cb1f06777ff5c00da107940dc6edcb` |
|  |  |  |  | `DS1-Multi-Randomizer-0.41.0-Setup-x64.exe` | `4d96272daea501022353ff0b3d19019b5f2264b3b5db9461315eeab883724551` |
|  |  |  |  | `DS1-Multi-Randomizer-0.41.0-Setup-x64.exe.blockmap` | `8fd2ef1ff82679ae5998cb00c0870bde2cdc45847abac299ccb1b0845fc8a9ee` |
|  |  |  |  | `latest.yml` | `f40acb7bd8de27d2a62de3293bd8325bf6b113fa6acfb96bb9bf47a3a9dbe5eb` |
|  |  |  |  | `release-manifest-0.41.0.json` | `05597b77c25003b89012c7d39c0d0aa906db2da8bef85b2c94ca073355bcec6e` |
|  |  |  |  | `SHA256SUMS.txt` | `e3c498643130abf6f12376232a925f1f3c8cdc199764187bca463ffbd80ec4ef` |
