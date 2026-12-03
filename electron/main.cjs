'use strict';

const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');
const url = require('url');

const isDev = process.env.NODE_ENV === 'development';

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 800,
    minHeight: 600,
    title: 'Schola',
    backgroundColor: '#f9fafb',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    show: false,
  });

  // Load the built Vite app
  if (isDev) {
    win.loadURL('http://localhost:5173');
    win.webContents.openDevTools();
  } else {
    win.loadURL(
      url.format({
        pathname: path.join(__dirname, '..', 'dist', 'index.html'),
        protocol: 'file:',
        slashes: true,
      }),
    );
  }

  win.once('ready-to-show', () => win.show());

  win.webContents.setWindowOpenHandler(({ url: href }) => openTarget(href));
}

// Schemes the app is allowed to hand to the operating system.
const EXTERNAL_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'sms:', 'tel:']);

/**
 * Decide what a target="_blank" link / window.open does.
 *  - The app's own pages (e.g. the registration screen) open in a new app
 *    window. They live inside the packaged archive, so the system browser
 *    could never load them.
 *  - Web, mail, text-message and phone links go to the default handler.
 *  - Anything else is refused.
 */
function openTarget(href) {
  let scheme = '';
  try { scheme = new URL(href).protocol; } catch { return { action: 'deny' }; }

  const isAppPage = isDev ? href.startsWith('http://localhost:5173') : scheme === 'file:';
  if (isAppPage) {
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 1100,
        height: 820,
        title: 'Schola',
        backgroundColor: '#f9fafb',
        webPreferences: {
          preload: path.join(__dirname, 'preload.cjs'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      },
    };
  }
  if (EXTERNAL_SCHEMES.has(scheme)) shell.openExternal(href);
  return { action: 'deny' };
}

function buildMenu() {
  const isMac = process.platform === 'darwin';

  const template = [
    ...(isMac ? [{
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    }] : []),
    {
      label: 'File',
      submenu: [
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        ...(isMac ? [{ role: 'selectAll' }] : []),
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(isDev ? [{ role: 'toggleDevTools' }] : []),
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac ? [{ type: 'separator' }, { role: 'front' }] : [{ role: 'close' }]),
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  buildMenu();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Security: restrict navigation, and apply the same link policy to every
// window (including registration windows opened from the main window).
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ url: href }) => openTarget(href));
  contents.on('will-navigate', (event, navigationUrl) => {
    const parsedUrl = new URL(navigationUrl);
    if (parsedUrl.origin !== 'null' && !isDev) {
      event.preventDefault();
    }
  });
});
