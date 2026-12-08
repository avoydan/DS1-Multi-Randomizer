# User interface architecture (category tabs, 2026-11-08; written for desktop 0.35.0)

The interface is a view of the configuration. It never decides what a world is: Basic / Advanced, the language, the help, the navigation and the sidebar consume no randomness, mutate nothing and are in no Seed Code, preset or history entry. Every control goes through one registry.

## One registry, one configuration

* `packages/contracts/src/settingsRegistry.ts` is the single description of every option: its field (`items.randomizeWorldItems`), its kind (toggle, select, range, pool), its section, whether the Basic view shows it, when it is available and **why not** (`settingState`), what changes together with it (`applySetting`) and which advanced values differ from the recommended ones (`customAdvancedSettings`). It is pure and tested in node; the generation never reads it, the backend validates the same combinations on its own (`configValidation.ts`).
* Labels and help live in the translation resources under the same id: `settings.<id>.label`, `settings.<id>.options.<value>`, `help.settings.<id>.{short,what,affects,limits,example,choices.<value>}`, `help.reasons.<reasonId>`. English is canonical, Polish is complete (`i18n/locales.test.mjs`).
* `docs/SETTINGS_INVENTORY.md` and `docs/settings-inventory.json` are generated from the registry, the resources and the defaults (`apps/desktop/scripts/settings-inventory.mjs`; `--check` and a test fail when they are out of date).
* The coupled resets are the ones the product always applied, now in one place (`applySetting`): the placement method puts the sampling-only options to that method's defaults, leaving the key modes turns Lordvessel / Lord Soul placement off, Race Mode + sets Fair, leaving a boss mode puts its chance / souls / stay-dead back, a custom pool turns hostile NPCs off, the fog randomizer puts the DLC back in. Nothing else is ever rewritten, and nothing is reset because a view or a language changed.

## Navigation (sidebar)

The sidebar (the brand and the six category tabs live in the header band above it): **Your game** (category tabs, run panel, history) · **Saved settings** (the current settings, restore the recommended ones, preset or Seed Code) · **Settings transfer** with the note "Import / Export" (the Seed Code of the current world, loading a code, what a code contains, and the settings as text) · a rule · **App settings** (language, updates, tools: plan preview, game files check, diagnostics, logs, internal test worlds on a developer build) · **About**. The former separate *Presets*, *Seed Code* and *Import / Export* entries are gone: Seed Code and import / export are one transfer view; every "Load seed" button leads there.

The header shows the **six category tabs** (Items, Enemies and bosses, Passages and fog, World and result, Keys and progress, Extras) only on **Your game**. A tab shows one category: a banner (art on both sides, the title and one line, drawn as text so both languages work), the category switch where there is one (Randomize items / enemies / Fog), the panels of options that apply now, and a collapsible **Advanced options** block. The tab and the open block are interface state of the window: they never reach the settings, a preset or a Seed Code (`ui/layout.test.mjs`).

## Header modes, sticky navigation, sidebar footer (1.0.0)

**Two header modes only** (`styles.css`, `.app-header`; pinned by `ui/headerShell.test.mjs`, measured in a real browser with `.workspace/tmp/ui-qa.mjs`):

- **COMPACT** (default, every window narrower than 1400px): the brand on its own row, the six tabs under it, one column.
- **WIDE** (from **1400px**): a CSS grid `max-content | minmax(0, 1fr)`: the brand in its own column, the tabs in the rest (never wider than 1040px, centred). The navigation cannot enter the brand's area because it has no cell there.

**The brand has one size at every width**: sword 130px high, "DS1" 58px, "MULTI RANDOMIZER" 21px, the game line 11px, in a column of at least `--brand-w` (328px; the art plus the widest line measure 320px). No media query touches it and nothing keys on the window height (the old `max-height: 820px` rule made "DS1" 24px on a 1447px window, and the old fixed 300 / 220px columns were narrower than the 320px brand, so the tabs covered it at 1200-1280px).

**Why 1400px.** The longest tab label ("Wrogowie i bossowie") is 151px wide at the 15px tab font; a tab has 12px of padding. One row needs brand column 328px + gap 22px + header padding 38px + 6 tabs of at least 163px + the 15px scrollbar = 1383px; 1400px adds a margin (tabs are 165.8px wide there, 173px from 1447px on, where the 1040px cap starts). Below it the tabs go under the brand (1266px and 1366px are two rows: the one-row layout has no breathing space there).

**Sticky (CSS `position: sticky`, no script).** In WIDE the whole header (151px) stays on screen. In COMPACT only the tab row stays: the header sticks at `top: -150px` (the brand row), so the brand row scrolls away and the tabs remain (125px) instead of a 275px band. `--pin-h` is the height of the part that stays (151px / 125px); everything that sticks below it uses it: the navigation of the sidebar, the run panel (`.game-side`) and `scroll-padding-top` (keyboard focus is never hidden under the header). The header paints its own dark base under the art, so cards scrolling under it never show through.

**The sidebar is a fixed column of the application**: a flex column as tall as the page; the navigation (`.sidebar-top`) sticks under the header, the version (`.sidebar-foot`) sticks to the bottom edge of the window, the space between is the flexible empty area. The version is the only footer content: the former "Ready" status pill is gone (it only said the engine process answered). No `overflow` on the column (it would stop the sticky parts) and no height computed from the viewport.

## One global readiness status

The main view shows two cards at the top: the game (folder, "Change game folder") and **one global status** — "All randomizers ready" (green check, plus "All required components are available.") or "Randomizers need attention" with the concrete problem below it and Retry. `ui/readiness.ts` is the verdict, a pure function over the real conditions: the engine of the application answers; the game is found, complete and its pristine snapshot exists (the game card owns that message; this card stays hidden meanwhile); the packaged components exist (the backend's own `engineStatus` from `/pipeline/plan`: the item/enemy randomizer with its data tool, and the fog host; probed with a known-valid default configuration so the person's current switches cannot fail the probe); the local fog data is prepared from the user's game (`/world-data/prepare`). It is "ready" only when every one of them reported success: a missing, empty or still-running answer is "checking", never "ready" (`ui/headerShell.test.mjs`). It is deliberately one line, not a dashboard: details appear only when something is wrong. The former "Fog randomizer ready" card (shown only while the fog switch was on) and the sidebar "Ready" pill are gone.

## Popups and menus (1.0.0)

**Root cause of the reported overflow** (the Seed "..." menu at a ~1297px window made the document wider and hid the right edge of the page): the menu was `position: absolute; left: 0; min-width: 190px` inside a `position: relative` wrapper (`.menu-anchor`), so it always grew to the right of its trigger; with the trigger 6px from the window edge the menu ended at x = 1443, inside the document's scrollable overflow, and nothing in the page could stop it. Help tooltips used the same pattern.

**One model for every popup** (`ui/overlay.ts`, pinned by `ui/overlay.test.mjs`): a pure `placeOverlay()` takes the trigger's box, the popup's natural size and the visible window (`document.documentElement.clientWidth` x `window.innerHeight`) and returns where the popup goes: preferred below the trigger and start-aligned; **FLIP** to the left / above when the preferred side does not fit; **SHIFT** (clamp) so that the popup stays 8px inside every window edge; the popup is **limited** to the window (`max-width: calc(100vw - 16px)`, text wraps; `max-height`, it scrolls inside itself). Rendering (`ui/PopupMenu.tsx`, the help tooltip in `ui/HelpPanel.tsx`): a **portal on `document.body` with `position: fixed`**, so the popup is out of the document flow and its place can never take part in the width of the page, whatever container (`container-type`, `overflow`, `transform`) it is opened from. It is measured before the first paint, follows the trigger while the page scrolls (capture-phase `scroll`) or the window is resized (`ResizeObserver` + `resize`), and closes on Escape or a pointer-down outside.

**One shared component.** `PopupMenu` is the only place that renders `role="menu"`: the Seed menu in the "ready to apply" and the "applied" state of the run panel and the "..." menu of every history entry go through it (audit: no other menu, dropdown or popover exists; the language and category selectors are native controls). Nothing masks an overflow: no `overflow-x: hidden` on `html`, `body`, `#root`, the shell or the content (the one `overflow-x: auto` is the category tab strip in the phone layout, a scroller of its own).

**Verification** (real Chromium 158 (Chrome 158.0.8127.108), headless, `.workspace/tmp/ui-menu-qa.mjs` against the preview stub): the run-panel menu in both states, the history entry menu and the right-most help tooltip are opened at the top, the middle and the bottom of a long page, at window widths 900, 967, 1100, 1266, 1280, 1296, 1366, 1447, 1600 and 1920 (height 818): the popup lies inside the window (8px margin), `scrollWidth <= clientWidth`, and the sidebar / content positions do not move when the popup opens. Result: 120 situations (10 widths x 4 popups x 3 scroll positions), 117 popups opened (the other 3 are the help tooltip at the top of the page at 900 / 967 / 1100px, where no help button is in view at that scroll position; the same tooltip is checked in the middle and at the bottom of the page), **0 outside the window, 0 documents wider than the window, 0 layout shifts** when a popup opens. The reported case (the Seed menu at 1296px, trigger 6px from the right edge): the menu now spans x = 1050..1240 inside a 1281px window, opening to the left of its trigger.

## Basic and Advanced

The layout (`ui/layout.ts`, a view of the registry; the registry in `packages/contracts` is unchanged and still owns every option, rule and help text):

* **Items**: master switch, *What to randomize* (world items, NPC gifts, shops, starting class, starting equipment and, when that is on, starting weapon types); Advanced: enemy drops, guaranteed enemy drops.
* **Enemies and bosses** (the pattern of the design): master switch, *Ordinary enemies* and *Bosses* side by side (switch, scaling, replacement chance / switch, boss replacement and the boss chances that apply), Advanced in two columns (placement method, size fit, difficulty fit, strictness, type replacement, replacement in ordinary slots, unique bosses, Second Bell Gargoyle, Gwyn weakening, roaming boss souls / mimics, mosquitoes, same enemy, Pinwheel, hostile NPCs, roaming bosses stay dead) and the custom enemy pool.
* **Passages and fog**: master switch, *Kinds of passages* (ordinary, boss, warps, major and minor PvP, Lordvessel gates); Advanced: random start, disconnected gates, Bed of Chaos fall, strength by distance, Pacifist mode, game language.
* **World and result**: DLC (a one-line note replaces it while Fog is on: DLC is then always included), the spoiler file with its warning, the summary of the current world.
* **Keys and progress**: *Key items* (key placement, Lordvessel, Lord Souls, item difficulty) and *Progress* (progression logic, require Lord Souls, allow skips and glitches).
* **Extras**: classic options (soul items, Fashion Souls, Laundromat) and the game conveniences (Skill Issue Mode; the former free-cursor switch was removed). The conveniences component stays mounted whatever tab is open, because it reports whether generation may start.

Every visible registry option is drawn exactly once (tested). Basic / Advanced as two modes no longer exist: *basic* is what the tab shows, *advanced* is the collapsible block. A block that holds a value different from the recommended one **opens by itself and counts it on its header** ("2 changed"), and a dot marks a tab with such a value, so nothing custom is out of sight.

## Help

Every drawn option has a `?` button next to its name. Hover or keyboard focus shows the short explanation (tooltip); Enter / Space / click opens the full panel (what it does, what it affects, limits and dependencies, an example where one helps, an explanation of **every choice** of a dropdown, the one currently selected marked, and a note when the evidence is only partial). The `?` stays usable on disabled options; the panel then names the reason. A select also shows the explanation of the selected choice under itself. Escape closes the panel. Coverage is enforced: 59 / 59 drawn options, 15 selects with all their choices, both languages (`src/ui/settingsCoverage.test.mjs`).

## Dependencies

**Reveal rule (decision of 2026-11-08, `docs/DECISIONS.md`; it replaces "disabled and says why").** An option that cannot do anything in the current configuration (`settingState().enabled === false`) is **not drawn**; an option that works but carries advice (`warning`) is drawn with the advice. The category switches are always drawn. Nothing is lost: the field keeps its value (switching Starting equipment off does not reset Starting weapon types) and the option returns with the same value when its condition is met again. To stop a tab from silently looking empty, a group with nothing to show says what unlocks it, in words and with a link to the tab that holds the switch ("Not shown yet: Turn on Item randomization to change this option. Open: Items"); a category switch that is off shows one line ("Turn on "Randomize enemies" to see its options."). `ui/layout.test.mjs` walks the configuration space and checks that every hidden option has a reason written in both languages whose unlocking option is itself drawn, and that every empty group names it. The `?` help of an option (and its reason text) is unchanged.

## Options that are not drawn

`items.guaranteeEarlyWeapon` ("Guarantee early weapon") and `items.balancedEarlyLoot` ("Balanced early loot") have **no effect** and never had any with real game data (not features of the original randomizers either: `docs/EARLY_OPTIONS_AUDIT.md`): the extracted-data path of the combined engine never reads them; the real pipeline produces identical files with them on and off (`apps/backend/scripts/settingEffectReal.mjs`). `items.randomizeProtectedItems` is refused by validation. The fields stay in the configuration, in presets and in Seed Codes, so an old code means what it always meant; only the control is not drawn. The audit also found that "Progressive" enemy scaling produces the same files as "By area"; the choice stays and says so.

## Build channels

`build-info.json` carries a `channel`: `public` (what a player gets; a `--release` build is always public) or `internal` (testers). The internal test worlds are shown only on the internal channel; in a public build the optional shortcut **Ctrl+Shift+Alt+F12** shows them for the session. This only decides what the interface shows; it is not a security boundary. Hint sheet, Diagnostics, Support bundle and Run history are public. `release-verify.mjs` refuses a signed public release that is not a public-channel build. A packaged app that cannot read its build information is treated as public.

## Accessibility

Switches are native checkboxes with `role="switch"` and labels; help buttons have labelled names (`aria-label`, `aria-expanded`, `aria-controls`, `aria-describedby`); accordions are buttons with `aria-expanded` / `aria-controls`; mode buttons use `aria-pressed`; reasons and warnings are `role="note"` and linked with `aria-describedby`; focus is always visible (gold outline); no text is below 11 px (tested); layout reflows at 1180 / 1000 / 760 px, the help panel becomes a bottom sheet on narrow windows; there is no horizontal scrolling at 1366×768 (100 %, 125 %, 150 %) or 1920×1080.

## Terminology (before → after)

| English before | English now | Polish now |
|---|---|---|
| Randomize | Generate world | Generuj świat |
| World items | Items lying in the world | Przedmioty leżące w świecie |
| Protect selected gift/shop progression entries | Protect progression gifts and shop goods | Chroń dary i towary sklepowe ważne dla postępu |
| Starting class | Starting class stats | Statystyki klasy startowej |
| Starting items | Starting weapon types | Rodzaje broni startowej |
| Fashion Souls | Split armor sets | Rozdzielaj zestawy zbroi |
| Laundromat Mixup | NPC outfits | Stroje NPC |
| Soul items | Soul items (choices spell out what happens) | Przedmioty-dusze |
| Difficulty | Item difficulty | Trudność przedmiotów |
| Placement algorithm: Sampling / Classic permutation | Placement method: Pick a replacement for every spot / Shuffle existing enemies | Metoda rozmieszczenia: Wybierz zamiennik dla każdego miejsca / Przetasuj istniejących wrogów |
| Scaling | Enemy strength scaling | Skalowanie siły wrogów |
| Normal enemy replacement | Replace regular enemies with | Zwykłych wrogów zastępuj |
| Placement (fit) | Size of replacements | Rozmiar zamienników |
| Difficulty mode / strictness | Difficulty matching / Matching strictness | Dopasowanie trudności / Ścisłość dopasowania |
| Type replacement | Replace by kind | Zamiana według rodzaju |
| Prevent same enemy | No replacement by the same kind | Bez zamiany na ten sam rodzaj |
| Pinwheel Chaos | Keep Pinwheel, replace its clones | Zostaw Pinwheel, zastąp jego klony |
| Replace second Gargoyle | Second Bell Gargoyle | Drugi Bell Gargoyle |
| Gwyn spawn nerf | Lord Gwyn as a replacement boss | Lord Gwyn jako boss zamiennik |
| Traversable non-boss fogs | Ordinary fog gates | Zwykłe bramy mgły |
| Warps between areas | Warps between locations | Teleporty między lokacjami |
| Lordvessel gates | Golden Lordvessel fog gates | Złote bramy mgły Lordvessel |
| Random start outside Asylum | Random start | Losowy start |
| Scale enemies and bosses (fog) | Strength by distance from the start | Siła według odległości od startu |
| Glitched logic | Allow skips and glitches | Dopuść skipy i glitche |
| In-game text language | Language of fog messages | Język komunikatów mgieł |
| Generate spoiler log | Save the spoiler file | Zapisz plik ze spoilerami |

Config keys, enums and serialized values did not change.

## Verified meanings (what the help says, and where it comes from)

* **Split armor sets (Fashion Souls)**: on = each armor piece is shuffled on its own; off = regular armor sets found in the world are exchanged as whole sets (engine config and generator).
* **Soul items**: *Shuffled* like any item; *Replaced* turns the smaller souls (Soul of a Lost Undead … Soul of a Great Hero) into other consumables before shuffling; *Transposed* adds the boss souls to the pool and each has a 75 % chance to become a weapon made from that soul.
* **Keep Pinwheel, replace its clones (Pinwheel Chaos)**: on = the main Pinwheel in the Catacombs stays and is not used as a boss elsewhere, its fourteen one-hit clones are replaced by regular enemies with normal health.
* **Replace respawning mosquitoes**: off = the six respawning Blighttown swamp mosquitoes stay and are not used elsewhere.
* **No replacement by the same kind (Prevent same enemy)**: a regular enemy is never replaced by an enemy of its own kind.
* **Pacifist mode**: in the warps made for boss-arena exits the two flags that tie leaving to defeating the boss are cleared (read from FogMod's own code, `GameDataWriter.cs`; the exact in-game effect was not observed: the help says so).
* **Guaranteed early weapon / Balanced early loot**: no effect (see above).
* **Roaming boss souls**: the share of the souls a boss gives in its own arena that it drops in a regular spot. **Roaming bosses stay dead**: on = no respawn (played in the game).
* **Lord Gwyn as a replacement boss (Gwyn weakening)**: the chance Gwyn is rejected when a boss is drawn (Strong 85 %, Medium 60 %, None 0); it changes nothing about Gwyn himself.
* **Fog**: ordinary gates, boss gates, warps, major / minor PvP gates (the gates the fog data tags as PvP; partial evidence), golden Lordvessel gates, random start (sixteen start points), disconnected gates (the two sides of a gate randomized independently), strength by distance from the start, skips and glitches counted as usable, the Kiln of the First Flame kept at the end.

## Differences from the mockup (`docs/ui-redesign/ds1tr-ui-redesign-mockup.png`, main view redesign of 2026-11-08)

* The window keeps the **native frame** (no custom title bar, no minimize / maximize / close drawn inside the header): changing the window creation is outside a UI redesign.
* **Interface art** is the set of 24 production assets generated for this project by OpenAI / ChatGPT (slots and files in `apps/desktop/assets/ui/ASSETS.md`, provenance in `apps/desktop/assets/branding/PROVENANCE.md`), shipped as optimized WebP (about 0.9 MB, `scripts/optimize-ui-art.py`). No text is baked into any picture, so the titles are real text in both languages; the brand name is real text next to the sword. No file is cut from the mockups, which stay in `docs/ui-redesign/` as reference. Headings use the operating system's serif fonts (no web font).
* **Intentional differences from the mockup**: *Strictness* is not shown while the difficulty fit is a random mode (it only applies to the curve modes: reveal rule); the boss-chance slider appears only when its mode is chosen (it was drawn permanently in the mockup); a game folder / readiness strip sits above the category (the mockup assumes the game is found); the run panel and the hint card share a sticky right column (the hint card is the help panel's empty state, and the full explanation opens in the same place); on narrow windows the right column moves above the tab content and the tabs scroll.
* Look at it without the application: `npx vite --config vite.preview.config.ts` in `apps/desktop`, then `http://127.0.0.1:5180/preview.html?phase=applied|ready|generated|working|error|repair|blocked&lang=pl|en` (`generated`, `working` and `error` start from an original game; clicking Generate world plays the scenario) (canned answers, no desktop shell and no backend; it is not part of the build or the package).
