@echo off
setlocal
cd /d "%~dp0"
if not exist "Vibe-Dhan-Recovery.pem" (
 echo Copy the private recovery file beside this launcher in a private local folder.
 pause
 exit /b 1
)
if "%~1"=="" (
 echo Drag one extracted .vibe file onto this launcher. Requires Node.js 24.
 pause
 exit /b 1
)
node scripts/vault.mjs open "%~1" "%~1.zip" "Vibe-Dhan-Recovery.pem"
if not errorlevel 1 echo Open the new ZIP alongside your encrypted file.
pause
