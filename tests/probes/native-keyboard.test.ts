import {test,expect} from 'vitest';
import {resolve} from 'node:path';
import {runElectronFixture} from '../fixtures/runElectronFixture';
test('the probe preload preserves regular typing and sends hide and show requests',()=>{
 const stdout=runElectronFixture('tests/fixtures/probe-keyboard-native.cjs',[resolve('src/probes/capture-preload.cjs')]);
 const result=JSON.parse(stdout.trim());
 expect(result.windowWasShown).toBe(false);
 expect(result.typedText).toBe('hp');
 expect(result.bridge).toEqual({hide:'function',show:'function'});
 expect(result.hideRequests).toBe(1);expect(result.showRequests).toBe(1);
},20000);
