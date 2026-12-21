@echo off
rem ============================================================
rem  Potato Travel - LAN co-op launcher (Windows)
rem  Double-click this file. It starts the local server and opens
rem  the game in your default browser.
rem  Uses the bundled runtime\node.exe when present, otherwise
rem  falls back to a system Node.js (node in PATH).
rem ============================================================
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "PT_NODE=%~dp0runtime\node.exe"
if not exist "%PT_NODE%" set "PT_NODE=node"
"%PT_NODE%" "%~dp0launcher.cjs" %*
if errorlevel 1 goto :fail
endlocal
exit /b 0
:fail
echo.
echo [Potato Travel] The LAN server stopped unexpectedly.
echo If Node.js is missing, use the Windows LAN package that includes runtime\node.exe.
pause
endlocal
