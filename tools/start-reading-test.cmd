@echo off
setlocal
cd /d "%~dp0.."
if not exist "speech\.venv\Scripts\python.exe" (
  echo Python environment is missing. Ask Codex to restore the speech environment.
  pause
  exit /b 1
)
"speech\.venv\Scripts\python.exe" -m peek_speech.live_reading --device default --save-audio --output-dir "D:\PeekCache\recordings\reading-%RANDOM%-%RANDOM%"
set "reading_exit=%ERRORLEVEL%"
if not "%reading_exit%"=="0" echo Reading test stopped with exit code %reading_exit%. Tell Codex the message above.
pause
exit /b %reading_exit%
