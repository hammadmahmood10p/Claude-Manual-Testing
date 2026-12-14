@echo off
rem Starts QA Workbench at http://localhost:4780 (this PC only) and opens it in the browser.
rem If it is already running, it just opens the browser. Close this window to stop the app.
cd /d "%~dp0"
title QA Workbench
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:4780/api/user -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if %errorlevel%==0 (
  start "" http://localhost:4780
  exit /b
)
if not exist node_modules call npm install --no-fund --no-audit
rem Open the browser once the server answers (the screens are rebuilt first, which takes a few seconds).
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i = 0; $i -lt 120; $i++) { try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:4780/api/user -TimeoutSec 2 | Out-Null; Start-Process 'http://localhost:4780'; break } catch { Start-Sleep -Seconds 1 } }"
npm start
