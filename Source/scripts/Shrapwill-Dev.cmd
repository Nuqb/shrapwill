@echo off
set "ROOT=%~dp0.."
set "APP=%ROOT%\..\App"
if exist "%APP%\shrapwill.exe" (
  start "" "%APP%\shrapwill.exe"
  exit /b 0
)
if exist "%ROOT%\target\debug\shrapwill.exe" (
  start "" "%ROOT%\target\debug\shrapwill.exe"
  exit /b 0
)
if exist "%ROOT%\target\release\shrapwill.exe" (
  start "" "%ROOT%\target\release\shrapwill.exe"
  exit /b 0
)
echo No Shrapwill build found.
echo From Source, run:  npm run tauri -- build --no-bundle
pause
