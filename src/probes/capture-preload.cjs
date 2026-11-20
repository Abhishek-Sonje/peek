const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('peekProbe',Object.freeze({
 hide:()=>ipcRenderer.send('peek-probe:hide'),
 show:()=>ipcRenderer.send('peek-probe:show'),
}));
