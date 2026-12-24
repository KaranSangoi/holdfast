@echo off
rem Double-click this file to run Holdfast on this computer.
title Holdfast
cd /d "%~dp0"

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

if not exist "node_modules\embedded-postgres" (
  echo First time only: getting what Holdfast needs. This takes a few minutes.
  call npm install --no-audit --no-fund
  if errorlevel 1 goto end
)
call npm run local -- open

:end
echo.
echo You can close this window.
pause >nul
