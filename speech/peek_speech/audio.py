"""Transient microphone buffers. This module never writes audio to disk."""
from collections import deque
import threading
import numpy as np
import soxr

class AudioFailure(Exception):
    def __init__(self,code,message):
        self.code=code
        super().__init__(f"{code}: {message}")

class BoundedAudioQueue:
    def __init__(self,rate):
        self.rate=rate;self.samples=0;self.peak=0;self.items=deque();self.condition=threading.Condition()
    def put(self,samples,end_sample):
        with self.condition:
            if self.samples+len(samples)>self.rate:raise AudioFailure("overloaded","Queued audio exceeds one second")
            self.items.append((samples,end_sample));self.samples+=len(samples);self.peak=max(self.peak,self.samples);self.condition.notify()
    def get(self,timeout=.05):
        with self.condition:
            if not self.items:self.condition.wait(timeout)
            if not self.items:return None
            item=self.items.popleft();self.samples-=len(item[0]);return item
    def empty(self):
        with self.condition:return not self.items

class StreamResampler:
    def __init__(self,rate):
        self.rate=rate
        self.stream=soxr.ResampleStream(rate,16000,1,dtype="float32") if rate!=16000 else None
    def process(self,samples):
        return self.stream.resample_chunk(samples) if self.stream else samples
    def finish(self):
        return self.stream.resample_chunk(np.empty(0,dtype=np.float32),last=True) if self.stream else np.empty(0,dtype=np.float32)

def list_devices():
    import sounddevice as sd
    return [{"id":str(i),"name":d["name"],"defaultSampleRate":d["default_samplerate"]}
            for i,d in enumerate(sd.query_devices()) if d["max_input_channels"]>0]

def classify_audio_error(error):
    if isinstance(error,AudioFailure):return error
    text=str(error).lower()
    code="permission-denied" if isinstance(error,PermissionError) or any(t in text for t in ("permission","access denied","not permitted")) else "device-unavailable"
    return AudioFailure(code,str(error))

class Microphone:
    def __init__(self,device_id,callback):
        import sounddevice as sd
        self.stream=None
        try:
            device=None if device_id=="default" else int(device_id);info=sd.query_devices(device,"input");rate=int(info["default_samplerate"])
            def on_audio(indata,frames,time_info,status):
                if status:callback(classify_audio_error(AudioFailure("overloaded",str(status))),rate)
                else:callback(indata[:,0].copy(),rate)
            self.stream=sd.InputStream(device=device,channels=1,dtype="float32",samplerate=rate,blocksize=max(1,rate//50),callback=on_audio)
        except Exception as exc:raise classify_audio_error(exc) from exc
    def start(self):
        try:self.stream.start()
        except Exception as exc:raise classify_audio_error(exc) from exc
    def close(self):
        if self.stream is not None:
            try:self.stream.stop()
            finally:self.stream.close();self.stream=None
