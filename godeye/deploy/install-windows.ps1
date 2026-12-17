# Windows: keep GodEye running non-stop. It starts when you sign in, runs without a window,
# restarts within a minute if it stops for any reason, and keeps the PC from sleeping while it runs.
# Run from the godeye folder in PowerShell:  powershell -ExecutionPolicy Bypass -File deploy\install-windows.ps1
# Set API keys once as user environment variables first, for example:
#   [Environment]::SetEnvironmentVariable("ANTHROPIC_API_KEY", "your-key", "User")
$dir  = (Resolve-Path "$PSScriptRoot\..").Path
$node = (Get-Command node).Source
# Updating: stop the copy that is running now, so the new version starts in its place.
$port = 7777
$cfgFile = Join-Path $dir 'config\godeye.json'
if (Test-Path $cfgFile) { $p = (Get-Content $cfgFile -Raw | ConvertFrom-Json).port; if ($p) { $port = $p } }
Stop-ScheduledTask -TaskName "GodEye" -ErrorAction SilentlyContinue
Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
  $proc = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
  if ($proc -and $proc.ProcessName -eq 'node') { Stop-Process -Id $proc.Id -Force }
}
# A hidden PowerShell runs node, so there is no console window to close by mistake.
$run = "Set-Location -LiteralPath '$dir'; & '$node' server\index.js"
$action   = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"$run`"" -WorkingDirectory $dir
# At sign-in, plus a check every 5 minutes that starts it again if it is not running.
$atLogon  = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$watchdog = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
            -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
            -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName "GodEye" -Action $action -Trigger @($atLogon, $watchdog) -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName "GodEye"
Write-Host "GodEye runs non-stop now: at every sign-in, restarted if it stops. Open http://localhost:$port"
