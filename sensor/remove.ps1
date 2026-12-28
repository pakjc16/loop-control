# Runs elevated. Stops the helper and removes its task and files. PawnIO is left alone because other programs may use it.
$dst = Join-Path $env:ProgramFiles 'LOOP Sensor'
Stop-ScheduledTask -TaskName 'LOOP Sensor' -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName 'LOOP Sensor' -Confirm:$false -ErrorAction SilentlyContinue
Get-Process LoopSensor -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 500
if ($env:ProgramFiles -and (Test-Path -LiteralPath $dst)) { Remove-Item -LiteralPath $dst -Recurse -Force -ErrorAction SilentlyContinue }
exit 0
