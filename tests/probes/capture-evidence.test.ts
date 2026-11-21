import {test,expect} from 'vitest';
import {mkdtempSync,copyFileSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {verifyCapture} from '../../tools/verify-capture.mjs';
const key={os:'Windows',osVersion:'11.0.26300',arch:'x64',app:'OBS',appVersion:'32.0.4',mode:'display',scenario:'show-hide-switch-controls-fullscreen'};
const observations={underlyingVisible:true,nonceVisible:false,controlsVisible:false,blackRectangle:false,firstFrameFlash:false,
 scenarios:{show:true,hide:true,switchScript:true,controls:true,fullscreen:true},reviewedAllFrames:true,frameCount:10};
const digest=(file:string)=>createHash('sha256').update(readFileSync(file)).digest('hex');
const samplePath=resolve('tests/fixtures/capture/validator-sample.mkv');
const videoEvidence=()=>({
 ...key,status:'passed',evidenceType:'video-recording',
 evidencePath:samplePath,evidenceSha256:digest(samplePath),observation:observations
});
test('missing capture cases remain not tested',()=>expect(verifyCapture([], [key]).status).toBe('not-tested'));
test('exposure or blank rectangle fails independently of missing other cases',()=>{
 for(const observation of [{nonceVisible:true},{blackRectangle:true},{firstFrameFlash:true}]){
 expect(verifyCapture([{...key,status:'failed',observation,evidencePath:null}], [key,{...key,mode:'window'}]).status).toBe('failed');
 }
});
test('passes only with actual media, concrete versions, matching frame count and complete observations',()=>{
 const root=mkdtempSync(join(tmpdir(),'peek-evidence-'));
 try {
 const file=join(root,'capture.mkv');copyFileSync(resolve('tests/fixtures/capture/validator-sample.mkv'),file);
 const sample={...key,status:'passed',evidenceType:'video-recording',evidencePath:file,evidenceSha256:digest(file),observation:observations};
 expect(verifyCapture([sample],[key]).status).toBe('passed');
 expect(verifyCapture([{...sample,evidencePath:join(root,'missing')}],[key]).status).toBe('not-tested');
 expect(verifyCapture([{...sample,observation:{...observations,reviewedAllFrames:false}}],[key]).status).toBe('not-tested');
 expect(verifyCapture([{...sample,evidenceSha256:'0'.repeat(64)}],[key]).status).toBe('not-tested');
 expect(verifyCapture([{...sample,observation:{...observations,frameCount:120}}],[key]).status).toBe('not-tested');
 } finally {rmSync(root,{recursive:true});}
});
test('unknown versions cannot be qualified even with a valid video',()=>{
 const file=resolve('tests/fixtures/capture/validator-sample.mkv');
 const unknown={...key,osVersion:'not-tested',appVersion:'not-tested'};
 const sample={...unknown,status:'passed',evidenceType:'video-recording',evidencePath:file,evidenceSha256:digest(file),observation:observations};
 expect(verifyCapture([sample],[unknown]).status).toBe('not-tested');
});
test('a checksummed text file cannot stand in for external capture media',()=>{
 const root=mkdtempSync(join(tmpdir(),'peek-evidence-'));
 try{
 const file=join(root,'impostor.mkv');writeFileSync(file,'These are not video frames.');
 const sample={...key,status:'passed',evidenceType:'video-recording',evidencePath:file,evidenceSha256:digest(file),observation:observations};
 expect(verifyCapture([sample],[key]).status).toBe('not-tested');
 }finally{rmSync(root,{recursive:true});}
});
test('conflicting duplicate case cannot hide an exposure',()=>{
 const failed={...key,status:'failed',observation:{nonceVisible:true},evidencePath:null};
 expect(verifyCapture([{...failed,status:'not-tested'},failed],[key]).status).toBe('failed');
});

test('concrete video evidence qualifies unpinned OS and app versions',()=>{
 const sample=videoEvidence();
 const {osVersion: _osVersion,appVersion: _appVersion,...withoutVersions}=key;
 for(const required of [
  {...key,osVersion:'not-tested',appVersion:'not-tested'},
  {...key,appVersion:'not-tested'},
  {...key,osVersion:null},
  withoutVersions
 ]){
  expect(verifyCapture([sample],[required])).toEqual({status:'passed',missing:[]});
 }
});

test('concrete exposure fails an unpinned case even beside a passing version',()=>{
 const sample=videoEvidence();
 const exposure={...key,appVersion:'32.1.0',status:'not-tested',observation:{nonceVisible:true}};
 const required={...key,appVersion:'not-tested'};
 expect(verifyCapture([exposure],[required]).status).toBe('failed');
 expect(verifyCapture([sample,exposure],[required])).toEqual({status:'failed',missing:[]});
});

test('pinned OS and app versions and capture mode still match exactly',()=>{
 const sample=videoEvidence();
 for(const changed of [
  {osVersion:'11.0.26301',appVersion:'not-tested'},
  {osVersion:'not-tested',appVersion:'32.1.0'},
  {mode:'window',osVersion:'not-tested',appVersion:'not-tested'}
 ]){
  const required={...key,...changed};
  const exposure={...sample,status:'failed',observation:{controlsVisible:true}};
  expect(verifyCapture([sample],[required]).status).toBe('not-tested');
  expect(verifyCapture([exposure],[required]).status).toBe('not-tested');
 }
});
