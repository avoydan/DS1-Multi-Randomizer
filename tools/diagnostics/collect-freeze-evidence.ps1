# Collects what Windows and DS1 Multi Randomizer recorded around a freeze, AFTER the PC has been restarted (docs/STARTUP_DIAGNOSTICS.md).
# Read-only. Run it in a normal (not elevated) PowerShell window:  .\collect-freeze-evidence.ps1
# It writes one folder, DS1TR-freeze-evidence-<time>, to the Desktop (and a zip of it); send the zip back.
# It contains no game files, no settings values and no secrets: logs of this application, event headlines, and file names/sizes/times of the installation.
$ErrorActionPreference = 'Continue'
$out = Join-Path ([Environment]::GetFolderPath('Desktop')) ("DS1TR-freeze-evidence-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force $out | Out-Null
$userData = Join-Path $env:APPDATA 'ds1-triple-randomizer-desktop'
foreach ($name in 'startup.log', 'startup.previous.log', 'app.log') {
  $f = Join-Path $userData "logs\$name"
  if (Test-Path $f) { Copy-Item $f (Join-Path $out $name) }
}
if (Test-Path (Join-Path $userData 'install-state.json')) { Copy-Item (Join-Path $userData 'install-state.json') $out }

# The unexpected restarts, and what Windows logged in the twenty minutes before each.
$boots = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; Id = 41 } -MaxEvents 3 -ErrorAction SilentlyContinue)
$boots | Select-Object TimeCreated, Id, ProviderName | Out-File (Join-Path $out 'kernel-power-41.txt')
$noise = 'Hyper-V-VmSwitch|VfpExt|FilterManager|HttpService|Kernel-General|Kernel-Processor|WLAN|CAPI2|Brother'
$startLog = Join-Path $userData 'logs\startup.log'
$lastLine = $null
if (Test-Path $startLog) { $lastLine = Get-Content $startLog -Tail 1 }
"last startup.log line: $lastLine" | Out-File (Join-Path $out 'summary.txt')
foreach ($boot in $boots) {
  $to = $boot.TimeCreated
  $from = $to.AddMinutes(-20)
  $file = Join-Path $out ("events-before-{0:yyyyMMdd-HHmmss}.txt" -f $to)
  foreach ($log in 'System', 'Application', 'Microsoft-Windows-Windows Defender/Operational', 'Microsoft-Windows-Kernel-PnP/Configuration', 'Microsoft-Windows-DriverFrameworks-UserMode/Operational') {
    "===== $log" | Out-File $file -Append
    Get-WinEvent -FilterHashtable @{ LogName = $log; StartTime = $from; EndTime = $to } -ErrorAction SilentlyContinue |
      Where-Object { $_.ProviderName -notmatch $noise } | Sort-Object TimeCreated |
      ForEach-Object { '{0:HH:mm:ss} {1} {2}: {3}' -f $_.TimeCreated, $_.Id, $_.ProviderName, (($_.Message -split "`n")[0]) } | Out-File $file -Append
  }
}
# Resource exhaustion, display driver resets, disk problems and application hangs in the last two days.
Get-WinEvent -FilterHashtable @{ LogName = 'System'; StartTime = (Get-Date).AddDays(-2) } -ErrorAction SilentlyContinue |
  Where-Object { $_.ProviderName -match 'Resource-Exhaustion|nvlddmkm|Display|stornvme|storahci|disk|Ntfs|WHEA|volmgr' -and $_.Id -ne 98 } |
  Select-Object TimeCreated, Id, ProviderName, @{ n = 'Message'; e = { ($_.Message -split "`n")[0] } } | Format-Table -AutoSize -Wrap | Out-File (Join-Path $out 'resource-display-disk-events.txt') -Width 250
Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Id = 1000, 1002; StartTime = (Get-Date).AddDays(-2) } -ErrorAction SilentlyContinue |
  Select-Object TimeCreated, Id, @{ n = 'Message'; e = { ($_.Message -split "`n")[0] } } | Format-Table -AutoSize -Wrap | Out-File (Join-Path $out 'app-crashes-hangs.txt') -Width 250
# What is installed and when it was written (names, sizes, times only).
$install = Join-Path $env:LOCALAPPDATA 'Programs\DS1 Multi Randomizer'
if (Test-Path $install) {
  Get-ChildItem $install -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.Length -gt 1MB } |
    Select-Object @{ n = 'File'; e = { $_.FullName.Substring($install.Length) } }, @{ n = 'MB'; e = { [int]($_.Length / 1MB) } }, CreationTime, LastWriteTime |
    Format-Table -AutoSize | Out-File (Join-Path $out 'install-files.txt') -Width 250
}
Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, LastBootUpTime, @{ n = 'TotalGB'; e = { [math]::Round($_.TotalVisibleMemorySize / 1MB, 1) } } | Out-File (Join-Path $out 'system.txt')
Compress-Archive -Path "$out\*" -DestinationPath "$out.zip" -Force
Write-Host "Done: $out.zip"
