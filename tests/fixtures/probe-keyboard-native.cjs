// Hidden Electron runtime check: no OS keyboard injection or visible window.
const {app,BrowserWindow,ipcMain}=require('electron');

const profile = app.commandLine.getSwitchValue('user-data-dir');
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.whenReady().then(async()=>{
 let hideRequests=0,showRequests=0;
 const win=new BrowserWindow({show:false,webPreferences:{preload:process.argv[2],offscreen:true,sandbox:true,contextIsolation:true,nodeIntegration:false}});
 ipcMain.on('peek-probe:hide',event=>{if(event.sender===win.webContents)hideRequests++;});
 ipcMain.on('peek-probe:show',event=>{if(event.sender===win.webContents)showRequests++;});
 await win.loadURL('data:text/html,<input aria-label="Keyboard runtime fixture" autofocus>');
 const bridge=await win.webContents.executeJavaScript('({hide:typeof window.peekProbe?.hide,show:typeof window.peekProbe?.show})');
 await win.webContents.executeJavaScript('window.peekProbe.hide();window.peekProbe.show();');
 win.webContents.focus();
 await win.webContents.executeJavaScript('document.querySelector("input").focus()');
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'H'});
 win.webContents.sendInputEvent({type:'char',keyCode:'h'});
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'H'});
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'P'});
 win.webContents.sendInputEvent({type:'char',keyCode:'p'});
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'P'});
 setTimeout(async()=>{
  const typedText=await win.webContents.executeJavaScript('document.querySelector("input").value');
  console.log(JSON.stringify({typedText,bridge,hideRequests,showRequests,windowWasShown:win.isVisible()}));
  win.destroy();app.quit();
 },250);
}).catch(error=>{console.error(error);app.exit(1);});
setTimeout(()=>app.exit(2),10000);
