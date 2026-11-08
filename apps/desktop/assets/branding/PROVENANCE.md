# Branding and interface art: provenance

Corrected 2026-11-08 from the owner's statement.

## Classification

**AI-GENERATED PROJECT ASSET.** All the artwork below (the application icon, the sidebar mark, and every picture of the redesigned interface) was **generated specifically for DS1 Multi Randomizer by OpenAI / ChatGPT at the project owner's request.** It is original project artwork. It is **not** third-party artwork, **not** stock or licensed imagery, and **not** extracted from Dark Souls or any other game; no game file was used to make it. The generation prompts and exact model versions are not recorded in the repository.

| Asset | Used for | Origin |
|---|---|---|
| `apps/desktop/assets/branding/ds1tr-icon-source.png` (800 x 800 crop of the approved asset sheet; first version added 2026-10-06, replaced by the crop on 2026-10-08, commit `44d353b`) | master of the application icon | OpenAI / ChatGPT, for this project |
| `apps/desktop/build/icon.ico` | executable, installer and window icon | derived from the artwork above by `scripts/make-icon.ps1`; nothing added |
| `apps/desktop/src/assets/branding/app-mark.png` (256 x 256) | the mark in the About view | a scaled version of the same artwork |
| `docs/ui-redesign/ds1tr-ui-redesign-mockup.png`, `docs/ui-redesign/ds1tr-ui-redesign-banners.png` | the design mockup and the category banner sheet of the redesign; **design reference only** (no shipped file is cut from them since the production assets were integrated) | OpenAI / ChatGPT, for this project |
| `apps/desktop/assets/ui/**` and `apps/desktop/assets/branding/brand-bonfire-sword.webp` (the 24 slots listed in `apps/desktop/assets/ui/ASSETS.md`) | header art, category headers, tab icons, decorations | **production assets**: independent artwork generated for this project by OpenAI / ChatGPT on 2026-11-08 at the owner's request (generation notes in `apps/desktop/assets/ui/GENERATION_NOTES.md`: "built-in OpenAI image generation", original painterly dark-fantasy direction, no UI text, watermark, border, franchise logo or copied game artwork); delivered as full-size PNG, shipped as optimized WebP made by `apps/desktop/scripts/optimize-ui-art.py` |

## Rules for the art

- It carries **no text**: every label is real HTML text (Polish, English, accessibility, scaling).
- Unrelated decorations are separate files, placed and cropped independently by CSS; transparent PNG/WebP where transparency helps.
- An asset replaces another by taking its slot name in the same folder (`ASSETS.md`); the provenance above covers it as long as it is generated for this project at the owner's request. Anything from another source gets its own row here before it is committed.
- No web fonts: headings use the operating system's serif fonts.

## Notes

- The artwork shows a burning sword planted in a fire among ruins, and ruined-city scenery. Its subject resembles the bonfire motif of the Dark Souls series; the project is unofficial and says so (README, THIRD_PARTY_NOTICES.md, installer).
- Rights: the output was produced for the owner by a generative model; the project treats it as an asset the owner may use and distribute under the project's licence terms, subject to the image tool's terms of use (not reproduced here).
- **Nexus AI disclosure:** AI-generated visual material ships inside the mod and on its page. Together with the AI-written code it supports the tags **AI-Generated Content** and **AI Media** (`docs/PRE_NEXUS_AUDIT.md` section 7; wording in `docs/NEXUS_RELEASE_DRAFT.md`).
