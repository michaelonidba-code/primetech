# NEXUS one-time setup for Windows 10/11. Started by Install-NEXUS.bat; safe to run again.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..").Path
Set-Location $root
$port = 7777

function Ask($q, $default = 'Y') {
  $a = Read-Host "$q [$default]"
  if (-not $a) { $a = $default }
  return $a -match '^[Yy]'
}

Write-Host ""
Write-Host "  N E X U S   setup" -ForegroundColor Cyan
Write-Host "  Folder: $root"
Write-Host ""

# 1. Node.js 20+
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host "Node.js is not installed." -ForegroundColor Yellow
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Host "Installing Node.js LTS with winget..."
    winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    $node = Get-Command node -ErrorAction SilentlyContinue
  }
  if (-not $node) {
    Write-Host "Install Node.js LTS from https://nodejs.org, then double-click Install-NEXUS.bat again." -ForegroundColor Yellow
    exit 1
  }
}
$major = [int]((& node --version).TrimStart('v').Split('.')[0])
if ($major -lt 20) {
  Write-Host "Node.js $(& node --version) is too old. Install the LTS version from https://nodejs.org and run this again." -ForegroundColor Yellow
  exit 1
}
Write-Host "Node.js $(& node --version) found." -ForegroundColor Green

# 2. Dependencies
Write-Host "Installing NEXUS dependencies..."
& npm install --no-fund --no-audit
if ($LASTEXITCODE -ne 0) { throw "npm install failed" }

# 3. API keys, stored as your Windows user environment variables (never in this folder)
Write-Host ""
Write-Host "API keys connect NEXUS to online models. Press Enter to skip any you don't have." -ForegroundColor Cyan
Write-Host "(Free local models: install Ollama from https://ollama.com; NEXUS finds it automatically.)"
$providers = @(
  @('ANTHROPIC_API_KEY', 'Claude (Anthropic)'),
  @('OPENAI_API_KEY', 'OpenAI'),
  @('GEMINI_API_KEY', 'Google Gemini'),
  @('OPENROUTER_API_KEY', 'OpenRouter')
)
foreach ($p in $providers) {
  $name = $p[0]; $label = $p[1]
  if ([Environment]::GetEnvironmentVariable($name, 'User')) {
    Write-Host "  $label key: already set" -ForegroundColor Green
    continue
  }
  $secure = Read-Host "  $label key" -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
  if ($plain) {
    [Environment]::SetEnvironmentVariable($name, $plain.Trim(), 'User')
    Set-Item -Path "env:$name" -Value $plain.Trim()
    Write-Host "  saved" -ForegroundColor Green
  }
}

# 4. Configuration
$cfgFile = Join-Path $root 'config\nexus.json'
if (-not (Test-Path $cfgFile)) {
  $cfg = [ordered]@{ port = $port }
  if (-not $env:ANTHROPIC_API_KEY) {
    # Without a Claude key, start on the offline simulator; pick any connected model in the app.
    $cfg.defaultModel = 'simulator:nexus-sim'
  }
  $cfg.keepAwake = @{ onStart = (Ask "Keep this PC awake while NEXUS runs (Y/n)?") }
  $cfg | ConvertTo-Json -Depth 5 | Set-Content -Path $cfgFile -Encoding UTF8
  Write-Host "Wrote $cfgFile"
}

# 5. Let your phone reach NEXUS on your home network (private networks only)
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$rule = "New-NetFirewallRule -DisplayName 'NEXUS' -Direction Inbound -Protocol TCP -LocalPort $port -Profile Private -Action Allow"
if ($isAdmin) {
  if (-not (Get-NetFirewallRule -DisplayName 'NEXUS' -ErrorAction SilentlyContinue)) { Invoke-Expression $rule | Out-Null }
  Write-Host "Firewall: port $port open on private networks." -ForegroundColor Green
} else {
  Write-Host ""
  Write-Host "To connect your phone over Wi-Fi, run this once in PowerShell opened as Administrator:" -ForegroundColor Yellow
  Write-Host "  $rule"
  Write-Host "(and make sure your Wi-Fi is set to a Private network in Windows settings)"
}

# 6. Start NEXUS: automatically at every sign-in, or just this once
Write-Host ""
$secrets = Join-Path $root 'data\secrets.json'
if (Ask "Start NEXUS automatically every time you sign in (Y/n)?") {
  & "$PSScriptRoot\install-windows.ps1"
} else {
  Start-Process -FilePath (Get-Command node).Source -ArgumentList 'server\index.js' -WorkingDirectory $root
  Write-Host "NEXUS started in a new window. Close that window to stop it."
}

# 7. Show the access key and open the app
for ($i = 0; $i -lt 30 -and -not (Test-Path $secrets); $i++) { Start-Sleep -Milliseconds 500 }
if (-not (Test-Path $secrets)) {
  Write-Host "NEXUS did not start. Run 'npm start' in $root to see the error." -ForegroundColor Red
  exit 1
}
$key = (Get-Content $secrets -Raw | ConvertFrom-Json).ownerToken
Set-Clipboard -Value $key
$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -ExpandProperty IPAddress

Write-Host ""
Write-Host "  NEXUS is online." -ForegroundColor Cyan
Write-Host "  On this PC:   http://localhost:$port"
foreach ($ip in $ips) { Write-Host "  On your phone: http://${ip}:$port" }
Write-Host "  Access key:   $key   (copied to your clipboard)" -ForegroundColor Green
Write-Host "  The key is also saved in $secrets"
Write-Host ""
Start-Process "http://localhost:$port"
