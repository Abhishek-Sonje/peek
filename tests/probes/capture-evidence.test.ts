import {test,expect} from 'vitest';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {verifyCapture} from '../../tools/verify-capture.mjs';
const key={os:'Windows',osVersion:'11-test',arch:'x64',app:'OBS',appVersion:'32-test',mode:'display',scenario:'show-hide-switch-controls-fullscreen'};
test('missing capture cases remain not tested',()=>expect(verifyCapture([], [key]).status).toBe('not-tested'));
test('exposure or blank rectangle fails independently of missing other cases',()=>{
 for(const observation of [{nonceVisible:true},{blackRectangle:true},{firstFrameFlash:true}]){
 expect(verifyCapture([{...key,status:'failed',observation,evidencePath:null}], [key,{...key,mode:'window'}]).status).toBe('failed');
 }
});
test('passes only with actual evidence file, checksum and complete observations',()=>{
 const root=mkdtempSync(join(tmpdir(),'peek-evidence-'));
 try {
 const file=join(root,'capture.mkv');writeFileSync(file,'controlled-test-fixture');
 const sample={...key,status:'passed',evidencePath:file,evidenceSha256:createHash('sha256').update('controlled-test-fixture').digest('hex'),observation:{
 underlyingVisible:true,nonceVisible:false,controlsVisible:false,blackRectangle:false,firstFrameFlash:false,
 scenarios:{show:true,hide:true,switchScript:true,controls:true,fullscreen:true},reviewedAllFrames:true,frameCount:120}};
 expect(verifyCapture([sample],[key]).status).toBe('passed');
 expect(verifyCapture([{...sample,evidencePath:join(root,'missing')}],[key]).status).toBe('not-tested');
 expect(verifyCapture([{...sample,observation:{...sample.observation,reviewedAllFrames:false}}],[key]).status).toBe('not-tested');
 expect(verifyCapture([{...sample,evidenceSha256:'0'.repeat(64)}],[key]).status).toBe('not-tested');
 } finally {rmSync(root,{recursive:true});}
});
test('conflicting duplicate case cannot hide an exposure',()=>{
 const failed={...key,status:'failed',observation:{nonceVisible:true},evidencePath:null};
 expect(verifyCapture([{...failed,status:'not-tested'},failed],[key]).status).toBe('failed');
});
