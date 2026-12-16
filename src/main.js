'use strict';
const { app, BrowserWindow, ipcMain, safeStorage, net, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { loadScenes, defaultBookmarksPath } = require('./bookmarks');

const DEFAULTS = {
  interval: 3,
  shuffle: false,
  pan: false,
  source: 'hybrid',           // hybrid | embed | clean
  folder: 'places',
  bookmarksFile: '',          // blank = default Chrome profile
  cleanMonthlyLimit: 4900,    // stay under Google's 5,000 free Dynamic Street View loads
};

const dataDir = () => app.getPath('userData');
const settingsFile = () => path.join(dataDir(), 'settings.json');
const keyFile = () => path.join(dataDir(), 'api-key.bin');
const usageFile = () => path.join(dataDir(), 'usage.json');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

// ---- settings ----
ipcMain.handle('settings:get', () => ({ ...DEFAULTS, ...readJson(settingsFile(), {}) }));
ipcMain.handle('settings:set', (_e, patch) => {
  const next = { ...DEFAULTS, ...readJson(settingsFile(), {}), ...patch };
  writeJson(settingsFile(), next);
  return next;
});

// ---- API key, encrypted with Windows DPAPI via safeStorage ----
ipcMain.handle('key:get', () => {
  try {
    const buf = fs.readFileSync(keyFile());
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString('utf8');
  } catch { return ''; }
});
ipcMain.handle('key:set', (_e, key) => {
  fs.mkdirSync(dataDir(), { recursive: true });
  const clean = String(key || '').trim();
  if (!clean) { fs.rmSync(keyFile(), { force: true }); return true; }
  const buf = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(clean) : Buffer.from(clean, 'utf8');
  fs.writeFileSync(keyFile(), buf);
  return true;
});

// ---- monthly counter for billed clean-panorama loads ----
const monthKey = () => new Date().toISOString().slice(0, 7);
ipcMain.handle('usage:get', () => {
  const u = readJson(usageFile(), {});
  return { month: monthKey(), count: u.month === monthKey() ? u.count : 0 };
});
ipcMain.handle('usage:add', (_e, n = 1) => {
  const u = readJson(usageFile(), {});
  const count = (u.month === monthKey() ? u.count : 0) + n;
  writeJson(usageFile(), { month: monthKey(), count });
  return { month: monthKey(), count };
});

// ---- bookmarks ----
ipcMain.handle('scenes:load', async () => {
  const s = { ...DEFAULTS, ...readJson(settingsFile(), {}) };
  return loadScenes({
    file: s.bookmarksFile || defaultBookmarksPath(),
    folder: s.folder,
    fetchImpl: (url, opts) => net.fetch(url, opts),
  });
});

ipcMain.handle('open:external', (_e, url) => {
  if (/^https:\/\//.test(url)) shell.openExternal(url);
});

ipcMain.on('window:fullscreen', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  win.setFullScreen(!win.isFullScreen());
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 860,
    minWidth: 640,
    minHeight: 400,
    backgroundColor: '#0b0d10',
    title: 'Vibe Viewer',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Links clicked inside Google content open in the real browser, not in the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
