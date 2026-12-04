// Hidden Electron runtime check: no OS keyboard injection or visible window.
const {app,BrowserWindow,ipcMain}=require('electron');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
app.whenReady().then(async()=>{
 const {createProbeKeyHandler}=await import(pathToFileURL(process.argv[2]).href);
 let hides=0,hideRequests=0,showRequests=0;const seen=[];
 const keys=createProbeKeyHandler({hide:()=>{hides++;},quit:()=>{}});
 const win=new BrowserWindow({show:false,webPreferences:{preload:path.join(path.dirname(process.argv[2]),'capture-preload.cjs'),offscreen:true,sandbox:true,contextIsolation:true,nodeIntegration:false}});
 ipcMain.on('peek-probe:hide',event=>{if(event.sender===win.webContents)hideRequests++;});
 ipcMain.on('peek-probe:show',event=>{if(event.sender===win.webContents)showRequests++;});
 win.webContents.on('before-input-event',(event,input)=>{seen.push(input.type);keys.onInput(event,input);});
 await win.loadURL('data:text/html,<input aria-label="Keyboard runtime fixture" autofocus>');
 const bridge=await win.webContents.executeJavaScript('({hide:typeof window.peekProbe?.hide,show:typeof window.peekProbe?.show})');
 await win.webContents.executeJavaScript('window.peekProbe.hide();window.peekProbe.show();');
 win.webContents.focus();
 await win.webContents.executeJavaScript('document.querySelector("input").focus()');
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'H'});
 win.webContents.sendInputEvent({type:'char',keyCode:'h'});
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'H'});
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'P',modifiers:['control','alt']});
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'P'});
 setTimeout(async()=>{
  const typedText=await win.webContents.executeJavaScript('document.querySelector("input").value');
  console.log(JSON.stringify({typedText,hideCalls:hides,seen,bridge,hideRequests,showRequests,windowWasShown:win.isVisible()}));
  win.destroy();app.quit();
 },250);
}).catch(error=>{console.error(error);app.exit(1);});
setTimeout(()=>app.exit(2),10000);
