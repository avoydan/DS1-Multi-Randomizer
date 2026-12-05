# Incident: system stall during diagnostic work, 2026-11-08 (about 18:23 CET / 17:23 UTC)

> **SEVERITY (owner correction, 2026-11-08): REPEATED / RECURRING CRITICAL SYSTEM STALL.** The owner reports approximately **4-6 hard-reset-requiring system stalls associated with DS1 Multi Randomizer during the last month, only a subset of which were individually documented**; several earlier ones were not escalated because the first launch stalled the machine and, after the reboot, the application started normally. Earlier wording in this folder and in `docs/STARTUP_DIAGNOSTICS.md` that speaks of "two freezes" or "two historical incidents" describes only the documented subset and is superseded by this paragraph and by section 9.
>
> **RELEASE STATUS: NOT SAFE TO RELEASE** until (A) a kernel dump captures a stall and identifies the blocking subsystem, or (B) a reproducible root cause is found by another reliable method and fixed with strong evidence. No release candidate is to be promoted or published as stable; no Nexus upload. The manual kernel-dump capture is armed (`docs/incidents/MANUAL_KERNEL_DUMP.md`); nothing is to be reproduced on purpose. **The exact cause remains unresolved.**

Status: **partially captured.** Evidence is preserved in `.workspace/qa/incidents/2026-11-08-system-stall/` (git-ignored; 57 files with `SHA256SUMS.txt`: application logs, the owner's `startup.log`/`app.log`, the throwaway logs of every test of this session, exported event logs of 18:10-18:42, build logs and manifests, the harness scripts, the background-task outputs, `binary-hashes.csv`). Nothing in this document was produced by running the application again; nothing was modified; no code was changed. Root cause: **not proven.**

The sections are kept apart on purpose: FACTS (a file or a log says so), OBSERVATIONS (what the owner saw), INFERENCES (derived, with the derivation), HYPOTHESES (candidates, not conclusions).

## 1. FACTS

### 1.1 The application logs (UTC; local time = UTC+1)

| Time | pid | Process | Evidence |
|---|---|---|---|
| 17:18:41 | 16440 | installed **0.42.2** (`...\Programs\DS1 Multi Randomizer\DS1 Multi Randomizer.exe`, SHA-256 `b5405b21...0495`), parent 2992, started by the owner | normal start, `loaderDelayMs` 563 |
| 17:20:12-17:20:57 | 5140, 13656, 43700, 42856 | the **repeated-launch test** on `win-unpacked` of the first 0.42.3 candidate build, private user data `%TEMP%\ds1tr-repeat-b341d643`, parent 38004 (my PowerShell) | see 1.2 |
| 17:21:28-17:22:26 | | the clean 0.42.3 candidate was rebuilt (`package-0423b.log`); `win-unpacked` rewritten 17:21:46-50, installers 17:22:13-20, manifest 17:22:26 | no randomizer process was running (the rewrite of the executable succeeded) |
| **17:22:38.309** | **28784** | installed **0.42.2**, parent 2992 (the same parent as the 17:18 start: the shell), started by the owner | `loaderDelayMs` 516, `STARTUP_COMPLETE` 17:22:40.310, single-instance lock acquired, `GAME_CURSOR_HELPER` armed (227 ms, before the backend in this build), backend pid 43772 listening 17:22:39.7, the readiness requests (validate, detect, state, world-data check) all completed by 17:22:40.832 |
| 17:22:42.7-17:22:54.7 | 43772 | its backend | five `BACKEND_MEMORY` lines, then silent by design |
| 17:22:52.931 | | my `firstexec-sample.ps1` (label `cand-portable-first`) starts; `ud-cand-portable-first` created | it launches the Portable wrapper (0.42.3 candidate, SHA-256 `7c44d608...7f2a`) |
| 17:22:53-17:22:57 | | the wrapper extracts 183 files (637 MB) into `%TEMP%\3LpkkfJ8VwSPBXExtdYczI1guXj` | file creation times 18:22:55-57 local |
| 17:22:53 | | Windows' WMI-Activity log: providers `WmiPerfClass` and `WmiPerfInst` started (`wmiprvse.exe`), `CIMWin32` at 17:22:38 | first performance-class query of my sampler |
| **17:22:57.602** | **33200** | the extracted inner executable (SHA-256 `765b02ca...e5d0`, identical to `win-unpacked` of the clean candidate), parent 24944 (the wrapper) | **process creation time** |
| **17:23:09.016** | 28784 | installed 0.42.2 | **last heartbeat** (n=15, one every 2 s; 45 were planned): physical free 7 752 / 31 967 MB, commit 35 862 / 64 735 MB (55 %), Electron processes 4, working set 388 MB, private 245 MB, backend alive. **No further line from this process or its backend, ever.** |
| **17:24:59.586** | **33200** | the candidate | first line of JavaScript: **`loaderDelayMs` 121 982 ms (122 s)** after process creation; physical free 8 352 MB, commit 35 584 MB (55 %) |
| 17:24:59.633 | 33200 | the candidate | last line: `BACKEND_START:START`. **No `BACKEND_CHILD ... spawned`, no window, nothing after.** Lines 17:24:59.586-.633: boot, first-run, lock, ready, build info, settings, backend start |
| 18:27:33 local (17:27:33 UTC) | | Windows | the last timestamp the event log recorded as "system alive" (event 6008 at the next boot) |
| 18:40:10 local | | Windows | boot after the hard reset; Kernel-Power 41 with **BugcheckCode 0** (no bugcheck; so were 41s of 1, 5 and 8 Nov) |

The installed executable the owner ran at 17:22:38 reports **0.42.2** and contains the single-instance lock and the full diagnostics (it is the build of commit `abd07da`); it is the window the photograph shows. The candidate (0.42.3) never opened a window.

### 1.2 The suspend test (17:20, finished before the rebuild)

- Harness: `tools/diagnostics/repeated-launch-test.ps1`, release mode (no hashing, short heartbeat), against `win-unpacked` of the first 0.42.3 candidate (parent PID 38004).
- **Suspended process:** the first launched process only, pid **42856** (created 17:20:12.616), **before it ran any JavaScript**. Method: PowerShell `Add-Type` P/Invoke of `ntdll!NtSuspendProcess` on the handle returned by `Start-Process -PassThru`; no debugger, no helper tool, no Job Object. It had no child processes yet; the other three launches were separate processes, never suspended.
- **Resumed:** yes, with `NtResumeProcess` at t = 32.4 s: the same process then logged `ELECTRON_BOOT` at 17:20:45.033 with `loaderDelayMs` 32 415 (its creation to its first line), `SINGLE_INSTANCE_LOCK acquired=False`, and quit.
- Results of that test: peak 3 main processes at some 500 ms sample (the three launches that overlapped for a moment), final state 1 instance, 1 backend, 5 processes, 440 MB; backend spawned once in total; heartbeat 4 beats ending at 20 s; no hash lines; helper armed after `STARTUP_COMPLETE`.
- **Cleanup:** the script's last step stops every process whose executable path is under `win-unpacked`. `samples.csv` ends 17:20:57. About 50 seconds later electron-builder rewrote `win-unpacked\DS1 Multi Randomizer.exe` (17:21:46), which cannot succeed while a copy runs. Nothing suspended could have been left: the only suspended process was resumed and had exited.
- **Which process showed 0.42.2:** the installed copy (parent 2992 = the shell) launched by the owner at 17:22:38. My tests only ever started `win-unpacked` and the candidate Portable (both 0.42.3, their logs say `v=0.42.3`); the owner's own `startup.log` has exactly three starts of 0.42.2 after 17:00 and none of 0.42.3.

### 1.3 What the sampler at the incident was doing

`firstexec-sample.ps1` (written at 15:56, unchanged) ran during the incident. Per iteration (about every 0.7 s, up to 100): four CIM queries (`Win32_PerfFormattedData_PerfOS_Processor`, `..._PerfDisk_PhysicalDisk`, `..._PerfOS_Memory`, `Win32_OperatingSystem`), `Get-Process` twice (all processes), the Norton counters. Its last step, which was never reached, would have run `Get-Process | Stop-Process -Force` on every process whose path contains "DS1", **including the owner's installed application** (a design flaw: a harness must never kill processes it did not start).

### 1.4 Windows evidence

- **System and Application logs 18:10-18:40 (before the reset):** no event at all from the application, the display stack, storage, `Resource-Exhaustion-Detector` (its only entry, 1001, is the tool starting at 18:40:51 after the boot), WHEA, `Kernel-Power` (apart from 41 at the boot) or Application Hang/Error for DS1. **The System log has no event at all between 18:15 and the boot (18:40:05), and the Application log's last entry is at 18:15:59 (a routine Software Protection line)**: on this quiet machine that is not a usable heartbeat (the same silence preceded the 15:07 reset), so the logs cannot say when the stall began. The only events of the incident window itself are the three WMI provider starts at 17:22:38 and 17:22:53 UTC. `Microsoft-Windows-WMI-Activity` shows only provider starts (no errors, no timeouts).
- **Bugcheck:** none today. The WER "BlueScreen" report that is reprocessed at every boot is the **12 Oct 03:17** bugcheck **0x50 (PAGE_FAULT_IN_NONPAGED_AREA)**, probable driver `IOMap64.sys` (dump `C:\Windows\Minidump\101226-21406-01.dmp`); the service `IOMap` (an ASUS I/O-mapping driver) is installed again at every boot (System 7045, 18:40:41).
- **LiveKernelReports:** the folder is access-denied (administrator); its top-level modification time is 07 Nov 18:35:51, i.e. **not touched on 8 Nov**. The 48 `Kernel_193`/`117` reports in `C:\ProgramData\Microsoft\Windows\WER\ReportQueue` are rewritten at every boot (18:43:32 today); their contents (`Report.wer`, hence their original event times) are administrator-only. Whether any of them was created at the incident is **unknown**. **Resolved in section 8 (administrator read): none of them belongs to the incident; the two `Kernel_117` reports are from 20 Sep and 12 Oct.**
- **GPU:** the PC has an AMD Radeon 780M (driver 32.0.21043.5001, 2026-03-03) and an NVIDIA RTX 4060 (32.0.16.2114, 2026-10-27); the registry holds per-application GPU preferences for other programs and **none for DS1 Multi Randomizer**, so Windows' default applies. Which adapter Electron's GPU process used cannot be recovered (no GPU log, no crash dump; there is no `Crashpad` folder in the application's data). No `Display`, `DxgKrnl` or `nvlddmkm` event exists in the incident window.
- **Reliability Monitor:** one record in 18:00-18:45 (the unexpected shutdown).
- **Crash dumps:** none for the application. `C:\Users\Adam\AppData\Local\CrashDumps` holds only `chrome-headless-shell` (15:45, 17:01, 17:03) and `NahimicSvc32` dumps from other days.

### 1.5 Machine state recorded by the application

At the last two samples before the stall: physical free 7.7-8.4 GB of 32.0 GB, commit 35.6-35.9 GB of a 64.7 GB limit (55 %), pagefile 32 GB counted in the limit (use not recorded by the application; 1.1 GB measured earlier today), 4 Electron processes of the installed copy at 388 MB working set / 245 MB private. The owner reported 23.0 / 31.2 GB (74 %) physical.

## 2. OBSERVATIONS (the owner, with the photographs)

The window of DS1 Multi Randomizer 0.42.2 appeared, became "Not responding", and after a click Windows ghosted it. Task Manager stayed on screen with CPU 0 %, Processes 0, Threads 0, Handles 0, memory about 23 GB, disks near 0 %. Norton was not seen scanning. The machine was hard-reset.

## 3. INFERENCES

1. **The installed application had completed its start normally (`STARTUP_COMPLETE` 17:22:40.3, 1.5 s) and its main thread stopped 29 s later.** This incident is therefore not a "start never reached our code" case for that process: its `loaderDelayMs` was 516 ms. It differs from the two historical freezes, where no application line existed.
2. **The stopped heartbeat is a main-thread stop, not necessarily a whole-machine stop.** The candidate process (pid 33200), which had existed since 17:22:57.6, ran 47 ms of JavaScript at 17:24:59.586-.633, so processes were still being scheduled after 17:23:09. The installed application's main thread never ran again although it could have, so it was blocked on something.
3. **Both blocked threads were, or probably were, at a process-creation call.** The candidate's last line is the line before `spawn()` of its backend. The installed application's last heartbeat (17:23:09.016) is followed by a point at which its cursor-helper watcher asks for the game with `tasklist.exe` (the owner's profile has `freeCursorInMenus: true`; the poll runs every 10 s from 17:22:39.1, i.e. at about 17:23:09.1-.7): a `tasklist` start is a `CreateProcess` call made on the main thread. **That the poll was running at that moment is inferred from the code and the settings; it was not logged** (the watcher's process starts are not breadcrumbed).
4. **The heartbeat itself also calls process-information APIs on the main thread** (`app.getAppMetrics()`, `process.getSystemMemoryInfo()`) and writes with a synchronous, flushed file write: a stall of the file system, or of process queries, would stop it for the same visible effect.
5. **Task Manager's zeros mean its system query returned nothing or failed.** The process count, thread count and handle count come from the kernel's process and performance information (the documented entry is `NtQuerySystemInformation`, see Microsoft's article on process-listing APIs); with those unavailable Task Manager shows empty tables and zero counters while the memory figure (a different call) still updates. This pattern is **consistent with a process-enumeration or process-creation stall below Task Manager**, with a stalled Task Manager update thread, and with a blocked performance-data provider; it is not specific to any of them. No Microsoft source found documents this exact combination (a general search turned up only reports of an empty Task Manager and a 2024 Windows 11 bug that reported zero processes).
6. **The 122-second pre-code hold of the candidate overlaps the stall, it does not precede it.** The hold began at 17:22:57.6 and ended at 17:24:59.586; the installed application's last sign of life is 17:23:09.016 inside that window. The candidate's hold is the longest pre-code hold ever measured (earlier: 27.0, 27.2, 35.7 s).
7. **The single-instance lock cannot be the explanation.** The hung executable contained it (`SINGLE_INSTANCE_LOCK acquired=True`) and was the only instance of its user data. My candidate used a different `--user-data-dir`, so it was a legitimate second application tree, running at the same time as the owner's: a full second Electron start plus a 637 MB extraction while a first start was 20 s old.
8. **No suspended process can have contributed.** See 1.2.

## 4. HYPOTHESES (ranked; none proven)

| # | Hypothesis | Evidence for | Evidence against | Confidence |
|---|---|---|---|---|
| 1 | **A system-wide stall of process creation / process queries** (a kernel-mode filter or driver, for example security software, blocked while handling a new executable or tree, serialising `CreateProcess` and the per-process queries) | the two blocked threads sit at process-creation calls; Task Manager's process table and counters empty; the 122 s pre-code hold on a never-seen executable; Norton in use; an earlier bugcheck blamed a third-party kernel driver (`IOMap64.sys`) on this PC | no kernel dump, no driver-level evidence, no Norton log; the candidate ran JavaScript during the stall | moderate |
| 2 | **A stalled file system / storage filter** blocking synchronous file I/O (opens, the flushed breadcrumb write, DLL loads) | the 122 s loader hold is file-load time; the main thread writes synchronously every 2 s; a freshly extracted 637 MB tree was being scanned | disks "near 0 %" in Task Manager (unreliable at that moment); no disk or NTFS event; the candidate wrote its lines | moderate |
| 3 | **My test tooling** (performance-class WMI polling every 0.7 s, repeated process enumeration, concurrent 637 MB extraction and a second Electron tree) wedged WMI/performance data or process enumeration | the sampler started 16 s before the stall; WmiPerf providers loaded at 17:22:53; Task Manager's counters are performance data | the two earlier freezes happened without it; earlier runs of the same script worked; no WMI-Activity errors | possible (not excluded) |
| 4 | **GPU / display stack** | the PC carries a large pile of GPU-watchdog reports (kernel 193 / 117), the window was ghosted, two GPUs | no Display/DxgKrnl/TDR event, `LiveKernelReports` untouched today, no GPU-process crash, Task Manager's zeros and a hung `CreateProcess` are not display symptoms | weak |
| 5 | **The application's own code** | none beyond being the process that hung | it had completed its start; idle; the heartbeat and the helper poll are the only activity and both make OS calls that block; earlier builds without a heartbeat froze too | unlikely as origin (it may be the victim, or the trigger via its periodic process queries) |

Test-harness contribution: **POSSIBLE** for the sampling loop and the concurrent second application tree (hypothesis 3, and as a load factor for 1 and 2); **UNLIKELY / EXCLUDED** for the suspend harness (finished, resumed, cleaned up 2 minutes earlier). **Not to be used again** until audited: `firstexec-sample.ps1` (a poll loop of WMI performance classes and process enumerations, and an unsafe cleanup that would kill the owner's own application).

## 5. Electron-level assessment

"Not responding" for the installed window means its UI (browser/main) thread did not pump messages for several seconds: **the main process was blocked**. Whether the renderer, the GPU process or the backend were also stuck is **unknown**: the application has no renderer or GPU heartbeat, no crash dump exists, and the backend writes nothing when idle. The current main-process heartbeat cannot tell "main blocked by its own call" from "whole machine stalled". If this class of event is to be observed again, separate, cheap, non-blocking signals would be needed (not implemented): an asynchronous breadcrumb writer (so a file-system stall cannot block the main thread), a renderer ping, a backend `/health` poll recorded by the main process, the already present `child-process-gone`, and a breadcrumb around every process start the application makes (`tasklist`, `reg`, the backend, the helper).

## 6. Effect on earlier conclusions

- "AV scan alone caused the freeze": **not supported**, unchanged (Norton was not visibly scanning at this incident).
- "Extreme physical RAM exhaustion is required": **not supported**: 7.7-8.4 GB of physical memory were free.
- The long pre-code holds remain a real, repeatable phenomenon (27-36 s, and now 122 s); whether they and the stalls are one mechanism or two is **unknown**.
- The single-instance lock is a sound hardening but does not explain this incident.
- The 0.42.3 candidate is **not cleared**: the hardening (helper arming after start, no hashing, 20 s heartbeat, no installer auto-run) removes some activity at start, but this incident shows a stall that involves the application only as a victim or as a source of ordinary process calls.

## 7. Next step (one)

Make the next occurrence capturable without reproducing it on purpose: **the owner enables keyboard-initiated crash dumps and a complete/kernel memory dump** (administrator, one-time: `CrashOnCtrlScroll` for the keyboard driver plus the dump type in System Properties > Advanced > Startup and Recovery). A Ctrl+ScrollLock, ScrollLock ×2 during a stall then writes a kernel dump that shows which thread holds the lock process creation and process queries are waiting on. Everything else (more tests, more builds) would repeat the risk without adding the one thing that is missing.

## 8. Addendum 2026-11-08 (evening): administrator forensics, Kernel_117 / LiveKernelReports

Read-only, elevated once (UAC approved by the owner); nothing was changed, no dump was copied, nothing was run from the application. Evidence: `.workspace/qa/incidents/2026-11-08-system-stall-admin-forensics/` (git-ignored; `SHA256SUMS.txt`, the script `admin-forensics.ps1`, `wer-inventory.csv` of 548 report folders, `livekernelreports-listing.csv` / `-files.csv` of 248 files, the `Report.wer` text and file lists of the relevant reports, events 7-8 Nov). The original evidence folder `.workspace/qa/incidents/2026-11-08-system-stall/` was not touched.

### 8.1 Owner's clarified timeline (new observation)

The system was already unresponsive first (screenshots and other actions failed). Only then did the owner click the already-open randomizer; Windows then ghosted its window; the machine was left stalled for a significant time and hard-reset later. Consequence for interpretation: the application window going "Not responding" and being ghosted is a **late** symptom; anything seen in it (and any GPU/TDR record produced later in the stall) cannot by itself be the initial cause. (The application's last heartbeat is 17:23:09 UTC = 18:23:09 local; the boot after the reset is 18:40:20 local.)

### 8.2 Facts

- **`Kernel_117` does not belong to this incident.** The ReportQueue holds exactly two: created **2026-09-20 09:07:24** and **2026-10-12 00:48:38** local (`EventTime` inside `Report.wer`: 2026-09-20T07:07:24Z and 2026-10-11T22:48:38Z; `EventType=LiveKernelEvent`, code 0x117, parameters all `aaaaaaaaaaaaaaaa` = a live dump without bugcheck data; each has one `WATCHDOG-<date>.dmp` of 3.0-3.4 MB in `LiveKernelReports\WATCHDOG`, plus `sysdata.xml`). The earlier collector listed one of them as "near the incident" only because **every ReportQueue folder's LastWriteTime is 2026-11-08 19:54:17** (rewritten when the queue was processed, after the reboot): the creation time and the `EventTime` inside `Report.wer` are the evidence, not the folder time. (`collect-stall-evidence.ps1` now filters by creation time.)
- **Driver for those two: NVIDIA.** At 20 Sep 09:07:09-10 and 12 Oct 00:48:32-33 the System log has three `nvlddmkm` (NVIDIA display driver) events, ID 153, within about one second, coincident with the `Kernel_117` live dumps (a third group at 5 Oct 22:52:42-46 has no report). The `Display`/`nvlddmkm`/`dxgkrnl`/`amdkmdag` events since the log begins (2026-08-12) are exactly those three groups. **None exists on 5 Nov or 8 Nov** (zero events in 4-9 Nov for those providers). The dumps themselves were not analysed (no debugger installed); the module attribution rests on the contemporaneous `nvlddmkm` events.
- **`LiveKernelReports` holds nothing from 8 Nov.** The newest files are `WATCHDOG\WATCHDOG-20261107-1835.dmp` (0.41 MB) and `WATCHDOG4400\WATCHDOG4400-20261107-1835.dmp` (0.34 MB), created 07 Nov **18:35:51**: WER reports `Kernel_1a8` and `Kernel_1b8` (event time 17:35:59Z). Before them: 18 Oct 08:55, 22 Oct 00:13 (`WATCHDOG`, 0.27 MB). 241 files in `WATCHDOG` in total, 5 in `USBXHCI` (2025-11 to 2026-05), no `MEMORY.DMP`, `C:\Windows\Minidump` empty (the 12 Oct minidump lives in the WER queue copy). The 43 `Kernel_193` reports date from 2026-07-19 to 2026-10-22: a routine background of GPU live-dump reports on this PC, none after 22 Oct.
- **The 7 Nov 18:35 watchdog dumps coincide with an NVIDIA driver installation, not with a stall.** System log 7 Nov: 18:35:46-47 `UserPnp` 20003 "finished adding the service `nvlddmkm` / `NVDisplay.ContainerLocalSystem` for the RTX 4060 (PCI\VEN_10DE&DEV_2882)"; 18:36:10 `User32` 1074: `C:\ProgramData\NVIDIA Corporation\NVIDIA App\UpdateFramework\ota-artifacts\grd\post-processing\...\setup.exe` initiated a restart (reason "legacy API shutdown"); orderly reboot 18:37:13 (Kernel-Power 109/577, boot 18:37:32). The installed NVIDIA driver is 32.0.16.2114 (2026-10-27). The application was not running (no `app.log` line in 17:2x-17:4xZ on 7 Nov).
- **Hard resets (Kernel-Power 41) in the retained log (since 2026-08-12):** eight, seven of them with bugcheck code 0 (no dump); every one is classified against project evidence in section 9 (not all eight are attributed to the application).
- **WER reports created 7-8 Nov** besides the above: `NonCritical_Update` (MoUpdateOrchestrator), `AppCrash` of `NahimicSvc32` (7 Nov 18:38, right after the reboot), `chrome-headless-shell` (8 Nov 15:45, 17:01, 17:03), `ArmourySocketServer` (8 Nov 19:50, at the reboot). Nothing at 18:15-18:40 on 8 Nov.
- **Norton:** no Norton/Symantec/Gen event is readable in the Application log for 8 Nov 14:00-21:00 (zero rows); Norton's own history UI/store was not opened and no security setting was touched. Status: **not readable without changing configuration / not available**.
- **No stall-time WER/live-kernel artefact exists at all.** This is expected if the kernel could not write: it does not discriminate between hypotheses.

### 8.3 Classification

- **Kernel_117 correlated with the 8 Nov stall: NO** (dated 20 Sep and 12 Oct).
- **Relevant dump found: NO** (no dump covers 8 Nov; `MEMORY.DMP` absent; the existing WATCHDOG dumps are from other days).
- **GPU/TDR as ROOT CAUSE: UNKNOWN.** There is no positive evidence (no TDR/Display/nvlddmkm event, no live-kernel report, no GPU dump on 5 Nov or 8 Nov); it cannot be excluded because a stalled kernel may log nothing. Process-creation/process-query symptoms (Task Manager zeros, `CreateProcess` blocked) point away from the display stack, as before (hypothesis 4 stays weak). A fact worth carrying forward without weighting: the NVIDIA driver was replaced on 7 Nov 18:35, about 20 hours before the 15:07 reset and 24 hours before the 18:40 stall (the 5 Nov and earlier resets precede it, so it cannot explain those).
- **GPU/TDR as SECONDARY EFFECT: UNKNOWN, leaning UNLIKELY.** A TDR late in a stall would normally leave a `Display` 4101 / `nvlddmkm` event and a LiveKernel dump; none exists, but if the file system or event log was itself stalled, none could be written. The ghosted window is explained by the application's main thread not pumping messages (section 5) and needs no GPU event.
- **Likely primary cause (assessment): not determined.** Hypotheses 1-2 (process-creation / storage-filter stall) remain the best fits; this addendum removes the open question about the `Kernel_117` report and adds no evidence for or against them.

### 8.4 What this changes

Nothing in the product. Recommendation unchanged (section 7): the manual kernel dump is the way to turn the next natural stall into evidence (`docs/incidents/MANUAL_KERNEL_DUMP.md`). The NVIDIA driver update of 7 Nov is recorded as a time-correlation only; if a stall recurs with the dump, check the display miniport threads as well as the filter-driver hypotheses.

## 9. Historical hard resets correlated with the project (read-only, 2026-11-08)

Severity reassessment after the owner's correction (about 4-6 randomizer-related hard resets in the last month; no other reason for hard-resetting remembered in about six months; older resets may have unrelated causes such as power loss). Method: the eight `Kernel-Power 41` events (the retained System log starts 2026-08-12; every hard reset leaves one) against the project lifetime (first commit 2026-09-26; 297 commits), the application log (`app.log`, 61 logged starts since 2026-10-08; the earlier part of the log is not retained), `startup.log` (only since 8 Nov), commit and session-transcript timestamps, the incident notes and the other Windows events. Nothing was run. Times are local (CET/CEST); "alive" is the time Windows prints in event 6008 ("the previous shutdown at ... was unexpected").

Caution on event 6008: its time is only an approximate "last alive" stamp. On 8 Nov 15:07 it says 14:53:14 while the event log has entries until 15:02:11, so the interval between it and the reset is **not** used as evidence of how long a stall lasted.

| # | Reset (boot event) | Last alive / bugcheck | Project at that date | Evidence near the reset | Classification |
|---|---|---|---|---|---|
| 1 | 12 Sep 09:23 | 09:22:56 / 0 | **Before the first commit (26 Sep) and before the first logged start (8 Oct)**; no transcript, no log | none | **PRE-DATES PROJECT** (cause unknown: power loss or other) |
| 2 | 8 Oct 20:01 | 19:24:09 / 0 | Heavy development day (31 commits; 0.32.3 and 0.34.2 were started 5 times that day) | First logged start of **0.35.0** is 56 min after the boot (20:58 local), the 0.34.2 start 55 min after; a Claude session was active until about 18:07 local; no startup log existed; no Windows event explains it | **LIKELY CORRELATED** |
| 3 | 12 Oct 03:17 | 03:16:35 / **0x50** PAGE_FAULT_IN_NONPAGED_AREA | Project existed; **no activity within hours** (last transcript 9 Oct, last logged start 10 Oct) | A real bugcheck with a probable third-party driver (`IOMap64.sys`, the ASUS I/O driver; dump `101226-21406-01.dmp`), 2.5 h after a GPU `Kernel_117` watchdog | **UNRELATED** (a crash, not a stall; application not running) |
| 4 | 12 Oct 21:53 | 21:52:02 / 0 | Heavy test evening: installed 0.39.0 started 19:37 local, portable internal 0.39.0 at 19:46 local | The **first logged start of 0.40.0 is 4 min after the boot** (21:56:54 local), followed by 7 more starts until 23:17 local: testing resumed immediately; no Windows event explains the reset | **LIKELY CORRELATED** |
| 5 | 1 Nov 09:23 | 08:34:37 / 0 | Active day (13 commits; the Claude session was working on documentation that morning, not running the application) | **No logged start** between 29 Oct and 16:28Z on 1 Nov; no new-version first start follows the reset; before 0.42.1 only a start that reached `whenReady` was logged, so a launch that stalled earlier would leave no line | **POSSIBLY CORRELATED** |
| 6 | 5 Nov 16:55 | 16:47:19 / 0 | Release-candidate day (0.42.0, V7) | Owner-reported at the time as a full-Windows freeze right after a fresh Setup install (the first documented incident); no start line before the reboot; the **first logged start of 0.42.0 (installed) is 47 min after the boot** | **STRONGLY CORRELATED** (owner report and install timing; no machine log shows the application running) |
| 7 | 8 Nov 15:07 | 14:53:14 / 0 | Release day (0.42.0 published) | The installer wrote the files at 15:05:41-42, the machine was hard-reset at about 15:06:50 (documented at the time, `docs/STARTUP_DIAGNOSTICS.md`); first logged start 18 min after the boot | **STRONGLY CORRELATED** |
| 8 | 8 Nov 18:40 | 18:27:33 / 0 | The incident of this report | Application heartbeats until 18:23:09, process-creation hang of the candidate, photographs of Task Manager | **STRONGLY CORRELATED** |

Tally: 3 STRONGLY, 2 LIKELY, 1 POSSIBLY, 1 UNRELATED, 1 PRE-DATES PROJECT, 0 UNKNOWN. The six resets that fall in the last month and are not a bugcheck (rows 2, 4, 5, 6, 7, 8) agree with the owner's estimate of 4-6; that agreement is consistent, not proof, and rows 2, 4 and 5 rest on timing and pattern, not on a log of the stall.

**Pattern worth recording (fact, not a cause):** in `app.log` the first logged start of a new version follows a reset closely for 0.35.0 (56 min), 0.40.0 (4 min), 0.42.0 (47 min after the 5 Nov reset) and again for the 8 Nov reinstall of 0.42.0 (18 min), while about nine other first starts of new versions (0.32.3, 0.34.2, 0.37.0, 0.38.x, 0.39.0, 0.39.2, 0.41.0 and the 0.40.0 portable) were not preceded by a reset. This matches the owner's description (the first launch stalls the machine, the second works) and means a **subset of first launches of new builds** is affected, not all; it does not identify what about those launches matters.

### 9.1 What this changes about the conclusions

- **Framing:** not two isolated freezes but a recurring critical system stall tied to the application's use over at least a month (rows 2, 4-8).
- **Hypotheses:** none is confirmed or removed. A hypothesis that needs a rare coincidence must now also explain a recurrence of roughly 4-6 per month and the "first launch of a new build" pattern; one that depends on a single trigger (a particular scan, an extreme RAM state) must show that trigger on each occasion, and the logs do not.
- **Not to be over-credited:** the single-instance lock (it addresses repeated launches, not a first launch); Norton scanning alone (nothing was seen scanning; its history is unreadable); extreme RAM pressure (commit and physical memory were ordinary when measured); the latest successful starts (0.42.1-qa.1/qa.2, 0.42.2, the 0.42.3 candidate) are **not** evidence that the defect is gone, because most first starts succeeded before as well.
- **Published release:** v0.42.0 is already published on GitHub (one more reason for the release gate below). Whether to add a known-issue notice or withdraw it is the owner's decision; this document changes no public page.
- **Next step unchanged:** wait for a natural recurrence with the manual kernel dump armed; do not provoke one.

### 9.1a Follow-up note: the free-cursor feature was removed (2026-12-05)

After the forensic audit of the process-creation paths and the A/B and Norton Auto-Protect experiments, the owner removed the optional free-cursor feature and its helper (`GameCursorHelper.exe`, the Electron `CursorHelper` watcher and its periodic `tasklist.exe` probe, the setting `freeCursorInMenus`; docs/DECISIONS.md). **Feature removed as unnecessary process-management complexity during the system-stall investigation. It is not claimed to have caused the stall; the root cause is still unproven.** What remains in the application that creates or lists processes: the backend spawn, `reg query` (game discovery, in the backend), `taskkill` (only when the backend does not stop by itself), the backend's `tasklist` before Apply/Restore, and the generation helpers (DsrDataTool, FogHost).

### 9.2 Release gate

**NOT SAFE TO RELEASE.** Lift only when (A) a kernel dump from a stall names the blocking subsystem, or (B) a reproducible root cause is found by another reliable method and the fix is proven against it. A successful run, a clean test matrix or an absence of stalls in a few launches is not sufficient.
