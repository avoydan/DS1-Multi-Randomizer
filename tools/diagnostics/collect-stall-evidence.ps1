# READ-ONLY post-reboot collector for a system-wide stall that ended in a manual kernel dump or a hard reset (docs/incidents/MANUAL_KERNEL_DUMP.md).
# Changes nothing on the system, starts no application, needs no Administrator (a few sources may then be unreadable; that is recorded, not hidden).
# It does NOT copy the memory dump: only path, size, times and SHA-256 of dump files are recorded. Everything is written to one local folder; nothing is uploaded.
#
#   .\tools\diagnostics\collect-stall-evidence.ps1                     (incident = the most recent Kernel-Power 41 / BugCheck 1001 / 6008 event)
#   .\tools\diagnostics\collect-stall-evidence.ps1 -IncidentTime '2026-11-09 14:20' -WindowMinutes 45 -SkipDumpHash
param(
  [datetime]$IncidentTime,                       # local time of the stall (default: newest crash/unexpected-shutdown event)
  [int]$WindowMinutes = 30,                      # events are collected from IncidentTime-WindowMinutes to IncidentTime+10 minutes
  [string]$OutDir = '',                          # default: <repo>\.workspace\qa\incidents\<stamp>-post-reboot (git-ignored)
  [switch]$SkipDumpHash                          # a multi-GB dump takes several seconds to hash
)
$ErrorActionPreference = 'Continue'
$repo = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
if (-not $OutDir) { $OutDir = Join-Path $repo ('.workspace\qa\incidents\{0}-post-reboot' -f (Get-Date -Format 'yyyyMMdd-HHmmss')) }
New-Item -ItemType Directory -Force $OutDir | Out-Null
$notes = New-Object System.Collections.Generic.List[string]
function Note([string]$m) { $notes.Add($m); Write-Host $m }
function Save($obj, [string]$name) { $a = @($obj); $f = Join-Path $OutDir $name; if ($a.Count -eq 0) { '' | Set-Content -LiteralPath $f -Encoding UTF8 } else { $a | Export-Csv -LiteralPath $f -NoTypeInformation -Encoding UTF8 } }

# --- 1. System and boot
$os = Get-CimInstance Win32_OperatingSystem
$boot = $os.LastBootUpTime
[pscustomobject]@{ collectedLocal = (Get-Date).ToString('o'); os = $os.Caption; version = $os.Version; lastBootLocal = $boot.ToString('o'); uptimeMinutes = [int]((Get-Date) - $boot).TotalMinutes; administrator = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } |
  ConvertTo-Json | Set-Content (Join-Path $OutDir 'system.json') -Encoding UTF8

# --- 2. The incident event and the window
$markers = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; Id = 41, 1001, 6008, 1074 } -MaxEvents 40 -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne 1074 -or $_.Message -match 'power|restart' })
$crashMarkers = @($markers | Where-Object { $_.Id -in 41, 1001, 6008 })
if (-not $IncidentTime) {
  if ($crashMarkers.Count -gt 0) { $IncidentTime = ($crashMarkers | Sort-Object TimeCreated -Descending | Select-Object -First 1).TimeCreated; Note "incident time taken from the newest marker event: $($IncidentTime.ToString('o'))" }
  else { $IncidentTime = $boot; Note "no Kernel-Power 41 / BugCheck 1001 / 6008 event found; using the last boot time $($IncidentTime.ToString('o'))" }
}
$from = $IncidentTime.AddMinutes(-$WindowMinutes); $to = $IncidentTime.AddMinutes(10)
$markers | Select-Object TimeCreated, Id, ProviderName, @{ n = 'Message'; e = { ($_.Message -replace '\s+', ' ').Trim() } } | ForEach-Object { $_ } | Export-Csv (Join-Path $OutDir 'crash-marker-events.csv') -NoTypeInformation -Encoding UTF8
$bug = @($markers | Where-Object { $_.Id -eq 1001 -and $_.ProviderName -match 'BugCheck' } | Select-Object -First 3)
foreach ($b in $bug) { Note ("BugCheck 1001 at {0}: {1}" -f $b.TimeCreated.ToString('s'), (($b.Message -replace '\s+', ' ').Trim())) }
$kp = @($markers | Where-Object { $_.Id -eq 41 } | Select-Object -First 3)
foreach ($k in $kp) { $x = [xml]$k.ToXml(); $bc = ($x.Event.EventData.Data | Where-Object Name -eq 'BugcheckCode').'#text'; Note ("Kernel-Power 41 at {0}: BugcheckCode {1}" -f $k.TimeCreated.ToString('s'), $bc) }
$logs = 'System', 'Application', 'Microsoft-Windows-Kernel-PnP/Configuration', 'Microsoft-Windows-DriverFrameworks-UserMode/Operational', 'Microsoft-Windows-Windows Defender/Operational', 'Microsoft-Windows-Kernel-Boot/Operational', 'Microsoft-Windows-Diagnostics-Performance/Operational'
$rows = foreach ($log in $logs) {
  try {
    Get-WinEvent -FilterHashtable @{ LogName = $log; StartTime = $from; EndTime = $to } -ErrorAction Stop |
      Select-Object TimeCreated, @{ n = 'Log'; e = { $log } }, Id, ProviderName, LevelDisplayName, @{ n = 'Message'; e = { ((($_.Message -split "`n")[0]) -replace '\s+', ' ').Trim() } }
  } catch { if ($_.FullyQualifiedErrorId -notmatch 'NoMatchingEventsFound') { Note ("event log not readable: {0} ({1})" -f $log, ($_.Exception.Message -replace '\s+', ' ')) } }
}
$rows = @($rows | Sort-Object TimeCreated)
Save $rows 'events-window.csv'
Note ("events in window {0:HH:mm:ss}-{1:HH:mm:ss}: {2} (events-window.csv)" -f $from, $to, $rows.Count)
$focus = 'Resource-Exhaustion|nvlddmkm|amdkmdag|amdwddmg|Display|stornvme|storahci|disk|Ntfs|WHEA|volmgr|Kernel-Power|BugCheck|Application Hang|Application Error|Windows Error Reporting|Service Control Manager|Filter|Norton|SymEvent|Defender'
Save @($rows | Where-Object { $_.ProviderName -match $focus -and $_.Id -ne 98 }) 'events-window-focus.csv'
# How long the quiet gap before the incident was (a stalled system writes few events): the largest gap between events in the System log in the window.
$sys = @($rows | Where-Object { $_.Log -eq 'System' } | Select-Object -ExpandProperty TimeCreated)
if ($sys.Count -gt 1) { $max = 0; $at = $null; for ($i = 1; $i -lt $sys.Count; $i++) { $g = ($sys[$i] - $sys[$i - 1]).TotalSeconds; if ($g -gt $max) { $max = $g; $at = $sys[$i - 1] } }; Note ("largest gap between System events in the window: {0:N0} s after {1:HH:mm:ss}" -f $max, $at) }

# --- 3. Dump metadata (path / size / times / hash; the dump itself is NOT copied)
$dumpInfo = New-Object System.Collections.Generic.List[object]
$cc = Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CrashControl' -ErrorAction SilentlyContinue
$dumpFile = if ($cc.DumpFile) { [Environment]::ExpandEnvironmentVariables($cc.DumpFile) } else { Join-Path $env:SystemRoot 'MEMORY.DMP' }
$miniDir = if ($cc.MinidumpDir) { [Environment]::ExpandEnvironmentVariables($cc.MinidumpDir) } else { Join-Path $env:SystemRoot 'Minidump' }
$candidates = @()
if (Test-Path -LiteralPath $dumpFile) { $candidates += Get-Item -LiteralPath $dumpFile -Force }
if (Test-Path -LiteralPath $miniDir) { $candidates += @(Get-ChildItem -LiteralPath $miniDir -File -Force -ErrorAction SilentlyContinue) }
$lk = Join-Path $env:SystemRoot 'LiveKernelReports'
if (Test-Path -LiteralPath $lk) { $candidates += @(Get-ChildItem -LiteralPath $lk -Recurse -File -Filter *.dmp -Force -ErrorAction SilentlyContinue) } else { Note 'LiveKernelReports not readable or absent' }
foreach ($f in $candidates) {
  $h = $null
  if (-not $SkipDumpHash) { try { $h = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256 -ErrorAction Stop).Hash } catch { $h = "unreadable: $($_.Exception.Message)" } }
  $dumpInfo.Add([pscustomobject]@{ path = $f.FullName; sizeMB = [math]::Round($f.Length / 1MB, 1); createdLocal = $f.CreationTime.ToString('s'); writtenLocal = $f.LastWriteTime.ToString('s'); afterIncident = ($f.LastWriteTime -ge $IncidentTime.AddMinutes(-5)); sha256 = $h })
}
Save $dumpInfo.ToArray() 'dump-metadata.csv'
Note ("dump files found: {0}; configured type {1}; dump path {2} (NOT copied; dump-metadata.csv)" -f $dumpInfo.Count, $cc.CrashDumpEnabled, $dumpFile)
if ($dumpInfo.Count -eq 0) { Note 'no dump on disk: either none was written (the crash sequence did not run, or a hard reset happened) or the dump is not readable without Administrator' }

# --- 4. WER metadata for kernel / hang reports near the incident (selected fields only)
$wer = New-Object System.Collections.Generic.List[object]; $unreadableWer = 0
foreach ($base in 'C:\ProgramData\Microsoft\Windows\WER\ReportArchive', 'C:\ProgramData\Microsoft\Windows\WER\ReportQueue') {
  if (-not (Test-Path -LiteralPath $base)) { Note "WER folder absent or not readable: $base"; continue }
  foreach ($d in Get-ChildItem -LiteralPath $base -Directory -ErrorAction SilentlyContinue | Where-Object { $_.CreationTime -ge $from -and $_.CreationTime -le $to.AddHours(1) }) {   # creation time, NOT LastWriteTime: the queue folders are rewritten at every boot
    $r = Join-Path $d.FullName 'Report.wer'
    $f = @{}; $readable = $true
    try { foreach ($line in Get-Content -LiteralPath $r -ErrorAction Stop) { if ($line -match '^(EventType|EventTime|FriendlyEventName|AppName|AppPath|ReportIdentifier|Sig\[\d\]\.(Name|Value)|DynamicSig\[\d+\]\.(Name|Value)|BugcheckCode|BugcheckParameter\d)=(.*)$') { $f[$Matches[1]] = $Matches[$Matches.Count - 1] } } } catch { $readable = $false; $unreadableWer++ }
    $wer.Add([pscustomobject]@{ folder = $d.Name; readable = $readable; created = $d.CreationTime.ToString('s'); written = $d.LastWriteTime.ToString('s'); eventType = $f['EventType']; friendly = $f['FriendlyEventName']; app = $f['AppName']; bugcheck = $f['BugcheckCode']; sig = (($f.Keys | Where-Object { $_ -like 'Sig*' } | Sort-Object | ForEach-Object { "$_=$($f[$_])" }) -join ' ') })
  }
}
Save $wer.ToArray() 'wer-metadata.csv'
Note ("WER reports near the incident: {0} (report contents unreadable without Administrator: {1})" -f $wer.Count, $unreadableWer)

# --- 5. This application's own records (copied: small text logs, no settings values/secrets by design) and what they say
$userData = Join-Path $env:APPDATA 'ds1-triple-randomizer-desktop'
$appOut = Join-Path $OutDir 'app-logs'; New-Item -ItemType Directory -Force $appOut | Out-Null
$copied = @()
foreach ($name in 'startup.log', 'startup.previous.log', 'app.log') { $f = Join-Path $userData "logs\$name"; if (Test-Path -LiteralPath $f) { Copy-Item -LiteralPath $f (Join-Path $appOut $name); $copied += $name } }
foreach ($f in @(Get-ChildItem -LiteralPath (Join-Path $userData 'logs') -Filter *.log -File -ErrorAction SilentlyContinue | Where-Object { $copied -notcontains $_.Name -and $_.Length -lt 5MB })) { Copy-Item -LiteralPath $f.FullName (Join-Path $appOut $f.Name); $copied += $f.Name }
if (Test-Path -LiteralPath (Join-Path $userData 'install-state.json')) { Copy-Item -LiteralPath (Join-Path $userData 'install-state.json') $appOut }
Note ("application logs copied: {0}" -f ($copied -join ', '))
# Process-launch history of the application: every start, backend spawn and exit, with the time relative to the incident.
$launch = New-Object System.Collections.Generic.List[object]
$startLog = Join-Path $userData 'logs\startup.log'
if (Test-Path -LiteralPath $startLog) {
  foreach ($line in Get-Content -LiteralPath $startLog -ErrorAction SilentlyContinue) {
    try { $j = $line | ConvertFrom-Json } catch { continue }
    if ($j.p -in 'ELECTRON_BOOT', 'SINGLE_INSTANCE_LOCK', 'SECOND_INSTANCE', 'BACKEND_CHILD', 'BACKEND_OUTCOME', 'STARTUP_COMPLETE', 'GAME_CURSOR_HELPER') {
      $tl = ([DateTimeOffset]::Parse($j.t)).LocalDateTime
      $launch.Add([pscustomobject]@{ timeLocal = $tl.ToString('s'); secondsFromIncident = [int]($tl - $IncidentTime).TotalSeconds; stage = $j.p; event = $(if ($j.event) { $j.event } else { $j.s }); pid = $j.pid; detail = (($j | ConvertTo-Json -Compress) -replace '\s+', ' ') })
    }
  }
}
Save $launch.ToArray() 'app-process-launch-history.csv'
Note ("application launch-history lines: {0}; the last startup.log line: {1}" -f $launch.Count, $(if (Test-Path -LiteralPath $startLog) { ((Get-Content -LiteralPath $startLog -Tail 1) -replace '\s+', ' ') } else { 'no startup.log' }))
Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath -like '*DS1 Multi Randomizer*' } | Select-Object ProcessId, ParentProcessId, CreationDate, ExecutablePath | Export-Csv (Join-Path $OutDir 'app-processes-now.csv') -NoTypeInformation   # read-only; does not stop anything

# --- 6. Installed application identity (version, file times, SHA-256 of the executable)
$install = Join-Path $env:LOCALAPPDATA 'Programs\DS1 Multi Randomizer'
$exe = Join-Path $install 'DS1 Multi Randomizer.exe'
if (Test-Path -LiteralPath $exe) {
  $i = Get-Item -LiteralPath $exe
  [pscustomobject]@{ path = $exe; productVersion = $i.VersionInfo.ProductVersion; fileVersion = $i.VersionInfo.FileVersion; sizeBytes = $i.Length; createdLocal = $i.CreationTime.ToString('s'); writtenLocal = $i.LastWriteTime.ToString('s'); sha256 = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash; installedFilesOver1MB = @(Get-ChildItem $install -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.Length -gt 1MB }).Count } | ConvertTo-Json | Set-Content (Join-Path $OutDir 'installed-app.json') -Encoding UTF8
  Note ("installed application: {0} written {1}" -f $i.VersionInfo.ProductVersion, $i.LastWriteTime.ToString('s'))
} else { Note 'installed application not found at the default location' }

# --- 7. Summary + checksums of the evidence (so later edits are detectable)
$notes | Set-Content (Join-Path $OutDir 'SUMMARY.txt') -Encoding UTF8
Get-ChildItem $OutDir -Recurse -File | Where-Object { $_.Name -ne 'SHA256SUMS.txt' } | ForEach-Object { '{0}  {1}' -f (Get-FileHash $_.FullName -Algorithm SHA256).Hash, $_.FullName.Substring($OutDir.Length + 1) } | Set-Content (Join-Path $OutDir 'SHA256SUMS.txt') -Encoding UTF8
Write-Host ''
Write-Host "Evidence folder (local only, contains logs and event headlines; the memory dump was not copied): $OutDir"
Write-Host 'Do not upload the dump or this folder anywhere without deciding so explicitly. Do not start DS1 Multi Randomizer before keeping the dump and logs safe.'
