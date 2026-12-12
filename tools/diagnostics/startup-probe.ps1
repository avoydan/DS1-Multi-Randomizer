# Starts the application N times with a throwaway user data folder, samples its processes and memory, and prints the startup breadcrumbs (docs/DIAGNOSTICS.md).
# Safe to run: it never touches the real user data folder or the game. Everything it starts is stopped at the end.
#   .\tools\diagnostics\startup-probe.ps1 -Exe "<path to DS1 Multi Randomizer.exe>" -Launches 3
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [int]$Launches = 1,
  [int]$SettleSeconds = 12,
  [string]$UserData = (Join-Path ([IO.Path]::GetTempPath()) ("ds1tr-probe-" + [guid]::NewGuid().ToString('N').Substring(0, 8)))
)

# RETIRED: this harness starts the application outside the launch gate (docs/RELEASE_GATE.md, "The launch gate"). It starts it by itself, several times, with no entry in the launch
# ledger and no wait of at least 90 seconds after the complete end of the previous attempt, and it samples processes while the application starts. Every start by a tool now goes through
# apps/desktop/scripts/qaLaunchGate.mjs (for example `node apps/desktop/scripts/startCloseCycles.mjs <the unpacked app folder> --cycles=1`). The rest of this file is kept for reference
# only and is never reached.
Write-Error 'RETIRED: this harness starts the application outside the launch gate. Use apps/desktop/scripts/startCloseCycles.mjs (docs/RELEASE_GATE.md, "The launch gate"). Nothing was started.'
exit 3
$ErrorActionPreference = 'Stop'
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue   # set by some editors' terminals: it would turn the application into plain Node
$dir = Split-Path $Exe -Parent
function Snap {
  $p = @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) })
  [pscustomobject]@{
    Processes = $p.Count
    AppInstances = @($p | Where-Object { $_.CommandLine -notmatch '--type=' -and $_.CommandLine -notmatch 'server\.js' }).Count
    Backends = @($p | Where-Object { $_.CommandLine -match 'server\.js' }).Count
    WorkingSetMB = [int](($p | Measure-Object WorkingSetSize -Sum).Sum / 1MB)
    SystemFreeMB = [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1KB)
  }
}
New-Item -ItemType Directory -Force $UserData | Out-Null
Write-Host "user data: $UserData"
$sw = [Diagnostics.Stopwatch]::StartNew()
for ($i = 1; $i -le $Launches; $i++) {
  Start-Process -FilePath $Exe -ArgumentList "--user-data-dir=`"$UserData`"" | Out-Null
  Start-Sleep -Seconds $SettleSeconds
  Write-Host ("launch {0} after {1:N0}s: {2}" -f $i, $sw.Elapsed.TotalSeconds, (Snap | ConvertTo-Json -Compress))
}
$log = Join-Path $UserData 'logs\startup.log'
if (Test-Path $log) {
  Write-Host '--- startup.log (heartbeats left out)'
  Get-Content $log | Where-Object { $_ -notmatch '"HEARTBEAT"' } | ForEach-Object {
    $j = $_ | ConvertFrom-Json
    $suffix = if ($j.ms) { " ($($j.ms) ms)" } else { '' }
    '{0} pid={1} {2} {3}:{4}{5}' -f $j.t.Substring(11, 12), $j.pid, $j.c, $j.p, $j.s, $suffix
  }
}
Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Write-Host "stopped. user data kept at $UserData"
