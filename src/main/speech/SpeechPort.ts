import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { isAbsolute, relative } from 'node:path';
import { realpathSync } from 'node:fs';
import type { SpeechPort, SpeechUpdate, SpeechActivity, PauseTail, SpeechError, ModelRef, DeviceInfo } from '../../shared/speech';
export type SpawnWorker=(executable:string,args:string[],options:{stdio:['pipe','pipe','pipe'];windowsHide:boolean})=>ChildProcessWithoutNullStreams;
export type ReplayEnd = {runId:string;audioEndMs:number;peakQueueMs:number};
interface Options {onReplayEnd?:(event:ReplayEnd)=>void;executable:string;args:string[];assetDirectory:string;spawn?:SpawnWorker;requestTimeoutMs?:number}
const MAX_LINE=1024*1024;
const error=(message:string):SpeechError=>({code:'worker-exited',message});
export function createSpeechPort(options:Options):SpeechPort {
 const child=(options.spawn??nodeSpawn)(options.executable,[...options.args,'--assets-dir',options.assetDirectory],{stdio:['pipe','pipe','pipe'],windowsHide:true});
 let nextId=0,buffer=Buffer.alloc(0),dead=false,closing=false,active:string|undefined;
 const usedRuns=new Set<string>(), revisions=new Map<string,{revision:number;final:boolean}>();
 const updates=new Set<(u:SpeechUpdate)=>void>(),errors=new Set<(e:SpeechError)=>void>();
 const activities=new Set<(activity:SpeechActivity)=>void>();
 const tails=new Set<(tail:PauseTail)=>void>();
 const pending=new Map<string,{resolve:(r:any)=>void;reject:(e:SpeechError)=>void;timer:ReturnType<typeof setTimeout>}>();
 function fail(e:SpeechError) {
  if(dead)return;dead=true;active=undefined;
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(e);}pending.clear();
  for(const fn of errors)fn(e);child.kill();
 }
 child.on('error',e=>fail(error(e.message)));
 child.on('exit',()=>fail(error('Speech worker exited')));
 child.stdin.on('error',e=>fail(error(e.message)));
 child.stderr.on('data',()=>{/* Drain diagnostics; never forward microphone/device details to renderer. */});
 function request(method:string,params:object,onReply?:(r:any)=>void):Promise<any> {
  if(dead||closing&&method!=='shutdown')return Promise.reject(error('Speech worker unavailable'));
  if(pending.size>=64)return Promise.reject(error('Too many pending requests'));
  const id=String(++nextId);
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>fail(error('Speech worker request timed out')),options.requestTimeoutMs??120000);
   pending.set(id,{resolve:r=>{onReply?.(r);resolve(r);},reject,timer});
   const line=JSON.stringify({v:1,id,method,params})+'\n';
   if(Buffer.byteLength(line)>MAX_LINE){clearTimeout(timer);pending.delete(id);reject(error('Request exceeds 1 MiB'));return;}
   child.stdin.write(line,e=>{if(e)fail(error(e.message));});
  });
 }
 function receive(row:any) {
  if(!row||row.v!==1){fail(error('Unknown protocol version'));return;}
  if(row.event==='speech') {
   const u=row.data;
   if(!u||u.v!==1||typeof u.runId!=='string'||typeof u.segmentId!=='string'||u.segmentId.length>128||
    !Number.isSafeInteger(u.revision)||u.revision<0||typeof u.text!=='string'||typeof u.isFinal!=='boolean'||
    !Number.isFinite(u.audioEndMs)||u.audioEndMs<0||!Number.isFinite(u.producedAtMs)||u.producedAtMs<0){fail(error('Invalid speech update'));return;}
   if(u.runId!==active)return;
   const prev=revisions.get(u.segmentId);
   if(prev&&(u.revision<=prev.revision||prev.final))return;
   if(!prev&&revisions.size>=2048){fail(error('Too many speech segments in one run'));return;}
   revisions.set(u.segmentId,{revision:u.revision,final:u.isFinal});
   for(const fn of updates)fn(u);return;
  }
  if(row.event==='replay-ended') {
   const event=row.data;
   if(!event||typeof event.runId!=='string'||!Number.isFinite(event.audioEndMs)||event.audioEndMs<0||
    !Number.isFinite(event.peakQueueMs)||event.peakQueueMs<0||event.peakQueueMs>1000){fail(error('Invalid replay end'));return;}
   if(event.runId===active)options.onReplayEnd?.(event);
   return;
  }
  if(row.event==='speech-activity') {
   const data=row.data;
   if(!data||typeof data.runId!=='string'||typeof data.speaking!=='boolean'||
    !Number.isFinite(data.audioEndMs)||data.audioEndMs<0){fail(error('Invalid speech activity'));return;}
   if(data.runId===active)for(const fn of activities)fn(data);
   return;
  }
  if(row.event==='pause-tail') {
   const tail=row.data;
   if(!tail||typeof tail.runId!=='string'||typeof tail.text!=='string'||tail.text.length>4096||
    !Number.isFinite(tail.quietAtMs)||tail.quietAtMs<0){fail(error('Invalid pause tail'));return;}
   if(tail.runId===active)for(const fn of tails)fn(tail);
   return;
  }
  if(row.event==='error') {
   const e=row.data as SpeechError;
   if(!e||typeof e.message!=='string'||!['device-unavailable','permission-denied','overloaded','vulkan-unavailable','runtime-unavailable','model-invalid','worker-exited'].includes(e.code)){fail(error('Invalid worker error'));return;}
   if(e.runId&&e.runId!==active)return;
   active=undefined;for(const fn of errors)fn(e);return;
  }
  const p=pending.get(row.id);
  if(!p){fail(error('Unmatched response ID'));return;}
  pending.delete(row.id);clearTimeout(p.timer);
  if(row.ok===true&&row.result&&typeof row.result==='object')p.resolve(row.result);
  else if(row.ok===false&&row.error&&typeof row.error.message==='string')p.reject(row.error);
  else {p.reject(error('Malformed response'));fail(error('Malformed response'));}
 }
 child.stdout.on('data',(chunk:Buffer)=>{
  if(dead)return;
  buffer=Buffer.concat([buffer,chunk]);
  let end:number;
  while((end=buffer.indexOf(10))>=0){
   if(end>MAX_LINE){fail(error('Worker line exceeds 1 MiB'));return;}
   const line=buffer.subarray(0,end).toString('utf8');buffer=buffer.subarray(end+1);
   try{receive(JSON.parse(line));}catch{fail(error('Malformed worker JSON'));return;}
   if(dead)return;
  }
  if(buffer.length>MAX_LINE)fail(error('Worker line exceeds 1 MiB'));
 });
 return {
  async listDevices(){const result=await request('devices',{});if(!Array.isArray(result.devices)||!result.devices.every((d:DeviceInfo)=>typeof d.id==='string'&&typeof d.name==='string'&&Number.isFinite(d.defaultSampleRate)&&d.defaultSampleRate>0))throw error('Invalid devices');return result.devices;},
  async loadModel(model:ModelRef){
   try {
    if (model.runtime === 'parakeet-vulkan-replay' || model.runtime === 'parakeet-vulkan-live') {
     if (!isAbsolute(model.modelFile) || (model.deviceName !== undefined && !model.deviceName.trim())) throw Error('Parakeet requires an absolute model file and Vulkan device');
     realpathSync(model.modelFile);
    } else {
     if(model.runtime!=='sherpa-online-transducer'||!isAbsolute(model.root))throw Error('Absolute model root required');
     const root=realpathSync(model.root);
     for(const key of ['encoder','decoder','joiner','tokens'] as const){
      const path=model.files[key];if(!isAbsolute(path))throw Error('Absolute model files required');
      const rel=relative(root,realpathSync(path));if(rel.startsWith('..')||isAbsolute(rel))throw Error('Model file escapes root');
     }
    }
   }catch(e){throw {code:'model-invalid',message:String(e)} satisfies SpeechError;}
   await request('load',{model});
  },
  async start(input){
   if(active||usedRuns.has(input.runId)||!input.runId||input.runId.length>128)throw error('Run must be unique and capture idle');
   usedRuns.add(input.runId);active=input.runId;revisions.clear();
   try{await request('start',input);}catch(e){active=undefined;throw e;}
  },
  async stop(runId){await request('stop',{runId},()=>{if(active===runId)active=undefined;});},
  onUpdate(fn){updates.add(fn);return()=>{updates.delete(fn);};},
  onActivity(fn){activities.add(fn);return()=>{activities.delete(fn);};},
  onPauseTail(fn){tails.add(fn);return()=>{tails.delete(fn);};},
  onError(fn){errors.add(fn);return()=>{errors.delete(fn);};},
  async close(){
   if(dead)return;
   closing=true;
   try{await request('shutdown',{});}finally{
    child.stdin.end();
    fail(error('Speech port closed'));
   }
  }
 };
}
