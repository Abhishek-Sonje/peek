const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('peekLiveReading', {
  load: source => ipcRenderer.invoke('live-reading:command', 'load', source),
  library: request => ipcRenderer.invoke('live-reading:command', 'library', request),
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
