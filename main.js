const { app, BrowserWindow } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

let backendProcess;
let frontendProcess;

function startBackend() {
  console.log('Starting backend server...');
  backendProcess = spawn('node', ['server.js'], {
    cwd: __dirname,
    stdio: 'ignore',
    detached: true
  });
  backendProcess.unref();
}

function startFrontend() {
  console.log('Starting React frontend...');
  frontendProcess = spawn('npm', ['start'], {
    cwd: path.join(__dirname, 'frontend'),
    stdio: 'ignore',
    detached: true,
    shell: true
  });
  frontendProcess.unref();
}

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  // Wait for services to start, then load
  setTimeout(() => {
    mainWindow.loadURL('http://localhost:3000')
      .catch(err => {
        console.log('Retrying to load app...');
        setTimeout(() => mainWindow.loadURL('http://localhost:3000'), 2000);
      });
  }, 5000);
}

app.whenReady().then(() => {
  startBackend();
  startFrontend();
  createWindow();
});

// Don't kill processes when app closes
app.on('before-quit', (event) => {
  // Prevent automatic process killing
  event.preventDefault();
  
  // Manually kill processes if needed
  if (backendProcess) backendProcess.kill();
  if (frontendProcess) frontendProcess.kill();
  
  app.exit();
});