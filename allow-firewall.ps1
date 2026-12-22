# Run this script once as Administrator if your phone cannot reach the laptop over Wi-Fi.
$port = 3847
$ruleName = "Unified Control System (TCP $port)"

if (-not (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule `
    -DisplayName $ruleName `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort $port `
    -Profile Private `
    -Action Allow | Out-Null
  Write-Host "Firewall rule created: $ruleName (Private Wi-Fi profile only)." -ForegroundColor Green
} else {
  Write-Host "Firewall rule already exists: $ruleName" -ForegroundColor Yellow
}
