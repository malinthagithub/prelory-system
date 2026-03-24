@echo off
title Prelory System Installer
echo ==================================
echo    Prelory System Installation
echo ==================================
echo.

:: Run as administrator
>nul 2>&1 "%SYSTEMROOT%\system32\cacls.exe" "%SYSTEMROOT%\system32\config\system"
if %errorlevel% neq 0 (
    echo Requesting administrator privileges...
    powershell -Command "Start-Process -Verb RunAs -FilePath '%~dp0%~nx0' -ArgumentList '%*'"
    exit
)

echo Checking system requirements...

:: Check if Node.js is installed
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Node.js not found!
    echo Installing Node.js...
    echo Please wait, this may take a few minutes...
    
    if exist "node-v20.18.0-x64.msi" (
        msiexec /i "node-v20.18.0-x64.msi" /quiet /norestart
        echo Waiting for Node.js installation to complete...
        timeout /t 30 /nobreak >nul
        
        :: Refresh PATH environment variable
        for /f "skip=2 tokens=1,2*" %%A in ('reg query "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" /v Path 2^>nul') do (
            set "syspath=%%C"
        )
        set "PATH=%syspath%;C:\Program Files\nodejs\"
        
        echo ✓ Node.js installed successfully!
    ) else (
        echo ❌ ERROR: Node.js installer not found!
        echo Please download Node.js from https://nodejs.org/
        echo.
        pause
        exit /b 1
    )
) else (
    echo ✓ Node.js is already installed
)

:: Verify Node.js installation
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ ERROR: Node.js installation failed!
    pause
    exit /b 1
)

:: Install npm dependencies
echo.
echo Installing project dependencies...
echo This may take a few minutes...
call npm install
if %errorlevel% neq 0 (
    echo ❌ ERROR: Failed to install dependencies
    echo Please check your internet connection and try again
    pause
    exit /b 1
)
echo ✓ Dependencies installed successfully!

:: Create desktop shortcut
echo.
echo Creating desktop shortcut...
powershell -Command "$s=(New-Object -COM WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\Prelory System.lnk');$s.TargetPath='wscript';$s.Arguments='\"%~dp0Start_Prelory.vbs\"';$s.WorkingDirectory='%~dp0';$s.WindowStyle=7;$s.Save()"

echo ✓ Desktop shortcut created!

:: Create start menu shortcut
echo Creating start menu shortcut...
powershell -Command "$s=(New-Object -COM WScript.Shell).CreateShortcut([Environment]::GetFolderPath('StartMenu')+'\Prelory System.lnk');$s.TargetPath='wscript';$s.Arguments='\"%~dp0Start_Prelory.vbs\"';$s.WorkingDirectory='%~dp0';$s.WindowStyle=7;$s.Save()"

echo ✓ Start menu shortcut created!

echo.
echo ==================================
echo   INSTALLATION COMPLETE!
echo ==================================
echo.
echo ✅ Prelory System has been installed successfully!
echo.
echo To start the system:
echo 1. Double-click 'Prelory System' on your desktop
echo 2. Or find 'Prelory System' in Start Menu
echo.
echo The system will automatically:
echo - Start backend server (port 5000)
echo - Start frontend server (port 3000) 
echo - Open your web browser
echo.
echo Press any key to exit...
pause >nul