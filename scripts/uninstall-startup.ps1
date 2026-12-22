# Removes Unified Control System from Windows auto-start.
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
if (Get-ItemProperty -Path $runKey -Name 'UnifiedControlSystem' -ErrorAction SilentlyContinue) {
    Remove-ItemProperty -Path $runKey -Name 'UnifiedControlSystem' -ErrorAction SilentlyContinue
    Write-Host "Removed UnifiedControlSystem from Windows login Run key." -ForegroundColor Green
}

$lnkPath = Join-Path ([Environment]::GetFolderPath('Startup')) 'Unified Control System.lnk'
if (Test-Path $lnkPath) {
    Remove-Item $lnkPath -Force
    Write-Host "Removed legacy Windows Startup shortcut: $lnkPath" -ForegroundColor Green
}
