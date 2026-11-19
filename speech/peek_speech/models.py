"""Verified model assets, Silero gate and real Sherpa online decoding."""
from pathlib import Path
import hashlib,json
import numpy as np
from .audio import AudioFailure

class VadGate:
    """512-sample decisions; preserve 200 ms onset history and >=300 ms tail."""
    def __init__(self,detector):
        self.detector=detector;self.pending=np.empty(0,dtype=np.float32)
        self.pre=np.empty(0,dtype=np.float32);self.tail=0
    def feed(self,samples):
        self.pending=np.concatenate((self.pending,samples));output=[]
        while len(self.pending)>=512:
            block=self.pending[:512];self.pending=self.pending[512:]
            self.detector.accept_waveform(block)
            speech=self.detector.is_speech_detected()
            while not self.detector.empty():self.detector.pop()
            if speech:
                if self.tail==0 and len(self.pre):output.append(self.pre)
                self.pre=np.empty(0,dtype=np.float32);self.tail=4800
                output.append(block)
            elif self.tail>0:
                output.append(block);self.tail=max(0,self.tail-512)
            else:self.pre=np.concatenate((self.pre,block))[-3200:]
        return output
    def reset(self):
        self.detector.reset();self.pending=np.empty(0,dtype=np.float32)
        self.pre=np.empty(0,dtype=np.float32);self.tail=0

def verify_file(path,entry):
    if not path.is_file() or path.stat().st_size!=entry["bytes"]:raise ValueError(f"Asset size mismatch: {path.name}")
    digest=hashlib.file_digest(path.open("rb"),"sha256").hexdigest()
    if digest!=entry["sha256"]:raise ValueError(f"Asset checksum mismatch: {path.name}")

def model_ref(model_id,cache_root=None,lock_path=None):
    lock_path=Path(lock_path or Path(__file__).resolve().parents[2]/"tools/models.lock.json")
    lock=json.loads(lock_path.read_text())
    entry=next(x for x in lock["models"] if x["id"]==model_id)
    root=Path(cache_root or lock["developmentRoot"])/entry["directory"]
    for asset in entry["files"].values():verify_file(root/asset["name"],asset)
    return {"id":model_id,"root":str(root.resolve()),"files":{k:str((root/v["name"]).resolve()) for k,v in entry["files"].items()},"runtime":"sherpa-online-transducer"}

class StreamingRecognizer:
    def __init__(self,model,assets,threads=2):
        import sherpa_onnx
        root=Path(model["root"])
        if not root.is_absolute() or model["runtime"]!="sherpa-online-transducer":raise ValueError("Invalid model reference")
        paths={}
        for key in ("encoder","decoder","joiner","tokens"):
            path=Path(model["files"][key])
            if not path.is_absolute() or not path.is_file() or not path.resolve().is_relative_to(root.resolve()):raise ValueError(f"Invalid model asset {key}")
            paths[key]=str(path)
        vad_path=Path(assets)/"silero_vad.onnx"
        # Lock is bundled alongside the common VAD, so a corrupt asset fails before native loading.
        vad_lock=json.loads((Path(assets)/"vad.lock.json").read_text())
        verify_file(vad_path,vad_lock)
        self.recognizer=sherpa_onnx.OnlineRecognizer.from_transducer(**paths,num_threads=threads,sample_rate=16000,feature_dim=80,provider="cpu",enable_endpoint_detection=True,rule2_min_trailing_silence=.3,rule3_min_utterance_length=20)
        config=sherpa_onnx.VadModelConfig()
        config.silero_vad.model=str(vad_path);config.silero_vad.min_speech_duration=.032
        config.silero_vad.min_silence_duration=.032;config.silero_vad.window_size=512;config.sample_rate=16000
        self.gate=VadGate(sherpa_onnx.VoiceActivityDetector(config,buffer_size_in_seconds=2))
        self.reset()
        # Warming does not acquire audio.
        warm=self.recognizer.create_stream();warm.accept_waveform(16000,np.zeros(8000,dtype=np.float32))
        while self.recognizer.is_ready(warm):self.recognizer.decode_stream(warm)
    def reset(self):
        self.gate.reset();self.stream=self.recognizer.create_stream();self.segment=0;self.revision=0;self.text="";self.has_audio=False
    def _result(self,end_ms,final=False):
        text=self.recognizer.get_result(self.stream).strip()
        if not text or (text==self.text and not final):return []
        self.text=text;self.revision+=1
        return [{"segmentId":str(self.segment),"revision":self.revision,"text":text,"isFinal":final,"audioEndMs":end_ms}]
    def feed(self,samples,end_ms):
        output=[]
        for block in self.gate.feed(samples):
            self.has_audio=True;self.stream.accept_waveform(16000,block)
            while self.recognizer.is_ready(self.stream):self.recognizer.decode_stream(self.stream)
            output.extend(self._result(end_ms))
            if self.recognizer.is_endpoint(self.stream):
                output.extend(self._result(end_ms,True))
                self.segment+=1;self.revision=0;self.text="";self.stream=self.recognizer.create_stream();self.has_audio=False
        return output
    def finish(self,end_ms):
        if not self.has_audio:return []
        self.stream.accept_waveform(16000,np.zeros(8000,dtype=np.float32));self.stream.input_finished()
        while self.recognizer.is_ready(self.stream):self.recognizer.decode_stream(self.stream)
        return self._result(end_ms,True)

def create_recognizer(model,assets):
    return StreamingRecognizer(model,assets)
