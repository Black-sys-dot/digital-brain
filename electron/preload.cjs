const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('brain', {
  list: () => ipcRenderer.invoke('notes:list'),
  save: (note) => ipcRenderer.invoke('notes:save', note),
  remove: (id) => ipcRenderer.invoke('notes:remove', id),
  clearSamples: () => ipcRenderer.invoke('notes:clear-samples'),
  reveal: () => ipcRenderer.invoke('vault:reveal'),
  open: (url) => ipcRenderer.invoke('link:open', url),
  agents: () => ipcRenderer.invoke('agents:list'),
  installCommand: () => ipcRenderer.invoke('agents:install'),
  setAgent: (id, on) => ipcRenderer.invoke('agents:set', id, on),
  onShow: (fn) => ipcRenderer.on('notes:show', (_e, what) => fn(what)),
  onAwake: (fn) => ipcRenderer.on('window:awake', (_e, v) => fn(v)),
  onChange: (fn) => ipcRenderer.on('notes:changed', (_e, notes) => fn(notes)),
});
