import numpy as np
from peek_speech.models import VadGate

class Detector:
    def __init__(self):self.speech=False
    def accept_waveform(self,samples):self.speech=bool(np.max(samples)>.5)
    def is_speech_detected(self):return self.speech
    def empty(self):return True
    def reset(self):pass

def test_silence_emits_no_audio_and_onset_keeps_200ms_preroll():
    gate=VadGate(Detector())
    assert gate.feed(np.zeros(3200,dtype=np.float32))==[]
    chunks=gate.feed(np.ones(896,dtype=np.float32))
    joined=np.concatenate(chunks)
    assert len(joined)>=3200+512
    assert np.all(joined[:3200]==0)

def test_trailing_silence_is_bounded_then_gate_closes():
    gate=VadGate(Detector());gate.feed(np.ones(512,dtype=np.float32))
    chunks=gate.feed(np.zeros(16000,dtype=np.float32))
    assert 4800<=sum(len(x) for x in chunks)<=5312
    assert gate.feed(np.zeros(16000,dtype=np.float32))==[]
