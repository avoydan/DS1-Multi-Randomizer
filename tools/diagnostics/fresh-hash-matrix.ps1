# Fresh-hash matrix (docs/DIAGNOSTICS.md): does an executable that this PC has never run start measurably slower, before our code, than the same file the second time?
#
# For each sample it makes a Portable build whose main executable differs from every earlier one only by one version-information string (rcedit, a legitimate PE resource
# edit: new SHA-256, same code and behaviour), checks that the hash is new, records the system state, starts the Portable once (FIRST start), closes it normally and starts the
# SAME file again (SECOND start). It never publishes anything and never touches the real user data folder (each sample has a throwaway --user-data-dir).
# It does NOT create memory pressure: it only records the state the machine happens to be in.
#
#   .\tools\diagnostics\fresh-hash-matrix.ps1 -Samples 5
# Needs apps\desktop\release\win-unpacked (a package build of the diagnostic version) and the electron-builder / winCodeSign cache that a package build leaves behind.
param(
  [int]$Samples = 5,
  [int]$FirstSample = 1,
  [int]$GapSeconds = 20,
  # Extended diagnostics (hashes the running executable, 90 s heartbeat). Off by default: a release start does neither.
  [switch]$Diagnostics
)

# RETIRED: this harness starts the application outside the launch gate (docs/RELEASE_GATE.md, "The launch gate"). It starts it by itself, several times, with no entry in the launch
# ledger and no wait of at least 90 seconds after the complete end of the previous attempt, and it samples processes while the application starts. Every start by a tool now goes through
# apps/desktop/scripts/qaLaunchGate.mjs (for example `node apps/desktop/scripts/startCloseCycles.mjs <the unpacked app folder> --cycles=1`). The rest of this file is kept for reference
# only and is never reached.
Write-Error 'RETIRED: this harness starts the application outside the launch gate. Use apps/desktop/scripts/startCloseCycles.mjs (docs/RELEASE_GATE.md, "The launch gate"). Nothing was started.'
exit 3
$ErrorActionPreference = 'Stop'
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
if ($Diagnostics) { $env:DS1TR_STARTUP_DIAGNOSTICS = '1' } else { Remove-Item Env:DS1TR_STARTUP_DIAGNOSTICS -ErrorAction SilentlyContinue }
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$desktop = Join-Path $repo 'apps\desktop'
$base = Join-Path $desktop 'release\win-unpacked'
$work = Join-Path $repo '.workspace\tmp\matrix'
$ledgerFile = Join-Path $repo '.workspace\qa\exe-hash-ledger.json'
$resultsFile = Join-Path $repo '.workspace\qa\matrix-results.json'
$rcedit = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'electron-builder\Cache\winCodeSign') -Recurse -Filter 'rcedit-x64.exe' -ErrorAction Stop | Select-Object -First 1 -ExpandProperty FullName
New-Item -ItemType Directory -Force $work | Out-Null
$ledger = if (Test-Path $ledgerFile) { @(Get-Content $ledgerFile -Raw | ConvertFrom-Json) } else { @() }
$nortonNames = 'NortonSvc', 'NortonUI', 'NortonSecurity'

function Get-SystemState {
  $os = Get-CimInstance Win32_OperatingSystem
  $mem = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
  $page = @(Get-CimInstance Win32_PageFileUsage)
  $limit = [double]$mem.CommitLimit
  [pscustomobject]@{
    physTotalMB = [int]($os.TotalVisibleMemorySize / 1KB)
    physFreeMB = [int]($os.FreePhysicalMemory / 1KB)
    commitUsedMB = [int]([double]$mem.CommittedBytes / 1MB)
    commitLimitMB = [int]($limit / 1MB)
    commitPct = [int](100 * [double]$mem.CommittedBytes / $limit)
    pagefileMB = [int](($page | Measure-Object AllocatedBaseSize -Sum).Sum)
    pagefileUsedMB = [int](($page | Measure-Object CurrentUsage -Sum).Sum)
  }
}
function Get-NortonCounters {
  $svc = Get-CimInstance Win32_Process -Filter "Name='NortonSvc.exe'" -ErrorAction SilentlyContinue | Select-Object -First 1
  $cpu = (Get-Process -ErrorAction SilentlyContinue | Where-Object { $nortonNames -contains $_.ProcessName } | Measure-Object CPU -Sum).Sum
  [pscustomobject]@{ cpuS = [double]$cpu; readMB = if ($svc) { [double]$svc.ReadTransferCount / 1MB } else { 0 }; writeMB = if ($svc) { [double]$svc.WriteTransferCount / 1MB } else { 0 } }
}
function Read-Log($file) {
  if (-not (Test-Path $file)) { return @() }
  @(Get-Content $file -ErrorAction SilentlyContinue | ForEach-Object { try { $_ | ConvertFrom-Json } catch { } })
}
function Close-Application($ud) {
  $main = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -like "*$ud*" -and $_.CommandLine -notmatch '--type=' -and $_.CommandLine -notmatch 'server\.js' -and $_.Name -like 'DS1*' } | Select-Object -First 1
  if ($main) { $proc = Get-Process -Id $main.ProcessId -ErrorAction SilentlyContinue; if ($proc) { [void]$proc.CloseMainWindow(); [void]$proc.WaitForExit(15000) } }
  Start-Sleep -Seconds 2
  Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -like "*$ud*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Invoke-Start($exe, $ud, $label) {
  $before = Get-SystemState
  $nBefore = Get-NortonCounters
  $logFile = Join-Path $ud 'logs\startup.log'
  $lines0 = (Read-Log $logFile).Count
  $launch = [DateTimeOffset]::UtcNow
  $proc = $null
  $callMs = (Measure-Command { $proc = Start-Process -FilePath $exe -ArgumentList "--user-data-dir=`"$ud`"" -PassThru }).TotalMilliseconds
  $wrapperStart = if ($proc) { [DateTimeOffset]$proc.StartTime.ToUniversalTime() } else { $launch }
  $peakProcs = 0; $peakWsMB = 0; $sw = [Diagnostics.Stopwatch]::StartNew(); $completeAt = $null
  while ($sw.Elapsed.TotalSeconds -lt 120) {
    $mine = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -like "*$ud*" })
    if ($mine.Count -gt $peakProcs) { $peakProcs = $mine.Count }
    $ws = [int](($mine | Measure-Object WorkingSetSize -Sum).Sum / 1MB); if ($ws -gt $peakWsMB) { $peakWsMB = $ws }
    $lines = Read-Log $logFile
    $new = @($lines | Select-Object -Skip $lines0)
    if (-not $completeAt -and ($new | Where-Object { $_.p -eq 'STARTUP_COMPLETE' })) { $completeAt = $sw.Elapsed.TotalSeconds }
    $waitFor = if ($Diagnostics) { 9 } else { 24 }
    if ($completeAt -and (($Diagnostics -and ($new | Where-Object { $_.p -eq 'EXECUTABLE_IDENTITY' })) -or ($sw.Elapsed.TotalSeconds - $completeAt) -gt $waitFor)) { break }
    Start-Sleep -Milliseconds 250
  }
  $new = @((Read-Log $logFile) | Select-Object -Skip $lines0)
  $nAfter = Get-NortonCounters
  Close-Application $ud
  $boot = $new | Where-Object { $_.p -eq 'ELECTRON_BOOT' } | Select-Object -First 1
  $complete = $new | Where-Object { $_.p -eq 'STARTUP_COMPLETE' } | Select-Object -First 1
  $ident = $new | Where-Object { $_.p -eq 'EXECUTABLE_IDENTITY' } | Select-Object -First 1
  $hashLines = @($new | Where-Object { $_.p -eq 'EXECUTABLE_IDENTITY' }).Count
  $timing = $new | Where-Object { $_.p -eq 'BACKEND_TIMING' } | Select-Object -First 1
  $bbooth = $new | Where-Object { $_.p -eq 'BACKEND_BOOT' } | Select-Object -First 1
  $beats = @($new | Where-Object { $_.p -eq 'HEARTBEAT' })
  $created = if ($boot.processCreatedAt) { [DateTimeOffset]::Parse($boot.processCreatedAt) } else { $null }
  $bootAt = if ($boot) { [DateTimeOffset]::Parse($boot.t) } else { $null }
  [pscustomobject]@{
    label = $label
    startProcessCallMs = [int]$callMs
    launchToWrapperMs = [int]($wrapperStart - $launch).TotalMilliseconds
    wrapperToAppProcessMs = if ($created) { [int]($created - $wrapperStart).TotalMilliseconds } else { $null }
    loaderDelayMs = if ($boot) { [int]$boot.loaderDelayMs } else { $null }
    launchToFirstJsMs = if ($bootAt) { [int]($bootAt - $launch).TotalMilliseconds } else { $null }
    startupMs = if ($boot -and $complete) { [int](([DateTimeOffset]::Parse($complete.t)) - $bootAt).TotalMilliseconds } else { $null }
    backendSpawnCallMs = $timing.spawnCallMs; backendSpawnEventMs = $timing.spawnEventMs; backendFirstOutputMs = $timing.firstOutputMs; backendReadyMs = $timing.totalMs; backendBootUptimeMs = $bbooth.bootUptimeMs
    firstRun = if ($boot) { ($new | Where-Object { $_.p -eq 'FIRST_RUN' } | Select-Object -First 1).reasons } else { $null }
    exeSha256 = $ident.sha256; hashMs = $ident.hashMs; executableHashLines = $hashLines; heartbeats = $beats.Count
    physFreeBeforeMB = $before.physFreeMB; commitBeforePct = $before.commitPct; commitBeforeMB = $before.commitUsedMB; commitLimitMB = $before.commitLimitMB; pagefileMB = $before.pagefileMB; pagefileUsedMB = $before.pagefileUsedMB
    bootPhysFreeMB = $boot.physFreeMB; bootCommitPct = $boot.commitPct
    minPhysFreeMB = if ($beats) { ($beats | Measure-Object physFreeMB -Minimum).Minimum } else { $null }
    maxCommitPct = if ($beats) { ($beats | Measure-Object commitPct -Maximum).Maximum } else { $null }
    maxAppWsMB = if ($beats) { ($beats | Measure-Object appWorkingSetMB -Maximum).Maximum } else { $null }
    peakProcesses = $peakProcs; peakWorkingSetMB = $peakWsMB
    nortonCpuS = [math]::Round($nAfter.cpuS - $nBefore.cpuS, 1); nortonReadMB = [int]($nAfter.readMB - $nBefore.readMB); nortonWriteMB = [int]($nAfter.writeMB - $nBefore.writeMB)
    completed = [bool]$complete
  }
}

$results = @()
for ($i = $FirstSample; $i -lt ($FirstSample + $Samples); $i++) {
  $dir = Join-Path $work "s$i"
  Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force "$dir\unp" | Out-Null
  Copy-Item "$base\*" "$dir\unp" -Recurse -Force
  $exeInside = Join-Path "$dir\unp" 'DS1 Multi Randomizer.exe'
  & $rcedit $exeInside --set-version-string 'Comments' ("fresh-hash matrix sample $i " + [guid]::NewGuid().ToString('N')) | Out-Null
  $sha = (Get-FileHash $exeInside -Algorithm SHA256).Hash.ToLowerInvariant()
  $seen = $ledger | Where-Object { $_.sha256 -eq $sha }
  $inLogs = @(Get-ChildItem (Join-Path $repo '.workspace\tmp') -Recurse -Filter 'startup.log' -ErrorAction SilentlyContinue | Select-String -Pattern $sha -SimpleMatch -List).Count
  if ($seen -or $inLogs -gt 0) { throw "sample ${i}: hash $sha has been seen before" }
  Push-Location $desktop
  try { & node (Join-Path $repo 'node_modules\electron-builder\cli.js') --prepackaged "$dir\unp" --win portable --x64 --config electron-builder.yml --publish never "-c.directories.output=$dir\out" '-c.win.signAndEditExecutable=false' 2>&1 | Out-Null } finally { Pop-Location }
  $portable = Get-ChildItem "$dir\out" -Filter '*Portable*.exe' | Select-Object -First 1 -ExpandProperty FullName
  $wrapperSha = (Get-FileHash $portable -Algorithm SHA256).Hash.ToLowerInvariant()
  Remove-Item "$dir\unp" -Recurse -Force   # only the Portable remains; it extracts its own copy when it runs
  $ud = Join-Path $dir 'ud'; New-Item -ItemType Directory -Force $ud | Out-Null
  $state = Get-SystemState
  $kind = if ($state.physFreeMB -ge 12000 -and $state.commitPct -lt 60) { 'LIGHT' } else { 'NORMAL BUSY' }
  Write-Host "sample $i  inner exe $($sha.Substring(0, 12))  portable $($wrapperSha.Substring(0, 12))  state $kind (free $($state.physFreeMB) MB, commit $($state.commitPct)%)"
  $first = Invoke-Start $portable $ud 'first'
  Start-Sleep -Seconds 8
  $second = Invoke-Start $portable $ud 'second'
  $ledger += [pscustomobject]@{ sha256 = $sha; sample = $i; portableSha256 = $wrapperSha; firstRunAt = (Get-Date).ToString('o') }
  $ledger | ConvertTo-Json -Depth 4 | Set-Content $ledgerFile -Encoding UTF8
  $results += [pscustomobject]@{ sample = $i; innerExeSha256 = $sha; portableSha256 = $wrapperSha; state = $kind; sha256LoggedByApp = $first.exeSha256; hashMatches = if ($Diagnostics) { ($first.exeSha256 -eq $sha) } else { $null }; first = $first; second = $second }
  $results | ConvertTo-Json -Depth 6 | Set-Content $resultsFile -Encoding UTF8
  Write-Host ("  first : loaderDelay {0} ms, launch->firstJS {1} ms, startup {2} ms, backend spawn {3}/{4} ms, norton cpu {5}s read {6} MB" -f $first.loaderDelayMs, $first.launchToFirstJsMs, $first.startupMs, $first.backendSpawnCallMs, $first.backendReadyMs, $first.nortonCpuS, $first.nortonReadMB)
  Write-Host ("  second: loaderDelay {0} ms, launch->firstJS {1} ms, startup {2} ms, backend spawn {3}/{4} ms, norton cpu {5}s read {6} MB" -f $second.loaderDelayMs, $second.launchToFirstJsMs, $second.startupMs, $second.backendSpawnCallMs, $second.backendReadyMs, $second.nortonCpuS, $second.nortonReadMB)
  Remove-Item "$dir\out" -Recurse -Force -ErrorAction SilentlyContinue   # keep disk use small: the log and the results file are the evidence
  Start-Sleep -Seconds $GapSeconds
}
Write-Host "results: $resultsFile"
