@echo off
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 start.py
  exit /b
)
where python >nul 2>nul
if not errorlevel 1 (
  python start.py
  exit /b
)
echo Python 3 was not found. Install Python 3 and run this file again.
pause
