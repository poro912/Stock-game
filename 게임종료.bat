@echo off
chcp 65001 >nul
title Stock Party Game - Stop
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
node stop.js
pause
exit /b
:nonode
echo Node.js is not installed.
echo Install the LTS version from https://nodejs.org and run this file again.
pause
