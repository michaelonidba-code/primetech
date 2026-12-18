# GodEye web installer for Windows 10/11: downloads the latest GodEye and runs its setup.
#   irm https://raw.githubusercontent.com/michaelonidba-code/primetech/main/godeye/deploy/get-godeye.ps1 | iex
# Your data stays in %USERPROFILE%\GodEye\primetech-main\godeye (data, config, vault); running this again updates GodEye.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$dest = Join-Path $env:USERPROFILE 'GodEye'
$zip = Join-Path $env:TEMP 'godeye.zip'
Write-Host ""
Write-Host "  G O D E Y E   installer" -ForegroundColor Cyan
Write-Host "  Downloading the latest GodEye..."
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Invoke-WebRequest 'https://github.com/michaelonidba-code/primetech/archive/refs/heads/main.zip' -OutFile $zip -UseBasicParsing
Write-Host "  Unpacking to $dest..."
Expand-Archive $zip $dest -Force
Remove-Item $zip -ErrorAction SilentlyContinue
# Your own skills repository, if you cloned it next to GodEye: bring it up to date too.
$skillsRepo = Join-Path $dest 'claude-skills'
if ((Test-Path (Join-Path $skillsRepo '.git')) -and (Get-Command git -ErrorAction SilentlyContinue)) {
  Write-Host "  Updating your skills in $skillsRepo..."
  git -C $skillsRepo pull --ff-only
}
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dest 'primetech-main\godeye\deploy\setup-windows.ps1')
