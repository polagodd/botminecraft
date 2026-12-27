@echo off
setlocal
title Minecraft Bot Manager - Detener
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto nonode
node scripts\launcher.mjs stop
if errorlevel 1 goto fail
exit /b 0

:nonode
echo No se encontro Node.js. Abri INSTALL.bat primero.

:fail
if not defined MBM_NO_PAUSE pause
exit /b 1
