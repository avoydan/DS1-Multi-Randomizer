# Localization style guide

Companion of [I18N.md](I18N.md) and [I18N_GLOSSARY.md](I18N_GLOSSARY.md). Everyone who translates a language of DS1 Multi Randomizer (human or tool) follows this guide. English (`apps/desktop/src/locales/en`) is the source of truth.

## 0. The rule above all others: translate meaning in context, never isolated strings

Before translating a key:

1. Open its entry in the **context sheet** (`node tools/i18n/context.mjs`, files in `.workspace/i18n/context/<area>.txt`, or `--stdout <area>`). It says where the text appears (file:line, kind of element: button, tab, label, tooltip, popup, list item, sentence), which parameters it receives and what the option or screen actually does.
2. For settings, read the option table at the top of `settings.txt` and the matching `help.settings.<id>.*` texts: a label means what its help text says it does, not what its English words suggest.
3. If you are not sure what a gameplay or randomizer term means, **look at the implementation or the surrounding UI** (`apps/desktop/src`, `apps/backend/src`, `docs/`) and do not guess.
4. Use the official Dark Souls Remastered term where the game has one ([glossary](I18N_GLOSSARY.md)). Do not coin local equivalents for proper names, Souls mechanics or randomizer terms just to get everything translated (sections 3 and 4).
5. Naturalness and correct meaning win over literalness. A translation that reads like a translation is a defect.

## 1. Files and format

- One folder per language: `apps/desktop/src/locales/<code>/<area>.json`, the same files as English: the 14 areas of the interface plus `main.json` (the six texts the Electron main process shows itself: native dialog titles and startup errors; it has a context sheet like the others and `node tools/i18n/sync-main-messages.mjs` turns it into `electron/mainMessages.generated.ts`). `smoke.json` is developer-only and exists for `en` and `pl` only (section 9). Codes: `en es zh-CN pt-BR tr de ko pl fr zh-TW it uk ja cs th pt-PT sv fi hu no nl vi ro da`.
- Same keys, same nesting, **same key order** as English. No extra keys, no missing keys, no empty strings, no comments or `TODO` markers.
- UTF-8 without BOM, 2-space indent, final newline. Straight characters only where the language uses them; use the language's own quotation marks and punctuation (section 6).
- Plural keys: English has `key_one` / `key_other`. Provide **exactly the plural categories the language has for whole numbers** (`Intl.PluralRules`; `_other` is always required): `_other` only for ja, ko, zh-CN, zh-TW, th, vi; `_one` + `_other` for es, pt-BR, pt-PT, fr, de, it, tr, sv, fi, hu, no, nl, da (and en); `_one` + `_few` + `_other` for cs and ro; `_one` + `_few` + `_many` + `_other` for pl and uk. `node tools/i18n/validate.mjs <code>` prints the required forms; never stitch a number and a word together by hand.
- Run `node tools/i18n/validate.mjs <code> --warnings` before handing a language in. It must report no errors; read every warning (length budgets of section 6, text that looks English). A sentence that is legitimately identical to English (a proper name, a word that is the same in your language) is reported as an error: tell the maintainer, who adds the key to `tools/i18n/allow-unchanged.json`; do not reword a correct text only to silence the check.

## 2. Things that are never translated

Keep exactly, character for character (the validator checks them):

- Product and game names: `DS1 Multi Randomizer`, `Dark Souls Remastered`, `Steam`, `Windows`, `GitHub`, `Nexus Mods`.
- Technical names: `FogHost`, `DsrDataTool`, `FogMod`, upstream project names, `ds1tr-gen-v7`, `DS1TR1-…` Seed Code text, preset prefix `DS1TR`, commit SHAs, URLs, file and folder names (`DarkSoulsRemastered.exe`, `settings.json`), environment variables, keyboard keys (`Ctrl+C`).
- Error codes (`FOG_RETRIES_EXHAUSTED`, `RETIRED_PROFILE`…). The **message** is translated; a code only ever appears in technical details.
- `{{placeholders}}`: same names, same count, no spaces added or removed inside the braces, never translated. Move them wherever the grammar needs them.
- HTML-like tokens and the `<USER>` `<HOST>` `<USER_DATA>` `<TEMP>` `<GAME_DIR>` markers of the redaction text.
- Technical details shown "in English" stay English; only their lead-in sentence is translated.
- Keyboard keys are **not** protected: write the key the way keyboards of your language are labelled (German "Strg+C", most others "Ctrl+C").
- **Names that the game itself writes at runtime** (an enemy, boss or item name that the application receives as a parameter such as `{{owner}}`) are English in every language. This is a known limitation, documented in `I18N.md`. In languages that decline nouns or need an article, put such a parameter inside the language's quotation marks (German „{{owner}}“) so that no case or gender has to agree with an unknown English name.

`Seed Code` is the product's own term, not a game name. Translate it with a natural, **consistent** term of the language (section 4) and keep the code format `DS1TR1-…` itself untouched.

## 3. Dark Souls names

- Language that has game text (es fr de it pt-BR pl ja ko zh-CN zh-TW): use the name the game uses in that language, taken from the glossary. No re-translation, no "better" wording. `es` follows the Latin American game text, `pt-PT` the Brazilian game text for names only (the game has no European Portuguese).
- Language without game text (tr uk cs th sv fi hu no nl vi ro da): proper names stay English (`Firelink Shrine`, `Lordvessel`, `Pinwheel`). Translate only the words around them. The few generic words with a natural meaning (bonfire, souls as currency, hollow, undead) may be rendered when the language's own gaming community uses a settled word; if you are not sure, keep English.
- Names with no official text anywhere (ordinary enemies, `Mimic`, `Titanite Demon`…): English everywhere.
- Inflecting languages (pl uk cs hu fi ro tr de): put the name in its dictionary form inside a construction that needs no case ending ("the boss Pinwheel", "the item Lordvessel"), or use the apostrophe/hyphen suffix the language prescribes for foreign names. Never decline an English name into a form that cannot be found again.
- Polish follows the official Polish names as well (project policy since the 24-language work; see `DECISIONS.md`).

## 4. Randomizer terms (one meaning, one word, per language)

Choose one natural word per language, put it in the language's term sheet (`.workspace/i18n/terms/<code>.md`, kept by the translator, copied into the report) and use it everywhere. These are **our** terms, not Dark Souls names, so they are translated by meaning:

| English | What it is in the product |
|---|---|
| world | One generated result: items, enemies, bosses and fog gates together. **Generate world** creates a new one. It is not the game's "world" in the lore sense. |
| Seed Code | A text (`DS1TR1-…`) that recreates one exact world: settings + seed. Loading one generates that world straight away. |
| Preset | A text (`DS1TR…`) with settings only; never a seed, so it never recreates a particular world. Preset ≠ Seed Code. |
| Apply to game / Restore original game | Install the generated world into the Dark Souls Remastered files / put the untouched original files back. "Apply" is not "start"; "Restore" is not "uninstall". |
| fog gate, boss fog gate, warp, passage / transition | Fog gate: the misty doorway in Dark Souls, whose destination the fog randomizer changes. Warp: a teleport between locations. Passage/transition: a way from one area to another. Use the game's own word for "fog gate" if the glossary has it, else a plain description. |
| key placement, Race Mode, Race Mode +, Skill Issue Mode, Laundromat Mixup | Randomizer **feature names**: keep `Race Mode`, `Skill Issue Mode`, `Laundromat Mixup` in English as names; explain in the language where the text around them needs it. `NPC outfits` (the option label of Laundromat Mixup) is translated by meaning. |
| spoiler file | A text file listing where things are, for players who want to know the result. |
| Fair / Unfair / Very unfair | Item difficulty levels of the item randomizer. |
| retired generator profile | A generator version (v1, v2) that no longer exists in 1.0.0 (section 8). |
| readiness ("All randomizers ready") | One global status for the item, enemy and fog engines, not for Dark Souls itself. |
| randomizer (the item, enemy and fog tools) | **Default: the recognisable loanword `randomizer`**, written the way the language writes foreign nouns (inflected only where that reads naturally: es/pt-PT *randomizer(s)*, fi *randomizer* + case endings, sv *randomizern* / *randomizers*, no *randomizeren*, vi *trình randomizer*). The product name already shows "Randomizer", so a native coinage next to it makes two words for one thing; players of Dark Souls know the loanword from the community tools. A native word is kept only where it is already established and is the same word the community uses: hu *randomizáló*, cs *randomizér* (decision 2026-12-10, `I18N.md` section 14). Never mix the loanword and a native word in one language. |
| pickup / spot / slot | A pickup is an item lying in the world (or a gift, drop, shop good) that the item randomizer can change; a spot or slot is a place that holds one. Pick two plain words and keep them apart. |
| key, key item, progression item | Keys are the items the world needs to progress (Basement Key, Master Key, Crest of Artorias, Lordvessel, Lord Souls ...). "Progression" means the safety logic that keeps every area reachable. |
| boss arena, roaming boss | An arena is where a boss fight happens; a roaming boss walks around outside a boss room. |
| Embers | Items that upgrade weapons in the game: use the word the glossary gives for "ember". |

Two things the translators of the pilot language found: the English word "world" has two meanings (the generated world, and the game's own world in the lore sense: German splits them, "Welt" and "Spielwelt"; do the same if your language has two words), and "Apply" is a verb the interface reserves for putting a generated world into the game: if your platform's convention uses another verb for "Apply" in settings dialogs, keep the one that matches **this** meaning.

## 5. Tone and wording per language

- Short, calm, direct. Imperative or impersonal forms for buttons and instructions; avoid chatty phrasing.
- Buttons and menu items: an imperative verb (or the language's Windows convention) with no trailing period: "Generate world", not "Generating". Tabs and navigation: a noun or a short noun phrase.
- Address of the reader, chosen once per language and kept: **prefer a form that avoids the pronoun**. When a pronoun is unavoidable: de Sie, fr vous, es tú (no voseo, no vosotros), pt-BR você, pt-PT impersonal / "o seu" (avoid "você"), it tu, nl je, sv/da/no du, fi and hu impersonal (imperative / passive), cs vy, pl impersonal ("Wybierz…") with "ty" only where unavoidable, uk ви, ro dvs. impersonal (infinitive/imperative), tr siz, ja です・ます, ko 합쇼체/해요체 consistently (one of them), zh-CN 你, zh-TW 你, th neutral polite without gendered particles (no ครับ/ค่ะ), vi bạn.
- Sentence case for ordinary text in every language (German nouns capitalised as the language requires). No ALL CAPS beyond English `eyebrow` strings, where the **casing is part of the design** (`ABOUT & LEGAL`): translated eyebrows are written in uppercase where the script has case.
- Use the language's quotation marks (« », „ “, 「 」, “ ”…), spacing before `: ; ? !` (fr: narrow no-break space before `: ; ? !` and inside « »), CJK full-width punctuation (zh, ja) and the Thai/Vietnamese rules; no mixing of half- and full-width punctuation in one text.
- Numbers, dates, durations come from `Intl` (`localeOf`), not from the text. A text that contains a number receives it as a parameter. **Literal numbers inside the help texts** (10,000, 1.5, 85%) are written by the translator in the language's convention: decimal and thousands separator, and the space before a percent sign (a no-break space where the language writes one: German, French, Finnish, Swedish, Czech ...).
- Do not stitch fragments (prefix + word + suffix) and do not assume word order: each key is a whole sentence or label of its own.

## 6. Where text must stay short

Layout is part of the translation. Texts in these places have a length budget; a longer translation is a defect to fix by shortening, not by tiny fonts. The validator warns above the budgets (`node tools/i18n/validate.mjs <code> --warnings`); the layout sweep (900 to 1920 px, `tools/i18n/qa`) has the last word.

| Place | Keys | Budget (characters: Latin and Thai / CJK and Hangul) |
|---|---|---|
| Settings tabs, pinned at the top, **six on one line** | `app.tabs.<id>` | ≤ 20 / ≤ 9, and **no single word longer than 15 characters** (a compound does not wrap) |
| Sidebar navigation | `app.nav.game` `saved` `transfer` `settings` `about` | ≤ 18 / ≤ 8, no single word longer than 15 (an entry may wrap to two lines, a long word cannot) |
| Primary buttons | `app.run.randomize` `apply` `randomizeAgain` `restore` `restoreShared` | ≤ 26 / ≤ 12 |
| Phase chips | `app.phase.*` | ≤ 28 / ≤ 14 |
| Chips | `common.chips.*` | ≤ 14 / ≤ 6 |
| Header tagline | `app.header.tagline` | one line at 1266 px (checked by the sweep) |
| Option labels | `settings.*.label` | wrap to two lines at most (about 44) |
| Seed pill label (main card) | `app.rightCard.seedLabel` | as short as the word for "seed" allows (`Seed: {{seed}}` in languages that say *seed*; uk *Сід*, zh *种子* / *種子*): the pill shows a shortened Seed Code (`DS1TR1-…`) and **truncates by design** with an ellipsis (full code in the tooltip and the copy button), so a long label pushes the `DS1TR1-` prefix out of view |
| Readiness-row buttons (`Try again`, `Change game folder`, `Use this folder`) | `game.components.retry` `game.changeFolder` `game.useFolder` | one word per line is fine; the button may wrap to **two** lines, never three, and a product name (`Remastered`) is never cut in the middle (the text column has a 78 px floor, `styles.css` `.readiness-row`; the sweep flags `name-split` and `stacked-button`) |

Full sentences (`app.state.*`, notices, help texts) have no budget; they wrap. English itself is already over the budget in `app.run.restoreShared` (31 characters): keep the action pair if you can, shorten otherwise.

## 7. Semantics that must survive translation exactly

- **Generation failure** (`app.generationFailed.*`, `errors.*`): the retries are internal and are not a user-visible failure. The **final** failure means: the new world was **not created**, the game that is currently applied is **unchanged**, the user can try again. Never write that the applied game is damaged, broken or modified, and never write that anything was "restored" unless it was.
- **Retired profiles v1 / v2** (`RETIRED_PROFILE`): these generator versions were retired in 1.0.0. A Seed Code or preset made with them cannot recreate its world. Worlds that were already generated may keep Apply and Restore. There are no downloads. Keep this exact meaning.
- **Readiness**: "All randomizers ready" and its failure states describe the item, enemy and fog engines together. Never fall back to wording that names only the fog randomizer.
- **Settings that never change the world** (language, launcher settings) must not read as if they change a Seed Code.
- **The fog event messages language** is a game setting stored with the world and Seed Code, separate from the app language. Keep the distinction.
- **Apply and Restore are file operations with verbs of their own.** *Apply to game* installs a generated world (the same label on the main button and on every history row: the history button does not launch the game; once the world is applied the button becomes *Launch game*). *Restore original game* puts the untouched files back. Neither verb may be used for a savegame, for resetting the settings or for undoing one option: the settings reset (*Reset to recommended settings*) uses a reset verb that is **not** the verb of *Restore* (semantic QA pass, section 13 of `docs/I18N.md`).
- ***Generate again* always means a new world**; *Regenerate files* (history) recreates the same world. If one language word could mean both, add the word *new* or *same* to the label.
- **A label quoted inside a sentence is the real label of that control**, as written in the same language (checked by `tools/i18n/quotes-check.mjs`). The sentence that tells people to verify the game files in Steam names the label of the Steam client in that language (Steam localizes it: *Verify integrity of game files* is not the label of every client).
- **A Seed Code does not contain the language of the app**, but it does contain the language of the fog messages (a world setting). Never write a bare "the language".
- **Retired means deliberately withdrawn and no longer supported**, not broken, expired, deleted or banned, and never the word used for *Older profile* (still valid).
- Safety wording (offline play, verify files in Steam, restore before generating again) keeps its force: do not soften warnings and do not add promises.

## 8. Accessibility texts

`aria-label`, `title`, tooltip and screen-reader texts are translated like any other key; they live in the same JSON files (for example `app.progressAria`, `app.run.seedAria`, `app.nav.label`). They describe the purpose, not the look.

## 9. Developer-only text

`smoke.json` is the text of the in-app test panel. It is shown in internal builds, and in a public build only after a hidden developer shortcut, and exists for `en` and `pl` only; every other language falls back to English there. The completeness test exempts this area explicitly (decision recorded in `DECISIONS.md`).

## 10. Handing a language in

1. All 15 files present (14 areas + `main.json`), validator clean, no warnings you cannot explain; then `node tools/i18n/sync-main-messages.mjs` is run by the maintainer.
2. A short term sheet: the chosen word for each term in section 4 and any glossary exception.
3. Notes on anything you could not decide from the context sheet, with the key.
4. State plainly that the language was written without review by a native speaker (the project's translations are AI-produced; see `I18N.md`).
