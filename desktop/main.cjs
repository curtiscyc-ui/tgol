'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { openStore } = require('./storage.cjs');
const { inviteFromArguments, parseInviteLink } = require('./invite-link.cjs');

const ORIGIN = 'tgol://app';
const ENTRY = ORIGIN + '/index.html';
const MAX_MESSAGE = 96 * 1024 * 1024;
const MAX_SCHOOL = 12 * 1024 * 1024;
const MAX_PHOTO = 256 * 1024;
const MIME = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'application/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.woff2', 'font/woff2'],
  ['.txt', 'text/plain; charset=utf-8'],
]);
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

protocol.registerSchemesAsPrivileged([{ scheme: 'tgol', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
app.setName('TGOL Desktop');
const testDirectory = process.env.TGOL_DESKTOP_TEST_DATA_DIR;
function isInside(root, item) {
  const rel = path.relative(root, item);
  return !rel || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep));
}
if (testDirectory) {
  const dir = fs.realpathSync(testDirectory);
  if (!/^TGOL-Portable-QA-[a-z0-9_-]+$/i.test(path.basename(dir)) || !isInside(fs.realpathSync(os.tmpdir()), dir))
    throw new Error('The portable test profile must be a new TGOL-Portable-QA-* temp directory.');
  app.setPath('userData', dir);
} else {
  app.setPath('userData', path.join(app.getPath('appData'), 'TGOL Desktop'));
}

let win,
  store,
  sharedPending = false,
  restoreLocked = false,
  exporting = false,
  allowClose = false,
  inviteReady = false,
  pendingInvite = inviteFromArguments(process.argv);
const announce = data => {
  if (win && !win.isDestroyed()) win.webContents.send('tgol:message', data);
};
function deliverInvite() {
  if (!pendingInvite || !inviteReady || !win || win.isDestroyed()) return;
  const invite = pendingInvite;
  pendingInvite = null;
  announce({ type: 'shared-invite', invite });
}
function showInviteWindow() {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.focus();
  } else if (store) createWindow();
}
// Listen before app readiness so Launch Services can deliver a cold-start link.
app.on('open-url', (event, url) => {
  event.preventDefault();
  const invite = parseInviteLink(url);
  if (!invite) return;
  pendingInvite = invite;
  showInviteWindow();
  deliverInvite();
});
function allowed(event) {
  const sender = event.senderFrame;
  return !!win && !win.isDestroyed() && event.sender === win.webContents && sender === win.webContents.mainFrame && sender.url === ENTRY;
}
function photo(dataDir) {
  const name = path.join(dataDir, 'profile-photo.jpg');
  try {
    const info = fs.lstatSync(name);
    if (!info.isFile() || info.size < 3 || info.size > MAX_PHOTO) return '';
    const data = fs.readFileSync(name);
    return data[0] === 255 && data[1] === 216 && data[2] === 255 ? 'data:image/jpeg;base64,' + data.toString('base64') : '';
  } catch {
    return '';
  }
}
function atomicOutput(filename, value) {
  const target = path.join(fs.realpathSync(path.dirname(filename)), path.basename(filename));
  if (isInside(fs.realpathSync(app.getPath('userData')), target) || isInside(fs.realpathSync(app.getAppPath()), target))
    throw new Error('Choose a location outside TGOL’s app and storage folders.');
  if (fs.existsSync(target) && !fs.lstatSync(target).isFile()) throw new Error('Choose a regular file.');
  const temp = path.join(path.dirname(target), '.tgol-export-' + crypto.randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temp, value, { flag: 'wx', mode: 0o600 });
    fs.renameSync(temp, target);
  } catch (error) {
    try {
      fs.unlinkSync(temp);
    } catch {
      // The original write/rename error is the one the caller needs.
    }
    throw error;
  }
}
function warnBackupFailure({ backupFailed }) {
  if (backupFailed)
    dialog.showErrorBox('Automatic backup not updated', 'Your changes were saved locally. Reopen TGOL and export a fresh backup from Settings.');
}
async function operate(raw) {
  if (raw === 'shared:invite-ready') {
    inviteReady = true;
    deliverInvite();
    return;
  }
  if (raw === 'shared:pending' || raw === 'shared:clean') {
    sharedPending = raw === 'shared:pending';
    return;
  }
  if (raw === 'school') {
    try {
      announce({ type: 'school', rows: store.readSchool() ?? [] });
    } catch {
      /* Preserve the last displayed timetable. */
    }
    return;
  }
  if (raw === 'backup:export') {
    if (exporting) return;
    exporting = true;
    try {
      if (restoreLocked) throw new Error();
      const prepared = store.prepareBackup();
      const result = await dialog.showSaveDialog(win, {
        title: 'Export TGOL workspace',
        defaultPath: 'TGOL-backup-' + new Date().toISOString().slice(0, 10) + '.json',
        filters: [{ name: 'TGOL backup', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePath) {
        announce({ type: 'backup-export-cancelled' });
        return;
      }
      atomicOutput(result.filePath, prepared);
      announce({ type: 'backup-exported' });
    } catch {
      announce({
        type: 'backup-error',
        operation: 'export',
        message: 'Could not export a complete workspace. Choose a regular destination outside TGOL’s folders.',
      });
    } finally {
      exporting = false;
    }
    return;
  }
  if (raw.startsWith('backup:restore:')) {
    try {
      if (restoreLocked || exporting) throw new Error();
      const payload = JSON.parse(raw.slice('backup:restore:'.length));
      const result = store.restore(payload.workspaceRaw, payload.schoolRows);
      restoreLocked = true;
      announce({ type: 'backup-restored' });
      warnBackupFailure(result);
    } catch (e) {
      const uncertain = restoreLocked || e?.uncertain === true;
      restoreLocked ||= uncertain;
      announce({
        type: 'backup-error',
        operation: 'restore',
        message: uncertain ? 'Restore could not be confirmed. Close and reopen TGOL before editing.' : 'This backup could not replace your workspace.',
        uncertain,
      });
    }
    return;
  }
  if (raw.startsWith('save:')) {
    try {
      if (restoreLocked) throw new Error();
      announce({ type: 'stored', ...store.save(raw.slice(5)) });
    } catch {
      announce({ type: 'failed' });
    }
  }
}
function nativeMenu() {
  const sendSchool = () => announce({ type: 'school', rows: store.readSchool() ?? [] });
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    {
      label: 'Workspace',
      submenu: [
        {
          label: 'Import timetable JSON…',
          click: async () => {
            if (restoreLocked || sharedPending) return;
            try {
              const target = win;
              const picked = await dialog.showOpenDialog(target, {
                title: 'Import timetable',
                properties: ['openFile'],
                filters: [{ name: 'Timetable JSON', extensions: ['json'] }],
              });
              if (target !== win || target.isDestroyed() || restoreLocked || sharedPending || picked.canceled || !picked.filePaths[0]) return;
              const file = picked.filePaths[0];
              if (fs.statSync(file).size > MAX_SCHOOL) throw new Error('The timetable file is too large.');
              const result = store.setSchool(JSON.parse(fs.readFileSync(file, 'utf8')));
              sendSchool();
              warnBackupFailure(result);
            } catch {
              dialog.showErrorBox('Timetable not imported', 'Choose a valid TGOL timetable JSON file. The previous timetable was kept.');
            }
          },
        },
        {
          label: 'Clear imported timetable…',
          click: () => {
            if (restoreLocked || sharedPending) return;
            if (
              dialog.showMessageBoxSync(win, {
                type: 'warning',
                message: 'Clear the local imported timetable?',
                buttons: ['Keep timetable', 'Clear timetable'],
                defaultId: 0,
                cancelId: 0,
              }) === 1
            ) {
              try {
                const result = store.setSchool(null);
                sendSchool();
                warnBackupFailure(result);
              } catch {
                dialog.showErrorBox('Could not clear timetable', 'Your local timetable could not be changed.');
              }
            }
          },
        },
        { type: 'separator' },
        { role: process.platform === 'darwin' ? 'close' : 'quit' },
      ],
    },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
function createWindow() {
  inviteReady = false;
  sharedPending = false;
  restoreLocked = false;
  allowClose = false;
  win = new BrowserWindow({
    title: 'TGOL Desktop',
    icon: path.join(app.getAppPath(), 'dist', 'brand', 'tgol-icon.png'),
    width: 1280,
    height: 810,
    minWidth: 530,
    minHeight: 460,
    show: !testDirectory,
    backgroundColor: '#171818',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: !!testDirectory,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('did-start-loading', () => {
    inviteReady = false;
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== ENTRY) e.preventDefault();
  });
  win.webContents.on('will-redirect', e => e.preventDefault());
  win.webContents.on('will-attach-webview', e => e.preventDefault());
  win.webContents.on('will-prevent-unload', e => {
    if (allowClose) e.preventDefault();
  });
  win.on('close', event => {
    allowClose =
      !sharedPending ||
      dialog.showMessageBoxSync(win, {
        type: 'warning',
        message: 'Some shared project edits have not been confirmed.',
        detail: 'Closing now discards the unsaved draft.',
        buttons: ['Keep editing', 'Discard and close'],
        defaultId: 0,
        cancelId: 0,
      }) === 1;
    if (!allowClose) event.preventDefault();
  });
  win.on('closed', () => {
    win = null;
  });
  win.loadURL(ENTRY).catch(error => {
    if (testDirectory) {
      console.error(error);
      app.exit(1);
      return;
    }
    dialog.showErrorBox('TGOL could not start', 'Build the frontend with npm run build before starting this candidate.');
    app.quit();
  });
}
if (!testDirectory && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_event, argv) => {
    const invite = inviteFromArguments(argv);
    if (invite) pendingInvite = invite;
    showInviteWindow();
    deliverInvite();
  });
  app
    .whenReady()
    .then(() => {
      store = openStore(app.getPath('userData'));
      const dist = fs.realpathSync(path.join(app.getAppPath(), 'dist'));
      protocol.handle('tgol', async request => {
        const { hostname, pathname } = new URL(request.url);
        const match = pathname === '/' ? '/index.html' : pathname;
        const ext = path.extname(match);
        if (request.method !== 'GET' || hostname !== 'app' || !/^\/(?:(?:assets|brand)\/)?[A-Za-z0-9._-]+$/.test(match) || !MIME.has(ext))
          return new Response(null, { status: 404 });
        try {
          const file = fs.realpathSync(path.join(dist, match.slice(1)));
          if (!isInside(dist, file) || !fs.statSync(file).isFile()) return new Response(null, { status: 404 });
          const data = await fs.promises.readFile(file);
          return new Response(data, { headers: { 'content-type': MIME.get(ext), 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' } });
        } catch {
          return new Response(null, { status: 404 });
        }
      });
      session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
      session.defaultSession.setPermissionCheckHandler(() => false);
      ipcMain.on('tgol:bootstrap', event => {
        if (!allowed(event)) {
          event.returnValue = null;
          return;
        }
        try {
          event.returnValue = { raw: store.read(), photo: photo(app.getPath('userData')) };
        } catch {
          event.returnValue = { raw: 'Unreadable workspace', photo: '' };
        }
      });
      ipcMain.on('tgol:operation', (event, raw) => {
        if (!allowed(event) || typeof raw !== 'string' || raw.length > MAX_MESSAGE || Buffer.byteLength(raw) > MAX_MESSAGE) return;
        void operate(raw);
      });
      if (process.platform === 'darwin' && !app.isPackaged) app.dock.setIcon(path.join(dist, 'brand', 'tgol-icon.png'));
      nativeMenu();
      createWindow();
    })
    .catch(error => {
      if (testDirectory) {
        console.error(error);
        app.exit(1);
        return;
      }
      dialog.showErrorBox('TGOL could not start', 'The desktop workspace could not be opened. Existing data was not replaced.');
      app.quit();
    });
  app.on('activate', () => {
    if (!win && store) createWindow();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || testDirectory) app.quit();
  });
  app.on('quit', () => store?.close());
}
