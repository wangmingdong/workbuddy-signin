# WorkBuddy token keeper autostart (run as Administrator, or via install_wb_token_keeper.bat)
$taskName = "WbTokenKeeper"
$dir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Definition }
$py = Join-Path $dir "wb_token_keeper.py"

# Find the python that actually has paramiko (wb_token_sync.py uploads via SFTP).
$pyBin = $null
$candidates = @(
    "$env:USERPROFILE\.workbuddy\binaries\python\envs\default\Scripts\python.exe",
    "$env:USERPROFILE\.workbuddy\binaries\python\versions\3.13.12\python.exe",
    "$env:USERPROFILE\.workbuddy-ai\binaries\python\versions\3.13.12\python.exe",
    (Get-Command python.exe -ErrorAction SilentlyContinue).Source
)
foreach ($cand in $candidates) {
    if ($cand -and (Test-Path $cand)) {
        & $cand -c "import paramiko" 2>&1 | Out-Null
        if ($LASTEXITCODE -eq 0) { $pyBin = $cand; break }
    }
}
if (-not $pyBin) { Write-Error "FAILED: no python with paramiko found"; exit 1 }
$pyw = Join-Path (Split-Path -Parent $pyBin) "pythonw.exe"
$pyExe = if (Test-Path $pyw) { $pyw } else { $pyBin }

$action = New-ScheduledTaskAction -Execute "`"$pyExe`"" -Argument "`"$py`""
$tLogon = New-ScheduledTaskTrigger -AtLogOn

# Dynamically probe supported params for compatibility with older ScheduledTasks modules.
$cmd = Get-Command New-ScheduledTaskSettingsSet
$sp = @{}
if ($cmd.Parameters.ContainsKey('AllowStartIfOnBatteries')) { $sp['AllowStartIfOnBatteries'] = $true }
if ($cmd.Parameters.ContainsKey('DontStopIfGoingOnBattery')) { $sp['DontStopIfGoingOnBattery'] = $true }
if ($cmd.Parameters.ContainsKey('StartWhenAvailable')) { $sp['StartWhenAvailable'] = $true }
if ($cmd.Parameters.ContainsKey('RestartCount')) { $sp['RestartCount'] = 5 }
if ($cmd.Parameters.ContainsKey('RestartInterval')) { $sp['RestartInterval'] = [TimeSpan]::FromMinutes(1) }
if ($cmd.Parameters.ContainsKey('ExecutionTimeLimit')) { $sp['ExecutionTimeLimit'] = [TimeSpan]::Zero }
$settings = New-ScheduledTaskSettingsSet @sp

Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($tLogon) -Settings $settings -Force

$task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($task) {
    Write-Host "OK: task '$taskName' created."
    Write-Host "  Python: $pyExe"
    Write-Host "  Script: $py"
    Write-Host "  Trigger: at user logon (auto-syncs whenever WorkBuddy rotates its session)"
    Write-Host "  Log: $(Join-Path $dir 'wb_token_keeper.log')"
    Write-Host "Run now to test:  schtasks /run /tn $taskName"
} else {
    Write-Error "FAILED: scheduled task was not created. Check admin rights."
    exit 1
}
