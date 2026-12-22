# Adds a silent Windows Startup shortcut for Unified Control System.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$vbs = Join-Path $root 'start-silent.vbs'
$icon = Join-Path $root 'public\favicon.ico'

if (-not (Test-Path $vbs)) {
    Write-Error "Could not find start-silent.vbs in $root"
    exit 1
}

$startup = [Environment]::GetFolderPath('Startup')
$lnkPath = Join-Path $startup 'Unified Control System.lnk'

$ws = New-Object -ComObject WScript.Shell
$shortcut = $ws.CreateShortcut($lnkPath)
$shortcut.TargetPath = 'C:\Windows\System32\wscript.exe'
$shortcut.Arguments = "`"$vbs`""
$shortcut.WorkingDirectory = $root
if (Test-Path $icon) {
    $shortcut.IconLocation = "$icon,0"
}
$shortcut.Description = 'Start Unified Control System silently in the background on login'
$shortcut.Save()

Write-Host "Added Windows Startup shortcut: $lnkPath" -ForegroundColor Green
Write-Host "To remove it later, run scripts\uninstall-startup.ps1 or disable it in Task Manager -> Startup apps."
