import { app, BrowserWindow, globalShortcut, screen } from 'electron';
import { resolve } from 'node:path';
import { createProtectedWindow } from '../main/platform/protectedWindow';
app.whenReady().then(async()=>{
 const slide=new BrowserWindow({title:'Peek controlled test slide',width:1100,height:720,
  webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false}});
 slide.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 await slide.loadFile(resolve('src/probes/slide.html'));
 const probe=await createProtectedWindow(options=>new BrowserWindow({...options,title:'Peek protection probe'}),resolve('src/probes/capture.html'));
 const island=probe.window as BrowserWindow;
 island.setPosition(Math.round((screen.getPrimaryDisplay().workAreaSize.width-620)/2),60);
 let restoreRegistered=false;
 let hideOnRelease=false;
 const releaseRestoreKey=()=>{
  if(restoreRegistered){globalShortcut.unregister('H');restoreRegistered=false;}
 };
 const restore=()=>{
  releaseRestoreKey();
  hideOnRelease=false;
  if(!island.isDestroyed()) island.show();
 };
 app.on('will-quit',releaseRestoreKey);
 island.on('closed',releaseRestoreKey);
 island.webContents.on('before-input-event',(event,input)=>{
  if(input.type==='keyDown' && input.key==='Escape') {app.quit();return;}
  if(input.key.toLowerCase()!=='h') return;
  event.preventDefault();
  // Hide on release: holding the first H must not trigger the restore hotkey.
  if(input.type==='keyDown'){
   if(!input.isAutoRepeat)hideOnRelease=true;
   return;
  }
  if(input.type!=='keyUp'||!hideOnRelease)return;
  hideOnRelease=false;
  // A hidden window cannot receive local keys. Reserve H only while hidden,
  // and immediately release it after restoring or closing this test probe.
  if(!globalShortcut.register('H',restore)){
   console.error('Cannot reserve H to restore the probe; keeping it visible.');
   return;
  }
  restoreRegistered=true;
  island.hide();
 });
 console.log(JSON.stringify({protection:'requested',verification:'not-tested',electron:process.versions.electron,nonce:'PEEK-A-20261120'}));
 if(process.env.PEEK_PROBE_AUTO_EXIT_MS) setTimeout(()=>app.quit(),Number(process.env.PEEK_PROBE_AUTO_EXIT_MS));
}).catch(error=>{console.error(error);app.quit();});
app.on('window-all-closed',()=>app.quit());
