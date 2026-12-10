# Challenge Overlay 1.0

Status: **IMPLEMENTED (tracker included), RUNTIME QA PENDING.** Everything below that says "verified" was verified on synthetic data, on mocks or by reading the code. Nothing was run against a real game window, the real Koffi library, a real DPI change, OBS or Windows. The tracker has never executed a native call.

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
- `electron/gameWindowTracker.ts`: the `GameWindowTracker` interface (`start(listener, onFailure?)`) and `noGameWindowTracker` (`available = false`, used on platforms without the tracker).
- `electron/windowsGameWindowTracker.ts`, `electron/win32Api.ts`, `electron/win32Loader.ts`: the passive Windows tracker (section 3).
- `electron/trayPolicy.ts`, `electron/challengeOverlayTimers.ts`: the tray rules and the one timer (kept out of `main.ts`, which has no periodic timer by a pinned test).
- Backend: `POST /api/overlay/applied-world` (`core/appliedWorld.ts`), read-only.

The renderer decides nothing: main computes the view, the renderer only draws and localizes it. The overlay window has one capability, `overlayHost.onView`, and cannot call anything. The language is put in the window's address when the window is created, and a later language change is sent to the existing window (`overlay:language`), so the overlay is not switched off and on.

## 3. Following the game window: passive tracker (Koffi)

The owner approved Koffi as a native dependency **inside the Electron main process**. A helper EXE and a custom C/C++ addon are **not** approved; `SetWinEventHook` is not used in this iteration.

### 3.1 Mechanism

Passive foreground-window tracking by polling. Only the foreground window is looked at; nothing enumerates windows or processes, and the title is never used.

Windows APIs (exactly these 10, pinned by `challengeOverlayWiring.test.mjs`):

| DLL | Functions |
|---|---|
| user32 | `GetForegroundWindow`, `IsWindow`, `IsWindowVisible`, `IsIconic`, `GetWindowThreadProcessId`, `GetClientRect`, `ClientToScreen` |
| kernel32 | `OpenProcess` (only `PROCESS_QUERY_LIMITED_INFORMATION` = 0x1000, once, in a `try/finally`), `QueryFullProcessImageNameW`, `CloseHandle` |

Not used: `PROCESS_ALL_ACCESS`, `PROCESS_VM_READ`, memory reads, `EnumWindows`, process snapshots, hooks, `SetParent`, cursor or focus calls. No process is spawned.

### 3.2 Polling

- Game in the foreground: 200 ms. Game not in the foreground: 500 ms. Overlay off: no polling and no timer. The numbers are the starting values; final values come after the CPU measurement (section 12 B).
- A recursive `setTimeout` chain: a poll never overlaps the previous one. Changes are emitted only when the state changed; the controller does not call `setBounds` when the geometry key is unchanged. There is no render loop.
- The process image path is **not** queried on every tick. Identity is `{hwnd, pid, verifiedAt}`:
  - HWND/PID reuse is checked every tick with `IsWindow` and `GetWindowThreadProcessId` (the pid must still be the one verified);
  - the image is verified again on return to the foreground and every 30 s (`IDENTITY_RECHECK_MS`); a foreground window that is not the game is remembered for 10 s so that other programs do not cost an `OpenProcess` per tick;
  - an identity is never kept unverified indefinitely.
- The game is recognized by the **process image path** ending in `DarkSoulsRemastered.exe`; when the game folder is known, the full path must match it (case-insensitive, normalized).
- A native read error hides the overlay and drops the identity; 5 errors in a row stop the tracker and report `read-failed:<code>` as a tracker failure.

### 3.3 Follow Game Window

The overlay appears when the game has started and is in the foreground; follows it over a move, a resize, another monitor and a DPI change; disappears on ALT+TAB to another application, on minimize and on game exit; and returns when the game is foreground again. The default is the top-right of the **client area** with the 3x3 selector; there is no monitor selector.

### 3.4 DPI and DIP

The tracker returns the client rectangle in **physical pixels** (`GetClientRect` + `ClientToScreen`). Electron works in DIPs, so main converts with `screen.screenToDipRect`; `monitorScaleAt(rect, monitors)` picks the monitor with the largest overlap (as Windows does; the nearest one if none overlaps, scale 1 if no monitor is valid), and the size setting is applied through the zoom factor. The application's own DPI awareness is **not** changed. Covered synthetically at 100/125/150/200 %, with negative coordinates and with a window on the border of two monitors. **Not verified:** whether the coordinates of a DPI-**unaware** game window are virtualized and then disagree with Electron's conversion; this is a runtime-QA item.

### 3.5 Lazy initialization and failure

- Koffi is loaded only inside `loadWin32Api()` (`win32Loader.ts`), called from the tracker's `start`, which the controller calls only when the backend is ready, the main window is shown and the overlay is enabled. With the overlay off there is no Koffi, no tracker, no overlay window and no watermark timer. `main.ts` never names Koffi.
- A load or declaration failure becomes a tracker failure: the settings card shows "unavailable" with a bounded, safe diagnostic (`overlay.trackerFailed`; the user-profile path is stripped), the overlay stays off, the randomizer is not affected, and the next `configure` retries. There is no fallback through a helper EXE, PowerShell or `tasklist`.
- Supported: Windows x64 only. Other platforms report `unsupported-platform`.

### 3.6 Security

Native calls exist only in the main process. The renderer and the overlay window cannot reach Windows APIs. Handles are `intptr_t` and checked to be safe positive integers; out-parameters use fixed Buffers (pid 4 bytes, RECT 16, POINT 8, image path 4096 WCHARs); rectangle sizes and coordinates are range-checked. The process handle is opened only for the image-path query and closed in `finally` (a failed `CloseHandle` is counted). A read error, a lost window or an uncertain identity hides the overlay.

### 3.7 Koffi dependency review

| Check | Result |
|---|---|
| Source | the official `koffi` package on npm (Koffi project by Niels Martignène); version taken from the registry |
| Licence | MIT, compatible with the project; `LICENSE.txt` is shipped as `Koffi-MIT.txt`; `THIRD_PARTY_NOTICES.md` updated |
| Version | **2.16.4** (pinned exactly in `package.json` and `package-lock.json`). 3.5.0 was rejected: newer (2026-12-09), a recent leak regression (fixed in 3.4.1 on 2026-12-06), a per-platform optionalDependencies distribution |
| Compatibility | N-API module, so it is not tied to an Electron ABI; Node 24 and Electron 44.7.0 compatibility is expected from N-API but **NOT TESTED** here |
| Architectures | the 2.16.4 tarball contains all platform prebuilds; only `win32_x64` is shipped and used |
| Binary provenance | the tarball integrity (`sha512-EE31wJCADvsUntlzrbWvSh9Eii6hRJRWYSREWqWnKT+f3j0PWt7cFp7Gzb6FKtEk/yBIJu/HxfzfDl+FcDp1Sg==`) matches the lockfile; `koffi.node` (1 602 048 bytes, sha256 `b79db60f...7992d`) and `index.js` (20 869 bytes) are pinned in `apps/desktop/scripts/koffi-pin.json` and verified at staging time and again by `release-verify` |
| Known issues | no CVE or advisory was found in the sources checked (Snyk, Socket); a search is not proof |
| Signing | `koffi.node` is **unsigned** and has no version resource. The project stays unsigned; no new signing requirement. An antivirus may react to an unsigned native module (runtime-QA item) |
| No compiler for users | the prebuilt binary is used; users need no compiler or runtime |
| Install script | `koffi` has an npm `install` script (`cnoke --prebuild`) that loads the prebuilt in a child node and falls back to a CMake source build if loading fails. Locally it was bypassed with `--ignore-scripts`. In CI (`npm ci`, Windows, Node 24) it is expected to just load the prebuilt; **NOT TESTED** |

### 3.8 Packaging

The package does not rely on electron-builder collecting `node_modules` (the build stages a minimal `package-app` with no dependencies) or on `asarUnpack`:

- the JS wrapper is copied to `dist-electron/vendor/koffi/index.cjs` (inside `app.asar`);
- the native module is copied to `resources/koffi/win32_x64/koffi.node` through `extraResources`, **outside** the asar (Koffi looks for it in `process.resourcesPath/koffi/<triplet>/`);
- `stage-koffi.mjs` verifies every byte against `koffi-pin.json` before copying; `release-policy.json` lists the native file as a third-party binary and the notice as required; `release-verify.mjs` fails on any `*.node` or `node_modules/koffi` inside the asar and on a wrong wrapper or binary;
- the Nexus configuration extends the base one and inherits the entry; Setup, Portable and Nexus therefore carry the same file. In development the loader falls back to `require('koffi')`.
- Checked statically only (`scripts/stageKoffi.test.mjs`, `release-tools.test.mjs`). **No package was built.**

## 4. Settings

A separate section in the application settings. Defaults: off, top right, 100 %, background 85 %, compact World ID, watermark on, tray off. Controls: enable switch (disabled with an explanation on a platform without the tracker; a tracker that failed to load shows the diagnostic), a 3x3 position selector, size 75/100/125/150 %, background opacity (20 to 100 %), World ID or full Seed Code, watermark switch, "keep in the system tray", and a preview computed by the main process from the current settings (it draws the same card; it needs no game window). There is no monitor selector.

**Settings inventory.** These are application settings, stored in the application's own settings file like the language and Skill Issue Mode. They are not generator settings: not in the settings registry, in `docs/settings-inventory.json`, in a preset or in the Seed Code (a test checks this). `docs/SETTINGS_INVENTORY.md` says where application settings live and refers here.

## 5. Applied World and Spoiler Integrity

Shown: only the world that is actually applied. Never the last generated world and never the one selected in Run History.

- The source is the **activation journal** (one small file read, no hashing): a finished (`active`) journal whose package matches the history entry whose status is `applied`. An unfinished or foreign journal, a mismatch or a missing record is `unreliable`.
- The status comes from the existing Spoiler Integrity ledger. There is no second ledger.
- A reveal, an Apply and a Restore make the interface tell main (`overlay:world-changed`); main asks the interface (which owns the loopback API client) for the answer and validates it strictly. A refresh also runs once a minute while the card is visible, and again on re-show when the cached answer is older than 10 s. Nothing is polled while the card is hidden and the game is not in the foreground, except that an event (reveal, Apply, Restore) refreshes at once even when the game is hidden.
- **No stale UNSPOILED.** The cache TTL is **90 s** (was 3 min): if the status source cannot be reached, the card shows "unavailable" after at most 90 s. An event invalidates the cached answer at once (the card is hidden until the new answer arrives), bumps a version and discards any in-flight answer that started before the event, so a pre-Reveal answer can never overwrite a post-Reveal one. A failed or invalid answer is "unavailable", never the previous status.
- With the main window hidden and the tray active the world request still goes through the main-window renderer (it owns the loopback API client). Whether Chromium throttles a hidden renderer enough to delay the answer is a runtime-QA item; if no answer arrives the TTL makes the card "unavailable".
- After Restore vanilla, or when the information is not reliable, the card says "unavailable". A stale UNSPOILED is never shown.
- Known limit: a manual change of game files outside the application is not noticed (the journal is trusted, as everywhere else in the application, and the expensive file hashing is not done on a timer).
- A missing overlay never means SPOILED. The status is only what the ledger holds.

## 6. Window and lifecycle

- Created only after the backend is ready and the main window exists (the controller is configured after the `WINDOW_CREATE` stage). Created only when the game window is visible and in the foreground; hidden when it is minimized or not in the foreground; destroyed when the game window is gone. A tracker failure leaves the overlay off and reports it to the settings card.
- A standard `BrowserWindow`: transparent, frameless, `focusable: false`, `skipTaskbar`, always on top, click-through (`setIgnoreMouseEvents(true)`), `showInactive` only (never `focus`), no developer tools, navigation and new windows denied, sandbox and context isolation on. No content protection (`setContentProtection` is not used). That does **not** by itself guarantee that OBS sees it: Display Capture and Window Capture are expected to show a normal topmost window, while Game Capture hooks the game's graphics and is expected **not** to include a separate window. These are expectations from how the capture modes work, **not tested**; compatibility is not declared before a real OBS test (section 12 B).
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
- **Polling latency:** a move is noticed within one poll (up to 200 ms in the foreground), so the card may lag a fast window drag slightly.
- **Unsigned `koffi.node`:** an antivirus may flag it.
- Capture: no content protection is set; whether OBS Display, Window or Game Capture shows the overlay is untested (section 6 and section 12 B).

## 10. Security and privacy

- Every overlay IPC handler in main checks that the sender is the main window; the overlay window's preload can only receive.
- The main process starts no process for the overlay and makes no network request (the only `fetch` is the interface's loopback client, pinned by `offlineRuntime.test.mjs`). The answer from the interface is parsed strictly; anything unexpected is an error answer.
- Forbidden and absent (statically checked, with a contract that distinguishes the approved passive window read in `win32Api.ts` from process launching): DLL injection, DirectX hooks, game files, game memory, cursor manipulation, forced focus, global keyboard or mouse hooks, `SetWinEventHook`, `SetParent`, `tasklist`/PowerShell/CMD/WMI, helper EXE, extra outbound connections, administrator rights. GameCursorHelper is not restored and the way existing processes are launched is unchanged.
- One new dependency, approved by the owner: Koffi 2.16.4 (section 3.7). The renderer and the overlay window never touch it.

## 11. Verification status

Labels: IMPLEMENTED (the code exists), VERIFIED (checked on synthetic data or by reading the code), NOT TESTED (can be tested, was not), BLOCKED BY RUNTIME QA (needs a real Windows machine, game window or tool that must not be used here).

| Item | Status |
|---|---|
| Settings validation, placement geometry (compact and full card), view model, watermark, controller lifecycle, tray policy, answer parser | IMPLEMENTED, VERIFIED on synthetic data (`challengeOverlay.test.mjs`, `challengeOverlayWiring.test.mjs`) |
| Applied World endpoint (journal + ledger) | IMPLEMENTED, VERIFIED on a synthetic game folder (`appliedWorld.test.mjs`) |
| Stale-UNSPOILED prevention (immediate refresh, version discard, 90 s TTL) | IMPLEMENTED, VERIFIED on mocks; NOT TESTED at runtime |
| Live language update of an existing overlay | IMPLEMENTED, VERIFIED on mocks; NOT TESTED at runtime |
| **Game-window tracker** (`windowsGameWindowTracker.ts`, `win32Api.ts`, `win32Loader.ts`) | IMPLEMENTED, VERIFIED on a fake Koffi and a fake Win32 API (identification, follow/hide/return sequence, HWND/PID reuse, rate, no overlap, errors, handle release). **Never run against real Windows; the real Koffi prototypes never executed.** |
| Lazy init, no Koffi with the overlay off, load-failure handling | IMPLEMENTED, VERIFIED statically and by mocks; NOT TESTED at runtime |
| DPI/DIP, negative coordinates, monitor border (`monitorScaleAt`) | VERIFIED on synthetic monitors only |
| Koffi packaging (pin, staging, `extraResources`, release policy, `release-verify`) | IMPLEMENTED, VERIFIED statically; **no package was built, the packaged load is NOT TESTED** |
| Static IPC, window-flag and architecture checks | IMPLEMENTED, VERIFIED by reading the sources (text checks, not behaviour) |
| 24-language strings | IMPLEMENTED, VERIFIED by key and placeholder validation and aligned with the existing UI terms; no click-through; visual QA (EN, PL, FI, JA, TH) is pending |
| Settings card, preview, overlay card drawing (React) | IMPLEMENTED, type-checked; NOT TESTED in a browser or in Electron |
| Electron overlay window (`challengeOverlayWindow.ts`), tray, packaging of `overlayPreload.cjs` | IMPLEMENTED; BLOCKED BY RUNTIME QA |
| Overlay over the real game, monitor and DPI changes, ALT+TAB, click-through on Windows, OBS, tray, RAM and CPU | BLOCKED BY RUNTIME QA (section 12) |

Disclosed: `tools/release/release-tools.test.mjs` skips its package-verifier test when the local `apps/desktop/release` build predates Koffi (it is a stale, git-ignored pre-Koffi build); the verifier changes are checked by static tests instead.

## 12. Combined runtime-QA plan (isolated Windows; nothing here was run)

**A. Remaining Spoiler Storage requirements**
1. Real DPAPI: `spoilerKeyDpapi.test.mjs` (headless Electron) and `server.storageLeak.realworld.test.mjs`.
2. The Portable QA "installation key 0 bytes" FAIL: repeat the Portable run with the new key diagnostic; the log line `spoiler storage key: ...` names the reason if there is no key. Compare Setup and Portable.
3. Migration: an older install with readable plaintext worlds. Those worlds become UNKNOWN (never UNSPOILED), SPOILED keeps its timestamps, the plaintext is sealed and removed.
4. No spoiler leaks in the run folder, package, logs and exports; the manifest and package digest match.
5. Setup, Portable and the Nexus archive each start, generate, apply and restore.

**B. Challenge Overlay and tracker**
1. First real load: Koffi loads from the packaged `resources/koffi/win32_x64/koffi.node` (and from `node_modules` in development) and all 10 prototypes declare and run; a failure shows the diagnostic and the randomizer still works. Confirm that with the overlay off, Koffi is not loaded.
2. The overlay over the real game: windowed and borderless; exclusive fullscreen is expected not to show it (record what happens). Appears after game start and activation; disappears on game exit.
3. Move and resize the game window; move it between monitors; different DPI on each monitor; change the scaling while running; change the resolution; a window on the border of two monitors. **Check DPI-unaware virtualization** (section 3.4).
4. Minimize, restore, ALT+TAB, focus loss and regain: the overlay hides and returns, never takes the focus, the game keeps the keyboard and the mouse (click-through).
5. Live Spoiler Integrity: apply a world (UNSPOILED), reveal the Hint Sheet (SPOILED and the date appear without a restart), Restore vanilla (unavailable), a damaged ledger (UNKNOWN); stop the status source and confirm "unavailable" within 90 s. A language change updates a visible overlay.
6. OBS: Display Capture, Window Capture and Game Capture, each tested separately and recorded; do not declare compatibility from one mode.
7. The tray: enable, close the window (hidden), Show, Quit (the backend ends too); turn the setting off (the window returns). With the main window hidden, Reveal/Apply still reach the overlay (renderer throttling). Windows sign-out and shutdown while the tray is active (the close handler hides the window whenever the application is not already quitting, which must not hold up the end of the session).
8. Handle count of the process during a long run (no growth); CPU of the polling in the foreground (200 ms) and in the background (500 ms) to settle the final intervals; RAM visible and hidden; no orphaned overlay window, timer or handle after quit or after the game exits.
9. Antivirus behaviour (Windows Defender at least) with the unsigned `koffi.node`, in Setup, Portable and Nexus.
10. `npm ci` on the CI runner: the Koffi install script (`cnoke --prebuild`) behaves and the build passes.
11. Visual QA in EN, PL, FI, JA, TH (the card and the settings card).

**C. New QA infrastructure** (not built here)
- A helper for the packaged-QA run that reports the overlay window count and the tracker state, and a fake game window (a plain test window with a known client rectangle) so that B.2 to B.4 can be repeated without the real game.

**D. Final generator compatibility**
- Golden 13/13 on the final commit, `ds1tr-gen-v7` unchanged, HostVersion 0.7.3, the same Seed Code and the same game files for the same inputs as before the overlay.
