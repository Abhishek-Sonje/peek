import { app, BrowserWindow, globalShortcut, ipcMain, screen } from 'electron';
import { resolve } from 'node:path';
import { createProtectedWindow } from '../main/platform/protectedWindow';
import { createProbeKeyHandler } from './captureKeys.mjs';
const restoreShortcut='Control+Alt+P';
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
 let restoreRegistered=false;
 const releaseRestoreKey=()=>{
  if(restoreRegistered){globalShortcut.unregister(restoreShortcut);restoreRegistered=false;}
 };
 const restore=()=>{
  releaseRestoreKey();keys.reset();
  if(!island.isDestroyed())island.show();
 };
 const hide=(buttonFallback=false)=>{
  if(island.isDestroyed()||!island.isVisible())return;
  if(globalShortcut.register(restoreShortcut,restore))restoreRegistered=true;
  else if(!buttonFallback){
   console.error('Cannot reserve Ctrl+Alt+P to restore the probe; keeping it visible. Use Hide Peek / Show Peek buttons.');
   return;
  }
  island.hide();
 };
 const keys=createProbeKeyHandler({hide:()=>hide(),quit:()=>app.quit()});
 app.on('will-quit',releaseRestoreKey);
 island.on('blur',keys.reset);
 island.on('closed',releaseRestoreKey);
 island.webContents.on('before-input-event',keys.onInput);
 ipcMain.on('peek-probe:hide',event=>{if(event.sender===island.webContents)hide(true);});
 ipcMain.on('peek-probe:show',event=>{if(event.sender===slide.webContents)restore();});
 console.log(JSON.stringify({protection:'requested',verification:'not-tested',shortcut:restoreShortcut,electron:process.versions.electron,nonce:'PEEK-A-20261120'}));
 if(process.env.PEEK_PROBE_AUTO_EXIT_MS)setTimeout(()=>app.quit(),Number(process.env.PEEK_PROBE_AUTO_EXIT_MS));
}).catch(error=>{console.error(error);app.quit();});
app.on('window-all-closed',()=>app.quit());
