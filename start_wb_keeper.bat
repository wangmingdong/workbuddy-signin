@echo off
cd /d "%~dp0"
set "PYW=C:\Users\54004\.workbuddy\binaries\python\envs\default\Scripts\pythonw.exe"
if not exist "%PYW%" set "PYW=D:\Dev\python.exe"
start "" "%PYW%" "%~dp0wb_token_keeper.py"
