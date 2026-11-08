# Startup diagnostics, first-launch freeze investigation

Status (2026-11-08, desktop 0.42.1-qa.1): **NARROWED, not yet explained.** Two full-Windows freezes were seen on the owner's PC right after a fresh Setup install. This page records what the code does at start, what the Windows logs say, what was measured, what was changed (instrumentation and hardening, none of which is claimed to be the cure) and the one controlled physical test that follows.

## What is known

1. **The application's own startup is light and fast.** Measured on this PC with a fresh user data folder (the first start of an empty profile): `ELECTRON_BOOT` to `STARTUP_COMPLETE` 360 ms, five processes (Electron main, GPU, utility, renderer, backend), about 520 MB working set. A second start: 313 ms. Nothing at start hashes, copies, extracts or scans the game; the helper `GameCursorHelper.exe` is not started (it is armed only when the person turned the option on, and then it only runs while Dark Souls runs); the renderer's readiness check DOES run automatically at start once a game folder is known (remembered, or found through Steam): game detection and validation, the game state, and, **only when the profile has no snapshot yet, an automatic pristine import** (measured on a fresh state: 200 files / 145 MB in 0.5 s from a warm cache), then the world-data check/preparation for the current profile (fresh state: 59 files / 5 MB in 1.2 s; 0.16 s when it is already there). These are the only operations that exist on the first start of a fresh profile and not on the second; they are small here but they are new files for the protection software to look at; the updater makes one metadata request 20 seconds after the window is up.
2. **In both incidents the freeze began before the application wrote its first log line.** 8 Nov: the installer wrote the files at 15:05:41-42 (installed copy: creation times), temporary-file activity of the machine continued until 15:05:54, the hard reset was at about 15:06:50 (boot 15:07:10), and `app.log` has no "started" line for that installation until the first start after the reboot (15:25). The 5 Nov incident shows the same: no start line before the reboot. The freeze therefore began within about a minute of the install and, as far as the log can tell, before our JavaScript ran: while the new executable was being written, scanned or run for the first time. (Before 0.42.1-qa.1 nothing recorded earlier than `whenReady`; the new `startup.log` closes that gap.)
3. **Windows logged nothing about resources, drivers or storage before the resets.** No Resource-Exhaustion-Detector event (2004), no `nvlddmkm`/Display, no `stornvme`/`disk`/`Ntfs` errors, no WHEA event in the ten days before 8 Nov; `Kernel-Power 41` (the reset itself) on 1, 5 and 8 Nov only. The System and Application logs are quiet from 15:02:11 (last periodic event) to the boot. A machine that stops scheduling the event log writer cannot log its own cause, so this is absence of evidence, not exoneration of memory or I/O.
4. **Background noise on this PC that is not ours:** since 5 Nov hundreds of `LiveKernelEvent` watchdog reports (codes 117 and 193/80e, GPU timeout class) are re-reported by Windows Error Reporting at every boot; a Brother scanner service logs a line per second; `NahimicSvc32` and `ArmourySocketServer` crash repeatedly; VBS with HVCI is on. None of these is shown to be related; the watchdog reports predate the incidents and need the vendor's GPU driver, not this application.
5. **Setup vs Portable.** Same Electron executable and same runtime files. Setup writes 638 MB in 184 files (6 PE files over 20 MB: the 235 MB application, `DsrDataTool.exe` 66 MB, `FogHost.exe` 68 MB, legacy `FogHost.exe` 67 MB, `GameCursorHelper.exe` 64 MB, `dxcompiler.dll` 25 MB) into `%LOCALAPPDATA%\Programs\DS1 Multi Randomizer` in about one second, then (installer option "run after finish") starts the application at once. Portable writes the same tree into a temporary folder at every start. Both are unsigned.

## The measurement that matters: first execution of a file this machine has never seen

The new breadcrumb `loaderDelayMs` (operating system created the process -> our first line of JavaScript) was recorded on this PC (Norton present, HVCI on) with the 0.42.1-qa.1 Portable, which extracts the application to a temporary folder and runs it:

| Start | `loaderDelayMs` | `ELECTRON_BOOT` to `STARTUP_COMPLETE` | Wall time from the click |
|---|---|---|---|
| first start of a new build (executable never run on this PC) | **35 736 ms** | 1.4 s | 39.6 s |
| second start (same files) | 572 ms | 1.5 s | 6.7 s (of which about 5 s is the extraction) |
| Setup layout, a file this PC had already scanned (win-unpacked, built and written earlier) | 59-71 ms | 0.3 s | n/a |
| first start of the next build (c2d338db / 808bb656, again never run on this PC) | **941 ms** | n/a | 11 s |

So the first execution of a new executable **can** be held for about 35 seconds before any of our code runs (one observation); our own startup is then 1.4 seconds. The next never-run build was **not** held (0.94 s, 11 s wall): the hold is not deterministic per new file, it depends on what the protection software decides about that file at that moment (cloud lookup, its own cache, load on the machine). The hold is the operating system and the protection software checking a 235 MB unsigned file at load time. During those 35 seconds the application has no window and no way to show anything. The installed application is expected to behave the same way on its first start (not measured: it would need a fresh install on this PC), and a person (or the installer's "run after finish" together with the Start menu and Desktop shortcuts) clicks again. Before 0.42.1-qa.1 each of those clicks queued a full application start that would all begin when the check finished: three launches measured 15 processes and 1.6 GB; the first start of Setup also follows 638 MB of fresh writes that the same protection is scanning. This is the strongest lead so far, and it explains why it is the first start only and why the application log has no line for it. **It is still not proven to be the freeze:** this PC did not freeze during either measurement (Portable never has), the stall reproduced once in two never-run builds, and the system sampling taken during the second (no stall) shows only a machine that is already under memory pressure.

**Memory pressure of this PC, relevant to the 96 % RAM seen in a freeze:** the second sample, taken while the Portable extracted and started, showed 1.2 GB of 31.2 GB free and a commit charge of 43.6 GB (more than the installed RAM, i.e. already paging) from ordinary background use (editors, browsers, tools). On such a machine every additional 0.5 GB application instance, and every transient burst of the protection software, pushes it towards exhaustion; this is another reason a launch that multiplied with every click was dangerous, and it is why the single-instance lock matters even though it is not proven to be the cause.

## What was changed in 0.42.1-qa.1

- **Crash-resistant breadcrumbs** (`apps/desktop/electron/startupLog.ts`, `startupBoot.ts`, `apps/backend/src/core/breadcrumb.ts`): `%APPDATA%\ds1-triple-randomizer-desktop\logs\startup.log`, JSON lines, each line flushed with fsync and closed before the call returns. The first line is written by the very first module of the main process and carries `loaderDelayMs` (time from the operating system creating the process to our first line of code: a long value means the executable was held up before our code ran). Stages: ELECTRON_BOOT, FIRST_RUN, SINGLE_INSTANCE_LOCK, ELECTRON_READY, BUILD_INFO, SETTINGS_LOAD, GAME_CURSOR_HELPER (armed or not), BACKEND_START (spawn, pid, retry, ready, exit), UPDATER_INIT, WINDOW_CREATE, RENDERER_READY, STARTUP_COMPLETE; plus window `unresponsive`, renderer and GPU/utility process gone, a heartbeat every 2 s for 90 s (process memory, free system memory, number of application processes), the backend's own lines (listening, every heavy request with its duration, FogHost and DsrDataTool child start/pid/exit). No settings values, game paths, tokens or environment are logged.
- **First-run marker** (`install-state.json`, written only when a start has completed): `FIRST_RUN true/false` with the reason: `no-marker`, `new-version:a->b`, `new-executable-path`, `new-executable-file`, and whether user data from an earlier install already existed.
- **One application instance per user data folder** (`requestSingleInstanceLock`). Before this, every launch (a second double click while the first window was still coming up, "run after finish" plus a shortcut) started a full second copy: measured on the installed 0.42.0, three launches gave 15 processes and 1.6 GB. Now a second launch asks the first to show itself and exits (measured: three launches, five processes, one instance). This is hardening of a genuinely unbounded path, not a demonstrated cause of the freeze: it would take dozens of copies to exhaust 31 GB.
- **Bounded backend start** (`backendStart.ts`): the backend is started through a single-flight wrapper; attempts are strictly sequential (the previous child is stopped and gone before the next spawn); only a quick exit whose error names `EBUSY|EPERM|EACCES|EMFILE|ENFILE` (a file held by a scanner) is retried, at most five more times after 1, 2, 4, 8 and 15 seconds; anything else is final. Before, such a failure ended the start for good ("backend exited with code 1"). Startup stdout/stderr buffers are capped at 4 KB.
- `tools/release/release-verify.mjs` accepts a prerelease identity (`0.42.1-qa.1`) in the executable's version string.
- Diagnostic tools: `tools/diagnostics/startup-probe.ps1` (launches N copies with a throwaway user data folder and reports processes/memory/breadcrumbs), `tools/diagnostics/collect-freeze-evidence.ps1` (read-only collector for the physical test).

## Startup map (installed build, in order)

| # | Operation | Process | When | Sync / waits | Touches | Cost |
|---|---|---|---|---|---|---|
| 1 | Windows loads `DS1 Multi Randomizer.exe` (235 MB), antivirus / reputation checks | OS | every start; **heaviest on the first start of a new file** | OS | the executable, runtime DLLs | unknown, outside our code (`loaderDelayMs` measures it) |
| 2 | `startupBoot`: open breadcrumb log, first-run marker | main | every start | sync, ms | `userData/logs`, `install-state.json` | <5 ms |
| 3 | single-instance lock | main | every start | sync | named lock | ms |
| 4 | `app.whenReady`, build info, settings | main | every start | awaited | `runtime/build-info.json`, `settings.json` | <10 ms |
| 5 | cursor helper armed (only if the option is on) | main (+ `tasklist` every 10 s) | conditional, never on a fresh profile | async | process list | tiny; helper itself starts only while the game runs |
| 6 | backend spawn (`ELECTRON_RUN_AS_NODE`), wait for "listening" (15 s limit; file-access failures retried, bounded) | backend | every start | **main waits** before the window | `runtime/apps/backend`, state dir path | 60-130 ms measured |
| 7 | updater object created (`electron-updater` import); first check 20 s after start, then every 6 h, 24 h throttle, metadata only (`autoDownload` off) | main | every start (github distribution) | awaited, ~40 ms | `app-update.yml`, `%LOCALAPPDATA%\...-updater` (only when something is downloaded) | one HTTPS request later |
| 8 | window created, renderer loads | main/renderer/GPU | every start | awaited | `dist/index.html` | ~100 ms |
| 9 | renderer: health, capabilities, settings, history list | renderer -> backend | every start | async | `settings`, `history/runs.json` | ~100 ms |
| 10 | readiness check: game discovery/validation, game state, **pristine import when there is no snapshot (FIRST START OF A FRESH PROFILE)**, world-data check/preparation (**FIRST START AFTER A PROFILE / WORLD-DATA CHANGE**) | renderer -> backend | at every start once a game path is known; the import and the preparation do work only when the state is missing | async (the window is already usable) | registry query, Steam library files, the game's managed folders (copy of 145 MB), `state/` | measured: 0.2-0.5 s warm; import 0.5 s, preparation 1.2 s |
| 11 | generation, FogHost, DsrDataTool | backend (+ children) | only on a person's action (Generate), never at start | async | game files, `state/` | seconds to minutes |

## First-run delta (what exists after the first start that did not before)

| Item | Before first run | After first run | Created by | First-run cost |
|---|---|---|---|---|
| install folder, shortcuts (Start menu, Desktop), uninstall key | by Setup | same | NSIS | one second of writes (638 MB) |
| `userData` Chromium caches (Cache, Code Cache, GPUCache, Dawn*, GrShaderCache, ShaderCache), `Local State`, `Preferences`, `Network`, `Local Storage`, `Session Storage`, `SharedStorage`, `blob_storage`, `DIPS` | absent on a new profile (shared with earlier installs and the Portable build, so usually present) | present | Chromium | shader/GPU cache creation: tens of ms to a second |
| `logs/app.log`, `logs/startup.log`, `install-state.json` | absent | present | the application | negligible |
| `settings.json` | absent | written when a setting is saved | main | negligible |
| `state/installs/<id>/pristine` + `snapshot.json` (145 MB, 200 files) | absent on a fresh profile | **created automatically at the first start** once the game is found | backend (`/api/game/import`, called by the readiness check) | 0.5 s warm |
| `state/world-data/<id>` (59 files, 5 MB) | absent | created at the first start when Fog is on | backend (`/api/world-data/prepare`) | 1.2 s |
| `state/history`, `state/runs` | absent | only by Generate | backend | on demand |
| `.updaterId`, updater cache dir | absent | `.updaterId` created at start of the updater; the cache dir only on a download | electron-updater | negligible |
| game location memory | absent | after the person picks / confirms it | main | negligible |

There IS first-run work in our code that is skipped on the second start: the automatic pristine import and the world-data preparation of a fresh profile (small, measured above). On the owner's PC the profile already existed from earlier installs (the state folder is shared and survives uninstall), so neither ran in the physical tests. The operations that are expensive **only the first time a file is new to the machine** are outside the code: the antivirus and Windows reputation work on 638 MB of unsigned executables.

## Process audit

| Component | Spawn sites | Maximum concurrent | Unbounded risk |
|---|---|---|---|
| Electron app | the user (shortcut, installer "run after finish") | **1 after this change** (was unbounded in the number of launches) | closed by the single-instance lock |
| backend | `spawnBackendOnce` only | 1 (the previous child is stopped before the next spawn; single-flight wrapper) | no; retries are sequential and bounded to 6 attempts |
| FogHost | `fogHostProcess.ts` | 1 per generation (the Fog attempt loop is sequential, bounded retries) | no |
| DsrDataTool | `combinedRandomizerDataToolExecutor.ts` | 1 at a time | no |
| GameCursorHelper | `cursorHelper.ts` | 1, only while the game runs and the option is on | no; `startedThisSession`, serialized transitions |
| `reg query`, `tasklist`, `taskkill` | discovery, helper watcher, backend stop | one at a time, with timeouts | no |
| PowerShell / cmd | none at start | 0 | no |

## Retry / timeout inventory at start

Backend ready wait: 15 s, no retry on timeout (the child is kept; a late "listening" still connects). Backend file-access failure: up to 5 retries, 1+2+4+8+15 s, one process at a time. Updater: first check +20 s, 6 h interval, 24 h throttle, no retry loop. Cursor helper watcher: 10 s idle poll (15 s while running), only when the option is on. Renderer: no polling at start. No loop creates a process without the previous one having ended.

## Experiments run (no physical freeze was provoked)

- First vs second start of the Setup layout (win-unpacked, fresh user data): complete in 360 ms vs 313 ms, five processes, ~520 MB; `loaderDelayMs` 71 ms vs 59 ms on a file that this machine had already scanned.
- First vs second start of the Portable (never-run build, fresh user data): `loaderDelayMs` 35.7 s vs 0.57 s, wall 39.6 s vs 6.7 s (table above). The Portable extracted 637 MB (183 files) plus an 833 MB NSIS temporary folder at that first start.
- Three launches: before the lock 5 / 10 / 15 processes; after it 5 / 5 / 5, `SECOND_INSTANCE` recorded.
- Fault injection, backend file held exclusively (as a scanner would hold it) while the application starts. Before the retry: one application instance, no backend, no storm, the error shown. With the retry (0.42.1-qa.1): hold of 6 s: attempts 1-3 failed (EBUSY), attempt 4 succeeded, never more than one backend process, `STARTUP_COMPLETE`; hold of 45 s: six attempts (waits 1, 2, 4, 8, 15 s), then a clean error, `BACKEND_OUTCOME FAIL attempts=6`, no process left running, `STARTUP_COMPLETE`.
- **Not done, and why:** the clean Windows 11 VM matrix (Setup and Portable, snapshots, repeated fresh states) needs Hyper-V or Windows Sandbox, which need administrator rights that this session does not have; Norton is not installed in such a VM anyway, so it could not reproduce an antivirus interaction. The physical test below replaces it.

## Honest conclusion

Evidence narrows the freeze to **the first execution of the freshly installed, unsigned executables under the machine's real-time protection**, not to our startup code: the application was not running its own code yet (a measured 35 s load-time hold on a never-seen executable, then 1.4 s of light work), and Windows recorded no resource, storage or driver fault. This is **not proven** to be the antivirus: Norton was seen scanning during one incident, but no Norton or minifilter log is readable without administrator rights. What the application can do, and now does, is not multiply itself, survive a briefly held file, and leave a record that shows whether the stall precedes `ELECTRON_BOOT`.

If the physical test shows `ELECTRON_BOOT` with a large `loaderDelayMs`, or no `ELECTRON_BOOT` at all, the cause is below the application (loader, antivirus, reputation, installer): the next steps are then to reduce what is written and scanned at install time (the three .NET helpers and the legacy FogHost total 265 MB of unsigned self-contained executables; trimming, deferred extraction on first use, or Authenticode signing) and to stop the installer from launching the application in the same second as its last write. If `STARTUP_COMPLETE` appears and the freeze comes later, the heartbeat lines (memory, process count) show what grew.

## Diagnostic build

`0.42.1-qa.1` (public channel, unsigned, GitHub distribution; a deliberately different version so it cannot be confused with the public 0.42.0), built from commit `b11eb33754e4f0a7c5f9f09bc23fed0519012015` with a clean working tree (`release-manifest.json`: `workingTreeClean: true`):

- Setup: `apps\desktop\release\DS1-Multi-Randomizer-0.42.1-qa.1-Setup-x64.exe`, SHA-256 `c2d338db971867706a17352e0dfac0833ab9ae2f79895eec97b409749949d065`
- Portable: `apps\desktop\release\DS1-Multi-Randomizer-0.42.1-qa.1-Portable-x64.exe`, SHA-256 `808bb6566ade899138c055db877c92115568c8a2f02f7c231aeacb858b8cd075`

It is not pushed, tagged or published.

## Controlled owner test (one attempt)

1. Close the application. Uninstall the installed copy (Settings, Apps). Do **not** disable Norton and do not add exclusions.
2. Delete only `%APPDATA%\ds1-triple-randomizer-desktop\install-state.json` and `%APPDATA%\ds1-triple-randomizer-desktop\logs\startup.log` if they exist (the rest of the profile can stay: Setup and Portable share it).
3. Install `DS1-Multi-Randomizer-0.42.1-qa.1-Setup-x64.exe`. Untick "run after finish" if the page offers it. Wait about two minutes.
4. Start it once from the Start menu shortcut and leave it alone for a minute.
5. If Windows freezes: hold the power button to restart (once), then run `tools\diagnostics\collect-freeze-evidence.ps1` (PowerShell, not elevated) and send the zip it puts on the Desktop. If it does not freeze: send `%APPDATA%\ds1-triple-randomizer-desktop\logs\startup.log` all the same, the first-start timings are the baseline.

## Physical first launch of 0.42.1-qa.1 Setup (owner, 2026-11-08): PASS

`startup.log` from the owner's PC holds two starts (the log's UTC times; the application log tells which was which):

| | 16:03:37 UTC | 16:07:37 UTC |
|---|---|---|
| kind (`app.log`) | **Portable** | **installed (Setup)**, 3.5 minutes after the installer wrote its files (16:04:02) |
| `FIRST_RUN` | true, `no-marker` (the marker had been deleted for the test), `userDataExisted=true` | true, `new-executable-path` (the installed path differs from the marker of the Portable start), `userDataExisted=true` |
| `loaderDelayMs` | 593.7 ms | **532.8 ms** |
| `ELECTRON_BOOT` -> `STARTUP_COMPLETE` | 1 559 ms | **1 450 ms** |
| backend | attempt 1, listening 0.2 s after the spawn | attempt 1, `BACKEND_OUTCOME attempts=1` |
| `BACKEND_START` | 688 ms (494 ms before the spawn event) | 586 ms (478 ms before the spawn event) |
| `GAME_CURSOR_HELPER` | armed (option on), 175 ms | armed, 211 ms; the game was not running, so no helper process |
| `UPDATER_INIT` | 31 ms | 33 ms; the first check is due 20 s after start: no request is logged by this build |
| heartbeat | 3 beats (closed after about 8 s); Electron processes 4 + backend; main RSS 110-114 MB; free memory 8.1-8.3 GB of 32.0 GB | 45 beats (90 s); 4 + backend; 108-113 MB; free memory 10.7-11.4 GB, no trend |
| backend requests at start | game/detect 72-83 ms, game/state 142-240 ms, world-data/prepare 156-264 ms (all "already there") | same |

Read against the other cases:

- **Pre-code hold: none.** 0.53 s is the same class as the Portable's second start (0.57 s) and 10-12 times the 59-71 ms of a file scanned long ago, nowhere near the 35.7 s observed once on a never-run Portable. The two spawn events (about 0.5 s inside `spawn` of the backend, against 16-20 ms in the untouched local tests) show a small per-process-creation cost that is the protection software or the loader, present on both starts.
- **Confound, important:** this run did not test a never-seen executable. The Setup installs the same `DS1 Multi Randomizer.exe` (same bytes: both targets come from one unpacked folder; the installed file's SHA-256 `27b60253...0842` equals the build's `win-unpacked` executable) that had already been executed by the Portable start at 16:03 UTC (and by my sampled Portable start earlier), so its hash was known to the machine. The result shows that the installed first start is fine once the main executable is known; it does not show that a never-seen one would be. One other never-run build (also mine) was not held either (0.94 s), so the 35.7 s is one observation in three never-run starts.
- **Against the two historical Setup freezes:** there the log has no line at all before the reset. This run's first line is written 0.5 s after process creation. If a future failing run again has no `ELECTRON_BOOT`, the stall is before our code; if it has `ELECTRON_BOOT` with a very large `loaderDelayMs`, the hold is in the loader.
- **Memory:** 8-11 GB were free (about 24 GB in use of 32); the earlier freeze conditions (about 96 % in use, and my measurement of a 43.6 GB commit charge against 31.2 GB of RAM) were much heavier. The log records only physical free memory, not commit or pagefile use.

### Hypotheses after this run

1. **Fresh unsigned executable under real-time scanning:** still the leading lead, but now **plausible rather than established**: one 35.7 s pre-code hold was observed once; this run could not have shown it (known hash); the nature of the hold (cloud lookup, cached verdict, load) is unknown.
2. **Memory / commit / pagefile pressure as an amplifier:** consistent with the owner's 96 % observation and with this PC routinely running above its physical RAM, **not demonstrated**: this run had 8-11 GB free and no stall.
3. **Combined (scan of a fresh unsigned executable + commit pressure + Chromium start = a machine-wide stall):** coherent, and it explains why Portable (hash seen again and again) never froze and why the only freezes are first starts of new builds on a loaded machine. **Not proven**; it makes two testable predictions: the hold is longer when free memory/commit headroom is smaller, and it is absent for a known hash.
4. **Our own code at start:** unchanged conclusion, not the cause (1.4-1.6 s of light work in every measured start).

### Next diagnostic step (one)

Add the system commit/pagefile figures (`process.getSystemMemoryInfo()`: total, free, swapTotal, swapFree) to the heartbeat and the boot line, then take several safe first starts of **never-seen Portable builds** on this PC (each rebuild gives a new executable hash; Portable has never frozen) while recording `loaderDelayMs` against free memory and pagefile headroom, once with a deliberately loaded machine. That tests the combined hypothesis's two predictions without another physical freeze.
