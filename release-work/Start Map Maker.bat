@echo off
rem Perfect Earth map maker. It opens in your web browser. Close this window to stop it.
cd /d "%~dp0"
set "NODE=%~dp0node\node.exe"
if not exist "%NODE%" (
  echo The node folder is missing. Unzip the whole package again, then run this file from the unzipped folder.
  pause
  exit /b 1
)
if not exist "%~dp0maps" mkdir "%~dp0maps"
echo Starting the Perfect Earth map maker...
start "" cmd /c "ping -n 3 127.0.0.1 >nul & start "" http://127.0.0.1:8067"
"%NODE%" mapmaker\tools\server.mjs
echo.
echo The map maker has stopped.
pause
