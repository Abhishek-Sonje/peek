"""The capture boundary must not open early, leak input, or silently lose audio."""
import wave
from pathlib import Path
import threading
import time
import numpy as np
import pytest
from peek_speech.audio import AudioFailure
from peek_speech import live_reading


class Decoder:
    def __init__(self, state):
        self.state = state
        self.count = 0

    def feed(self, samples, end_ms):
        self.count += len(samples)
        return [{"segmentId": "0", "revision": 1, "text": "hello", "isFinal": False, "audioEndMs": end_ms}]

    def finish(self, end_ms):
        assert self.state["closed"], "Microphone must close before final decode"
        return []


def source(state, chunks, fail_start=False):
    def factory(device, callback):
        state["constructed"] = True
        class Input:
            def start(self):
                if fail_start:
                    raise PermissionError("denied")
                for samples in chunks:
                    callback(samples, 48000)
            def close(self):
                state["closed"] = True
        return Input()
    return factory


def test_cancel_never_constructs_microphone_or_writes_files(tmp_path):
    state = {"closed": False}
    result = live_reading.run_reading(Decoder(state), "1", .02, tmp_path / "audio.wav",
        confirm=lambda: False, microphone_factory=source(state, []))
    assert result is None
    assert "constructed" not in state
    assert list(tmp_path.iterdir()) == []


def test_exact_capture_saved_at_native_rate_and_decode_resampled_after_close(tmp_path):
    state = {"closed": False}
    decoder = Decoder(state)
    result = live_reading.run_reading(decoder, "1", .03, tmp_path / "audio.wav",
        confirm=lambda: True, microphone_factory=source(state, [np.full(960, .25, dtype=np.float32)] * 3))
    assert state["closed"]
    with wave.open(str(tmp_path / "audio.wav"), "rb") as wav:
        assert (wav.getframerate(), wav.getnchannels(), wav.getsampwidth(), wav.getnframes()) == (48000, 1, 2, 1440)
        assert np.frombuffer(wav.readframes(1440), dtype="<i2").tolist() == [8192] * 1440
    assert decoder.count == 480
    assert result["captureDurationSeconds"] == .03
    assert result["maxQueuedAudioMs"] <= 1000
    assert result["acceptedTrackingDelayMs"] is None
    assert result["updates"][0]["receivedAtMs"] >= 0


@pytest.mark.parametrize("chunks,fail_start,error", [
    ([AudioFailure("overloaded", "input overflow")], False, AudioFailure),
    ([np.zeros(48001, dtype=np.float32)], False, AudioFailure),
    ([], True, PermissionError),
])
def test_failure_closes_input_and_does_not_save_partial_audio(tmp_path, chunks, fail_start, error):
    state = {"closed": False}
    with pytest.raises(error):
        live_reading.run_reading(Decoder(state), "1", 2, tmp_path / "audio.wav",
            confirm=lambda: True, microphone_factory=source(state, chunks, fail_start))
    assert state["closed"]
    assert list(tmp_path.iterdir()) == []


def test_decode_failure_also_closes_input(tmp_path):
    state = {"closed": False}
    class Broken(Decoder):
        def feed(self, samples, end_ms):
            raise RuntimeError("decode failed")
    with pytest.raises(RuntimeError, match="decode failed"):
        live_reading.run_reading(Broken(state), "1", .02, tmp_path / "audio.wav",
            confirm=lambda: True, microphone_factory=source(state, [np.zeros(960, dtype=np.float32)]))
    assert state["closed"]
    assert list(tmp_path.iterdir()) == []


def test_keyboard_interrupt_closes_input_and_discards_recording(tmp_path):
    state = {"closed": False}
    class Interrupted(Decoder):
        def feed(self, samples, end_ms):
            raise KeyboardInterrupt()
    with pytest.raises(KeyboardInterrupt):
        live_reading.run_reading(Interrupted(state), "1", .02, tmp_path / "audio.wav",
            confirm=lambda: True, microphone_factory=source(state, [np.zeros(960, dtype=np.float32)]))
    assert state["closed"]
    assert list(tmp_path.iterdir()) == []


def test_existing_audio_is_not_overwritten_or_microphone_opened(tmp_path):
    state = {"closed": False}
    audio = tmp_path / "audio.wav"
    audio.write_bytes(b"existing recording")
    with pytest.raises(FileExistsError):
        live_reading.run_reading(Decoder(state), "1", .02, audio,
            confirm=lambda: True, microphone_factory=source(state, []))
    assert audio.read_bytes() == b"existing recording"
    assert "constructed" not in state


@pytest.mark.parametrize("candidate", ["zipformer", "vosk"])
def test_prerecorded_input_through_real_decoder_without_microphone(tmp_path, candidate):
    from peek_speech.models import StreamingRecognizer, model_ref
    repo = Path(__file__).resolve().parents[2]
    if candidate == "vosk":
        pytest.importorskip("vosk")
        from peek_speech.vosk_reading import VoskReadingRecognizer
        model_path = Path("D:/PeekCache/word-timing/vosk-model-small-en-us-0.15")
        if not model_path.is_dir():
            pytest.skip("Optional local Vosk benchmark model unavailable")
        recognizer = VoskReadingRecognizer(model_path)
    else:
        try:
            ref = model_ref("zipformer-en-20m-int8")
        except FileNotFoundError:
            pytest.skip("Verified external model cache unavailable")
        recognizer = StreamingRecognizer(ref, repo / "tools/speech-assets")
    with wave.open(str(repo / "tests/fixtures/speech/reading.wav"), "rb") as wav:
        raw = wav.readframes(wav.getnframes())
    samples = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768
    state = {"closed": False}

    def replay_factory(device, callback):
        stop = threading.Event()
        def replay():
            began = time.perf_counter()
            for start in range(0, len(samples), 320):
                end = min(start + 320, len(samples))
                if stop.wait(max(0, began + end / 16000 - time.perf_counter())):
                    break
                callback(samples[start:end], 16000)
        thread = threading.Thread(target=replay)
        class Replay:
            def start(self):
                thread.start()
            def close(self):
                stop.set()
                thread.join(timeout=2)
                assert not thread.is_alive()
                state["closed"] = True
        return Replay()

    result = live_reading.run_reading(recognizer, "fixture-only", 6.625, tmp_path / "reading.wav",
        confirm=lambda: True, microphone_factory=replay_factory)
    assert state["closed"]
    assert result["captureDurationSeconds"] == 6.625
    assert any(u["text"] and u["isFinal"] for u in result["updates"])
    with wave.open(str(tmp_path / "reading.wav"), "rb") as wav:
        assert wav.readframes(wav.getnframes()) == raw
