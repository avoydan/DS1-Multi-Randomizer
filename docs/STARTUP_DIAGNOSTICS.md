# Startup diagnostics, first-launch freeze investigation

> **Update, 2026-11-08 evening:** a stall occurred during diagnostic work and was partially captured: see `docs/incidents/2026-11-08-system-stall.md`. It involves an application that had completed its start normally, and it supersedes the 'fresh executable plus memory' framing below; the 0.42.3 hardening candidate is **not cleared** by it.

Status (2026-11-08, desktop 0.42.1-qa.1): **NARROWED, not yet explained.** **Update 2026-11-08: the owner reports about 4-6 hard-reset-requiring stalls in the last month, only a subset documented; this is a REPEATED / RECURRING CRITICAL SYSTEM STALL and the application is NOT SAFE TO RELEASE until a kernel dump or a reproducible root cause explains it (`docs/incidents/2026-11-08-system-stall.md`, top and section 9).** The two documented freezes of this page (5 and 8 Nov) are a subset: full-Windows freezes were seen on the owner's PC right after a fresh Setup install. This page records what the code does at start, what the Windows logs say, what was measured, what was changed (instrumentation and hardening, none of which is claimed to be the cure) and the one controlled physical test that follows.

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


## Fresh-hash investigation (0.42.1-qa.2, 2026-11-08)

### Telemetry added (every start of the diagnostic build)

Every line of `startup.log` (main and backend) carries `v` (version), `kind` (`setup` / `portable` / `unpacked` / `development`) and `exe` (first 12 hex of the executable's SHA-256, or `pending` until it is known). `ELECTRON_BOOT` also carries `exePath`, `exeSizeMB`, `exeSha256` (from the marker when the same file was hashed before, otherwise `pending`), `processCreatedAt` and the memory snapshot; `FIRST_RUN` carries the reason. The SHA-256 itself is computed 3 seconds after `STARTUP_COMPLETE` (streamed, about 0.4 s for 235 MB) and written as `EXECUTABLE_IDENTITY` (`sha256`, `hashMs`, `cached`) and into `install-state.json`. A Portable start always has a new path, so it always hashes.

Memory fields (megabytes; one `process.getSystemMemoryInfo()` call per record, no WMI, no child process; on Windows Electron fills them from `GlobalMemoryStatusEx`):

| Field | Meaning |
|---|---|
| `physTotalMB` | installed physical memory |
| `physFreeMB` | physical memory available to a new allocation without paging (free + standby) |
| `commitLimitMB` | the commit limit: physical memory + pagefile size |
| `commitUsedMB` | the commit charge: what the system has promised to processes (limit - available commit). It can exceed physical memory without any paging: it counts reserved promises, not resident pages |
| `commitFreeMB` | commit still available before allocations start to fail |
| `commitPct` | `commitUsedMB` as a percentage of the limit (not of physical memory) |
| `pagefileMB` | commit limit - physical memory: the pagefile size counted into the limit |
| `appWorkingSetMB`, `appPrivateMB` (heartbeat) | working set and private (committed) memory summed over the Electron processes (`app.getAppMetrics`) |
| `rssMB`, `heapMB` | this process's resident set and V8 heap; the backend logs its own `BACKEND_MEMORY` |

Backend stages (`BACKEND_TIMING`, one record per attempt, milliseconds from the moment the attempt asked to spawn): `spawnCallMs` (the `spawn()` call returned: process creation), `spawnEventMs` (Node's own `spawn` event), `firstOutputMs` (the first byte the child wrote), `totalMs` (the "listening" line, i.e. the backend answers); the child's own first line is `BACKEND_BOOT` with `bootUptimeMs` (its runtime's start-up before our first line of JavaScript).

### What `loaderDelayMs` is, exactly

`loaderDelayMs = Date.now()` at the first line of `startupBoot.ts` minus `process.getCreationTime()`. `getCreationTime` is the process object's creation time as Windows reports it (`GetProcessTimes` CreationTime). The first line of JavaScript runs after the image was mapped and its DLLs loaded, Electron and Chromium initialised, V8's snapshot and the ICU data read and `app.asar` opened. **A large value proves** that something held the process back after it existed and before our code ran (a DLL or data file load, an on-access scan of a file the process opens, starvation, a stalled disk). **It does not measure** anything before the process object exists: the click, SmartScreen's check in the shell, a scan that must finish before Windows creates the process, the Portable launcher's extraction. A small value therefore does not prove nothing was held up; the matrix measures that part from outside (`startProcessCallMs`: how long `CreateProcess` of the wrapper took; `wrapperToAppProcessMs`: wrapper start to the application process, which for the Portable is the extraction).

### The matrix

Five Portable builds, each with an inner executable whose SHA-256 had never been run on this PC (one version-information string changed with rcedit, nothing else; the app itself logged the same hash it was built with in 5/5 cases), each started FIRST (never-seen files), closed normally, then started SECOND (the same Portable again, a fresh extraction of the same inner hash). Throwaway user data per sample, nothing published. Machine state at every sample was "normal busy": free memory 5.7-8.7 GB of 32 GB, commit 54-61 % of a 64.7 GB limit (37.9 GB charged, pagefile 32 GB of which 1.1 GB in use). No memory pressure was created.

| Sample | Hash | FIRST loaderDelay | SECOND loaderDelay | FIRST / SECOND backend spawn call | FIRST / SECOND backend ready | Physical free / commit % | Norton read FIRST / SECOND | Startup FIRST / SECOND | Result |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `4abc0c4e158a` | 829 ms | 97 ms | 59 / 21 ms | 265 / 164 ms | 6.7 GB / 59 % | 537 / 106 MB | 654 / 426 ms | ok |
| 2 | `6efbe16b3483` | 565 ms | 100 ms | 22 / 19 ms | 197 / 176 ms | 5.9 GB / 60 % | 556 / 298 MB | 480 / 458 ms | ok |
| 3 | `78092e39b113` | 520 ms | 86 ms | 17 / 21 ms | 160 / 168 ms | 6.3 GB / 59 % | 244 / 95 MB | 463 / 386 ms | ok |
| 4 | `50816b1703dd` | 601 ms | 87 ms | 16 / 30 ms | 175 / 226 ms | 8.3 GB / 55 % | 528 / 464 MB | 423 / 579 ms | ok |
| 5 | `c6102a37892f` | 592 ms | 113 ms | 41 / 20 ms | 254 / 172 ms | 8.7 GB / 55 % | 500 / 422 MB | 528 / 426 ms | ok |
| median | | **592 ms** | **97 ms** | 22 / 21 ms | 197 / 172 ms | | 528 / 298 MB | 480 / 426 ms | |

Findings:

- **A never-seen hash is repeatedly slower before our code, by a small fixed amount:** first start 520-829 ms against 86-113 ms for the second, in 5 of 5 pairs (+434 to +732 ms, median +479 ms; about six times). `CreateProcess` of the wrapper is also slower the first time (29-85 ms against 10-14 ms). This is the "hash seen / not seen" effect, and it is **half a second, not tens of seconds**.
- **No large hold in the matrix:** 0 of 5 first starts above 1 s. Together with the earlier never-run starts (35.7 s, 0.94 s) that is **1 large hold in 7 never-seen starts**; the 35.7 s result is not reproduced.
- **Memory:** the five samples sit in a narrow band (free 5.7-8.7 GB, commit 54-61 %), so no correlation is expected and none is seen: loader delay against free memory before the start r = -0.02, against commit % r = 0.12, against the minimum free memory during the start r = -0.26. The page file was barely used (1.1 GB of 32 GB): this PC's commit charge is above its RAM, but it is not paging.
- **Norton:** its service read 244-556 MB during a first start and 95-464 MB during a second (the Portable extracts 637 MB afresh every time, so both are scanned); first > second in 5 of 5 but the difference is small in two. CPU time 0.1-0.5 s per start. Loader delay correlates with Norton's read volume at r = 0.48 over five points (not meaningful). A visible Norton popup cannot be observed from here; see "Norton evidence".
- **Backend process creation:** `spawn()` 16-59 ms (median 22 ms first, 21 ms second); runtime start 104-166 ms; first output 132-221 ms; ready 160-265 ms. The 480-494 ms seen in the owner's physical runs is **not reproduced** here: those figures were START-to-"spawned" in the 0.42.1-qa.1 build, which can only have been spent inside `spawn()` (process creation) because nothing else lies between the two lines; the stage split of 0.42.1-qa.2 will show it in the next physical log.
- **The Portable costs about 10 s per start** (wrapper start to application process 9.1-10.0 s: extracting 637 MB), the same first or second time. Not related to the freeze, but it is what a Portable user waits for.

### Classification

- **Executable first-run hypothesis (a never-seen unsigned executable is inspected before our code runs): WEAKLY SUPPORTED.** The pattern is repeatable (5 of 5, about +0.5 s), but its size is tiny; the one tens-of-seconds hold is a single observation in seven never-seen starts.
- **Memory-pressure hypothesis: INCONCLUSIVE, no supporting evidence.** The range of conditions was narrow and no stall occurred; commit above RAM without paging was normal on this PC during every sample.
- **Combined hypothesis: INCONCLUSIVE.** Nothing here contradicts it and nothing supports it beyond the two historical observations.

### Norton evidence

Norton's scan history is not readable without its own UI or administrator rights (`C:\ProgramData\Norton\Antivirus` is access-denied; `AvEmUpdate.log` and the UI's `cef_log.txt` are readable but hold definition updates and the UI's own log, with no file-level scan entries and no mention of this application; `datascan.json` is a data-scan timestamp). Nothing was changed or disabled. What the matrix records instead is a proxy: the Norton service's CPU seconds and bytes read during each start (table above). **What the owner would check by hand:** Norton -> Security -> History, filter "Recent History"/"Security History" and "Scan"/"File Insight" around the incident times (about 15:05 on 8 Nov, and 16:48-16:54 on 5 Nov), looking for entries naming `DS1 Multi Randomizer.exe`, `GameCursorHelper.exe`, `FogHost.exe`, `DsrDataTool.exe` or the Setup file, with their action and duration; and Norton -> Device Security -> Scans for a scan running at that time. Absence of a popup is not absence of a scan.

### First-start world data (clean state, quantified)

Measured against the packaged backend with an empty state folder and a copy of the clean game subset, six runs (five completed, one import failed, see below):

| Step | Duration | Files / bytes | Memory |
|---|---|---|---|
| game snapshot import (`/api/game/import`) | 0.51-0.67 s (mean 0.59 s) | 200 files, 145 MB written | backend about 110-160 MB resident |
| world-data preparation (`/api/world-data/prepare`) | 1.25-1.33 s | 59 files, 5 MB written | one `FogHost.exe` child, peak working set 50 MB (private 27 MB); the lowest free physical memory during the run was 7.2 GB |
| the same preparation when it is already there | 0.16-0.19 s | 0 | negligible |

Order: both are requests by the renderer's readiness check, issued after `STARTUP_COMPLETE` (the window is already usable: first request 0.1-0.2 s after it, import 0.5 s, preparation 1.2 s later), so they are **not startup-critical**. One import in the six runs failed once with no recorded reason (a file freshly copied by the harness a moment earlier is the likely cause, a scanner hold; it did not recur in the four runs after it); the application treats it as "the game could not be checked", shows it, does not retry on its own and never loops. A long hold during this work would make these two steps slower; it cannot multiply processes (one backend, one FogHost at a time, world-data preparation is single-flight per cache) and the window stays usable. **Deferral is not recommended**: it already runs after the window is usable, it takes under two seconds, and delaying it would only move the same I/O. (Aside, not related: on this PC's live Steam folder the world-data check ends at once with `WORLD_DATA_GAME_VERSION`, that is, the folder's `m10_00_00_00.msb` is not the expected pristine file, as expected while a randomized world is applied.)

### Code signing assessment (assessment only; nothing bought, configured or changed)

Signing state of the 0.42.1-qa.2 build (`Get-AuthenticodeSignature`):

| File | State |
|---|---|
| Setup, Portable, the generated uninstaller | NotSigned |
| `DS1 Multi Randomizer.exe` (Electron, 235 MB) | NotSigned (editing the resources invalidates upstream's signature, if any; the Electron DLLs `ffmpeg`, `vulkan-1`, `vk_swiftshader`, `dxcompiler` are also unsigned in Electron 44.7.0) |
| `DsrDataTool.exe`, `FogHost.exe`, legacy `FogHost.exe`, `GameCursorHelper.exe` | NotSigned |
| `d3dcompiler_47.dll`, `dxil.dll` | Valid (Microsoft) |

What the repository already researched on 2026-11-01 (`docs/CODE_SIGNING.md`, "Owner decision brief"; prices and eligibility were not re-verified today): Smart App Control blocks unsigned files and accepts a validly signed one; SmartScreen reputation still has to build per publisher, warnings do not vanish with a signature, and EV is not recommended for SmartScreen reasons. Norton's reputation service (File Insight / Insight) is documented as weighing file prevalence, age and signature; that is general documented behaviour, not re-checked here, and it supports the observation that a hash seen before is cheaper than one never seen (a signed publisher's files accumulate prevalence across versions, an unsigned file starts at zero for every build).

Options for an individual/open-source project, in the order the document recommends: (A) **Microsoft Artifact Signing** (formerly Trusted Signing): about US$10 a month, individuals only in the US or Canada, identity validation of 1-20 business days, GitHub Action with OIDC, short-lived certificates (every signature timestamped); (B) **SignPath Foundation** (free for open source; discretionary acceptance; needs build from source on a GitHub-hosted runner, a named human approver per release; the project's modified-upstream helpers and the Electron executable are not eligible without review); (C) an **individual OV/IV certificate** (about US$130-380 a year plus a hardware token or cloud signer; hardware-protected keys are mandatory, validity capped at 460 days). Operational complexity: low to medium for A, medium for B (application plus an approval step in every release), medium to high for C (token or cloud signer in CI).

Scope: signing **only the installer is not enough** for what matters here. Windows and the protection software evaluate each executable when it is first run, so the signed installer would not give the application, the three .NET helpers and the legacy FogHost a publisher; the Setup writes six large unsigned executables and the installed application runs from one of them. A useful scope is: the Setup and Portable wrappers, the uninstaller (before it is embedded), `DS1 Multi Randomizer.exe`, and the project's own helpers (`FogHost.exe`, `GameCursorHelper.exe`, `DsrDataTool.exe`, legacy `FogHost.exe`), signed before packaging and re-verified in the final files, with `latest.yml`, the blockmap, the manifest and the checksums regenerated from the signed bytes (the existing `release-verify.mjs --require-signature` already checks signature, timestamp and publisher). Third-party DLLs keep their own state and must never be signed with the project's identity. **Do it now: no.** The first-start effect measured here is half a second and the freeze is not tied to a missing signature by any evidence; signing is worth planning on its own merits (SmartScreen / Smart App Control), not as the cure for this investigation.

### Status after this round

Telemetry: complete (commit, pagefile, executable identity, loader definition, backend stages). Matrix: done (5 fresh hashes). Not established: why two Setup first launches stalled the whole PC, and whether the single 35.7 s pre-code hold is the same phenomenon. The next physical run of 0.42.1-qa.2 would, if it stalls again, show `exeSha256`, `loaderDelayMs`, the spawn stages and the commit/pagefile figures in one log.


## Physical run of 0.42.1-qa.2 and 0.42.2 (owner, 2026-11-08): PASS, with two 27-second pre-code holds

`startup.log` of the owner's PC now holds four starts of the new builds (times UTC; memory is the snapshot at `ELECTRON_BOOT`; MB):

| Start | Kind | `loaderDelayMs` | Physical free / total | Commit used / limit (%) | Pagefile (limit - RAM) | Backend `spawn()` | `STARTUP_COMPLETE` after boot | Peak (heartbeats) |
|---|---|---|---|---|---|---|---|---|
| 16:56:10 qa.2, first start of this build | **Portable** (temp extraction) | **26 965 ms** | 9 345 / 31 967 | 33 590 / 64 735 (52 %) | 32 768 | 442 ms | 1.37 s | app working set 374 MB, private 236 MB, 4 Electron processes (+ backend) |
| 16:56:41 qa.2, 30 s later | Setup (installed) | 614 ms | 8 899 / 31 967 | 33 530 / 64 735 (52 %) | 32 768 | 457 ms | 1.50 s | 408 MB / 281 MB, 4 (+1) |
| 16:58:30 qa.2, second Setup start | Setup | 531 ms | 9 425 / 31 967 | 33 768 / 64 735 (52 %) | 32 768 | 467 ms | 1.63 s | 365 MB / 236 MB, 4 (+1) |
| **17:01:12 0.42.2, first start after installing it (process created 17:00:45; the installer wrote its files at 17:00:39)** | **Setup** | **27 226 ms** | **8 075 / 31 967** | **35 358 / 64 735 (55 %)** | 32 768 | 477 ms | 1.44 s | **414 MB / 282 MB, 4 (+1); lowest free memory 7 973 MB, commit never above 55 %** |

- **Norton visibly scanned** during the 0.42.2 first launch (owner's observation); the log has the matching 27.2 s hold before our first line of code. Windows stayed responsive, the application started normally and completed in 1.4 s once it ran. The memory figures at that moment: 8.1 GB of 32 GB free, commit 35.4 GB of a 64.7 GB limit (55 %), a 32 GB pagefile counted in the limit (the harness measured 1.1 GB of it in use on this PC), the Electron processes at 414 MB working set / 282 MB private with the backend beside them.
- **The two holds are almost the same length (26.97 s and 27.23 s)** and the earlier hold of 35.7 s was of the same kind (the first start of a freshly built Portable). A near-constant duration looks like a time-bounded wait (a protection-software lookup that ends when it ends), not like work proportional to the file size; this is an inference from three numbers, not a finding.
- **All three long holds were the first start of a NEW BUILD's files**: the qa.2 Portable (new `app.asar`, new version), 0.42.2 (new executable and asar), and the earlier fresh Portable. They did **not** happen on starts of files the PC had already seen (0.53, 0.59, 0.61 s, and the 0.5 s of five matrix samples). The matrix changed only the executable's version string; it kept `app.asar` and every runtime file identical, which is why it could not show a hold. The matrix is therefore **not** evidence against a hold on the first start of a new version: that is exactly what the two physical runs show.
- **The Setup start 30 s after the Portable (qa.2)** found the same bytes already examined and started in 0.6 s: consistent with a verdict that is cached per content after the first look.
- **Backend `spawn()` is 442-477 ms at every start on the owner's PC** (also on known files, in every one of six physical starts), against 16-59 ms when the harness starts the same executable. That is a constant per-process cost of process creation in this session (process creation of the 235 MB executable is being inspected every time), not a stall: the child's own runtime starts in 77-170 ms and answers 0.1 s later.

### Hypothesis ranking after this run

1. **A pre-code hold imposed by the protection software on the first start of a new build's files** (one or more files new to it: executable, `app.asar`): **observed three times (27.0, 27.2, 35.7 s), mechanism unknown, never on repeat starts.** It exists and is reproducible by launching a new build interactively; in this run it did not hurt the machine.
2. **That hold, combined with a launch that multiplies while the window is invisible** (before 0.42.1-qa.1 every extra click, and the installer's "run after finish" together with the shortcuts, started another full copy that would all start the moment the hold ended: three launches were 15 processes and 1.6 GB): **plausible and now closed by the single-instance lock**; this is the strongest explanation of how a harmless 27 s wait could have turned into the historical freezes on a PC that was already using 22-31 GB. Not proven.
3. **Memory / commit pressure as an amplifier:** **not needed for the hold** (both 27 s holds with 8-9 GB free and commit 52-55 %), role in the historical freezes unproven; the figures show a PC that charges more commit than it has RAM (35.4 of 31.9 GB) while paging only about 1 GB.
4. **The protection software's scan alone causing the system freeze:** **WEAK / NONE** now: three holds of 27-36 s, one with a visible scan, and none froze the machine.
5. **Our own startup code:** unchanged: 1.4-1.6 s of light, serialized work in every start.

### Can first-launch pressure be reduced safely?

Yes, a little, and none of it needs a sleep or touches antivirus. What the startup does, with the owner's measured costs, and what can move:

| Startup work | Measured | Today | Safe change | Worth it |
|---|---|---|---|---|
| Cursor-helper arming: `tasklist.exe` is spawned to look for the game, **awaited before the backend** | 175-211 ms, one extra process creation in the critical path | serialized before the backend, at every start where the option is on (it is on for the owner) | arm it after `STARTUP_COMPLETE` instead (it only has to poll later; the helper itself never starts at launch) | yes: -0.2 s to the window and one process less in the Electron/Chromium start |
| Diagnostic SHA-256 of the 235 MB executable, 3 s after start | 0.37 s of reading 235 MB, once per Portable start | diagnostic builds only | not in release builds (keep the hash in the marker/`fresh-hash-matrix` harness, or compute it only on request) | yes: it re-reads the very file the protection software is looking at |
| Heartbeat with `fsync` every 2 s for 90 s | 45 synchronous flushed writes on the UI thread | diagnostic builds | 20 s at 5 s intervals in release builds | minor |
| Installer "run after finish" | the 0.42.2 start came 6 s after the files were written and held 27 s; the qa.1 Setup started 3.5 minutes after install and held 0.5 s | on | untick/remove, so the first launch is a person's click after the installer has finished and the scan has had time | cheap, consistent with all runs; not proven |
| Readiness check after the window: detect, validate, state, import (fresh state only), world-data | 0.15-0.2 s warm; import 0.5 s / 145 MB and preparation 1.3 s / 5 MB on a fresh state | already after the window, one request at a time | none | already serialized and light |
| Backend process creation | 442-477 ms every start here | before the window, awaited | none that is safe: running the backend inside the main process would remove the process (and 110-160 MB) but moves a CPU-heavy server onto the UI thread: an architecture change, not a hardening | no |
| Updater object (`electron-updater` import) | 32-39 ms | before the window; the first check is 20 s after the start | move after the window and push the state to the renderer | marginal, not recommended |

Everything else at start is already serialized (settings -> helper arming -> backend -> updater -> window -> renderer requests) and nothing overlaps with Chromium's initialisation except the renderer's own requests. No arbitrary delay is justified by these numbers.

### Confidence

Not fixed, and not claimed fixed: the 27 s hold is shown to be real and harmless on its own on this PC, the multiplying-launch path that could have turned it into a freeze is closed, but the original freeze has not been reproduced or measured, so there is no proof that it is gone.
