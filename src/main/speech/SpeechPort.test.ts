import { test, expect } from 'vitest';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createSpeechPort, type SpawnWorker } from './SpeechPort';
import type { ModelRef } from '../../shared/speech';
const options={executable:process.execPath,args:[resolve('tests/fixtures/fake-worker.mjs')],assetDirectory:resolve('tools/speech-assets')};
test('matches split response IDs and accepts only newer revisions for the active run',async()=>{
 const port=createSpeechPort(options); const updates:any[]=[];port.onUpdate((u:any)=>updates.push(u));
 try{
 expect(await port.listDevices()).toEqual([{id:'0',name:'fake input',defaultSampleRate:48000}]);
 await port.start({runId:'run-1',deviceId:'0'});
 await new Promise(r=>setTimeout(r,60));
 expect(updates.map(u=>u.text)).toEqual(['HEL','HELLO']);
 await port.stop('run-1'); await expect(port.start({runId:'run-1',deviceId:'0'})).rejects.toMatchObject({code:'worker-exited'});
 }finally{await port.close();}
});
test('real child exit rejects every pending request',async()=>{
 let child:ReturnType<typeof spawn>|undefined;
 const port=createSpeechPort({...options,spawn:((executable,args,options)=>{const spawned=spawn(executable,args,options);child=spawned;return spawned;}) satisfies SpawnWorker});
 // fake load intentionally never replies; use main-owned real files.
 const model:ModelRef={id:'test',root:resolve('tests/fixtures'),runtime:'sherpa-online-transducer',files:{encoder:resolve('tests/fixtures/fake-worker.mjs'),decoder:resolve('tests/fixtures/fake-worker.mjs'),joiner:resolve('tests/fixtures/fake-worker.mjs'),tokens:resolve('tests/fixtures/fake-worker.mjs')}};
 const pending=port.loadModel(model); const assertion=expect(pending).rejects.toMatchObject({code:'worker-exited'});
 child!.kill();await assertion;await port.close();
});
test('refuses relative model paths before sending them to worker',async()=>{
 const port=createSpeechPort(options);
 try{await expect(port.loadModel({id:'bad',root:'.',runtime:'sherpa-online-transducer',files:{encoder:'a',decoder:'b',joiner:'c',tokens:'d'}})).rejects.toMatchObject({code:'model-invalid'});}
 finally{await port.close();}
});
