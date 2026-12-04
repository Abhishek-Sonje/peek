import {test,expect} from 'vitest';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
test('the probe preload preserves regular typing and sends hide and show requests',()=>{
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const stdout=execFileSync(require('electron'),[resolve('tests/fixtures/probe-keyboard-native.cjs'),resolve('src/probes/capture-preload.cjs')],
  {encoding:'utf8',windowsHide:true,timeout:15000,env});
 const result=JSON.parse(stdout.trim());
 expect(result.windowWasShown).toBe(false);
 expect(result.typedText).toBe('hp');
 expect(result.bridge).toEqual({hide:'function',show:'function'});
 expect(result.hideRequests).toBe(1);expect(result.showRequests).toBe(1);
},20000);
