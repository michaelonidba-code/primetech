@echo off
rem Double-click to install and start NEXUS on Windows.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\setup-windows.ps1"
echo.
pause
