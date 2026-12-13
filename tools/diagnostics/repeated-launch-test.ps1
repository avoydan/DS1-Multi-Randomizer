# Repeated-launch test (docs/DIAGNOSTICS.md): what happens when a person starts the application again and again while the first start is held before any of our code runs.
#
# The long hold that protection software can put on the first start of new files (27-36 s observed) is emulated by SUSPENDING the freshly created first process (NtSuspendProcess)
# before it runs a line of JavaScript, then launching more copies during the hold, then resuming the first. Everything uses a throwaway --user-data-dir; nothing is installed,
# the game is never touched, no memory pressure is created (the largest possible number of simultaneous copies is the launches made here).
#
#   .\tools\diagnostics\repeated-launch-test.ps1 -Exe "<...\DS1 Multi Randomizer.exe>" -ExtraLaunches 3 -HoldSeconds 32
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [int]$ExtraLaunches = 3,
  [int]$HoldSeconds = 32,
  [int]$LaunchGapSeconds = 3,
  [int]$AfterResumeSeconds = 12,
  [string]$UserData = (Join-Path ([IO.Path]::GetTempPath()) ("ds1tr-repeat-" + [guid]::NewGuid().ToString('N').Substring(0, 8)))
)

# RETIRED: this harness starts the application outside the launch gate (docs/RELEASE_GATE.md, "The launch gate"). It starts it by itself, several times, with no entry in the launch
# ledger and no wait of at least 90 seconds after the complete end of the previous attempt, and it samples processes while the application starts. Every start by a tool now goes through
# apps/desktop/scripts/qaLaunchGate.mjs (for example `node apps/desktop/scripts/startCloseCycles.mjs <the unpacked app folder> --cycles=1`). The rest of this file is kept for reference
# only and is never reached.
Write-Error 'RETIRED: this harness starts the application outside the launch gate. Use apps/desktop/scripts/startCloseCycles.mjs (docs/RELEASE_GATE.md, "The launch gate"). Nothing was started.'
exit 3
$ErrorActionPreference = 'Stop'
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
Remove-Item Env:DS1TR_STARTUP_DIAGNOSTICS -ErrorAction SilentlyContinue   # a release start: no executable hashing, short heartbeat
Add-Type -Namespace Native -Name Ntdll -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("ntdll.dll")] public static extern int NtSuspendProcess(System.IntPtr handle);
[System.Runtime.InteropServices.DllImport("ntdll.dll")] public static extern int NtResumeProcess(System.IntPtr handle);
'@
$dir = Split-Path $Exe -Parent
New-Item -ItemType Directory -Force "$UserData\logs" | Out-Null
$log = Join-Path $UserData 'logs\startup.log'
$samples = New-Object System.Collections.Generic.List[object]
function Sample([string]$phase) {
  $all = @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) })
  $mains = @($all | Where-Object { $_.CommandLine -notmatch '--type=' -and $_.CommandLine -notmatch 'server\.js' })
  $samples.Add([pscustomobject]@{ t = [math]::Round($sw.Elapsed.TotalSeconds, 1); phase = $phase; processes = $all.Count; mains = $mains.Count; backends = @($all | Where-Object { $_.CommandLine -match 'server\.js' }).Count; wsMB = [int](($all | Measure-Object WorkingSetSize -Sum).Sum / 1MB) })
}
$sw = [Diagnostics.Stopwatch]::StartNew()
$a = Start-Process -FilePath $Exe -ArgumentList "--user-data-dir=`"$UserData`"" -PassThru
[void][Native.Ntdll]::NtSuspendProcess($a.Handle)   # the first process exists but has run no JavaScript: the emulated hold
Write-Host ("t={0:N1}s first process {1} created and suspended (emulated pre-code hold of {2} s)" -f $sw.Elapsed.TotalSeconds, $a.Id, $HoldSeconds)
Sample 'hold'
$launched = @($a)
for ($i = 1; $i -le $ExtraLaunches; $i++) {
  Start-Sleep -Seconds $LaunchGapSeconds
  $launched += Start-Process -FilePath $Exe -ArgumentList "--user-data-dir=`"$UserData`"" -PassThru
  Write-Host ("t={0:N1}s extra launch {1}" -f $sw.Elapsed.TotalSeconds, $i)
  Sample "extra$i"
}
while ($sw.Elapsed.TotalSeconds -lt $HoldSeconds) { Sample 'hold'; Start-Sleep -Milliseconds 500 }
[void][Native.Ntdll]::NtResumeProcess($a.Handle)
Write-Host ("t={0:N1}s first process resumed" -f $sw.Elapsed.TotalSeconds)
$end = $sw.Elapsed.TotalSeconds + $AfterResumeSeconds
while ($sw.Elapsed.TotalSeconds -lt $end) { Sample 'after-resume'; Start-Sleep -Milliseconds 500 }
$lines = @(Get-Content $log -ErrorAction SilentlyContinue | ForEach-Object { try { $_ | ConvertFrom-Json } catch { } })
$final = $samples[-1]
$peakMains = ($samples | Measure-Object mains -Maximum).Maximum
$peakBackends = ($samples | Measure-Object backends -Maximum).Maximum
$peakProcs = ($samples | Measure-Object processes -Maximum).Maximum
Write-Host ''
Write-Host "peak application instances (main processes) at any sample: $peakMains; peak backends: $peakBackends; peak total processes: $peakProcs; peak working set: $(($samples | Measure-Object wsMB -Maximum).Maximum) MB"
Write-Host "final state: $($final.mains) instance(s), $($final.backends) backend(s), $($final.processes) process(es), $($final.wsMB) MB"
$boots = @($lines | Where-Object { $_.p -eq 'ELECTRON_BOOT' })
foreach ($b in $boots) {
  $lock = $lines | Where-Object { $_.p -eq 'SINGLE_INSTANCE_LOCK' -and $_.pid -eq $b.pid } | Select-Object -First 1
  $complete = $lines | Where-Object { $_.p -eq 'STARTUP_COMPLETE' -and $_.pid -eq $b.pid } | Select-Object -First 1
  $backend = @($lines | Where-Object { $_.p -eq 'BACKEND_CHILD' -and $_.event -eq 'spawned' -and $_.pid -eq $b.pid }).Count
  Write-Host ("  pid {0}: boot {1}  lock acquired={2}  backend spawned={3}  startup complete={4}" -f $b.pid, $b.t.Substring(11, 12), $lock.acquired, $backend, [bool]$complete)
}
Write-Host ("second-instance requests received by the running instance: {0}" -f @($lines | Where-Object { $_.p -eq 'SECOND_INSTANCE' }).Count)
Write-Host ("backend spawns in total: {0}" -f @($lines | Where-Object { $_.p -eq 'BACKEND_CHILD' -and $_.event -eq 'spawned' }).Count)
$winner = $lines | Where-Object { $_.p -eq 'STARTUP_COMPLETE' } | Select-Object -First 1
if ($winner) {
  $beats = @($lines | Where-Object { $_.p -eq 'HEARTBEAT' -and $_.pid -eq $winner.pid })
  $ready = $lines | Where-Object { $_.p -eq 'ELECTRON_READY' -and $_.pid -eq $winner.pid } | Select-Object -First 1
  $lastBeat = if ($beats) { [math]::Round(([DateTimeOffset]::Parse($beats[-1].t) - [DateTimeOffset]::Parse($ready.t)).TotalSeconds, 1) } else { $null }
  Write-Host ("running instance: heartbeats={0}, last beat {1} s after ready, executable hash lines={2}" -f $beats.Count, $lastBeat, @($lines | Where-Object { $_.p -eq 'EXECUTABLE_IDENTITY' }).Count)
  $helper = $lines | Where-Object { $_.p -eq 'GAME_CURSOR_HELPER' -and $_.pid -eq $winner.pid }
  $helperStart = $helper | Where-Object { $_.s -eq 'START' } | Select-Object -First 1
  Write-Host ("  GAME_CURSOR_HELPER START after STARTUP_COMPLETE: {0}" -f ([DateTimeOffset]::Parse($helperStart.t) -ge [DateTimeOffset]::Parse($winner.t)))
}
Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
$samples | Export-Csv (Join-Path $UserData 'samples.csv') -NoTypeInformation
Write-Host "stopped; user data kept at $UserData"
