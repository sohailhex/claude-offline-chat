const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  startSync: data => ipcRenderer.invoke('sync-start', data),
  stopSync: () => ipcRenderer.invoke('sync-stop'),
  onSync: fn => ipcRenderer.on('sync-state', (e, state) => fn(state))
});
