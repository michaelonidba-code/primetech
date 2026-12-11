# GodEye one-time setup for Windows 10/11. Started by Install-GodEye.bat; safe to run again.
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
Write-Host "  G O D E Y E   setup" -ForegroundColor Cyan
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
    Write-Host "Install Node.js LTS from https://nodejs.org, then double-click Install-GodEye.bat again." -ForegroundColor Yellow
    exit 1
  }
}
$major = [int]((& node --version).TrimStart('v').Split('.')[0])
if ($major -lt 20) {
  Write-Host "Node.js $(& node --version) is too old. Install the LTS version from https://nodejs.org and run this again." -ForegroundColor Yellow
  exit 1
}
Write-Host "Node.js $(& node --version) found." -ForegroundColor Green

# Moving from an earlier name of this app (Claude OS, before that NEXUS): bring its data across and retire
# its autostart, so you keep your access key, paired phones, conversations, second brain and settings.
$oldDir = $null; $oldName = $null; $oldTask = $null
foreach ($o in @(@('Claude OS', "$env:USERPROFILE\ClaudeOS\primetech-main\claude-os"), @('NEXUS', "$env:USERPROFILE\NEXUS\primetech-main\nexus"))) {
  $t = Get-ScheduledTask -TaskName $o[0] -ErrorAction SilentlyContinue
  if ($t) { $oldTask = $t; $oldName = $o[0]; $oldDir = $t.Actions[0].WorkingDirectory; break }
  if (Test-Path "$($o[1])\data\secrets.json") { $oldName = $o[0]; $oldDir = $o[1]; break }
}
if ($oldDir -and ((Resolve-Path $oldDir -ErrorAction SilentlyContinue).Path -ne $root)) {
  Write-Host ""
  Write-Host "Found your $oldName install in $oldDir. Moving it to GodEye..." -ForegroundColor Cyan
  if ($oldTask) {
    Stop-ScheduledTask -TaskName $oldName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $oldName -Confirm:$false
    Write-Host "  Stopped $oldName and removed its sign-in autostart." -ForegroundColor Green
  }
  # A copy started by hand still holds the port: stop it.
  Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
    $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
    if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force; Write-Host "  Stopped the running $oldName server." -ForegroundColor Green }
  }
  if ((Test-Path "$oldDir\data") -and -not (Test-Path "$root\data\secrets.json")) {
    New-Item -ItemType Directory -Force -Path "$root\data" | Out-Null
    Copy-Item "$oldDir\data\*" "$root\data" -Recurse -Force
    Write-Host "  Copied your access key, paired devices, conversations and settings." -ForegroundColor Green
  }
  foreach ($d in @('workspace', 'vault')) {
    if ((Test-Path "$oldDir\$d") -and -not (Test-Path "$root\$d")) { Copy-Item "$oldDir\$d" $root -Recurse -Force }
  }
  if (Test-Path "$oldDir\vault") { Write-Host "  Copied your second brain (vault folder)." -ForegroundColor Green }
  foreach ($c in @('claude-os.json', 'nexus.json')) {
    if ((Test-Path "$oldDir\config\$c") -and -not (Test-Path "$root\config\godeye.json")) {
      New-Item -ItemType Directory -Force -Path "$root\config" | Out-Null
      Copy-Item "$oldDir\config\$c" "$root\config\godeye.json"
      Write-Host "  Copied your settings." -ForegroundColor Green
    }
  }
  Write-Host "  The old folder is no longer used. Delete it whenever you like: $oldDir"
}

# 2. Dependencies
Write-Host "Installing GodEye dependencies..."
& npm install --no-fund --no-audit
if ($LASTEXITCODE -ne 0) { throw "npm install failed" }

# 3. API keys, stored as your Windows user environment variables (never in this folder)
Write-Host ""
Write-Host "API keys connect GodEye to online models. One is enough to start; press Enter to skip any you don't have." -ForegroundColor Cyan
Write-Host "Your typing is hidden. Keys are saved only in your Windows user settings."
Write-Host "(Free local models: install Ollama from https://ollama.com; GodEye finds it automatically.)"
$providers = @(
  @('ANTHROPIC_API_KEY',  'Claude (Anthropic)',   'https://console.anthropic.com/settings/keys'),
  @('OPENAI_API_KEY',     'OpenAI (GPT)',         'https://platform.openai.com/api-keys'),
  @('GEMINI_API_KEY',     'Google Gemini',        'https://aistudio.google.com/apikey'),
  @('OPENROUTER_API_KEY', 'OpenRouter',           'https://openrouter.ai/keys'),
  @('GROQ_API_KEY',       'Groq',                 'https://console.groq.com/keys'),
  @('DEEPSEEK_API_KEY',   'DeepSeek',             'https://platform.deepseek.com/api_keys'),
  @('XAI_API_KEY',        'xAI (Grok)',           'https://console.x.ai'),
  @('MISTRAL_API_KEY',    'Mistral',              'https://console.mistral.ai/api-keys')
)
$replace = $false
if ($providers | Where-Object { [Environment]::GetEnvironmentVariable($_[0], 'User') }) {
  $replace = Ask "Some keys are already saved. Replace any of them (y/N)?" 'N'
}
foreach ($p in $providers) {
  $name = $p[0]; $label = $p[1]; $url = $p[2]
  if ([Environment]::GetEnvironmentVariable($name, 'User') -and -not $replace) {
    Write-Host "  $label key: already set" -ForegroundColor Green
    continue
  }
  Write-Host ""
  Write-Host "  $label - get a key at $url" -ForegroundColor DarkGray
  $prompt = if ([Environment]::GetEnvironmentVariable($name, 'User')) { "  $label key (Enter keeps the current one)" } else { "  $label key" }
  $secure = Read-Host $prompt -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
  if ($plain) {
    [Environment]::SetEnvironmentVariable($name, $plain.Trim(), 'User')
    Set-Item -Path "env:$name" -Value $plain.Trim()
    Write-Host "  saved" -ForegroundColor Green
  }
}

# 4. Configuration
$cfgFile = Join-Path $root 'config\godeye.json'
if (-not (Test-Path $cfgFile)) {
  $cfg = [ordered]@{ port = $port }
  if (-not $env:ANTHROPIC_API_KEY) {
    # Without a Claude key, start on the offline simulator; pick any connected model in the app.
    $cfg.defaultModel = 'simulator:godeye-sim'
  }
  $cfg.keepAwake = @{ onStart = (Ask "Keep this PC awake while GodEye runs (Y/n)?") }
  $cfg | ConvertTo-Json -Depth 5 | Set-Content -Path $cfgFile -Encoding UTF8
  Write-Host "Wrote $cfgFile"
}

# 4b. Second brain, terminal and coding-agent engines (asked once, also on earlier installs)
$cfg = Get-Content $cfgFile -Raw | ConvertFrom-Json
$changed = $false
if (-not $cfg.PSObject.Properties['vault']) {
  Write-Host ""
  Write-Host "GodEye keeps a second brain: a folder of Markdown notes (conversations, wiki, skill outputs)."
  $v = Read-Host "Use an existing Obsidian vault for it? Paste its folder, or press Enter for the built-in one"
  $v = $v.Trim('"', ' ')
  if ($v -and -not (Test-Path $v)) { Write-Host "  $v does not exist; using the built-in vault." -ForegroundColor Yellow; $v = '' }
  if (-not $v) { $v = './vault' }
  $cfg | Add-Member -NotePropertyName vault -NotePropertyValue ([ordered]@{ path = $v; saveConversations = $true })
  $changed = $true
}
if (-not $cfg.PSObject.Properties['tools']) { $cfg | Add-Member -NotePropertyName tools -NotePropertyValue ([pscustomobject]@{}); }
if (-not $cfg.tools.PSObject.Properties['terminal']) {
  $t = Ask "Turn on the built-in terminal panel? Anyone signed in to GodEye could run commands on this PC (y/N)" 'N'
  $cfg.tools | Add-Member -NotePropertyName terminal -NotePropertyValue ([ordered]@{ enabled = $t })
  $changed = $true
}
if (-not $cfg.PSObject.Properties['voice']) {
  Write-Host ""
  Write-Host "Live voice (the LIVE button): 1 = OpenAI Realtime (needs OPENAI_API_KEY), 2 = local Whisper + Kokoro, 3 = browser speech only, 4 = VoiceStudio (your cloned voice)"
  $vm = Read-Host "Choose 1, 2, 3 or 4 [1]"
  $mode = switch ($vm) { '2' { 'local' } '3' { 'browser' } '4' { 'voicestudio' } default { 'realtime' } }
  if ($mode -eq 'realtime' -and -not [Environment]::GetEnvironmentVariable('OPENAI_API_KEY', 'User') -and -not $env:OPENAI_API_KEY) {
    Write-Host "  No OpenAI key is saved yet. Run this setup again and add it, or choose another voice in Systems > Voice." -ForegroundColor Yellow
  }
  if ($mode -eq 'voicestudio') { Write-Host "  Keep the VoiceStudio app open. Pick which of its voices to use in Systems > Voice." -ForegroundColor Green }
  $cfg | Add-Member -NotePropertyName voice -NotePropertyValue ([ordered]@{ mode = $mode })
  $changed = $true
}
if ($changed) { $cfg | ConvertTo-Json -Depth 8 | Set-Content -Path $cfgFile -Encoding UTF8; Write-Host "Updated $cfgFile" }
# Claude Code: install it (official installer) or bring it up to date, so it can be GodEye's engine.
$claudeExe = Get-Command claude -ErrorAction SilentlyContinue
if (-not $claudeExe -and (Test-Path "$env:USERPROFILE\.local\bin\claude.exe")) { $claudeExe = Get-Item "$env:USERPROFILE\.local\bin\claude.exe" }
Write-Host ""
if ($claudeExe) {
  Write-Host "Claude Code found: $($claudeExe.Source)$($claudeExe.FullName)" -ForegroundColor Green
  if (Ask "Update Claude Code to the newest version (Y/n)?") { & "$($claudeExe.Source)$($claudeExe.FullName)" update }
} elseif (Ask "Claude Code is not installed. Install it now so GodEye can use it as an engine (Y/n)?") {
  Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression
  $env:Path = "$env:USERPROFILE\.local\bin;$env:Path"
  if (Get-Command claude -ErrorAction SilentlyContinue) {
    Write-Host "Claude Code installed. Sign in once: open a new PowerShell window and run  claude" -ForegroundColor Green
  } else { Write-Host "  The Claude Code installer did not finish. You can install it later from GodEye: Systems > Neural links > Install." -ForegroundColor Yellow }
}
if (Get-Command codex -ErrorAction SilentlyContinue) { Write-Host "  Codex found: it can be your engine too." -ForegroundColor Green }
else { Write-Host "  Codex not installed; optional. Install it from GodEye: Systems > Neural links." -ForegroundColor DarkGray }

# 5. Let your phone reach GodEye on your home network (private networks only)
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$rule = "New-NetFirewallRule -DisplayName 'GodEye' -Direction Inbound -Protocol TCP -LocalPort $port -Profile Private -Action Allow"
if ($isAdmin) {
  if (-not (Get-NetFirewallRule -DisplayName 'GodEye' -ErrorAction SilentlyContinue) -and -not (Get-NetFirewallRule -DisplayName 'Claude OS' -ErrorAction SilentlyContinue) -and -not (Get-NetFirewallRule -DisplayName 'NEXUS' -ErrorAction SilentlyContinue)) { Invoke-Expression $rule | Out-Null }
  Write-Host "Firewall: port $port open on private networks." -ForegroundColor Green
} else {
  Write-Host ""
  Write-Host "To connect your phone over Wi-Fi, run this once in PowerShell opened as Administrator:" -ForegroundColor Yellow
  Write-Host "  $rule"
  Write-Host "(and make sure your Wi-Fi is set to a Private network in Windows settings)"
}

# 6. HTTPS for phones via Tailscale Serve (needed for push notifications, voice and app install)
$publicUrl = ''
$ts = Get-Command tailscale -ErrorAction SilentlyContinue
if (-not $ts -and (Test-Path "$env:ProgramFiles\Tailscale\tailscale.exe")) { $ts = Get-Item "$env:ProgramFiles\Tailscale\tailscale.exe" }
Write-Host ""
if ($ts) {
  if (Ask "Give GodEye a private HTTPS address on your Tailscale network (Y/n)?") {
    & $ts.Source serve --bg $port
    if ($LASTEXITCODE -eq 0) {
      $dns = ((& $ts.Source status --json | ConvertFrom-Json).Self.DNSName).TrimEnd('.')
      if ($dns) {
        $publicUrl = "https://$dns"
        $cfg = Get-Content $cfgFile -Raw | ConvertFrom-Json
        $cfg | Add-Member -NotePropertyName publicUrl -NotePropertyValue $publicUrl -Force
        $cfg | ConvertTo-Json -Depth 5 | Set-Content -Path $cfgFile -Encoding UTF8
        Write-Host "HTTPS address: $publicUrl" -ForegroundColor Green
      }
    } else {
      Write-Host "Tailscale Serve did not start. In the Tailscale admin console, turn on MagicDNS and HTTPS certificates, then run:" -ForegroundColor Yellow
      Write-Host "  tailscale serve --bg $port"
    }
  }
} else {
  Write-Host "Tip: for push notifications and voice on your phone, GodEye needs HTTPS." -ForegroundColor Yellow
  Write-Host "Install Tailscale (https://tailscale.com/download) on this PC and your phone, then run this setup again."
}

# 7. Start GodEye: automatically at every sign-in, or just this once
Write-Host ""
$secrets = Join-Path $root 'data\secrets.json'
if (Ask "Start GodEye automatically every time you sign in (Y/n)?") {
  & "$PSScriptRoot\install-windows.ps1"
} else {
  Start-Process -FilePath (Get-Command node).Source -ArgumentList 'server\index.js' -WorkingDirectory $root
  Write-Host "GodEye started in a new window. Close that window to stop it."
}

# 8. Show the access key and open the app
for ($i = 0; $i -lt 30 -and -not (Test-Path $secrets); $i++) { Start-Sleep -Milliseconds 500 }
if (-not (Test-Path $secrets)) {
  Write-Host "GodEye did not start. Run 'npm start' in $root to see the error." -ForegroundColor Red
  exit 1
}
$key = (Get-Content $secrets -Raw | ConvertFrom-Json).ownerToken
Set-Clipboard -Value $key
$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -ExpandProperty IPAddress

Write-Host ""
Write-Host "  GodEye is online." -ForegroundColor Cyan
Write-Host "  On this PC:   http://localhost:$port"
if ($publicUrl) { Write-Host "  On your phone: $publicUrl   (secure; works anywhere you have Tailscale)" -ForegroundColor Green }
foreach ($ip in $ips) { Write-Host "  On your Wi-Fi: http://${ip}:$port   (no push notifications or voice)" }
Write-Host "  Access key:   $key   (copied to your clipboard)" -ForegroundColor Green
Write-Host "  The key is also saved in $secrets"
Write-Host ""
Start-Process "http://localhost:$port"
