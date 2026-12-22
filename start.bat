@echo off
title Unified Control System
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  if exist "C:\Program Files\nodejs\node.exe" (
    set "PATH=C:\Program Files\nodejs;%PATH%"
  ) else (
    echo Node.js is not installed. Attempting automatic install via winget...
    winget install --id OpenJS.NodeJS.LTS --exact --accept-source-agreements --accept-package-agreements
    if exist "C:\Program Files\nodejs\node.exe" (
      set "PATH=C:\Program Files\nodejs;%PATH%"
    ) else (
      echo.
      echo Could not detect Node.js automatically.
      echo Please install Node.js LTS from https://nodejs.org/ and re-run start.bat.
      pause
      exit /b 1
    )
  )
)

if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
)

if not exist "server\native\WinControl.exe" (
  echo Building native Windows control helper...
  call npm run build:native
)

if not exist "dist\index.html" (
  echo Building web app...
  call npm run build:web
)

if not exist "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Unified Control System.lnk" (
  if exist "scripts\install-startup.ps1" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\install-startup.ps1" >nul 2>&1
  )
)

echo Starting Unified Control System...
node server/index.js
pause
