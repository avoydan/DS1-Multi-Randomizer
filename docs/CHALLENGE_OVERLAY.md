# Challenge Overlay 1.0

Status: **IMPLEMENTED, tracker BLOCKED, RUNTIME QA PENDING.** Everything below that says "verified" was verified on synthetic data or by reading the code. Nothing was run against a real game window, a real DPI change, OBS or Windows. The overlay does **not** appear over the game in this build, because the build has no way to follow the game window (section 3).

## 1. What it is

A small card above the Dark Souls Remastered window that shows the world **applied to the game right now**: the application name, the master seed, a compact World ID (or the full Seed Code, about 150 characters, wrapped over several lines on a taller card; a code longer than 300 characters is shown as the compact World ID, labeled as such, never cut off), the generator profile, the Spoiler Integrity status (UNSPOILED / SPOILED / UNKNOWN), the first-reveal date (SPOILED only) and a faint, changing watermark. It is a trust indicator for challenge runs and for streams. It is not a proof (section 7).

It never changes the game, never reads the game's memory, never takes the keyboard, the mouse or the focus, and changes nothing about a world: the Seed Code, the RNG, the generated files and the generator profile (`ds1tr-gen-v7`) are untouched. The settings are application settings, not part of the settings registry or of any preset.

## 2. Architecture

```
renderer (main window)  --IPC-->  main process  --one-way IPC-->  overlay window (the same bundle, ?overlay=1)
   settings card                  ChallengeOverlayController       draws the card it is sent
   answers world requests         GameWindowTracker (interface)
   (its loopback API client)      createOverlayWindow
```

- `electron/challengeOverlaySettings.ts`: validation of the stored settings (a bad field takes its default, numbers are clamped).
- `electron/challengeOverlayGeometry.ts`: placement from the game's **client area** in physical pixels (nine positions, a 12 DIP margin, size 75/100/125/150 %, a card that does not fit shrinks to 60 % and otherwise is not shown; the compact card is 288x128 DIP, the full-Seed-Code card 320x200 DIP).
- `electron/challengeOverlayModel.ts`: the view model (World ID, watermark, "unavailable" card, staleness limit) and the strict parser of the backend's answer.
- `electron/challengeOverlayController.ts`: the lifecycle; every dependency (tracker, window, world source, clock, timer) is injected, so it is tested without Electron.
- `electron/challengeOverlayWindow.ts`: the only place that touches Electron for the overlay window.
- `electron/gameWindowTracker.ts`: the `GameWindowTracker` interface and `noGameWindowTracker` (`available = false`).
- `electron/trayPolicy.ts`, `electron/challengeOverlayTimers.ts`: the tray rules and the one timer (kept out of `main.ts`, which has no periodic timer by a pinned test).
- Backend: `POST /api/overlay/applied-world` (`core/appliedWorld.ts`), read-only.

The renderer decides nothing: main computes the view, the renderer only draws and localizes it. The overlay window has one capability, `overlayHost.onView`, and cannot call anything. The language is put in the window's address when it is created (a language change takes effect the next time the window is created).

## 3. Following the game window: BLOCKER

**Requirement.** The overlay is bound to the real Dark Souls Remastered window (not a monitor), positioned in its client area, and reacts to start/exit, move, resize, monitor change, DPI change, minimize/restore and focus loss/gain, event-driven and passive, with no helper process, no `spawn`, no polling of `tasklist`/PowerShell/WMI and no hooks that inject into the game.

**Finding.** The current architecture has no passive, documented way to get this. Electron has no API for another application's window. The repository has no FFI or native module (`package-lock.json` has none; `electron-builder.yml` has no `asarUnpack` or native rebuild). A helper EXE or a `spawn` is forbidden by the deadlock-investigation constraints. `desktopCapturer` lists windows only by polling and captures their pixels, so it is rejected.

**Basis of this conclusion.** The earlier full specification and the "follow game window" supplement were not available (not in the repository and not in the working transcript); this work followed only the latest specification. If the owner already approved a tracking mechanism there, the verdict below must be revisited.

**Therefore:** the tracker is a BLOCKER, reported and not worked around. The overlay is built behind the `GameWindowTracker` interface. This build supplies `noGameWindowTracker`, the settings card says so, and the switch cannot be turned on (the main process also refuses `enabled: true`). Nothing is created while it is off or unavailable.

**Options for the owner (none implemented):**

| Option | How | What it needs | Risk |
|---|---|---|---|
| 1. In-process FFI (for example `koffi`) to `user32`/`dwmapi` | `SetWinEventHook` with `WINEVENT_OUTOFCONTEXT` for location, foreground, minimize and destroy events, plus `GetClientRect`/`ClientToScreen`/`GetDpiForWindow` | a prebuilt native binary in the package: signing, antivirus reputation, `asarUnpack`, Electron-ABI testing | the callback runs on the main thread's message loop (stability must be shown); an unverified binary dependency (forbidden until it is justified and verified) |
| 2. A small in-repo N-API addon doing the same | same API calls | a native build step and its toolchain | heavy native compilation, a new binary to sign and scan |
| 3. Do nothing | keep the interface and the null tracker | nothing | the overlay never appears |

Both real options use only documented, passive Windows APIs, create no process and touch no Job Object. Neither may use `WINEVENT_INCONTEXT`, `SetParent`, hooks on keyboard or mouse, DLL injection, DirectX hooks or memory reads. The decision and a verified binary come first; then the tracker is one new file implementing `GameWindowTracker`. Its physical-pixel client rectangle is what `computeOverlayPlacement` expects.

## 4. Settings

A separate section in the application settings. Defaults: off, top right, 100 %, background 85 %, compact World ID, watermark on, tray off. Controls: enable switch (disabled with an explanation when the build cannot follow the game window), a 3x3 position selector, size 75/100/125/150 %, background opacity (20 to 100 %), World ID or full Seed Code, watermark switch, "keep in the system tray", and a preview computed by the main process from the current settings (it draws the same card; it needs no game window). There is no monitor selector.

## 5. Applied World and Spoiler Integrity

Shown: only the world that is actually applied. Never the last generated world and never the one selected in Run History.

- The source is the **activation journal** (one small file read, no hashing): a finished (`active`) journal whose package matches the history entry whose status is `applied`. An unfinished or foreign journal, a mismatch or a missing record is `unreliable`.
- The status comes from the existing Spoiler Integrity ledger. There is no second ledger.
- A reveal, an Apply and a Restore make the interface tell main (`overlay:world-changed`); main asks the interface (which owns the loopback API client) for the answer and validates it strictly. A refresh also runs once a minute, and only while the card is visible. An answer older than 3 minutes is "unavailable". Nothing is polled while the card is hidden.
- After Restore vanilla, or when the information is not reliable, the card says "unavailable". A stale UNSPOILED is never shown.
- Known limit: a manual change of game files outside the application is not noticed (the journal is trusted, as everywhere else in the application, and the expensive file hashing is not done on a timer).
- A missing overlay never means SPOILED. The status is only what the ledger holds.

## 6. Window and lifecycle

- Created only after the backend is ready and the main window exists (the controller is configured after the `WINDOW_CREATE` stage). Created only when the game window is visible and in the foreground; hidden when it is minimized or not in the foreground; destroyed when the game window is gone.
- A standard `BrowserWindow`: transparent, frameless, `focusable: false`, `skipTaskbar`, always on top, click-through (`setIgnoreMouseEvents(true)`), `showInactive` only (never `focus`), no developer tools, navigation and new windows denied, sandbox and context isolation on. No content protection: OBS window or display capture can see it.
- Bounds are set in physical pixels through `screen.screenToDipRect`; the zoom factor carries the size setting.
- Off means off: no `BrowserWindow`, no tracker, no timer, no subscription (`controller.resources` reports it and a test checks it). Quit disposes the controller and the tray.
- No render loop. The card is redrawn only when its content changes (a JSON key avoids redundant redraws); the watermark changes once per 60 s time bucket.

## 7. Watermark

12 faint dots on a 48-cell grid, derived from SHA-256 of `ds1tr-overlay-watermark-v1|Seed Code|status|app version|60-second bucket`. It uses no key, no DPAPI, no secret, no user or hardware identifier and no randomness, and the module reads no clock (the time is passed in). The code is public, so anyone can compute the same pattern. It is a visual hindrance to a static fake screenshot, **not** cryptographic proof.

## 8. Tray

Optional, only while the overlay and its tray setting are both on. The menu has Show and Quit; Quit ends the application completely (the backend included). Closing the window hides it to the tray only when the tray exists and the application is not quitting. Turning the tray (or the overlay) off destroys the tray and shows a hidden window again, so the application is never left running invisibly. If the tray cannot be created the window closes normally.

## 9. Limits

- **Exclusive fullscreen:** an ordinary window cannot be drawn above it. The overlay targets windowed and borderless windowed. Whether `screen-saver` level always-on-top is enough above borderless is a runtime QA item.
- **DPI:** the game may be DPI-unaware and its coordinates virtualized. Whether the tracker's rectangle and Electron's DIP conversion agree on several monitors with different scaling is a runtime QA item.
- Capture: visible to OBS window and display capture by design.

## 10. Security and privacy

- Every overlay IPC handler in main checks that the sender is the main window; the overlay window's preload can only receive.
- The main process starts no process for the overlay and makes no network request (the only `fetch` is the interface's loopback client, pinned by `offlineRuntime.test.mjs`). The answer from the interface is parsed strictly; anything unexpected is an error answer.
- Forbidden and absent (statically checked): DLL injection, DirectX hooks, game files, game memory, cursor manipulation, forced focus, global keyboard or mouse hooks, `WINEVENT_INCONTEXT`, `SetParent`, `tasklist`/PowerShell/CMD/WMI, helper EXE, extra outbound connections, administrator rights. GameCursorHelper is not restored and the way existing processes are launched is unchanged.
- No new dependency.

## 11. Verification status

Labels: IMPLEMENTED (the code exists), VERIFIED (checked on synthetic data or by reading the code), NOT TESTED (can be tested, was not), BLOCKED BY RUNTIME QA (needs a real Windows machine, game window or tool that must not be used here).

| Item | Status |
|---|---|
| Settings validation, placement geometry (compact and full card), view model, watermark, controller lifecycle, tray policy, answer parser | IMPLEMENTED, VERIFIED on synthetic data (`challengeOverlay.test.mjs`, `challengeOverlayWiring.test.mjs`) |
| Applied World endpoint (journal + ledger) | IMPLEMENTED, VERIFIED on a synthetic game folder (`appliedWorld.test.mjs`) |
| Static IPC and window-flag checks; no process, network or hook API in the overlay modules | IMPLEMENTED, VERIFIED by reading the sources (text checks, not behaviour) |
| 24-language strings | IMPLEMENTED, VERIFIED by key and placeholder validation and aligned with the existing UI terms; no click-through; visual QA (EN, PL, FI, JA, TH) is pending |
| Settings card, preview, overlay card drawing (React) | IMPLEMENTED, type-checked; NOT TESTED in a browser or in Electron |
| Electron overlay window (`challengeOverlayWindow.ts`), tray, packaging of `overlayPreload.cjs` | IMPLEMENTED; BLOCKED BY RUNTIME QA |
| **Game-window tracker** | **ARCHITECTURE BLOCKER: needs an owner decision** (section 3); not implemented |
| Overlay over the real game, monitor and DPI changes, ALT+TAB, click-through on Windows, OBS, tray with the overlay on, RAM and CPU | BLOCKED by the tracker, then BLOCKED BY RUNTIME QA (section 12) |

## 12. Combined runtime-QA plan (isolated Windows; nothing here was run)

**A. Remaining Spoiler Storage requirements**
1. Real DPAPI: `spoilerKeyDpapi.test.mjs` (headless Electron) and `server.storageLeak.realworld.test.mjs`.
2. The Portable QA "installation key 0 bytes" FAIL: repeat the Portable run with the new key diagnostic; the log line `spoiler storage key: ...` names the reason if there is no key. Compare Setup and Portable.
3. Migration: an older install with readable plaintext worlds. Those worlds become UNKNOWN (never UNSPOILED), SPOILED keeps its timestamps, the plaintext is sealed and removed.
4. No spoiler leaks in the run folder, package, logs and exports; the manifest and package digest match.
5. Setup, Portable and the Nexus archive each start, generate, apply and restore.

**B. Challenge Overlay** (needs the tracker decision first)
1. The overlay over the real game: windowed and borderless; exclusive fullscreen is expected not to show it (record what happens).
2. Move and resize the game window; move it between monitors; different DPI on each monitor; change the scaling while running; change the resolution.
3. Minimize, restore, ALT+TAB, focus loss and regain: the overlay hides and returns, never takes the focus, the game keeps the keyboard and the mouse (click-through).
4. Live Spoiler Integrity: apply a world (UNSPOILED), reveal the Hint Sheet (SPOILED and the date appear without a restart), Restore vanilla (unavailable), a damaged ledger (UNKNOWN).
5. OBS window capture and display capture show the overlay.
6. The tray: enable, close the window (hidden), Show, Quit (the backend ends too); turn the setting off (the window returns). Also: Windows sign-out and shutdown while the tray is active (the close handler hides the window whenever the application is not already quitting, which must not hold up the end of the session).
7. No orphaned resources after quit or after the game exits (no overlay window, no timer); RAM and CPU while visible and hidden.
8. Visual QA in EN, PL, FI, JA, TH (the card and the settings card).

**C. New QA infrastructure** (not built here)
- A helper for the packaged-QA run that reports the overlay window count and the tracker state, and a fake game window (a plain test window with a known client rectangle) so that B.1 to B.3 can be repeated without the real game.

**D. Final generator compatibility**
- Golden 13/13 on the final commit, `ds1tr-gen-v7` unchanged, HostVersion 0.7.3, the same Seed Code and the same game files for the same inputs as before the overlay.
