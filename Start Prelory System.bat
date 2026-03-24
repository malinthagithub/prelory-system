@echo off
cd /d "C:\Users\Admin\prelory-system"
echo Starting Prelory System...

:: Check for backend files and start backend
if exist "server.js" (
    echo Starting Backend from server.js...
    start "Prelory Backend" node server.js
) else if exist "backend/server.js" (
    echo Starting Backend from backend/server.js...
    start "Prelory Backend" node backend/server.js
) else if exist "index.js" (
    echo Starting Backend from index.js...
    start "Prelory Backend" node index.js
) else if exist "backend/index.js" (
    echo Starting Backend from backend/index.js...
    start "Prelory Backend" node backend/index.js
) else (
    echo No backend file found. Starting frontend only...
)

:: Wait for backend to start
timeout /t 5 /nobreak >nul

:: Start frontend
echo Starting Prelory Frontend...
start "Prelory Frontend" npm run desktop

echo.
echo Both applications should be running now!
echo Backend should be available and frontend (Electron app) should open.
pause