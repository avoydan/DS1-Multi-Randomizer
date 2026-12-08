# Code signing

## Status

**DS1 Multi Randomizer is not code-signed.** No release (GitHub or Nexus edition) carries an Authenticode signature, and the repository holds no signing certificate, signing service account, signing token or signing secret. The project does not take part in any third-party signing programme, so no signing programme is named anywhere in the application, the README or a release page, and none may be implied.

What this means for users:

- Windows SmartScreen can show "Unknown publisher" and antivirus software can warn about a new, unsigned download. We do not recommend disabling protection or adding an exclusion. See [false-positive reporting and verification](ANTIVIRUS_FALSE_POSITIVES.md) and [release trust](RELEASE_TRUST.md).
- Windows Smart App Control, where it is switched on, blocks unsigned applications and offers no per-app bypass.
- A matching SHA-256 checksum (`SHA256SUMS.txt`) shows that a file equals the published file. It is not a code signature and not a safety certification. GitHub releases additionally carry a build provenance attestation (see the README); it is also not a signature.

## What stays in the repository

The release tooling keeps a generic, **inactive** signing path so a signing identity can be added later without redesigning the pipeline:

- `tools/release/release-verify.mjs --require-signature --expected-publisher <name>` checks the Authenticode signature, timestamp and publisher of every executable listed in `tools/release/release-policy.json`. It is not used for the current releases, which are verified as unsigned (and must not be labelled signed).
- Signing a finished Setup executable changes its bytes, so a future signing step must run before the installer blockmap, the release manifest and `SHA256SUMS.txt` are produced, and those must be regenerated from the final signed bytes.
- Third-party files (Electron/Chromium and DirectX runtime DLLs, .NET runtime components) keep their own signature state and must never be signed with this project's identity.

No signing workflow, account, secret or certificate exists, and none was added by this document.

## Artifact inventory

Origin, licence and current signing state of every shipped executable are listed in [release trust](RELEASE_TRUST.md); the source of truth is [`tools/release/release-policy.json`](../tools/release/release-policy.json). Pins and licence evidence: [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md), [`engines/combined/vendor/UPSTREAM_PIN.md`](../engines/combined/vendor/UPSTREAM_PIN.md) and [`tools/fog-host/vendor/UPSTREAM_PIN.md`](../tools/fog-host/vendor/UPSTREAM_PIN.md).

## Options considered (researched 2026-11-01)

Nothing was bought, no account was created and nothing was applied for. Prices and eligibility come from the vendor and Microsoft pages named below on that date and change; re-check before acting. Microsoft's own statements (Learn, "SmartScreen reputation for Windows app developers", updated 2026-08) say: a valid OV or EV certificate still shows "unrecognized app" warnings until reputation accumulates; "EV certificates no longer bypass SmartScreen" and paying a premium for EV solely to avoid warnings "is no longer justified"; reputation builds from download volume and behaviour ("several weeks and hundreds of clean installs" is Microsoft's rough guide, not a threshold). **No option below removes the first-release warning.** Smart App Control blocks unsigned apps and gives no per-app bypass, so signing matters most for users who have it enabled.

| Option | Cost model | Who can get it | Setup / CI | Publisher identity | SmartScreen / Smart App Control |
|---|---|---|---|---|---|
| **A. Stay unsigned** (current) | Free | Anyone | Nothing to do | None ("unknown publisher") | Warnings on every new file until reputation accumulates (it starts from zero per file); Smart App Control blocks it. Mitigate with checksums, public source, GitHub attestation (GitHub edition) and the Nexus scan. |
| **B. Trusted OV / individual-validation certificate** (for example SSL.com IV listed at about US$129 per year; Certum "Open Source Code Signing" listed from about EUR 69 including a hardware card, stock and eligibility unconfirmed) | Yearly; CA/B Forum rules cap validity at 460 days since 2026-03-01 and require hardware-protected keys (since 2022-05-09), so a USB token (SSL.com lists +US$379) or a paid cloud-signing service is usually needed | Individuals via IV products; organizations via OV | Medium to hard: token signing is manual; CI needs a cloud signer (price not confirmed here) | Your validated name (individual) or organization | A valid signature satisfies Smart App Control; SmartScreen still warns until reputation builds, per Microsoft. |
| **C. Microsoft Artifact Signing** (formerly Trusted Signing) | Microsoft lists "starts at $9.99/month" (Basic); the Azure pricing page did not render prices, so treat as unconfirmed; billing starts at account creation, paid subscription required | **Public Trust: organizations in the US, Canada, EU, UK, Australia, New Zealand, Japan, South Korea, Singapore, Switzerland, Norway, Israel; individual developers only in the US or Canada** (Microsoft quickstart). Check your own country and legal status; whether a sole proprietorship counts as an organization was not confirmed | Azure portal setup, identity validation (1 to 20 business days), role assignments; the `azure/artifact-signing-action` GitHub Action with OIDC login (Windows runners) fits the existing workflow; certificates are short-lived, so every signature must be timestamped | Identity-validated name, not customizable | A valid signature satisfies Smart App Control; reputation still accumulates; Microsoft does not say warnings vanish. |
| **D. Microsoft Store** (future) | Microsoft states no registration fee for new individual or company developer accounts | Individuals allowed for non-business hobby projects (ID and selfie check) | MSIX packaging is a different build path (MSIX is signed by the Store); an EXE/MSI submission must be signed by you, be silent-installable and have a versioned HTTPS URL | Store-listed publisher | Store apps are not subject to SmartScreen download warnings. Store policy text does not address game-modding tools, so acceptance is at reviewer discretion; the Store build would also be a separate release. Not a near-term plan. |

**Decision for 1.0.0.** Ship unsigned, say so plainly, and rely on checksums, the public source tag, the Nexus scan and (for the GitHub edition) build provenance; do not buy anything for the first stable release. Signing may be revisited later on its own merits (SmartScreen / Smart App Control), most simply with option C where the owner's country and legal status are eligible, otherwise option B with a cloud signer. Do not choose EV for SmartScreen reasons. Whatever is chosen, expect warnings on early downloads and never describe a build as "trusted" or "safe" because it is signed.
