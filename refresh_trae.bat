@echo off
setlocal
cd /d "%~dp0"
echo === Trae Work credential refresh ===
node trae_capture.js --once --fresh
if errorlevel 1 goto :err
echo === Pushing new cookie to 112 ===
"D:\Dev\python.exe" push_trae_cookie.py
if errorlevel 1 goto :err
echo === DONE: Trae credential updated ===
pause
exit /b 0
:err
echo === FAILED: see messages above ===
pause
exit /b 1
