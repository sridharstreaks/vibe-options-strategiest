@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Install Node.js 24 LTS from https://nodejs.org/ first.
 pause
 exit /b 1
)
if not exist ".env" (
 copy /y ".env.example" ".env" >nul
 echo Enter DHAN_CLIENT_ID and DHAN_ACCESS_TOKEN. Save and close Notepad.
 echo Leave the optional AI values blank. Keep this folder private.
 start /wait "" notepad.exe ".env"
)
:menu
echo.
echo Nifty 50 - private Dhan archive
echo 1 Test access with one historical week
echo 2 Save one current option chain including available Greeks
echo 3 Download or resume Nifty weekly ATM to +/-3 and spot plus India VIX
echo 4 Extend to +/-10 where available
echo 5 Edit local credentials
echo 6 Exit
echo Check storage and retention rights with Dhan before bulk downloads.
choice /c 123456 /n /m "Choose 1 to 6 "
if errorlevel 6 exit /b 0
if errorlevel 5 (
 start /wait "" notepad.exe ".env"
 goto menu
)
if errorlevel 4 (
 set "mode=wide"
) else if errorlevel 3 (
 set "mode=core"
) else if errorlevel 2 (
 set "mode=chain"
) else (
 set "mode=probe"
)
node --env-file-if-exists=.env scripts/archive.mjs %mode%
if errorlevel 1 echo Review warnings above. Missing data is not a successful download.
goto menu
