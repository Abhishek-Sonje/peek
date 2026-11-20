import {afterEach,beforeEach,expect,test,vi} from 'vitest';
const harness=vi.hoisted(()=>({
 windows:[] as any[],appEvents:new Map<string,()=>void>(),
 shortcuts:new Map<string,()=>void>(),ipc:new Map<string,(event:any)=>void>(),registrationAllowed:true,
}));
vi.mock('electron',()=>({
 app:{whenReady:()=>Promise.resolve(),on:(name:string,fn:()=>void)=>harness.appEvents.set(name,fn),quit:vi.fn()},
 ipcMain:{on:(name:string,fn:(event:any)=>void)=>harness.ipc.set(name,fn)},
 screen:{getPrimaryDisplay:()=>({workAreaSize:{width:1920}})},
 globalShortcut:{
  register:(key:string,fn:()=>void)=>{if(!harness.registrationAllowed)return false;harness.shortcuts.set(key,fn);return true;},
  unregister:(key:string)=>harness.shortcuts.delete(key),
 },
 BrowserWindow:class {
  visible=false;destroyed=false;events=new Map<string,(...args:any[])=>void>();
  webContents={setWindowOpenHandler:vi.fn(),on:(name:string,fn:(...args:any[])=>void)=>this.events.set(name,fn)};
  constructor(options:any){this.visible=options.show!==false;harness.windows.push(this);}
  setContentProtection=vi.fn();loadFile=async()=>{};setPosition=vi.fn();
  show(){this.visible=true;}hide(){this.visible=false;}isVisible(){return this.visible;}isDestroyed(){return this.destroyed;}
  on(name:string,fn:(...args:any[])=>void){this.events.set(name,fn);}
  destroy(){this.destroyed=true;this.events.get('closed')?.();}
 },
}));
beforeEach(async()=>{
 vi.useFakeTimers();vi.resetModules();harness.windows.length=0;harness.appEvents.clear();harness.shortcuts.clear();harness.ipc.clear();harness.registrationAllowed=true;
 vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'error').mockImplementation(()=>{});
 delete process.env.PEEK_PROBE_AUTO_EXIT_MS;
 await import('../../src/probes/capture-main');
 for(let i=0;i<8;i++)await Promise.resolve();
 expect(harness.windows).toHaveLength(2);
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
const island=()=>harness.windows[1];
function pressH(repeat=false){
 island().events.get('before-input-event')({preventDefault:()=>{}},{type:'keyDown',key:'h',isAutoRepeat:repeat});
 island().events.get('before-input-event')({preventDefault:()=>{}},{type:'keyUp',key:'h',isAutoRepeat:false});
}
test('H remains hidden past the old auto-restore timer',()=>{
 pressH();expect(island().visible).toBe(false);
 vi.advanceTimersByTime(5000);
 expect(island().visible).toBe(false);
});
test('the next H restores a hidden probe and releases its temporary global shortcut',()=>{
 pressH();expect(harness.shortcuts.has('H')).toBe(true);
 harness.shortcuts.get('H')!();
 island().events.get('before-input-event')({preventDefault:()=>{}},{type:'keyUp',key:'h',isAutoRepeat:false});
 expect(island().visible).toBe(true);expect(harness.shortcuts.has('H')).toBe(false);
});
test('a shortcut conflict leaves the probe visible rather than hiding it without a restore key',()=>{
 harness.registrationAllowed=false;pressH();
 expect(island().visible).toBe(true);expect(harness.shortcuts.size).toBe(0);
});
test('keyboard auto-repeat does not toggle visibility',()=>{
 pressH(true);expect(island().visible).toBe(true);
});
test.each(['will-quit','closed'])('%s releases the hidden-probe shortcut',event=>{
 pressH();expect(harness.shortcuts.has('H')).toBe(true);
 if(event==='closed')island().destroy();else harness.appEvents.get(event)?.();
 expect(harness.shortcuts.size).toBe(0);
});

test('probe Hide and slide Show requests control visibility through the restricted bridge',()=>{
 const hide=harness.ipc.get('peek-probe:hide');const show=harness.ipc.get('peek-probe:show');
 expect(typeof hide).toBe('function');expect(typeof show).toBe('function');
 hide!({sender:island().webContents});expect(island().visible).toBe(false);
 show!({sender:harness.windows[0].webContents});expect(island().visible).toBe(true);
 expect(harness.shortcuts.size).toBe(0);
});
test('unrelated renderer requests cannot hide or show the protected probe',()=>{
 const hide=harness.ipc.get('peek-probe:hide');const show=harness.ipc.get('peek-probe:show');
 expect(typeof hide).toBe('function');expect(typeof show).toBe('function');
 hide!({sender:{}});expect(island().visible).toBe(true);
 pressH();show!({sender:{}});expect(island().visible).toBe(false);
});

test('button fallback can hide and restore when the H restore key is unavailable',()=>{
 harness.registrationAllowed=false;const hide=harness.ipc.get('peek-probe:hide');const show=harness.ipc.get('peek-probe:show');
 expect(typeof hide).toBe('function');expect(typeof show).toBe('function');
 hide!({sender:island().webContents});expect(island().visible).toBe(false);
 show!({sender:harness.windows[0].webContents});expect(island().visible).toBe(true);
});
