# Compiles UnifiedControlSystem.exe using built-in Windows .NET Framework csc.exe
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root 'launcher\UnifiedControlSystem.cs'
$icon = Join-Path $root 'public\favicon.ico'
$out = Join-Path $root 'UnifiedControlSystem.exe'

$fwDir = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$csc = Join-Path $fwDir 'csc.exe'

if (-not (Test-Path $csc)) {
    $fwDir = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319'
    $csc = Join-Path $fwDir 'csc.exe'
}

if (-not (Test-Path $csc)) {
    throw 'Could not find Windows csc.exe compiler (.NET Framework 4.x).'
}

$args = @(
    '/nologo',
    '/target:winexe',
    '/optimize+',
    "/out:$out",
    '/reference:System.Windows.Forms.dll',
    '/reference:System.Drawing.dll'
)
if (Test-Path $icon) {
    $args += "/win32icon:$icon"
}
$args += $src

& $csc @args
if ($LASTEXITCODE -ne 0) {
    throw "csc.exe failed with exit code $LASTEXITCODE"
}

Write-Host "Built $out ($((Get-Item $out).Length) bytes)" -ForegroundColor Green
