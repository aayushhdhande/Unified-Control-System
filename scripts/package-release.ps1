# Packages a clean, GitHub-Release-ready zip excluding all personal data and secrets.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host '1/4 Building web bundle...' -ForegroundColor Cyan
npm run build:web
if ($LASTEXITCODE -ne 0) { throw 'Web build failed' }

Write-Host '2/4 Building UnifiedControlSystem.exe launcher...' -ForegroundColor Cyan
& (Join-Path $PSScriptRoot 'build-launcher-exe.ps1')
if ($LASTEXITCODE -ne 0) { throw 'Launcher build failed' }

$releaseDir = Join-Path $root 'release'
$stageDir = Join-Path $releaseDir 'Unified-Control-System'
$zipPath = Join-Path $releaseDir 'Unified-Control-System-win64.zip'

if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
New-Item -ItemType Directory -Force -Path $stageDir | Out-Null

Write-Host '3/4 Staging clean release files...' -ForegroundColor Cyan
$topFiles = @(
    'UnifiedControlSystem.exe',
    'start.bat',
    'start-silent.vbs',
    'stop.bat',
    'allow-firewall.ps1',
    'package.json',
    'package-lock.json',
    'index.html',
    'tsconfig.json',
    'vite.config.ts',
    '.gitignore',
    'README.md',
    'LICENSE'
)
foreach ($file in $topFiles) {
    $srcPath = Join-Path $root $file
    if (Test-Path $srcPath) {
        Copy-Item $srcPath -Destination $stageDir -Force
    }
}

$folders = @('src', 'public', 'server', 'dist', 'launcher', 'scripts')
foreach ($folder in $folders) {
    $srcFolder = Join-Path $root $folder
    if (Test-Path $srcFolder) {
        Copy-Item $srcFolder -Destination (Join-Path $stageDir $folder) -Recurse -Force
    }
}

# Include Rust desktop launcher source without the target/ build cache
$rustSrc = Join-Path $root 'desktop-launcher'
$rustDst = Join-Path $stageDir 'desktop-launcher'
if (Test-Path $rustSrc) {
    New-Item -ItemType Directory -Force -Path $rustDst | Out-Null
    foreach ($item in @('src', '.cargo', 'Cargo.toml', 'Cargo.lock', 'build.rs')) {
        $p = Join-Path $rustSrc $item
        if (Test-Path $p) {
            Copy-Item $p -Destination (Join-Path $rustDst $item) -Recurse -Force
        }
    }
}

# Include ONLY the generic example config (never personal data/config.json or server.log!)
$dataStage = Join-Path $stageDir 'data'
New-Item -ItemType Directory -Force -Path $dataStage | Out-Null
$exampleCfg = Join-Path $root 'data\config.example.json'
if (Test-Path $exampleCfg) {
    Copy-Item $exampleCfg -Destination (Join-Path $dataStage 'config.example.json') -Force
}

# Safety verification: abort if any personal state or secret file sneaked in
$forbidden = Get-ChildItem -Path $stageDir -Recurse -Force | Where-Object {
    $_.Name -in @('config.json', 'server.log', '.env') -or $_.Name -like '*.tmp'
}
if ($forbidden) {
    $paths = ($forbidden | ForEach-Object { $_.FullName }) -join ', '
    throw "ABORTED: Forbidden personal/runtime files found in release staging: $paths"
}

Write-Host '4/4 Compressing release zip...' -ForegroundColor Cyan
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
    $stageDir,
    $zipPath,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $true
)
Remove-Item $stageDir -Recurse -Force

$sizeMb = [Math]::Round((Get-Item $zipPath).Length / 1MB, 2)
Write-Host "`nRelease ready: $zipPath ($sizeMb MB)" -ForegroundColor Green
Write-Host 'Upload this zip to GitHub -> Releases -> Draft a new release.'
