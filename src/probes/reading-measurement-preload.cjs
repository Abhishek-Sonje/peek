const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('readingMeasurement', {
  onFrame(callback) {
    ipcRenderer.on('reading-measurement:frame', (_event, frame) => callback(frame));
  },
});
