const { app, BrowserWindow, shell, Menu, ipcMain } = require('electron');
const QRCode = require('qrcode');
const sync = require('./sync');
const path = require('path');

function open() {
  const win = new BrowserWindow({
    width: 1200, height: 800, minWidth: 380, title: 'Chat Shelf',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') }
  });
  const external = url => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); };
  win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { e.preventDefault(); external(url); });
  win.loadFile(path.join(__dirname, '..', 'web', 'index.html'));
}
ipcMain.handle('sync-start', async (e, data) => {
  const link = await sync.start(Buffer.from(data), state => { if (!e.sender.isDestroyed()) e.sender.send('sync-state', state); });
  return { link, qr: await QRCode.toDataURL(link, { width: 320, margin: 2 }) };
});
ipcMain.handle('sync-stop', () => sync.stop());
Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu' }, { role: 'viewMenu' }]));
app.whenReady().then(open);
app.on('window-all-closed', () => app.quit());
