# Incident record: system stalls around launching the application (first documented 2026-11-08)

Status: **open, root cause not established, no fix claimed.** This is a short, redacted record of the first incident that was documented in detail. The longer working notes (exact timestamps, machine specifics, hypotheses) were removed from the tree; they remain in Git history. The current investigation state and the decisions in force are in `docs/DIAGNOSTICS.md`, section 7.

## What was observed

- On a developer PC the whole system became unresponsive and needed a hard reset several times over about a month, usually within about a minute after installing or first running the unsigned executables of a new build. The same freezes were not reproduced on purpose.
- In the documented cases the application's log had no start line for the freezing launch, or the launch had held for tens of seconds to about two minutes before its first line of JavaScript (`loaderDelayMs`); in one case an earlier, normally started copy stopped logging at the same moment.
- Windows recorded no resource-exhaustion, display, storage or WHEA event before the resets, and Kernel-Power 41 with bugcheck code 0 (no bugcheck). No crash dump of the application existed.

## What it does not show

- It does not identify a cause. Real-time protection software was seen scanning during one incident, but no product's log was readable, so no security product is shown to be responsible, and nothing was reported to any vendor.
- The later process-start analysis (a suspected security-driver and kernel deadlock; see `docs/DIAGNOSTICS.md`, section 7) is the owner's reading of one kernel dump and is not confirmed.
- Removing optional helpers and periodic probes (the free-cursor helper, the update check) was a hardening measure; it was never claimed to fix the stalls.

## If it happens to you

Do not repeat it on purpose. Keep `startup.log` and `app.log` from `%APPDATA%\ds1-triple-randomizer-desktop\logs` and the Windows event logs around the time. `tools/diagnostics/README.md` describes how to capture a manual kernel dump and collect read-only evidence; a dump can contain sensitive data, so keep it local and do not upload it.
