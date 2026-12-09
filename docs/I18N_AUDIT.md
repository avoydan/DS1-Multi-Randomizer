# Localization audit (before and after the 24-language work)

Produced with `node tools/i18n/audit.mjs` (the "before" numbers were taken from the repository at the pushed base `bb31958`, the "after" numbers from the same tool at the end of the work). See `docs/I18N.md` for the result and `docs/I18N_STYLE_GUIDE.md` for the rules translators followed.

## 1. Source language (English) before and after

| | Before | After |
|---|---|---|
| Leaf texts / base keys (plural forms counted once) | 1357 / 1348 | 1331 / 1321 |
| Areas (files per language) | 15 (incl. developer-only `smoke`) | 16 (`main` added: Electron main-process texts; `smoke` stays developer-only) |
| Languages | `en`, `pl` | 24 |
| Base keys with no literal or dynamic use (dead keys) | 29 | 0 |
| Hard-coded visible text in screens (`.tsx`, recursive) | 0 | 0 (a test now enforces it for every screen) |
| Sentence-like English literals in `.ts` builders and the main process (candidates triaged by hand) | 16 | 10 |
| Stitched fragments around `t()` (a sentence built from several keys) | 0 | 0 |
| Dynamic key patterns (`t(\`area.${x}\`)`) | 38 | 37 (each pattern is covered by a test that every possible value has a text) |

* **Dead keys removed (29).** Keys that no code used any more (old section/subsection titles and notes, retired phrases) were deleted from English and Polish, and the two coverage assertions that referred to them were dropped from `settingsCoverage.test.mjs`.
* **Main-process texts moved out of code.** The Electron main-process messages (folder picker, save dialog, startup failure, backend timeouts and crashes) used to be English/Polish literals in `electron/language.ts`; they are now the `main` area of every language, compiled into `electron/mainMessages.generated.ts` (6 keys, 24 languages).
* **The 10 remaining candidates are technical, not UI text** (checked one by one): `api.ts` and `readiness.ts` throw errors whose English text is only ever shown as *Technical details* behind a localized message and a stable code; `launchGame.ts` returns a result with `method` and a technical field and the renderer shows `app.launch.*` for it; `main.ts` and `startupLog.ts` write to the log file.
* **English source defects fixed while translating** (found by reading each text against the UI that shows it, then applied to English and Polish): the stale-world note now names the real buttons ("Apply to game" / "Generate again"); four option-conflict problems (`keysNeedWorldItems`, `lordNeedsKeys`, `randomStart`, `racePlusFair`) quote the real option labels instead of invented names ("Vanilla", "boss fogs", "Items and World items"); the German pilot's findings (nav and button budgets, ambiguous "restore" for settings reset) became style-guide rules; the hint export names its own language. Several more English-source observations reported by the translators (for example help texts that name a choice "Enabled" or "Classic shuffle" where the label differs, "turn Key placement off" for a dropdown, counts without plural keys, `{{owner}}` being an item) are listed in `docs/I18N.md` section 12 and are small follow-ups for the English source; every translation uses the real label instead.
* **Polish.** Polish now uses the official Dark Souls Remastered Polish names (see `docs/DECISIONS.md`).

## 2. Languages

Every language except `en` and `pl` was added in this work. All 24 now cover **100 % of the English keys of the active interface** (1048 base keys per language, 1321 minus the 273 developer-only `smoke` keys; plural forms are the ones the language needs) with no missing, extra or empty key and no placeholder error; `en` and `pl` additionally carry the 273 `smoke` keys. `node tools/i18n/validate.mjs all` reports no error for any language; the remaining warnings are the documented navigation-label length warnings (section 9 of `docs/I18N.md`).
