@echo off
setlocal
cd /d "%~dp0"
echo === Link AI API Token refresh ===
node linkai_capture.js
if errorlevel 1 goto :err
echo === DONE: Link AI credential updated ===
pause
exit /b 0
:err
echo === FAILED: see messages above ===
pause
exit /b 1
