import {existsSync,statSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const fields=['os','osVersion','arch','app','appVersion','mode','scenario'];
const key=row=>JSON.stringify(fields.map(field=>row?.[field]));
const exposed=o=>o?.nonceVisible===true||o?.controlsVisible===true||o?.blackRectangle===true||o?.firstFrameFlash===true;
function proven(row){
 const o=row.observation;
 if(row.status!=='passed'||!o||exposed(o)||o.underlyingVisible!==true||o.nonceVisible!==false||
  o.controlsVisible!==false||o.blackRectangle!==false||o.firstFrameFlash!==false||o.reviewedAllFrames!==true||
  !Number.isSafeInteger(o.frameCount)||o.frameCount<=0)return false;
 if(!['show','hide','switchScript','controls','fullscreen'].every(s=>o.scenarios?.[s]===true))return false;
 if(typeof row.evidencePath!=='string'||!existsSync(row.evidencePath)||!statSync(row.evidencePath).isFile())return false;
 const bytes=readFileSync(row.evidencePath);
 return bytes.length>0&&typeof row.evidenceSha256==='string'&&createHash('sha256').update(bytes).digest('hex')===row.evidenceSha256;
}
/** Evidence validates recorded review assertions and file integrity; it does not inspect video itself. */
export function verifyCapture(cases,required){
 if(!Array.isArray(cases)||!Array.isArray(required)||required.length===0)return {status:'not-tested',missing:required??[]};
 let failed=false;const missing=[];
 for(const target of required){
  const rows=cases.filter(row=>key(row)===key(target));
  if(rows.some(row=>row.status==='failed'||exposed(row.observation)))failed=true;
  if(!rows.some(proven))missing.push(target);
 }
 return {status:failed?'failed':missing.length?'not-tested':'passed',missing};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const document=JSON.parse(readFileSync(process.argv[2]??'docs/evidence/capture.json','utf8'));
  const result=verifyCapture(document.cases,document.required);
  console.log(JSON.stringify(result,null,2));process.exitCode=result.status==='passed'?0:result.status==='failed'?1:2;
 }catch(error){console.error('Capture evidence unavailable:',error.message);process.exitCode=2;}
}
