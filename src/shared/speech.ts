export interface SpeechUpdate {v:1;runId:string;segmentId:string;revision:number;text:string;isFinal:boolean;audioEndMs:number;producedAtMs:number}
export interface SpeechActivity {runId:string;speaking:boolean;audioEndMs:number}
export interface PauseTail {runId:string;quietAtMs:number;text:string}
export type ModelRef = SherpaModelRef | ParakeetModelRef;
export interface ParakeetModelRef {id:string;runtime:'parakeet-vulkan-replay' | 'parakeet-vulkan-live';modelFile:string;deviceName?:string}
export interface SherpaModelRef {id:string;root:string;files:{encoder:string;decoder:string;joiner:string;tokens:string};runtime:'sherpa-online-transducer'}
export interface DeviceInfo {id:string;name:string;defaultSampleRate:number}
export interface SpeechError {runId?:string;code:'device-unavailable'|'permission-denied'|'overloaded'|'vulkan-unavailable'|'runtime-unavailable'|'model-invalid'|'worker-exited';message:string}
export interface SpeechPort {
 listDevices():Promise<DeviceInfo[]>; loadModel(model:ModelRef):Promise<void>;
 start(input:{runId:string;deviceId:string;mode?:'voice-pace'}):Promise<void>; stop(runId:string):Promise<void>;
 onUpdate(fn:(update:SpeechUpdate)=>void):()=>void; onError(fn:(error:SpeechError)=>void):()=>void; close():Promise<void>;
 onActivity?(fn:(activity:SpeechActivity)=>void):()=>void;
 onPauseTail?(fn:(tail:PauseTail)=>void):()=>void;
}
