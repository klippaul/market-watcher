@echo off
rem Ticker launcher for Windows. Double-click to open the ticker window.
rem It runs server.ps1 (in this folder) with Windows' built-in PowerShell, inside a console host with
rem no window, so no PowerShell window or taskbar button appears (even when Windows Terminal is the
rem default terminal). Ticker then shows up as an icon in the notification area ("hidden icons").
set "HOST=%SystemRoot%\System32\conhost.exe"
if exist "%HOST%" (set "HOST="%HOST%" --headless") else (set "HOST=")
start "" /min %HOST% powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0server.ps1"
