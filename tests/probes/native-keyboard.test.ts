import {test,expect} from 'vitest';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
test('real Electron preserves typed H and delivers Ctrl+Alt+P release to hide once',()=>{
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const stdout=execFileSync(require('electron'),[resolve('tests/fixtures/probe-keyboard-native.cjs'),resolve('src/probes/captureKeys.mjs')],
  {encoding:'utf8',windowsHide:true,timeout:15000,env});
 const result=JSON.parse(stdout.trim());
 expect(result.windowWasShown).toBe(false);
 expect(result.seen).toContain('keyUp');
 expect(result.typedText).toBe('h');
 expect(result.hideCalls).toBe(1);
 expect(result.bridge).toEqual({hide:'function',show:'function'});
 expect(result.hideRequests).toBe(1);expect(result.showRequests).toBe(1);
},20000);
