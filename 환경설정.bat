@echo off
chcp 65001 >nul
title Stock Party Game - Setup
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" %*
set RESULT=%errorlevel%
pause
exit /b %RESULT%
