# sync-attendance.ps1
Write-Host "========================================" -ForegroundColor Green
Write-Host "PRELORY SYSTEM - Attendance Sync" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host "Started at: $(Get-Date)" -ForegroundColor Yellow
Write-Host ""

# Set working directory
Set-Location "C:\Users\Admin\Desktop\prelory-system\backend"

# Check if Node.js is available
try {
    $nodeVersion = node --version
    $npmVersion = npm --version
    Write-Host "Node.js version: $nodeVersion" -ForegroundColor Cyan
    Write-Host "npm version: $npmVersion" -ForegroundColor Cyan
} catch {
    Write-Host "ERROR: Node.js or npm not found!" -ForegroundColor Red
    Write-Host "Please ensure Node.js is installed and in PATH" -ForegroundColor Red
    pause
    return
}

Write-Host ""
Write-Host "Checking database configuration..." -ForegroundColor Yellow

# Check database configuration
try {
    $dbConfig = Get-Content "config\database.json" | ConvertFrom-Json
    $dbName = $dbConfig.development.database
    Write-Host "Current database: $dbName" -ForegroundColor Cyan
    
    if ($dbName -ne "payroll") {
        Write-Host "WARNING: Database is set to $dbName, should be 'payroll'" -ForegroundColor Red
        Write-Host "Please update your database configuration" -ForegroundColor Red
    }
} catch {
    Write-Host "Could not read database configuration" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Starting attendance sync..." -ForegroundColor Yellow

# Run the sync command
try {
    npm run sync-attendance
    $exitCode = $LASTEXITCODE
} catch {
    Write-Host "ERROR: Failed to run sync command!" -ForegroundColor Red
    Write-Host $_.Exception.Message -ForegroundColor Red
    $exitCode = 1
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
if ($exitCode -eq 0) {
    Write-Host "Sync completed SUCCESSFULLY!" -ForegroundColor Green
} else {
    Write-Host "Sync completed with ERRORS! (Exit code: $exitCode)" -ForegroundColor Red
}
Write-Host "Finished at: $(Get-Date)" -ForegroundColor Yellow
Write-Host "========================================" -ForegroundColor Green

# Only pause if running interactively
if ($MyInvocation.InvocationName -eq "&") {
    pause
}