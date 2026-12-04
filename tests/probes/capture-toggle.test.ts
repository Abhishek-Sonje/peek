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
  setContentProtection=vi.fn();loadFile=async()=>{};setPosition=vi.fn();setTitle=vi.fn();
  showInactive=vi.fn(()=>{this.visible=true;});
  show(){this.visible=true;}hide(){this.visible=false;}isVisible(){return this.visible;}isDestroyed(){return this.destroyed;}
  on(name:string,fn:(...args:any[])=>void){this.events.set(name,fn);}
  destroy(){this.destroyed=true;this.events.get('closed')?.();}
 },
}));
async function startProbe(registrationAllowed=true){
 vi.resetModules();harness.windows.length=0;harness.appEvents.clear();harness.shortcuts.clear();harness.ipc.clear();harness.registrationAllowed=registrationAllowed;
 await import('../../src/probes/capture-main');
 for(let i=0;i<8;i++)await Promise.resolve();
 expect(harness.windows).toHaveLength(2);
}
beforeEach(async()=>{
 vi.useFakeTimers();
 vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'error').mockImplementation(()=>{});
 delete process.env.PEEK_PROBE_AUTO_EXIT_MS;
 await startProbe();
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
const island=()=>harness.windows[1];
test('F8 toggles both ways with the slide focused',()=>{
 const toggle=harness.shortcuts.get('F8');
 expect(toggle).toBeTypeOf('function');
 toggle!();expect(island().visible).toBe(false);
 toggle!();expect(island().visible).toBe(true);
 expect(island().showInactive).toHaveBeenCalledOnce();
});
test.each(['h','p'])('typing plain %s leaves the probe visible and the letter free',key=>{
 const input=island().events.get('before-input-event');
 const preventDefault=vi.fn();
 input({preventDefault},{type:'keyDown',key});
 input({preventDefault},{type:'keyUp',key});
 expect(island().visible).toBe(true);
 expect(preventDefault).not.toHaveBeenCalled();
 harness.ipc.get('peek-probe:hide')!({sender:island().webContents});
 expect(island().visible).toBe(false);
 expect([...harness.shortcuts.keys()]).toEqual(['F8']);
});
test('the probe stays hidden past the old auto-restore timer',()=>{
 harness.shortcuts.get('F8')!();expect(island().visible).toBe(false);
 vi.advanceTimersByTime(5000);
 expect(island().visible).toBe(false);
});
test.each(['will-quit','closed'])('%s releases F8',event=>{
 expect(harness.shortcuts.has('F8')).toBe(true);
 if(event==='closed')island().destroy();else harness.appEvents.get(event)?.();
 expect(harness.shortcuts.size).toBe(0);
});

test('probe Hide and slide Show requests control visibility through the restricted bridge',()=>{
 const hide=harness.ipc.get('peek-probe:hide');const show=harness.ipc.get('peek-probe:show');
 expect(typeof hide).toBe('function');expect(typeof show).toBe('function');
 hide!({sender:island().webContents});expect(island().visible).toBe(false);
 show!({sender:harness.windows[0].webContents});expect(island().visible).toBe(true);
 expect(harness.shortcuts.has('F8')).toBe(true);
});
test('unrelated renderer requests cannot hide or show the protected probe',()=>{
 const hide=harness.ipc.get('peek-probe:hide');const show=harness.ipc.get('peek-probe:show');
 expect(typeof hide).toBe('function');expect(typeof show).toBe('function');
 hide!({sender:{}});expect(island().visible).toBe(true);
 harness.shortcuts.get('F8')!();show!({sender:{}});expect(island().visible).toBe(false);
});

test('F8 conflicts are visible and the buttons still work',async()=>{
 await startProbe(false);
 expect(harness.shortcuts.size).toBe(0);
 expect(harness.windows[0].setTitle).toHaveBeenCalledWith('Peek controlled test slide (F8 unavailable)');
 const hide=harness.ipc.get('peek-probe:hide');const show=harness.ipc.get('peek-probe:show');
 expect(typeof hide).toBe('function');expect(typeof show).toBe('function');
 hide!({sender:island().webContents});expect(island().visible).toBe(false);
 show!({sender:harness.windows[0].webContents});expect(island().visible).toBe(true);
});
