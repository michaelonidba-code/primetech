# Windows: start GodEye automatically when you sign in, and restart it if it stops.
# Run from the godeye folder in PowerShell:  powershell -ExecutionPolicy Bypass -File deploy\install-windows.ps1
# Set API keys once as user environment variables first, for example:
#   [Environment]::SetEnvironmentVariable("ANTHROPIC_API_KEY", "your-key", "User")
$dir  = (Resolve-Path "$PSScriptRoot\..").Path
$node = (Get-Command node).Source
$action   = New-ScheduledTaskAction -Execute $node -Argument "server\index.js" -WorkingDirectory $dir
$trigger  = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
            -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "GodEye" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName "GodEye"
Write-Host "GodEye installed and started. Open http://localhost:7777"
