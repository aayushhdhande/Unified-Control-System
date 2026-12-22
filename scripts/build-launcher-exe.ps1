# Compiles the native Rust UnifiedControlSystem.exe desktop Control Center.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$crateDir = Join-Path $root 'desktop-launcher'
$cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
if (Test-Path $cargoBin) {
    $env:PATH = "$cargoBin;$env:PATH"
}

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    throw 'Rust (cargo) is not installed. Install via: winget install Rustlang.Rustup'
}

Push-Location $crateDir
try {
    cargo build --release
    if ($LASTEXITCODE -ne 0) {
        throw "cargo build --release failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

$src = Join-Path $crateDir 'target\release\UnifiedControlSystem.exe'
$out = Join-Path $root 'UnifiedControlSystem.exe'
Copy-Item $src $out -Force
Write-Host "Built $out ($((Get-Item $out).Length) bytes)" -ForegroundColor Green
