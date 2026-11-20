import { expect, test } from 'vitest';
import { createProtectedWindow } from '../../src/main/platform/protectedWindow';
function fixture(fail = '') {
 const events: string[] = [];
 const factory = (options: any) => {
  expect(options.show).toBe(false);
  expect(options.webPreferences).toMatchObject({contextIsolation:true,sandbox:true,nodeIntegration:false});
  events.push('construct-hidden');
  return {webContents:{setWindowOpenHandler: (fn: any) => expect(fn({url:'https://example.com'})).toEqual({action:'deny'})},
   setContentProtection: (yes: boolean) => {expect(yes).toBe(true); events.push('protect'); if(fail==='protect') throw Error('protection failed');},
   loadFile: async () => {events.push('load'); if(fail==='load') throw Error('load failed');},
   show:()=>events.push('show'),hide:()=>events.push('hide'),destroy:()=>events.push('destroy')};
 };
 return {events,factory};
}
test('protects before loading or displaying and reports only requested', async()=>{
 const {events,factory}=fixture(); const result=await createProtectedWindow(factory,'probe.html');
 expect(events).toEqual(['construct-hidden','protect','load','show']);
 expect(result.requestState).toBe('requested');
});
test.each(['protect','load'])('destroys and never shows after %s failure',async fail=>{
 const {events,factory}=fixture(fail);
 await expect(createProtectedWindow(factory,'probe.html')).rejects.toThrow('failed');
 expect(events).not.toContain('show'); expect(events.at(-1)).toBe('destroy');
});

test('Windows probe requests tool-window style while retaining keyboard focus',async()=>{
 const {factory}=fixture();
 const platformFactory=(options:any)=>{
  if(process.platform==='win32'){expect(options.type).toBe('toolbar');expect(options.skipTaskbar).toBe(true);}
  else {expect(options.type).toBeUndefined();}
  expect(options.focusable).not.toBe(false);
  return factory(options);
 };
 await createProtectedWindow(platformFactory,'probe.html');
});
