@echo off
rem Start the Homefield Farms dev server and open the game in the browser.
cd /d "%~dp0"
if not exist node_modules (
  echo Installing packages...
  call npm install || goto :error
)
call npm run dev -- --open
goto :eof

:error
echo.
echo Could not install the packages. Is Node.js installed?
pause
