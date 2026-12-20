'use strict';

const { app, BrowserWindow, Menu, session, shell } = require('electron');
const path = require('path');
const policy = require('./policy.cjs');

// Development mode loads the Vite dev server; it can never be switched on in a packaged build.
const isDev = !app.isPackaged && process.env.NODE_ENV === 'development';
const DEV_ORIGIN = 'http://localhost:5173';

/** Where the app's page lives. Used by every navigation and permission rule. */
const APP = {
  indexUrl: policy.appIndexUrl(path.join(__dirname, '..')),
  devOrigin: isDev ? DEV_ORIGIN : null,
};

const WEB_PREFERENCES = {
  preload: path.join(__dirname, 'preload.cjs'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  spellcheck: true,
};

// Schola keeps its records in this profile's storage. Two copies of the app
// writing to one profile could lose data, so a second launch just brings the
// first window forward.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(() => {
    lockDownSession(session.defaultSession);
    buildMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 800,
    minHeight: 600,
    title: 'Schola',
    backgroundColor: '#f9fafb',
    webPreferences: WEB_PREFERENCES,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    show: false,
  });

  if (isDev) {
    win.loadURL(DEV_ORIGIN);
    win.webContents.openDevTools();
  } else {
    // Loaded from file:// on purpose: the records live in this origin's
    // storage, and changing the origin would hide them after an update.
    win.loadURL(APP.indexUrl);
  }

  win.once('ready-to-show', () => win.show());
}

/** No page gets the camera, microphone, location, notifications or anything else it does not need. */
function lockDownSession(ses) {
  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const from = details?.requestingUrl || webContents?.getURL() || '';
    callback(policy.allowPermission(permission, from, APP));
  });
  ses.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    const from = details?.requestingUrl || webContents?.getURL() || requestingOrigin || '';
    return policy.allowPermission(permission, from, APP);
  });
}

/**
 * Decide what a target="_blank" link / window.open does.
 *  - The app's own page (e.g. the registration screen) opens in a new app
 *    window: it lives inside the packaged archive, so the system browser
 *    could never load it.
 *  - Web (https), mail, text-message and phone links go to the default handler.
 *  - Anything else is refused.
 */
function openTarget(href) {
  const kind = policy.classifyTarget(href, APP);
  if (kind === 'app') {
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 1100,
        height: 820,
        title: 'Schola',
        backgroundColor: '#f9fafb',
        webPreferences: WEB_PREFERENCES,
      },
    };
  }
  if (kind === 'external') shell.openExternal(href).catch(() => { /* no handler installed for this kind of link */ });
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
        {
          label: 'Print…',
          accelerator: 'CmdOrCtrl+P',
          click: (_item, win) => { if (win) win.webContents.print({ printBackground: true }, () => {}); },
        },
        { type: 'separator' },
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
        { role: 'selectAll' },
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

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Applied to every window, including registration windows opened from the main one.
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ url: href }) => openTarget(href));

  // A window may only ever show the app's own page. Links to anything else
  // are handed to the system (if they are web/mail/phone links) or dropped.
  const guard = (event, href) => {
    if (policy.allowNavigation(href, APP)) return;
    event.preventDefault();
    if (policy.classifyTarget(href, APP) === 'external') {
      shell.openExternal(href).catch(() => { /* no handler installed for this kind of link */ });
    }
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);

  // Embedded <webview> content is never used.
  contents.on('will-attach-webview', event => event.preventDefault());
});
