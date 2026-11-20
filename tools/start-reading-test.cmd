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
set "reading_backend_args="
if /i "%~1"=="nemotron" (
  set "reading_model=nemotron-en-160-int8"
  set "reading_threads=4"
  set "reading_prefix=reading-nemotron"
)
if /i "%~1"=="vosk" (
  set "reading_model=vosk-model-small-en-us-0.15"
  set "reading_threads=1"
  set "reading_prefix=reading-vosk"
  set "PYTHONPATH=D:\PeekCache\word-timing\packages"
  set reading_backend_args=--vosk-model-dir "D:\PeekCache\word-timing\vosk-model-small-en-us-0.15"
)
if /i "%~1"=="parakeet" (
  set "reading_model=parakeet-unified-en-0.6b-Q4_K_M"
  set "reading_threads=4"
  set "reading_prefix=reading-parakeet"
  set "PYTHONPATH=D:\PeekCache\handy-reference\python"
  set reading_backend_args=--parakeet-model-file "D:\PeekCache\handy-reference\verified-parakeet-unified-en-0.6b-Q4_K_M.gguf" --parakeet-device "GTX 1650 Ti"
)
echo Model: %reading_model% with %reading_threads% CPU threads
"speech\.venv\Scripts\python.exe" -m peek_speech.live_reading --device default --save-audio --model "%reading_model%" --threads "%reading_threads%" --output-dir "D:\PeekCache\recordings\%reading_prefix%-%RANDOM%-%RANDOM%" %reading_backend_args%
set "reading_exit=%ERRORLEVEL%"
if not "%reading_exit%"=="0" echo Reading test stopped with exit code %reading_exit%. Tell Codex the message above.
pause
exit /b %reading_exit%
