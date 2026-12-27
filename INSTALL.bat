@echo off
setlocal
title Minecraft Bot Manager - Instalacion
cd /d "%~dp0"

echo Comprobando requisitos...
where node >nul 2>nul
if not errorlevel 1 goto hasnode
echo.
echo No se encontro Node.js, que es necesario para usar la aplicacion.
where winget >nul 2>nul
if errorlevel 1 goto manual
choice /c SN /m "Instalar Node.js LTS ahora desde el repositorio oficial de Microsoft (winget)"
if errorlevel 2 goto manual
winget install --id OpenJS.NodeJS.LTS -e --source winget
set "PATH=%PATH%;%ProgramFiles%\nodejs"
where node >nul 2>nul
if errorlevel 1 goto manual

:hasnode
node scripts\check-node.cjs
if errorlevel 1 goto fail
echo.
echo Instalando dependencias. Puede tardar varios minutos...
call npm ci --no-audit --no-fund
if errorlevel 1 goto fail
echo.
echo Preparando la interfaz...
call npm run build
if errorlevel 1 goto fail
if not exist .env copy .env.example .env >nul
echo.
echo Instalacion completa. Abri START.bat para usar la aplicacion.
if not defined MBM_NO_PAUSE pause
exit /b 0

:manual
echo.
echo Instala Node.js 22.18 o superior desde https://nodejs.org y volve a abrir INSTALL.bat.
goto fail

:fail
echo.
echo La instalacion no se completo. Revisa el mensaje de arriba.
if not defined MBM_NO_PAUSE pause
exit /b 1
