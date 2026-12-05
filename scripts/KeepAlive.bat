@echo off
title Windows and Tab Keep-Alive Launcher
color 0b
echo ============================================================
echo Starting Windows and Browser Tab Keep-Alive Engine...
echo ============================================================
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0KeepAlive.ps1"
pause
