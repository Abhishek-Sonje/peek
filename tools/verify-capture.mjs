import {existsSync,statSync,readFileSync,openSync,readSync,closeSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
const identityFields=['os','arch','app','mode','scenario'];
const exposed=o=>o?.nonceVisible===true||o?.controlsVisible===true||o?.blackRectangle===true||o?.firstFrameFlash===true;
const knownVersion=value=>typeof value==='string'&&/\d/.test(value)&&!/(not[- ]tested|unknown|pending|tbd)/i.test(value);
const unspecifiedVersion = value => value == null ||
 (typeof value === 'string' && /^(?:not[- ]tested|unknown|pending|tbd)?$/i.test(value.trim()));
const matchesVersion = (actual, required) =>
 actual === required || (unspecifiedVersion(required) && knownVersion(actual));

function matchesCase(row, target) {
 return row != null && target != null &&
  identityFields.every(field => row[field] === target[field]) &&
  matchesVersion(row.osVersion, target.osVersion) &&
  matchesVersion(row.appVersion, target.appVersion);
}
function digest(path){
 const file=openSync(path,'r');const hash=createHash('sha256');const chunk=Buffer.alloc(64*1024);
 try{let count;while((count=readSync(file,chunk,0,chunk.length,null))>0)hash.update(chunk.subarray(0,count));}
 finally{closeSync(file);}
 return hash.digest('hex');
}
function mediaFrames(path){
 if(!['.mkv','.mp4','.mov','.webm','.avi'].includes(extname(path).toLowerCase()))return null;
 try{
  const raw=execFileSync('ffprobe',['-v','error','-protocol_whitelist','file','-select_streams','v:0','-count_frames','-show_entries','stream=width,height,nb_read_frames','-of','json',path],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:1024*1024,stdio:['ignore','pipe','pipe']});
  const stream=JSON.parse(raw).streams?.[0];const frames=Number(stream?.nb_read_frames);
  return stream?.width>0&&stream?.height>0&&Number.isSafeInteger(frames)&&frames>0?frames:null;
 }catch{return null;}
}
function proven(row){
 const o=row.observation;
 if(row.status!=='passed'||row.evidenceType!=='video-recording'||!knownVersion(row.osVersion)||!knownVersion(row.appVersion)||
  !o||exposed(o)||o.underlyingVisible!==true||o.nonceVisible!==false||
  o.controlsVisible!==false||o.blackRectangle!==false||o.firstFrameFlash!==false||o.reviewedAllFrames!==true||
  !Number.isSafeInteger(o.frameCount)||o.frameCount<=0)return false;
 if(!['show','hide','switchScript','controls','fullscreen'].every(s=>o.scenarios?.[s]===true))return false;
 try{
  if(typeof row.evidencePath!=='string'||!existsSync(row.evidencePath)||!statSync(row.evidencePath).isFile()||statSync(row.evidencePath).size===0)return false;
  if(typeof row.evidenceSha256!=='string'||digest(row.evidencePath)!==row.evidenceSha256)return false;
  return mediaFrames(row.evidencePath)===o.frameCount;
 }catch{return false;}
}
/** Checks actual video frames/integrity and recorded observations; humans review frame content. */
export function verifyCapture(cases,required){
 if(!Array.isArray(cases)||!Array.isArray(required)||required.length===0)return {status:'not-tested',missing:required??[]};
 let failed=false;const missing=[];
 for(const target of required){
  const rows=cases.filter(row=>matchesCase(row,target));
  if(rows.some(row=>row?.status==='failed'||exposed(row?.observation)))failed=true;
  if(!rows.some(proven))missing.push(target);
 }
 return {status:failed?'failed':missing.length?'not-tested':'passed',missing};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const [evidence = 'docs/evidence/capture.json', scope, ...extra] = process.argv.slice(2);
  if (extra.length || (scope !== undefined && scope !== '--windows-beta')) {
   throw new Error('Usage: node tools/verify-capture.mjs [evidence.json] [--windows-beta]');
  }
  const document = JSON.parse(readFileSync(evidence, 'utf8'));
  const required = scope === '--windows-beta'
   ? document.required.filter(entry => entry.os === 'Windows' && entry.arch === 'x64')
   : document.required;
  const result=verifyCapture(document.cases,required);
  console.log(JSON.stringify(result,null,2));process.exitCode=result.status==='passed'?0:result.status==='failed'?1:2;
 }catch(error){console.error('Capture evidence unavailable:',error.message);process.exitCode=2;}
}
