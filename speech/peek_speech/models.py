"""Verified model assets, Silero gate and real Sherpa online decoding."""
from pathlib import Path
import hashlib,json
import numpy as np

class VadGate:
    """512-sample decisions; preserve 200 ms onset history and >=300 ms tail."""
    def __init__(self,detector,max_gain=1.0):
        self.max_gain = max_gain
        self.recent_peak = 0.0
        self.detector=detector;self.pending=np.empty(0,dtype=np.float32)
        self.pre=np.empty(0,dtype=np.float32);self.tail=0
    def feed_events(self,samples):
        self.pending=np.concatenate((self.pending,samples))
        while len(self.pending)>=512:
            block=self.pending[:512];self.pending=self.pending[512:]
            if self.max_gain > 1:
                # Keep peak headroom, and release gain slowly after a loud block.
                peak = float(np.max(np.abs(block)))
                self.recent_peak = max(peak, self.recent_peak * 0.95)
                gain = max(1.0, 0.8 / max(self.recent_peak, 0.8 / self.max_gain))
                block = block * gain
            self.detector.accept_waveform(block)
            speech=self.detector.is_speech_detected()
            while not self.detector.empty():self.detector.pop()
            if speech:
                if self.tail==0 and len(self.pre):yield self.pre
                self.pre=np.empty(0,dtype=np.float32);self.tail=4800
                yield block
            elif self.tail>0:
                yield block;self.tail=max(0,self.tail-512)
                if self.tail==0:
                    # Decoder endpointing needs an explicit boundary even though
                    # long silence is withheld from acoustic input.
                    yield None
                    self.detector.reset()
            else:self.pre=np.concatenate((self.pre,block))[-3200:]
    def feed(self,samples):
        return [event for event in self.feed_events(samples) if event is not None]
    def reset(self):
        self.recent_peak = 0.0
        self.detector.reset();self.pending=np.empty(0,dtype=np.float32)
        self.pre=np.empty(0,dtype=np.float32);self.tail=0

def verify_file(path,entry):
    if not path.is_file() or path.stat().st_size!=entry["bytes"]:raise ValueError(f"Asset size mismatch: {path.name}")
    with path.open("rb") as file:digest=hashlib.file_digest(file,"sha256").hexdigest()
    if digest!=entry["sha256"]:raise ValueError(f"Asset checksum mismatch: {path.name}")

def verified_vad_path(assets):
    path = Path(assets) / "silero_vad.onnx"
    lock = json.loads((Path(assets) / "vad.lock.json").read_text())
    verify_file(path, lock)
    return path

def create_vad(path, silence_seconds=.032):
    import sherpa_onnx
    config = sherpa_onnx.VadModelConfig()
    config.silero_vad.model = str(path)
    config.silero_vad.min_speech_duration = .032
    config.silero_vad.min_silence_duration = silence_seconds
    config.silero_vad.window_size = 512
    config.sample_rate = 16000
    return sherpa_onnx.VoiceActivityDetector(config, buffer_size_in_seconds=30)

def model_ref(model_id,cache_root=None,lock_path=None):
    lock_path=Path(lock_path or Path(__file__).resolve().parents[2]/"tools/models.lock.json")
    lock=json.loads(lock_path.read_text())
    entry=next(x for x in lock["models"] if x["id"]==model_id)
    root=Path(cache_root or lock["developmentRoot"])/entry["directory"]
    if not root.exists():
        raise FileNotFoundError(f"Model cache directory not found: {root}")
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
        vad_path=verified_vad_path(assets)
        # VAD owns segment boundaries. Sherpa endpoints must not split or eat
        # a new onset while waiting for audio that the gate intentionally drops.
        self.recognizer=sherpa_onnx.OnlineRecognizer.from_transducer(**paths,num_threads=threads,sample_rate=16000,feature_dim=80,provider="cpu",enable_endpoint_detection=False)
        # The small English Zipformer loses much of quiet input at the original level.
        # Apply at most 12 dB before both VAD and recognition, with unity gain for loud input.
        max_gain = 10 ** (12 / 20) if model.get("id") == "zipformer-en-20m-int8" else 1.0
        detector = create_vad(vad_path)
        self.gate = VadGate(detector, max_gain=max_gain)
        self.reset()
        warm=self.recognizer.create_stream();warm.accept_waveform(16000,np.zeros(8000,dtype=np.float32))
        while self.recognizer.is_ready(warm):self.recognizer.decode_stream(warm)
    def reset(self):
        self.gate.reset();self.stream=self.recognizer.create_stream();self.segment=0;self.revision=0;self.text="";self.has_audio=False
    def _result(self,end_ms,final=False):
        text=self.recognizer.get_result(self.stream).strip()
        if not text or (text==self.text and not final):return []
        self.text=text;self.revision+=1
        return [{"segmentId":str(self.segment),"revision":self.revision,"text":text,"isFinal":final,"audioEndMs":end_ms}]
    def _finalize(self,end_ms):
        if not self.has_audio:return []
        self.stream.accept_waveform(16000,np.zeros(8000,dtype=np.float32));self.stream.input_finished()
        while self.recognizer.is_ready(self.stream):self.recognizer.decode_stream(self.stream)
        output=self._result(end_ms,True)
        self.segment+=1;self.revision=0;self.text="";self.stream=self.recognizer.create_stream();self.has_audio=False
        return output
    def feed(self,samples,end_ms):
        output=[]
        for event in self.gate.feed_events(samples):
            if event is None:
                output.extend(self._finalize(end_ms));continue
            self.has_audio=True;self.stream.accept_waveform(16000,event)
            while self.recognizer.is_ready(self.stream):self.recognizer.decode_stream(self.stream)
            output.extend(self._result(end_ms))
        return output
    def finish(self,end_ms):
        # Complete any sub-window audio before flushing the decoder exactly once.
        output=[]
        if len(self.gate.pending):
            output.extend(self.feed(np.zeros(512-len(self.gate.pending),dtype=np.float32),end_ms))
        output.extend(self._finalize(end_ms))
        return output

def create_recognizer(model,assets):
    return StreamingRecognizer(model,assets)
