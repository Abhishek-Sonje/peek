const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('peek', {
  request: (action, detail) => ipcRenderer.invoke('peek:command', action, detail),
  onUpdate: callback => ipcRenderer.on('peek:update', (_event, update) => callback(update)),
});
