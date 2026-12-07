import type { BrowserWindowConstructorOptions } from 'electron';
export interface ProbeWindow {
 webContents: {setWindowOpenHandler(handler: () => {action:'deny'}): void};
 setContentProtection(enabled:boolean):void; loadFile(path:string, options?: {query: Record<string, string>}):Promise<unknown>;
 show():void; hide():void; destroy():void;
}
export type WindowFactory = (options: BrowserWindowConstructorOptions) => ProbeWindow;
export interface ProtectedWindow {window:ProbeWindow;requestState:'requested'}
export async function createProtectedWindow(factory: WindowFactory, htmlPath:string, query?: Record<string, string>, reveal = true):Promise<ProtectedWindow> {
 const window=factory({show:false,width:620,height:240,alwaysOnTop:true,
  ...(process.platform==='win32'?{type:'toolbar' as const,skipTaskbar:true}:{}),
  webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false}});
 try {
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.setContentProtection(true);
  await window.loadFile(htmlPath, query && {query});
  if (reveal) window.show();
  return {window,requestState:'requested'};
 } catch(error) {window.destroy(); throw error;}
}
