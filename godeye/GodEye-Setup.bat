@echo off
title GodEye setup
rem Double-click to download and install (or update) GodEye. Safe to run again.
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/michaelonidba-code/primetech/main/godeye/deploy/get-godeye.ps1 | iex"
echo.
pause
