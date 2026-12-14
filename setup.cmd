@echo off
rem One-time setup for QA Workbench (safe to run again). Double-click it, or run: setup.cmd
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\setup.ps1" %*
