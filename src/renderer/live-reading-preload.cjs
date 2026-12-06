const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('peekLiveReading', {
  load: source => ipcRenderer.invoke('live-reading:command', 'load', source),
  editScript: () => ipcRenderer.invoke('live-reading:command', 'edit-script'),
  cancelEdit: () => ipcRenderer.invoke('live-reading:command', 'cancel-edit'),
  restartScript: () => ipcRenderer.invoke('live-reading:command', 'restart-script'),
  start: () => ipcRenderer.invoke('live-reading:command', 'start'),
  pause: () => ipcRenderer.invoke('live-reading:command', 'pause'),
  setCueMode: mode => ipcRenderer.invoke('live-reading:command', 'set-cue', mode),
  setReadingPace: wpm => ipcRenderer.invoke('live-reading:command', 'pace-wpm', wpm),
  stepReadingPace: direction => ipcRenderer.invoke('live-reading:command', 'pace-step', direction),
  moveParagraph: delta => ipcRenderer.invoke('live-reading:command', 'pace-paragraph', delta),
  moveReadingLine: wordIndex => ipcRenderer.invoke('live-reading:command', 'pace-line', wordIndex),
  toggleVisibility: () => ipcRenderer.invoke('live-reading:command', 'toggle-visibility'),
  onWindowVisibility(callback) {
    ipcRenderer.on('live-reading:window-visibility', (_event, visible) => callback(visible));
  },
  onVisibilityShortcut(callback) {
    ipcRenderer.on('live-reading:visibility-shortcut', (_event, status) => callback(status));
  },
  close: () => ipcRenderer.invoke('live-reading:command', 'close'),
  onState(callback) {
    ipcRenderer.on('live-reading:state', (_event, state) => callback(state));
  },
});
