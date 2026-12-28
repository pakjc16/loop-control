param([string]$App)
$ErrorActionPreference = 'Stop'
# Runs elevated. Files go to Program Files so that only administrators can change what runs with high rights.
$dst = Join-Path $env:ProgramFiles 'LOOP Sensor'
try {
  Get-ScheduledTask -TaskName 'LOOP Sensor' -ErrorAction SilentlyContinue | Stop-ScheduledTask
  Get-Process LoopSensor -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Milliseconds 500
  New-Item -ItemType Directory -Force $dst | Out-Null
  Copy-Item (Join-Path $PSScriptRoot '*') $dst -Force -Exclude '*.ps1'
  Copy-Item (Join-Path $PSScriptRoot 'remove.ps1') $dst -Force
  if (-not (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\PawnIO')) {
    Start-Process (Join-Path $dst 'PawnIO_setup.exe') -ArgumentList '-install' -Wait
  }
  $a = New-ScheduledTaskAction -Execute (Join-Path $dst 'LoopSensor.exe') -Argument ('"' + $App + '"') -WorkingDirectory $dst
  $s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  $p = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
  Register-ScheduledTask -TaskName 'LOOP Sensor' -Action $a -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $s -Principal $p -Force | Out-Null
  Start-ScheduledTask -TaskName 'LOOP Sensor'
  exit 0
} catch {
  $_ | Out-String | Set-Content (Join-Path $dst 'install.log')
  exit 2
}
