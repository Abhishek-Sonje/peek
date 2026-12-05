import threading
import time
import wave

import numpy as np

from peek_speech.replay_audio import WavReplay


def write_wav(path, frames=90):
    with wave.open(str(path), "wb") as source:
        source.setparams((1, 2, 1000, 0, "NONE", "not compressed"))
        source.writeframes(np.arange(frames, dtype="<i2").tobytes())


def test_opens_only_on_start_and_replays_in_order_at_source_cadence(tmp_path):
    path = tmp_path / "replay.wav"
    end = threading.Event()
    chunks = []
    origins = []
    replay = WavReplay(path, lambda samples, rate: chunks.append((samples, rate, time.perf_counter_ns())),
                       end.set, on_origin=origins.append)
    assert not chunks and not path.exists()
    write_wav(path)
    replay.start()
    assert end.wait(2)
    replay.close()
    assert [len(samples) for samples, _, _ in chunks] == [20, 20, 20, 20, 10]
    assert all(rate == 1000 for _, rate, _ in chunks)
    assert len(origins) == 1
    delivered_frames = 0
    for samples, rate, delivered_at in chunks:
        delivered_frames += len(samples)
        assert delivered_at - origins[0] >= delivered_frames * 1e9 / rate
    np.testing.assert_array_equal(np.concatenate([samples for samples, _, _ in chunks]) * 32768, np.arange(90))
    path.rename(tmp_path / "closed.wav")


def test_stop_cancels_wait_without_emitting_eof(tmp_path):
    path = tmp_path / "replay.wav"
    write_wav(path, 2000)
    first = threading.Event()
    end = threading.Event()
    replay = WavReplay(path, lambda *_: first.set(), end.set)
    replay.start()
    assert first.wait(2)
    replay.close()
    assert not end.is_set()
    assert not replay.thread.is_alive()
    path.rename(tmp_path / "closed.wav")


def test_worker_replay_drains_and_finalizes_before_eof_without_microphone(tmp_path):
    import io
    import json

    from peek_speech.worker import run_worker

    path = tmp_path / "replay.wav"
    write_wav(path)
    end = threading.Event()
    rows = []
    tapped = []

    class Output(io.StringIO):
        def write(self, line):
            row = json.loads(line)
            rows.append(row)
            if row.get("event") == "replay-ended":
                end.set()
            return super().write(line)

    class Input:
        def __init__(self):
            self.commands = iter([
                ("load", {"model": {}}),
                ("start", {"runId": "r", "deviceId": "default"}),
                ("stop", {"runId": "r"}),
                ("shutdown", {}),
            ])

        def readline(self, size):
            method, params = next(self.commands)
            if method == "stop":
                assert end.wait(2)
            return (json.dumps({"v": 1, "id": method, "method": method, "params": params}) + "\n").encode()

    class Decoder:
        def reset(self):
            self.frames = 0

        def feed(self, samples, end_ms):
            self.frames += len(samples)
            return []

        def finish(self, end_ms):
            assert self.frames == 90 * 16
            return [{"segmentId": "1", "revision": 1, "text": "end of example",
                     "audioEndMs": end_ms, "isFinal": True}]

    def microphone(*args):
        raise AssertionError("Replay must never instantiate the microphone")

    def tap(samples, rate, end_frame):
        tapped.append((samples.copy(), rate, end_frame))

    assert run_worker(Input(), Output(), microphone, lambda *_: Decoder(), replay_path=path, replay_tap=tap) == 0
    assert [end_frame for _, _, end_frame in tapped] == [20, 40, 60, 80, 90]
    np.testing.assert_array_equal(np.concatenate([samples for samples, _, _ in tapped]) * 32768, np.arange(90))
    assert [row.get("event") for row in rows if "event" in row] == ["speech", "replay-ended"]
    assert all(row["ok"] for row in rows if "id" in row)
    stats = next(row["data"] for row in rows if row.get("event") == "replay-ended")
    assert stats["audioEndMs"] == 90 and 0 < stats["peakQueueMs"] <= 1000
    path.rename(tmp_path / "closed.wav")
