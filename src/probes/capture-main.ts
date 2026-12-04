import { app, BrowserWindow, globalShortcut, ipcMain, screen } from 'electron';
import { resolve } from 'node:path';
import { createProtectedWindow } from '../main/platform/protectedWindow';
const shortcut='F8';
app.whenReady().then(async()=>{
 const preload=resolve('src/probes/capture-preload.cjs');
 const slide=new BrowserWindow({title:'Peek controlled test slide',width:1100,height:720,
  webPreferences:{preload,contextIsolation:true,sandbox:true,nodeIntegration:false}});
 slide.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 await slide.loadFile(resolve('src/probes/slide.html'));
 const probe=await createProtectedWindow(options=>new BrowserWindow({...options,title:'Peek protection probe',
  webPreferences:{...options.webPreferences,preload}}),resolve('src/probes/capture.html'));
 const island=probe.window as BrowserWindow;
 island.setPosition(Math.round((screen.getPrimaryDisplay().workAreaSize.width-620)/2),60);
 let shortcutRegistered=globalShortcut.register(shortcut,()=>{
  if(island.isDestroyed())return;
  if(island.isVisible())island.hide();
  else island.showInactive();
 });
 const releaseShortcut=()=>{
  if(shortcutRegistered){globalShortcut.unregister(shortcut);shortcutRegistered=false;}
 };
 if(!shortcutRegistered)slide.setTitle('Peek controlled test slide (F8 unavailable)');
 app.on('will-quit',releaseShortcut);
 island.on('closed',releaseShortcut);
 island.webContents.on('before-input-event',(_event,input)=>{
  if(input.type==='keyDown'&&input.key==='Escape')app.quit();
 });
 ipcMain.on('peek-probe:hide',event=>{if(event.sender===island.webContents&&!island.isDestroyed())island.hide();});
 ipcMain.on('peek-probe:show',event=>{if(event.sender===slide.webContents&&!island.isDestroyed())island.show();});
 console.log(JSON.stringify({protection:'requested',verification:'not-tested',shortcut,shortcutRegistered,electron:process.versions.electron,nonce:'PEEK-A-20261120'}));
 if(process.env.PEEK_PROBE_AUTO_EXIT_MS)setTimeout(()=>app.quit(),Number(process.env.PEEK_PROBE_AUTO_EXIT_MS));
}).catch(error=>{console.error(error);app.quit();});
app.on('window-all-closed',()=>app.quit());
