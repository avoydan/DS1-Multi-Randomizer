# Undoes exactly what enable-manual-kernel-dump.ps1 changed (docs/incidents/MANUAL_KERNEL_DUMP.md).
# Reads %ProgramData%\DS1TripleRandomizer\manual-kernel-dump\state.json and, for every value that the enable script itself wrote, restores the recorded original
# (or removes the value if it did not exist before; removes a key only if the enable script created it and it is now empty).
# A value that someone else changed since (it no longer holds what enable wrote) is left alone and reported. Values the enable script did not write are never touched.
# Does NOT reboot. A restart is required for the restored settings to take effect. Safe to run again (the second run finds nothing to do).
#
#   .\tools\diagnostics\disable-manual-kernel-dump.ps1            (asks for Administrator through UAC if needed)
#   .\tools\diagnostics\disable-manual-kernel-dump.ps1 -DryRun
param(
  [switch]$DryRun,
  [string]$RegistryRoot = 'HKLM:',                  # test hook, see enable-manual-kernel-dump.ps1
  [string]$StateDir = ''
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'manual-kernel-dump.common.ps1')
if (-not $StateDir) { $StateDir = Get-MkdDefaultStateDir }
$sandbox = ($RegistryRoot -ne 'HKLM:')
$stateFile = Join-Path $StateDir 'state.json'

Write-Host 'Manual kernel-dump preparation: DISABLE (restore)' -ForegroundColor Cyan
if ($sandbox) { Write-Host "  (test mode: registry root $RegistryRoot, state $StateDir)" -ForegroundColor DarkYellow }

$state = Read-MkdState $stateFile
if (-not $state) {
  Write-Host "No record of an earlier enable ($stateFile does not exist): nothing to restore, nothing changed." -ForegroundColor Green
  return
}
if (-not $DryRun -and -not $sandbox -and -not (Test-MkdAdministrator)) {
  Invoke-MkdElevation -ScriptPath $PSCommandPath -BoundParameters $PSBoundParameters
  Write-Host 'Nothing was changed in this (non-elevated) window.'
  return
}

$failed = 0; $changed = 0
foreach ($e in $state.entries) {
  $cur = Get-MkdValue $e.path $e.name
  if (-not $e.writtenByUs) { Write-MkdInfo ("{0}: was already {1} before enable; not written by it, left as is" -f $e.id, $e.newValue); continue }
  if (-not $cur.ValueExists) { Write-MkdInfo ("{0}: value already absent; nothing to restore" -f $e.id); continue }
  if ([int64]$cur.Value -ne [int64]$e.newValue) { Write-Host ("  [skip] {0}: now {1}, not the {2} that enable wrote; someone changed it since, left alone" -f $e.id, $cur.Value, $e.newValue) -ForegroundColor DarkYellow; continue }
  try {
    if ($e.valueExisted) {
      if ($DryRun) { Write-MkdInfo ("{0}: would restore {1}\{2} = {3} ({4})" -f $e.id, $e.path, $e.name, $e.originalValue, $e.originalKind); continue }
      New-ItemProperty -LiteralPath $e.path -Name $e.name -PropertyType $e.originalKind -Value $e.originalValue -Force | Out-Null
      Write-MkdChange ("{0}\{1} = {2} ({3}); was {4}" -f $e.path, $e.name, $e.originalValue, $e.originalKind, $cur.Value)
      $back = Get-MkdValue $e.path $e.name
      if (-not ($back.ValueExists -and [int64]$back.Value -eq [int64]$e.originalValue)) { throw "read-back mismatch: $($back.Value)" }
    } else {
      if ($DryRun) { Write-MkdInfo ("{0}: would remove {1}\{2}" -f $e.id, $e.path, $e.name); continue }
      Remove-ItemProperty -LiteralPath $e.path -Name $e.name -Force
      Write-MkdChange ("removed {0}\{1} (it did not exist before enable)" -f $e.path, $e.name)
      if ((Get-MkdValue $e.path $e.name).ValueExists) { throw 'value still present after removal' }
      if (-not $e.keyExisted) {
        $k = Get-Item -LiteralPath $e.path -ErrorAction SilentlyContinue
        if ($k -and $k.ValueCount -eq 0 -and $k.SubKeyCount -eq 0) { Remove-Item -LiteralPath $e.path -Force; Write-MkdChange ("removed empty key {0} (created by enable)" -f $e.path) }
      }
    }
    $changed++
    Write-MkdInfo ("{0}: verified" -f $e.id)
  } catch {
    $failed++
    Write-Host ("  [FAILED] {0}: {1}" -f $e.id, $_.Exception.Message) -ForegroundColor Red
  }
}
if ($DryRun) { Write-Host 'Dry run: nothing was changed.' -ForegroundColor Green; return }
if ($failed -gt 0) { Write-Host "$failed restore step(s) failed; the state file is kept at $stateFile. Run the script again after looking at the error." -ForegroundColor Red; exit 1 }

$archived = Join-Path $StateDir ("state.restored-{0}.json" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
Move-Item -LiteralPath $stateFile -Destination $archived
Write-Host ("State archived at {0}" -f $archived)
Write-Host ''
Write-Host 'DONE. RESTART REQUIRED for the restored settings to take effect. This script did not restart the PC.' -ForegroundColor Green
