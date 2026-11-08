# Branding assets: provenance

Recorded 2026-11-08 from the owner's statement.

| Asset | Used for | Classification | Origin |
|---|---|---|---|
| `apps/desktop/assets/branding/ds1tr-icon-source.png` (800 x 800, the clean crop of the approved asset sheet; the first, larger version came into the repository on 2026-10-06 and was replaced by the crop on 2026-10-08, commit `44d353b`) | master artwork of the application icon; `scripts/make-icon.ps1` converts it into `build/icon.ico` (16-256 px) | **AI-GENERATED PROJECT ASSET** | Generated specifically for this project by **ChatGPT / OpenAI** (generative image model) at the owner's request, then approved by the owner. The generation prompt and the exact model version are not recorded in the repository. |
| `apps/desktop/build/icon.ico` | executable, installer and window icon | AI-GENERATED PROJECT ASSET (derived) | Converted from the artwork above by `scripts/make-icon.ps1`; no other content added. |
| `apps/desktop/src/assets/branding/app-mark.png` (256 x 256) | the mark in the application's sidebar header | AI-GENERATED PROJECT ASSET (derived) | A scaled version of the same artwork (checked visually: same image). |

Notes:

- The artwork shows a burning sword planted in a fire among ruins. It is not a FromSoftware asset and no game file was used to make it. Its subject resembles the bonfire motif of the Dark Souls series; the project is unofficial and says so (README, THIRD_PARTY_NOTICES.md, installer).
- Rights: the output was produced for the owner by a generative model; the project treats it as an asset the owner may use and distribute under the project's licence terms, subject to the image tool's terms of use (not reproduced here). No third-party stock image or licensed artwork is included.
- **Nexus AI disclosure:** this asset is AI-generated visual material shipped inside the mod. Together with the AI-written code it supports the tags **AI-Generated Content** and **AI Media** (`docs/PRE_NEXUS_AUDIT.md` section 7; draft wording in `docs/NEXUS_RELEASE_DRAFT.md`).
- The icon stays in the project; it was not replaced because of the earlier "unknown" status.

## Interface art of the redesign (2026-11-08)

| Asset | Classification | Origin |
|---|---|---|
| `docs/ui-redesign/ds1tr-ui-redesign-mockup.png` (1672 x 941) and `docs/ui-redesign/ds1tr-ui-redesign-banners.png` (2172 x 724, seven category banners) | **OWNER-SUPPLIED CONCEPT ART, generator not confirmed**; they look like generative-AI output and are treated as AI-generated project assets until the owner states otherwise | Pasted into the working session by the owner as the design source of truth for the new main view; kept in the repository as the tracked source of every derived asset |
| `apps/desktop/src/assets/ui/*.jpg|png` (banner left/right art, tab icons, header ruins, corner flowers, cog) | derived: crops of the two images above | `apps/desktop/scripts/make-ui-art.ps1` (regenerable); only regions without baked-in text are used |
| `apps/desktop/src/assets/ui/brand-sword.jpg` | derived: crop of `ds1tr-icon-source.png` | same script |

**Open item for the owner (Nexus):** confirm which tool made the mockup and banner art. Until then they are disclosed as AI-generated (AI Media) and no claim of hand-made artwork is made. No web fonts are used; headings use the operating system's serif fonts.
