# READ-ONLY check of the manual kernel-dump preparation (docs/incidents/MANUAL_KERNEL_DUMP.md). Changes nothing, needs no Administrator, never reboots or crashes anything.
# Reports: which keyboard driver path(s) are in use, CrashOnCtrlScroll state, dump type / path, pagefile state, and whether a restart is still needed.
# Exit code: 0 = configured and active since the last boot; 10 = configured but a restart is still required; 20 = not configured; 30 = configured only partly.
#
#   .\tools\diagnostics\check-manual-kernel-dump.ps1
param(
  [string]$RegistryRoot = 'HKLM:',                  # test hook, see enable-manual-kernel-dump.ps1
  [string]$StateDir = ''
)
$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot 'manual-kernel-dump.common.ps1')
if (-not $StateDir) { $StateDir = Get-MkdDefaultStateDir }
$stateFile = Join-Path $StateDir 'state.json'
$lastBoot = Get-MkdLastBoot

Write-Host 'Manual kernel-dump capture: CHECK (read-only)' -ForegroundColor Cyan
Write-Host ("  Administrator: {0}   last boot (UTC): {1:yyyy-MM-dd HH:mm:ss}" -f (Test-MkdAdministrator), $lastBoot)

# Keyboard drivers actually serving the present keyboards.
Write-Host 'Keyboard stack:'
$serving = @{}
try {
  foreach ($d in @(Get-PnpDevice -Class Keyboard -PresentOnly -ErrorAction Stop)) {
    $svc = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName 'DEVPKEY_Device_Service' -ErrorAction SilentlyContinue).Data
    $bus = if ($d.InstanceId -like 'HID\*') { 'USB/HID' } elseif ($d.InstanceId -like 'ACPI\*' -or $d.InstanceId -like 'ROOT\*') { 'PS/2' } else { ($d.InstanceId -split '\\')[0] }
    Write-MkdInfo ("{0}  [{1}]  function driver: {2}  ({3})" -f $d.FriendlyName, $bus, $svc, $d.Status)
    if ($svc) { $serving[$svc] = $true }
  }
} catch { Write-MkdInfo "could not enumerate keyboards: $($_.Exception.Message)" }
foreach ($s in 'kbdhid', 'i8042prt', 'hyperkbd', 'kbdclass', 'HidUsb') {
  $sv = Get-Service -Name $s -ErrorAction SilentlyContinue
  Write-MkdInfo ("service {0}: {1}" -f $s, $(if ($sv) { $sv.Status } else { 'not present' }))
}
$active = @('kbdhid', 'i8042prt', 'hyperkbd') | Where-Object { $serving.ContainsKey($_) }
Write-MkdInfo ("active keyboard driver path(s): {0}" -f $(if ($active) { $active -join ', ' } else { 'undetermined' }))

# Registry values managed by the enable script.
Write-Host 'Registry:'
$allSet = $true; $anySet = $false; $writes = @()
foreach ($t in Get-MkdTargets) {
  $path = Get-MkdRegPath $RegistryRoot $t.SubPath
  $v = Get-MkdValue $path $t.Name
  $ok = ($v.ValueExists -and [int64]$v.Value -eq $t.Value)
  $isKeyboardPathInUse = ($t.Id -like 'kbdhid*' -and $serving.ContainsKey('kbdhid')) -or ($t.Id -like 'i8042prt*' -and $serving.ContainsKey('i8042prt'))
  if ($t.Id -like '*CrashOnCtrlScroll') { if (-not $ok -and -not $isKeyboardPathInUse -and $active) { $ok = $null } }   # an unused driver path being unset does not matter
  if ($ok -eq $false) { $allSet = $false } elseif ($ok) { $anySet = $true }
  $shown = if ($v.ValueExists) { "$($v.Value) ($($v.Kind))" } elseif ($v.KeyExists) { '(absent)' } else { '(key absent)' }
  Write-MkdInfo ("{0}\{1} = {2}   target {3}   {4}" -f $path, $t.Name, $shown, $t.Value, $(if ($ok) { 'OK' } elseif ($null -eq $ok) { 'not set (driver path not in use; not required)' } else { 'NOT SET' }))
  $w = Get-MkdKeyLastWrite $path
  if ($w) { $writes += $w }
}
$cc = Get-MkdRegPath $RegistryRoot 'SYSTEM\CurrentControlSet\Control\CrashControl'
$typeNow = (Get-MkdValue $cc 'CrashDumpEnabled').Value
$dumpFileRaw = (Get-MkdValue $cc 'DumpFile').Value
$dumpFile = if ($dumpFileRaw) { [Environment]::ExpandEnvironmentVariables($dumpFileRaw) } else { Join-Path $env:SystemRoot 'MEMORY.DMP' }
$miniDir = [Environment]::ExpandEnvironmentVariables([string](Get-MkdValue $cc 'MinidumpDir').Value)
Write-Host 'Dump settings (CrashControl):'
Write-MkdInfo ("dump type: {0} ({1})" -f (Get-MkdDumpTypeName $typeNow), $typeNow)
Write-MkdInfo ("dump file: {0}   minidump dir: {1}" -f $dumpFile, $miniDir)
Write-MkdInfo ("overwrite existing: {0}   automatic restart after the crash: {1}   write event 1001: {2}" -f (Get-MkdValue $cc 'Overwrite').Value, (Get-MkdValue $cc 'AutoReboot').Value, (Get-MkdValue $cc 'LogEvent').Value)
foreach ($f in @($dumpFile)) { if (Test-Path -LiteralPath $f) { $i = Get-Item -LiteralPath $f -ErrorAction SilentlyContinue; Write-MkdInfo ("existing dump file: {0} MB, written {1:yyyy-MM-dd HH:mm}  (Overwrite=1 replaces it at the next crash)" -f [int]($i.Length / 1MB), $i.LastWriteTime) } else { Write-MkdInfo 'no dump file exists at that path now' } }
if ($miniDir -and (Test-Path -LiteralPath $miniDir)) { $m = @(Get-ChildItem -LiteralPath $miniDir -File -ErrorAction SilentlyContinue); Write-MkdInfo ("minidump dir: {0} file(s)" -f $m.Count) }

# Pagefile / volume.
$env0 = Get-MkdDumpEnvironment
$fit = Test-MkdPagefileSufficient $env0
Write-Host 'Pagefile / volume:'
Write-MkdInfo ("RAM {0} MB; kernel memory in use now {1} MB; pagefile(s): {2}; configured: {3}; automatically managed: {4}; in use {5} MB" -f $env0.RamMB, $env0.KernelMemoryMB, $env0.PagefileFiles, $env0.ConfiguredRange, $env0.AutoManaged, $env0.PagefileUsageMB)
Write-MkdInfo ("system drive free: {0} GB; heuristic needs pagefile >= {1} MB ({2}) and free >= {3} GB ({4}) -> sufficient: {5}" -f $env0.SystemDriveFreeGB, $fit.NeedPagefileMB, $(if ($fit.PagefileOk) { 'ok' } else { 'NOT MET' }), $fit.NeedDiskGB, $(if ($fit.DiskOk) { 'ok' } else { 'NOT MET' }), $(if ($fit.Sufficient) { 'YES' } else { 'NO' }))
$estLow = [math]::Round([math]::Max(0.5, $env0.KernelMemoryMB / 1024 * 0.7), 1); $estHigh = [math]::Round([math]::Max(2, $env0.KernelMemoryMB / 1024 * 3), 1)
Write-MkdInfo ("expected kernel dump size: roughly {0}-{1} GB (kernel memory in use now is {2:N1} GB; it is larger on a machine that has been up for long or is stalled with much kernel memory in use)" -f $estLow, $estHigh, ($env0.KernelMemoryMB / 1024))

# Configuration state and reboot requirement.
$typeOk = ($typeNow -eq 2)
$configured = $allSet -and $typeOk
$partly = ($anySet -or $typeOk)
$rebootRequired = $null
if ($configured) {
  # Preferred evidence: the time the enable script ran (state.lastEnableUtc). Only without a state file (configured by hand) fall back to the newest registry key write time,
  # which is conservative: an unrelated later write to CrashControl would read as "restart required".
  $lastChange = $null; $basis = ''
  $state = $null; try { $state = Read-MkdState $stateFile } catch { }
  if ($state -and $state.lastEnableUtc) { $lastChange = ([DateTime]::Parse($state.lastEnableUtc, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind)).ToUniversalTime(); $basis = 'enable script run time' }
  elseif ($writes) { $lastChange = ($writes | Measure-Object -Maximum).Maximum; $basis = 'newest registry key write time (no state file)' }
  if ($lastBoot -and $lastChange) { $rebootRequired = ($lastChange -gt $lastBoot); Write-MkdInfo ("restart check: {0} {1:yyyy-MM-dd HH:mm:ss} UTC vs last boot {2:yyyy-MM-dd HH:mm:ss} UTC" -f $basis, $lastChange, $lastBoot) }
}
Write-Host 'Result:'
if ($configured) {
  if ($rebootRequired -eq $false) { Write-Host '  CONFIGURED AND ACTIVE: the settings were written before the last boot. Reboot required: NO.' -ForegroundColor Green; $code = 0 }
  elseif ($rebootRequired -eq $true) { Write-Host '  CONFIGURED, NOT YET ACTIVE: the settings were written after the last boot. Reboot required: YES.' -ForegroundColor Yellow; $code = 10 }
  else { Write-Host '  CONFIGURED; could not determine whether a restart happened since. Reboot required: UNKNOWN (restart once to be sure).' -ForegroundColor Yellow; $code = 10 }
} elseif ($partly) { Write-Host '  PARTLY CONFIGURED: see NOT SET / dump type lines above. Run enable-manual-kernel-dump.ps1 (Administrator).' -ForegroundColor Yellow; $code = 30 }
else { Write-Host '  NOT CONFIGURED. Run enable-manual-kernel-dump.ps1 (Administrator), then restart.' -ForegroundColor Yellow; $code = 20 }
Write-Host '  Sequence (once active): hold the RIGHT Ctrl key and press Scroll Lock twice. It cannot work if the keyboard stack itself is frozen.'
exit $code
