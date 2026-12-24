@echo off
rem Double-click this file to run Holdfast on this computer.
rem A private copy of Node in .tools is used first, so the one your other projects use is left alone.
title Holdfast
cd /d "%~dp0"
set "PATH=%~dp0.tools;%PATH%"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js isn't installed. Get the LTS version from https://nodejs.org, then double-click this again.
  goto end
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 (
  echo Your Node.js is too old. This needs version 22 or newer. Get the LTS version from https://nodejs.org
  goto end
)

if exist "node_modules\.package-lock.json" goto run
echo First time only: getting what Holdfast needs. This takes a few minutes.
if exist ".tools\npm\bin\npm-cli.js" (
  node ".tools\npm\bin\npm-cli.js" install --no-audit --no-fund
) else (
  call npm install --no-audit --no-fund
)
if errorlevel 1 goto end

:run
node --import tsx scripts/local.ts open

:end
echo.
echo You can close this window.
pause >nul
