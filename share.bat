@echo off
cd /d "%~dp0"
title Game Arcade - Public Share
echo.
echo  Starting the game server...
start "Game Arcade server" cmd /c "node server.js"
timeout /t 2 >nul
echo.
echo  ============================================================
echo    Creating your FREE public link (Cloudflare)...
echo.
echo    Look below for a line like:
echo        https://something-random.trycloudflare.com
echo.
echo    Share THAT link - friends just click it and play,
echo    no extra page or password.
echo.
echo    Keep this window open while you play. Close it to stop.
echo  ============================================================
echo.
tools\cloudflared.exe tunnel --no-autoupdate --url http://localhost:3000
echo.
echo  Tunnel closed. Press any key to exit.
pause >nul
