@echo off
cd /d "%~dp0"
title Game Arcade - Public Share (khel-time)
echo.
echo  Starting the game server...
start "Game Arcade server" cmd /c "node server.js"
timeout /t 2 >nul
echo.
echo  ============================================================
echo    Your public link - share with friends on ANY network:
echo.
echo         https://khel-time.loca.lt
echo.
echo    First-time visitors see a "localtunnel" reminder page.
echo    They just type the IP number shown on that page into
echo    the box and click Continue (once per person / 7 days).
echo.
echo    Keep this window open while you play. Close it to stop.
echo  ============================================================
echo.
echo  (If the "your url" line below shows a different address
echo   because "khel-time" is busy, share that address instead.)
echo.
call node_modules\.bin\lt.cmd --port 3000 --subdomain khel-time
echo.
echo  Tunnel closed. Press any key to exit.
pause >nul
