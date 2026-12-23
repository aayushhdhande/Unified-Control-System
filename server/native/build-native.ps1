$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$fwDir = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$cscPath = Join-Path $fwDir 'csc.exe'

if (-not (Test-Path $cscPath)) {
  $fwDir = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319'
  $cscPath = Join-Path $fwDir 'csc.exe'
}

if (-not (Test-Path $cscPath)) {
  throw 'Built-in .NET C# compiler (csc.exe) was not found on this machine.'
}

$winControlSrc = Join-Path $scriptDir 'WinControl.cs'
$winControlOut = Join-Path $scriptDir 'WinControl.exe'
& $cscPath /nologo /optimize+ /reference:System.Management.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /target:exe /out:$winControlOut $winControlSrc
if ($LASTEXITCODE -ne 0) { throw "Failed to compile WinControl.exe (exit $LASTEXITCODE)" }
Write-Output "Built $winControlOut"

$mediaSrc = Join-Path $scriptDir 'MediaBridge.cs'
$mediaOut = Join-Path $scriptDir 'MediaBridge.exe'
$winmdCandidate = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\UnionMetadata' -Recurse -Filter 'Windows.winmd' -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -notmatch '\\Facade\\' } |
  Sort-Object FullName -Descending |
  Select-Object -First 1 -ExpandProperty FullName
$sysRt = Join-Path $fwDir 'System.Runtime.WindowsRuntime.dll'
$facadeRt = Join-Path $fwDir 'System.Runtime.dll'

if ($winmdCandidate -and (Test-Path $sysRt) -and (Test-Path $facadeRt)) {
  & $cscPath /nologo /optimize+ /target:exe /out:$mediaOut /r:$winmdCandidate /r:$sysRt /r:$facadeRt $mediaSrc
  if ($LASTEXITCODE -ne 0) { throw "Failed to compile MediaBridge.exe (exit $LASTEXITCODE)" }
  Write-Output "Built $mediaOut (using $winmdCandidate)"
} else {
  Write-Output 'Skipped MediaBridge.exe (Windows.winmd not found; media-bridge.ps1 fallback remains active).'
}
