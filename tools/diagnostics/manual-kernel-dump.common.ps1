# Shared helpers of enable-/disable-/check-manual-kernel-dump.ps1 (docs/incidents/MANUAL_KERNEL_DUMP.md). Dot-sourced; not meant to be run on its own.
# Nothing here reboots the machine or crashes it.

# The registry values this tooling manages. Everything else (Overwrite, AutoReboot, LogEvent, DumpFile, pagefile) is only READ.
function Get-MkdTargets {
  @(
    @{ Id = 'kbdhid-CrashOnCtrlScroll';   SubPath = 'SYSTEM\CurrentControlSet\Services\kbdhid\Parameters';   Name = 'CrashOnCtrlScroll'; Kind = 'DWord'; Value = 1; Note = 'USB / HID keyboards (the driver this PC uses)' },
    @{ Id = 'i8042prt-CrashOnCtrlScroll'; SubPath = 'SYSTEM\CurrentControlSet\Services\i8042prt\Parameters'; Name = 'CrashOnCtrlScroll'; Kind = 'DWord'; Value = 1; Note = 'PS/2 keyboards (not used on this PC; harmless)' },
    @{ Id = 'CrashControl-CrashDumpEnabled'; SubPath = 'SYSTEM\CurrentControlSet\Control\CrashControl';      Name = 'CrashDumpEnabled';  Kind = 'DWord'; Value = 2; Note = 'Kernel memory dump (1 = complete, 2 = kernel, 3 = small/minidump, 7 = automatic)' }
  )
}

function Get-MkdDefaultStateDir { Join-Path $env:ProgramData 'DS1TripleRandomizer\manual-kernel-dump' }

function Test-MkdAdministrator {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Re-launches the calling script elevated (UAC prompt) with the same arguments, in a window that stays open. Returns after starting it.
function Invoke-MkdElevation([string]$ScriptPath, [hashtable]$BoundParameters) {
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-NoExit', '-File', ('"{0}"' -f $ScriptPath))
  foreach ($key in $BoundParameters.Keys) {
    $v = $BoundParameters[$key]
    if ($v -is [switch]) { if ($v.IsPresent) { $argList += "-$key" } } else { $argList += "-$key"; $argList += ('"{0}"' -f $v) }
  }
  $exe = (Get-Process -Id $PID).Path
  Write-Host 'Administrator rights are required to change the registry values below. A Windows UAC prompt will open; approve it to continue in the elevated window.'
  Start-Process -FilePath $exe -ArgumentList $argList -Verb RunAs
}

function Get-MkdRegPath([string]$Root, [string]$SubPath) { (($Root.TrimEnd('\')) + '\' + $SubPath) }

# Returns KeyExists / ValueExists / Value / Kind for one registry value; never throws.
function Get-MkdValue([string]$Path, [string]$Name) {
  $r = [ordered]@{ KeyExists = $false; ValueExists = $false; Value = $null; Kind = $null }
  try {
    $key = Get-Item -LiteralPath $Path -ErrorAction Stop
    $r.KeyExists = $true
    if ($key.GetValueNames() -contains $Name) {
      $r.ValueExists = $true
      $r.Value = $key.GetValue($Name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
      $r.Kind = [string]$key.GetValueKind($Name)
    }
  } catch { }
  [pscustomobject]$r
}

# Last write time (UTC) of a registry key, or $null. Used to tell whether a change was made after the last boot.
function Get-MkdKeyLastWrite([string]$Path) {
  try {
    if (-not ('MkdNative' -as [type])) {
      Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using Microsoft.Win32.SafeHandles;
public static class MkdNative {
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)]
  public static extern int RegQueryInfoKey(SafeRegistryHandle hKey, IntPtr cls, IntPtr clsLen, IntPtr res, IntPtr subKeys, IntPtr maxSub, IntPtr maxCls, IntPtr values, IntPtr maxName, IntPtr maxData, IntPtr sec, out long lastWrite);
}
'@
    }
    $key = Get-Item -LiteralPath $Path -ErrorAction Stop
    $ft = 0L
    if ([MkdNative]::RegQueryInfoKey($key.Handle, [IntPtr]::Zero, [IntPtr]::Zero, [IntPtr]::Zero, [IntPtr]::Zero, [IntPtr]::Zero, [IntPtr]::Zero, [IntPtr]::Zero, [IntPtr]::Zero, [IntPtr]::Zero, [IntPtr]::Zero, [ref]$ft) -eq 0) { return [DateTime]::FromFileTimeUtc($ft) }
  } catch { }
  $null
}

function Get-MkdLastBoot { try { (Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).LastBootUpTime.ToUniversalTime() } catch { $null } }

# Kernel memory in use now (MB) from GetPerformanceInfo; the size a kernel dump has to cover is of this order.
function Get-MkdKernelMemoryMB {
  try {
    if (-not ('MkdPerf' -as [type])) {
      Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class MkdPerf {
  [StructLayout(LayoutKind.Sequential)] public struct PI { public int cb; public UIntPtr CommitTotal, CommitLimit, CommitPeak, PhysicalTotal, PhysicalAvailable, SystemCache, KernelTotal, KernelPaged, KernelNonpaged, PageSize; public int HandleCount, ProcessCount, ThreadCount; }
  [DllImport("psapi.dll", SetLastError = true)] static extern bool GetPerformanceInfo(out PI pi, int size);
  public static double KernelMB() { PI p; p.cb = Marshal.SizeOf(typeof(PI)); if (!GetPerformanceInfo(out p, p.cb)) return -1; return (double)(ulong)p.KernelTotal * (double)(ulong)p.PageSize / 1048576.0; }
}
'@
    }
    $v = [MkdPerf]::KernelMB(); if ($v -ge 0) { return [math]::Round($v) }
  } catch { }
  $null
}

# What the pagefile / dump volume look like for a kernel dump. Read-only.
function Get-MkdDumpEnvironment {
  $cs = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue
  $usage = @(Get-CimInstance Win32_PageFileUsage -ErrorAction SilentlyContinue)
  $setting = @(Get-CimInstance Win32_PageFileSetting -ErrorAction SilentlyContinue)
  $sysDrive = $env:SystemDrive
  $onSystem = @($usage | Where-Object { $_.Name -like "$sysDrive*" })
  $drive = Get-PSDrive -Name $sysDrive.TrimEnd(':') -ErrorAction SilentlyContinue
  [pscustomobject]@{
    RamMB = if ($cs) { [int]([double]$cs.TotalPhysicalMemory / 1MB) } else { $null }
    AutoManaged = if ($cs) { [bool]$cs.AutomaticManagedPagefile } else { $null }
    PagefileOnSystemDriveMB = ($onSystem | Measure-Object AllocatedBaseSize -Sum).Sum
    PagefileUsageMB = ($onSystem | Measure-Object CurrentUsage -Sum).Sum
    PagefileFiles = ($usage | ForEach-Object { '{0} {1} MB' -f $_.Name, $_.AllocatedBaseSize }) -join '; '
    ConfiguredRange = ($setting | ForEach-Object { '{0} initial {1} max {2} MB' -f $_.Name, $_.InitialSize, $_.MaximumSize }) -join '; '
    KernelMemoryMB = Get-MkdKernelMemoryMB
    SystemDriveFreeGB = if ($drive) { [math]::Round($drive.Free / 1GB, 1) } else { $null }
  }
}

# Heuristic documented in docs/incidents/MANUAL_KERNEL_DUMP.md: a kernel dump is written into the pagefile of the boot volume first.
# Sufficient = a pagefile exists on the system drive that is at least 2 GB and at least twice the kernel memory in use now, and the drive has room for the dump file (4 x kernel memory, minimum 8 GB).
function Test-MkdPagefileSufficient($Env) {
  $kernel = if ($Env.KernelMemoryMB) { $Env.KernelMemoryMB } else { 4096 }
  $needPagefile = [math]::Max(2048, 2 * $kernel)
  $needDisk = [math]::Max(8, [math]::Ceiling(4 * $kernel / 1024))
  $okPage = ($Env.PagefileOnSystemDriveMB -ge $needPagefile)
  $okDisk = ($null -ne $Env.SystemDriveFreeGB -and $Env.SystemDriveFreeGB -ge $needDisk)
  [pscustomobject]@{ Sufficient = ($okPage -and $okDisk); PagefileOk = $okPage; DiskOk = $okDisk; NeedPagefileMB = $needPagefile; NeedDiskGB = $needDisk }
}

function Get-MkdDumpTypeName($Value) {
  switch ($Value) { 0 { 'None' } 1 { 'Complete memory dump' } 2 { 'KERNEL MEMORY DUMP' } 3 { 'Small memory dump (minidump)' } 7 { 'Automatic memory dump' } default { "unknown ($Value)" } }
}

function Write-MkdChange([string]$Message) { Write-Host ("  [change] " + $Message) -ForegroundColor Yellow }
function Write-MkdInfo([string]$Message) { Write-Host ("  " + $Message) }

function Read-MkdState([string]$StateFile) {
  if (-not (Test-Path -LiteralPath $StateFile)) { return $null }
  try { Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json } catch { throw "State file $StateFile is unreadable ($($_.Exception.Message)). Refusing to continue; inspect or move it by hand." }
}

function Save-MkdState([string]$StateFile, $State) {
  New-Item -ItemType Directory -Force -Path (Split-Path $StateFile -Parent) | Out-Null
  $State | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $StateFile -Encoding UTF8
}
