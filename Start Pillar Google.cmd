@echo off
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0Start Pillar Google.ps1"
if errorlevel 1 pause
