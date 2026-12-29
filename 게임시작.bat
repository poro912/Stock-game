@echo off
chcp 65001 >nul
title Stock Party Game
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
node server.js --open
if errorlevel 1 pause
exit /b
:nonode
echo Node.js is not installed.
echo Install the LTS version from https://nodejs.org and run this file again.
pause
