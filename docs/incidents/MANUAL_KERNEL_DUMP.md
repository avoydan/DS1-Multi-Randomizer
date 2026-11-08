# Manual kernel dump: capture if the system-wide stall happens again

Purpose: if the 2026-11-08 style stall (whole PC unresponsive, see [2026-11-08-system-stall.md](2026-11-08-system-stall.md)) happens **by itself**, get a kernel memory dump instead of a hard reset, so the stalled kernel state can be analysed later. Nothing here tries to cause the stall. The stall's cause is still unproven; this only prepares evidence capture.

Status of this PC (checked read-only, 2026-11-08): keyboards are three USB HID devices served by `kbdhid` (`i8042prt` PS/2 and `hyperkbd` are stopped); dump type is currently **3 (small dump)**; `CrashOnCtrlScroll` is **not set**; pagefile `C:\pagefile.sys` is 32 GB, fixed on the system drive (enough); C: has ~468 GB free; kernel memory in use ~2.1 GB. Nothing has been changed yet: **the owner runs the enable script**.

## Owner procedure

1. **Once, now (Administrator, approve the UAC prompt):** `powershell -ExecutionPolicy Bypass -File tools\diagnostics\enable-manual-kernel-dump.ps1` (add `-DryRun` first if you want to see the plan). It prints each change and verifies it.
2. **Restart the PC yourself** (the scripts never restart it). Then `powershell -ExecutionPolicy Bypass -File tools\diagnostics\check-manual-kernel-dump.ps1` must say *CONFIGURED AND ACTIVE*.
3. **If the stall happens:** do not hard-reset at once. Wait 10-20 s, then **hold the RIGHT Ctrl key and press Scroll Lock twice**. The screen goes to a crash screen with a progress percentage; let it reach 100 % and restart by itself (it is set to restart automatically). Do not interrupt it.
   - If the keyboard itself is frozen (no Caps Lock / key response, the sequence does nothing after ~20 s), the method cannot work: use the power button as before. That is a limitation, not a failure of the setup.
4. **After the reboot:** do **not** start DS1 Multi Randomizer. Do not run Disk Cleanup / Storage Sense (they can delete the dump). Run `powershell -ExecutionPolicy Bypass -File tools\diagnostics\collect-stall-evidence.ps1` (read-only, does not copy the dump) and keep the dump and the evidence folder (`.workspace\qa\incidents\...-post-reboot`). `C:\Windows\MEMORY.DMP` is overwritten by the next crash (Overwrite = 1): copy it somewhere local first.
5. **To undo everything later:** `powershell -ExecutionPolicy Bypass -File tools\diagnostics\disable-manual-kernel-dump.ps1`, then restart.

Prerequisites and caveats:
- The keyboard must have a **physical right Ctrl and a physical Scroll Lock key** (many compact / 60 % / 75 % boards do not; an Fn-layer Scroll Lock may not send the scancode this needs). If it has none, this default sequence cannot be used; the alternative (`Dump1Keys`/`Dump2Key` under `...\kbdhid\crashdump`, which requires `CrashOnCtrlScroll` absent or 0) is a possible follow-up and is deliberately not built now.
- `C:\Windows\MEMORY.DMP` is readable by Administrators only: copying it needs an elevated window, and `collect-stall-evidence.ps1` records its SHA-256 as "unreadable" (and WER report contents as unreadable) unless it is run elevated. Both are fine; the collector never copies the dump.
- The pagefile/disk sufficiency rule in the enable/check scripts is this project's own conservative heuristic, not a Microsoft figure.
- "Restart required" is derived from the time the enable script ran compared with the last boot (from the registry key write times only if there is no state file).

## Privacy and size

- A kernel dump contains kernel memory only (no ordinary program memory) but can still hold fragments of sensitive data: file names and paths, network and registry data, parts of recently used buffers, possibly credentials or tokens in kernel structures. **Keep it local. Never upload it automatically. Share it externally only after the owner has explicitly approved that, for a named recipient.**
- Expected size on this PC: roughly **1.5-6 GB** (kernel memory in use is ~2.1 GB now; more after long uptime or when stalled with much kernel memory in use). It is written first into the pagefile and moved to `C:\Windows\MEMORY.DMP` at the next boot, so that boot can take a little longer. Plan for ~10 GB free on C: (468 GB now).

## What the scripts do (all in `tools/diagnostics/`)

| script | what | changes |
|---|---|---|
| `enable-manual-kernel-dump.ps1` | pre-flight (pagefile on system drive >= max(2 GB, 2 x kernel memory in use), free space >= max(8 GB, 4 x kernel memory)), then sets the three values below; records the originals first in `%ProgramData%\DS1TripleRandomizer\manual-kernel-dump\state.json`; reads back every value; asks for Administrator via UAC if needed; `-DryRun`, `-Force` (ignore the pagefile heuristic) | `HKLM\SYSTEM\CurrentControlSet\Services\kbdhid\Parameters\CrashOnCtrlScroll`=1 (DWORD); `...\Services\i8042prt\Parameters\CrashOnCtrlScroll`=1 (DWORD, PS/2, harmless here); `...\Control\CrashControl\CrashDumpEnabled`=2 (kernel). **Not touched:** pagefile, `Overwrite`, `AutoReboot`, `LogEvent`, `DumpFile`, `MinidumpDir`. No reboot, no crash. Safe to rerun. |
| `disable-manual-kernel-dump.ps1` | restores exactly the recorded originals for values enable wrote (removes a value that did not exist; removes a key only if enable created it and it is empty); a value changed by someone else since is left alone and reported; archives the state file; `-DryRun` | nothing else |
| `check-manual-kernel-dump.ps1` | **read-only**, no Administrator: active keyboard driver path, service states, `CrashOnCtrlScroll`, dump type/path/Overwrite/AutoReboot, existing dump files, pagefile state, heuristic verdict, size estimate, whether a restart is still required (settings written after the last boot = required; derived from the enable script's recorded run time, falling back to registry key write times only without a state file). Exit code 0 active, 10 restart required, 20 not configured, 30 partly | none |
| `collect-stall-evidence.ps1` | **read-only** post-reboot collector: boot/crash marker events (Kernel-Power 41, BugCheck 1001, 6008), System/Application/Defender/Kernel-PnP/driver-framework/performance events from `IncidentTime - 30 min` to `+10 min`, the largest quiet gap in the System log, dump **metadata** (path, size, times, SHA-256; `-SkipDumpHash` to skip hashing; the dump is **not** copied), WER report folders (fields only; contents are unreadable without Administrator, recorded as such), copies of `startup.log`, `app.log`, `install-state.json`, the application's launch/backend history relative to the incident, the installed application's version/times/SHA-256, `SHA256SUMS.txt` of the evidence | writes only its own output folder |

Sources: Microsoft Learn, "Forcing a system crash from the keyboard" (right Ctrl + Scroll Lock twice; `CrashOnCtrlScroll` under `kbdhid`/`i8042prt` `Parameters`; restart required; resulting bugcheck 0xE2 `MANUALLY_INITIATED_CRASH`; may not work if the system is stalled at high IRQL) and the CrashControl / dump-type documentation (`CrashDumpEnabled` 2 = kernel memory dump).

Tested without Administrator: the three scripts against a throw-away `HKCU` hive (dry run, enable, enable again, check, disable, disable again; unrelated values untouched, created keys removed, originals restored); `check` and `collect-stall-evidence` against the real system (read-only). The enable script has **not** been run against the real `HKLM`.
