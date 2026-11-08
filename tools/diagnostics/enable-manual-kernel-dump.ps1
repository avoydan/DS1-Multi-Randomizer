# Prepares this PC to capture a KERNEL MEMORY DUMP by hand if the system-wide stall happens again (docs/incidents/MANUAL_KERNEL_DUMP.md).
#
# What it changes (HKLM, Administrator required; every change is printed and read back):
#   1. Services\kbdhid\Parameters\CrashOnCtrlScroll    = 1 (DWORD)  USB/HID keyboards  -> hold RIGHT CTRL + press SCROLL LOCK twice = bugcheck 0xE2
#   2. Services\i8042prt\Parameters\CrashOnCtrlScroll  = 1 (DWORD)  PS/2 keyboards (unused here, harmless)
#   3. Control\CrashControl\CrashDumpEnabled           = 2 (DWORD)  Kernel memory dump (this PC currently: 3 = small dump)
# It does NOT: reboot, crash the machine, resize the pagefile, or touch Overwrite/AutoReboot/LogEvent/DumpFile.
# The original values are recorded first in %ProgramData%\DS1TripleRandomizer\manual-kernel-dump\state.json; disable-manual-kernel-dump.ps1 restores exactly those.
# Safe to run again. A restart is required before the settings take effect.
#
#   .\tools\diagnostics\enable-manual-kernel-dump.ps1            (asks for Administrator through UAC if needed)
#   .\tools\diagnostics\enable-manual-kernel-dump.ps1 -DryRun    (prints the plan, changes nothing, no Administrator needed)
param(
  [switch]$DryRun,
  [switch]$Force,                                   # go on although the pagefile / disk heuristic says the dump may not fit
  [string]$RegistryRoot = 'HKLM:',                  # test hook: a throw-away hive such as HKCU:\Software\DS1TRTest (the HKLM-relative paths are appended)
  [string]$StateDir = ''                            # default: %ProgramData%\DS1TripleRandomizer\manual-kernel-dump
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'manual-kernel-dump.common.ps1')
if (-not $StateDir) { $StateDir = Get-MkdDefaultStateDir }
$sandbox = ($RegistryRoot -ne 'HKLM:')
$stateFile = Join-Path $StateDir 'state.json'

Write-Host 'Manual kernel-dump preparation: ENABLE' -ForegroundColor Cyan
if ($sandbox) { Write-Host "  (test mode: registry root $RegistryRoot, state $StateDir)" -ForegroundColor DarkYellow }

if (-not $DryRun -and -not $sandbox -and -not (Test-MkdAdministrator)) {
  Invoke-MkdElevation -ScriptPath $PSCommandPath -BoundParameters $PSBoundParameters
  Write-Host 'Nothing was changed in this (non-elevated) window.'
  return
}

# 1. Pre-flight: can this machine hold a kernel dump?
$env0 = Get-MkdDumpEnvironment
$fit = Test-MkdPagefileSufficient $env0
Write-Host 'Pre-flight (read-only):'
Write-MkdInfo ("RAM {0} MB; kernel memory in use now {1} MB; pagefile(s): {2}; automatic management: {3}" -f $env0.RamMB, $env0.KernelMemoryMB, $env0.PagefileFiles, $env0.AutoManaged)
Write-MkdInfo ("system drive free {0} GB; needed by the heuristic: pagefile >= {1} MB on the system drive ({2}), free space >= {3} GB ({4})" -f $env0.SystemDriveFreeGB, $fit.NeedPagefileMB, $(if ($fit.PagefileOk) { 'ok' } else { 'NOT MET' }), $fit.NeedDiskGB, $(if ($fit.DiskOk) { 'ok' } else { 'NOT MET' }))
if (-not $fit.Sufficient -and -not $Force) {
  Write-Host 'The pagefile / disk heuristic is NOT met. A kernel dump may not be written. The pagefile is NOT resized by this script.' -ForegroundColor Red
  Write-Host 'Fix the pagefile / free space yourself, or re-run with -Force to configure anyway. Nothing was changed.' -ForegroundColor Red
  exit 3
}

# 2. Plan
$state = Read-MkdState $stateFile
$entries = @{}
if ($state) { foreach ($e in $state.entries) { $entries[$e.id] = $e } }
$plan = @()
foreach ($t in Get-MkdTargets) {
  $path = Get-MkdRegPath $RegistryRoot $t.SubPath
  $cur = Get-MkdValue $path $t.Name
  $plan += [pscustomobject]@{ Target = $t; Path = $path; Current = $cur; AtTarget = ($cur.ValueExists -and [int64]$cur.Value -eq $t.Value -and $cur.Kind -eq 'DWord') }
}
Write-Host 'Plan:'
foreach ($p in $plan) {
  $now = if ($p.Current.ValueExists) { "$($p.Current.Value) ($($p.Current.Kind))" } elseif ($p.Current.KeyExists) { '(value absent)' } else { '(key absent)' }
  $verb = if ($p.AtTarget) { 'already set, no change' } else { "set to $($p.Target.Value)" }
  Write-MkdInfo ("{0}\{1}: now {2} -> {3}   [{4}]" -f $p.Path, $p.Target.Name, $now, $verb, $p.Target.Note)
}
if ($DryRun) { Write-Host 'Dry run: nothing was changed.' -ForegroundColor Green; return }

# 3. Record the originals BEFORE writing anything (a value already recorded keeps its first-seen original; a rerun never overwrites the baseline).
foreach ($p in $plan) {
  if (-not $entries.ContainsKey($p.Target.Id)) {
    $entries[$p.Target.Id] = [pscustomobject]@{
      id = $p.Target.Id; path = $p.Path; name = $p.Target.Name; kind = 'DWord'; newValue = $p.Target.Value
      keyExisted = $p.Current.KeyExists; valueExisted = $p.Current.ValueExists; originalValue = $p.Current.Value; originalKind = $p.Current.Kind
      writtenByUs = $false; recordedUtc = (Get-Date).ToUniversalTime().ToString('o')
    }
  }
}
$newState = [pscustomobject]@{ schema = 1; tool = 'enable-manual-kernel-dump.ps1'; registryRoot = $RegistryRoot; firstEnabledUtc = $(if ($state) { $state.firstEnabledUtc } else { (Get-Date).ToUniversalTime().ToString('o') }); lastEnableUtc = (Get-Date).ToUniversalTime().ToString('o'); entries = @($entries.Values) }
Save-MkdState $stateFile $newState

# 4. Apply and verify
$failed = 0
foreach ($p in $plan) {
  $e = $entries[$p.Target.Id]
  try {
    if ($p.AtTarget) {
      Write-MkdInfo ("{0}: unchanged (already {1})" -f $p.Target.Id, $p.Target.Value)
    } else {
      if (-not $p.Current.KeyExists) { New-Item -Path $p.Path -Force | Out-Null }
      New-ItemProperty -LiteralPath $p.Path -Name $p.Target.Name -PropertyType DWord -Value $p.Target.Value -Force | Out-Null
      $e.writtenByUs = $true
      Write-MkdChange ("{0}\{1} = {2} (DWORD){3}" -f $p.Path, $p.Target.Name, $p.Target.Value, $(if ($p.Current.ValueExists) { "; was $($p.Current.Value)" } else { '; was absent' }))
    }
    $back = Get-MkdValue $p.Path $p.Target.Name
    if (-not ($back.ValueExists -and [int64]$back.Value -eq $p.Target.Value -and $back.Kind -eq 'DWord')) { throw "read-back mismatch: value=$($back.Value) kind=$($back.Kind)" }
    Write-MkdInfo ("{0}: verified = {1}" -f $p.Target.Id, $back.Value)
  } catch {
    $failed++
    Write-Host ("  [FAILED] {0}: {1}" -f $p.Target.Id, $_.Exception.Message) -ForegroundColor Red
  }
}
$newState.entries = @($entries.Values)
Save-MkdState $stateFile $newState
Write-Host ("State recorded at {0}" -f $stateFile)

if ($failed -gt 0) { Write-Host "$failed change(s) failed. Run check-manual-kernel-dump.ps1; run disable-manual-kernel-dump.ps1 to restore the recorded originals." -ForegroundColor Red; exit 1 }
Write-Host ''
Write-Host 'DONE. RESTART REQUIRED: the keyboard drivers and the dump settings are only read at boot. This script did not restart the PC and did not trigger a crash.' -ForegroundColor Green
Write-Host 'Afterwards run check-manual-kernel-dump.ps1 to confirm. To undo everything this script changed: disable-manual-kernel-dump.ps1.'
