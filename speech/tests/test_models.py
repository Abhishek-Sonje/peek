import numpy as np
import pytest
from peek_speech.models import VadGate, model_ref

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


def test_quiet_input_gain_reaches_detector_and_decoder_without_clipping():
    gate = VadGate(Detector(), max_gain=4)
    quiet = np.full(512, 0.14, dtype=np.float32)
    assert VadGate(Detector()).feed(quiet) == []
    assert gate.feed(np.zeros(512, dtype=np.float32)) == []
    preroll, speech = gate.feed(quiet)
    np.testing.assert_array_equal(preroll, np.zeros(512, dtype=np.float32))
    np.testing.assert_allclose(speech, 0.56)
    np.testing.assert_allclose(quiet, 0.14)

    loud = np.full(512, 0.95, dtype=np.float32)
    np.testing.assert_array_equal(gate.feed(loud)[0], loud)
    assert np.max(gate.feed(quiet)[0]) < 0.2

    gate.reset()
    np.testing.assert_allclose(gate.feed(quiet)[0], 0.56)


def test_absent_model_cache_is_distinct_from_incomplete_cache(tmp_path):
    with pytest.raises(FileNotFoundError):
        model_ref("zipformer-en-20m-int8", cache_root=tmp_path)

    (tmp_path / "sherpa-onnx-streaming-zipformer-en-20M-2023-02-17").mkdir()
    with pytest.raises(ValueError, match="Asset size mismatch"):
        model_ref("zipformer-en-20m-int8", cache_root=tmp_path)
