@echo off
setlocal
cd /d "%~dp0.."
if not exist "speech\.venv\Scripts\python.exe" (
  echo Python environment is missing. Ask Codex to restore the speech environment.
  pause
  exit /b 1
)
set "reading_model=zipformer-en-20m-int8"
set "reading_threads=2"
set "reading_prefix=reading"
if /i "%~1"=="nemotron" (
  set "reading_model=nemotron-en-160-int8"
  set "reading_threads=4"
  set "reading_prefix=reading-nemotron"
)
echo Model: %reading_model% with %reading_threads% CPU threads
"speech\.venv\Scripts\python.exe" -m peek_speech.live_reading --device default --save-audio --model "%reading_model%" --threads "%reading_threads%" --output-dir "D:\PeekCache\recordings\%reading_prefix%-%RANDOM%-%RANDOM%"
set "reading_exit=%ERRORLEVEL%"
if not "%reading_exit%"=="0" echo Reading test stopped with exit code %reading_exit%. Tell Codex the message above.
pause
exit /b %reading_exit%
