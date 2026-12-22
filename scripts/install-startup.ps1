# Registers UnifiedControlSystem.exe (--tray) to start automatically on Windows login.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root 'UnifiedControlSystem.exe'

if (-not (Test-Path $exe)) {
    Write-Error "Could not find UnifiedControlSystem.exe in $root"
    exit 1
}

$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
Set-ItemProperty -Path $runKey -Name 'UnifiedControlSystem' -Value "`"$exe`" --tray"

# Remove legacy start-silent.vbs shortcut so Windows does not start two copies.
$lnkPath = Join-Path ([Environment]::GetFolderPath('Startup')) 'Unified Control System.lnk'
if (Test-Path $lnkPath) {
    Remove-Item $lnkPath -Force
}

Write-Host "Enabled Windows auto-start: `"$exe`" --tray" -ForegroundColor Green
Write-Host "Toggle it anytime from the system tray menu or run scripts\uninstall-startup.ps1."
