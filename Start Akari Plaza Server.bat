@echo off
chcp 65001 >nul
cd /d %~dp0
title Akari Plaza Server 2.0.0
where node >nul 2>nul
if errorlevel 1 (
    echo [Error] Node.js 18 or newer is required.
    echo Install it from https://nodejs.org/ then run this file again.
    echo The offline designer remains fully usable without Node.js.
    pause
    exit /b 1
)
echo Starting Akari Plaza at http://127.0.0.1:8765
echo Keep this window open while using Online Mode. Press Ctrl+C to stop.
node online_server\server.mjs
pause
