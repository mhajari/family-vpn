@echo off
title Family VPN
if not exist "%~dp0setup\install.ps1" (
  echo Please extract the whole ZIP file first: right-click it and choose "Extract All". Then open Uninstall.cmd again.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup\install.ps1" -Uninstall
