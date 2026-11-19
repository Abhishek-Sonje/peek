import wave
from pathlib import Path
import numpy as np
import pytest
from peek_speech.models import StreamingRecognizer,model_ref

@pytest.mark.parametrize("model_id",["zipformer-en-20m-int8","nemotron-en-160-int8"])
def test_real_model_finalizes_silence_before_second_utterance(model_id):
    repo=Path(__file__).resolve().parents[2]
    try:ref=model_ref(model_id)
    except FileNotFoundError:pytest.skip("Verified external model cache unavailable")
    with wave.open(str(repo/"tests/fixtures/speech/reading.wav"),"rb") as wav:
        assert wav.getframerate()==16000
        samples=np.frombuffer(wav.readframes(wav.getnframes()),dtype="<i2").astype(np.float32)/32768
    recognizer=StreamingRecognizer(ref,repo/"tools/speech-assets")
    second_start_ms=(len(samples)+80000)/16
    joined=np.concatenate((samples,np.zeros(80000,dtype=np.float32),samples,np.zeros(16000,dtype=np.float32)))
    updates=[]
    for start in range(0,len(joined),320):
        end=min(start+320,len(joined));updates.extend(recognizer.feed(joined[start:end],end/16))
    updates.extend(recognizer.finish(len(joined)/16))
    finals=[u for u in updates if u["isFinal"]]
    assert finals and finals[0]["audioEndMs"]<second_start_ms
    assert len(finals)>=2
    assert finals[0]["segmentId"]!=finals[1]["segmentId"]
    assert finals[0]["text"].split()[:3]==finals[1]["text"].split()[:3]
