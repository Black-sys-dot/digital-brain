const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('capture', {
  save: (thought) => ipcRenderer.invoke('capture:save', thought),
  close: () => ipcRenderer.send('capture:close'),
});
