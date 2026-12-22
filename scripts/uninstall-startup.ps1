# Removes the Windows Startup shortcut for Unified Control System.
$startup = [Environment]::GetFolderPath('Startup')
$lnkPath = Join-Path $startup 'Unified Control System.lnk'

if (Test-Path $lnkPath) {
    Remove-Item $lnkPath -Force
    Write-Host "Removed Windows Startup shortcut: $lnkPath" -ForegroundColor Green
} else {
    Write-Host "No Unified Control System startup shortcut found." -ForegroundColor Yellow
}
