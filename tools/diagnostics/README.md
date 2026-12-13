# Diagnostics scripts

PowerShell scripts for investigating a system-wide Windows stall around launching DS1 Multi Randomizer. Background and the current state of the investigation (the cause is **not** established): `docs/DIAGNOSTICS.md`, section 7. None of these scripts tries to cause a stall; run them only on a machine you own.

| Script | What it does | Changes the system? |
|---|---|---|
| `enable-manual-kernel-dump.ps1` | Pre-flight (pagefile on the system drive, free space), then enables a keyboard-initiated kernel dump (`CrashOnCtrlScroll`, dump type, auto restart). Records the original values first and reads the new ones back. `-DryRun` shows the plan. | Yes (registry, needs Administrator) |
| `disable-manual-kernel-dump.ps1` | Restores exactly the recorded original values; a value changed by someone else since is left alone and reported. `-DryRun` available. | Yes (registry, needs Administrator) |
| `check-manual-kernel-dump.ps1` | Read-only status: keyboard driver path, service states, dump settings, pagefile, existing dump files, whether a restart is still required. No Administrator needed. | No |
| `collect-stall-evidence.ps1` / `collect-freeze-evidence.ps1` | Read-only post-reboot collectors of event-log evidence around a time window. They never copy a dump. | No |
| `repeated-launch-test.ps1`, `fresh-hash-matrix.ps1`, `startup-probe.ps1` | **Retired.** Earlier developer harnesses that started a test copy of the application several times by themselves and sampled processes and memory. They refuse to run: every start by a tool goes through the launch gate (`docs/RELEASE_GATE.md`, "The launch gate"). The files are kept for reference. | No (they exit at once) |

## Manual kernel dump (if a stall happens by itself)

Purpose: get a kernel memory dump instead of a hard reset, so the stalled kernel state can be analysed later.

1. Once, in an elevated PowerShell: `powershell -ExecutionPolicy Bypass -File tools\diagnostics\enable-manual-kernel-dump.ps1` (add `-DryRun` first to see the plan).
2. Restart the PC yourself (the scripts never restart it), then run `check-manual-kernel-dump.ps1`; it must say CONFIGURED AND ACTIVE.
3. If a stall happens: wait 10 to 20 seconds, then hold the **right Ctrl** key and press **Scroll Lock twice**. The screen goes to a crash screen with a percentage; let it finish and restart. If the keyboard itself is frozen, the method cannot work and the power button is the only way out (a limitation, not a failure of the setup).
4. After the reboot do **not** start the application and do not run Disk Cleanup or Storage Sense (they can delete the dump). Run `collect-stall-evidence.ps1`.
5. To undo everything later: `disable-manual-kernel-dump.ps1`, then restart.

Caveats: the keyboard needs a physical right Ctrl and a physical Scroll Lock; `C:\Windows\MEMORY.DMP` is readable by Administrators only (the collector records "unreadable" unless run elevated); the pagefile and disk-space rule of the scripts is this project's own conservative heuristic, not a Microsoft figure; the sequence may not work if the system is stalled at a high IRQL (source: Microsoft Learn, "Forcing a system crash from the keyboard"; the resulting bugcheck is 0xE2).

## Privacy

A kernel dump contains kernel memory only but can still hold file names, paths, network and registry data and possibly credentials or tokens in kernel structures. **Keep it local and never upload it automatically or attach it to a public issue.** Expect 1.5 to 6 GB; it is written to the pagefile first and moved to `MEMORY.DMP` at the next boot.
