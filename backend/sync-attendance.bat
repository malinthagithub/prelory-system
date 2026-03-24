@echo off
echo ========================================
echo PRELORY SYSTEM - Attendance Sync
echo ========================================
echo Started at: %date% %time%
echo.

cd /d "C:\Users\Admin\prelory-system\backend"

echo Checking Node.js and npm...
node --version
npm --version

echo.
echo Starting attendance sync...
npm run sync-attendance

echo.
echo ========================================
echo Sync process completed
echo Finished at: %date% %time%
echo ========================================
pause