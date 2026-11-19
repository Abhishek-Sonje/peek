import { app, BrowserWindow, screen } from 'electron';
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
 island.webContents.on('before-input-event',(_event,input)=>{
  if(input.type==='keyDown' && input.key==='Escape') {app.quit();}
  if(input.type==='keyDown' && input.key.toLowerCase()==='h') {island.hide(); setTimeout(()=>{if(!island.isDestroyed()) island.show();},1000);}
 });
 console.log(JSON.stringify({protection:'requested',verification:'not-tested',electron:process.versions.electron,nonce:'PEEK-A-20261120'}));
 if(process.env.PEEK_PROBE_AUTO_EXIT_MS) setTimeout(()=>app.quit(),Number(process.env.PEEK_PROBE_AUTO_EXIT_MS));
}).catch(error=>{console.error(error);app.quit();});
app.on('window-all-closed',()=>app.quit());
