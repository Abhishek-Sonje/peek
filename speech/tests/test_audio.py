import numpy as np
import pytest
from peek_speech.audio import BoundedAudioQueue, AudioFailure, StreamResampler

def test_more_than_one_second_is_rejected():
    q=BoundedAudioQueue(16000);q.put(np.zeros(16000,dtype=np.float32),0)
    with pytest.raises(AudioFailure,match="overloaded"):q.put(np.zeros(1,dtype=np.float32),16000)
    assert q.get()[0].size==16000

def test_stream_resampling_preserves_duration():
    r=StreamResampler(48000);out=[]
    for _ in range(10):out.extend(r.process(np.ones(4800,dtype=np.float32)))
    out.extend(r.finish())
    assert abs(len(out)-16000)<=1
