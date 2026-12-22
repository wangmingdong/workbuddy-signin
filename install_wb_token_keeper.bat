@echo off
chcp 65001 >nul
REM WorkBuddy token keeper installer (double-click once, run as admin when prompted)
REM Keeps server token.info in sync whenever WorkBuddy rotates its session.
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo Requesting administrator...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)
cd /d "%~dp0"
echo Registering scheduled task WbTokenKeeper ...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup_wb_token_keeper.ps1"
if errorlevel 1 (
    echo.
    echo [X] Setup failed. Task NOT created. See errors above.
    pause
    exit /b 1
)
echo.
echo Starting keeper now ...
schtasks /run /tn WbTokenKeeper
echo.
echo Done. Server token will auto-sync whenever WorkBuddy rotates its session.
echo Check status anytime with:  schtasks /query /tn WbTokenKeeper
echo Log: wb_token_keeper.log
pause
