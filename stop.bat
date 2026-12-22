@echo off
title Stop Unified Control System
powershell -NoProfile -Command "$procs = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'server[/\\]index\.js' }; if ($procs) { $procs | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }; Write-Host 'Unified Control System stopped.' -ForegroundColor Green } else { Write-Host 'Unified Control System is not running.' -ForegroundColor Yellow }"
timeout /t 2 >nul
