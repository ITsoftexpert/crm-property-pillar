@echo off
setlocal
cd /d "%~dp0"
echo Starting isolated Pillar Performance Ads demo on port 57130.
echo Keep this window open during the demo. Your normal Pillar app stays separate.
node performance-demo.mjs --open
if errorlevel 1 pause
