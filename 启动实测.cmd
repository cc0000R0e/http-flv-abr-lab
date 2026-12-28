@echo off
cd /d "%~dp0"
node real\server.js 0 --open
if errorlevel 1 pause
