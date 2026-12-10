import io,json,time,threading
import sys
import wave
from pathlib import Path

import numpy as np
import pytest
from peek_speech import worker
from peek_speech.worker import run_worker
from peek_speech.audio import AudioFailure

class Audio:
    def __init__(self,cb):self.cb=cb;self.closed=False
    def start(self):
        self.cb(np.ones(1600,dtype=np.float32),16000)
    def close(self):self.closed=True

class Recognizer:
    def __init__(self):self.revision=0
    def feed(self,samples,end_ms):
        self.revision+=1
        return [{"segmentId":"0","revision":self.revision,"text":"hello" if self.revision==1 else "hello world","isFinal":False,"audioEndMs":end_ms}]
    def finish(self,end_ms):return [{"segmentId":"0","revision":99,"text":"hello world","isFinal":True,"audioEndMs":end_ms}]
    def reset(self):pass

class Commands:
    def __init__(self,rows,audio):self.rows=iter(rows);self.audio=audio
    def readline(self,size=-1):
        try:
            row=next(self.rows)
            if row.get("method")=="stop":
                time.sleep(.04)
            return (json.dumps(row)+"\n").encode()
        except StopIteration:return b''

def request(method,id,params=None):return dict(v=1,id=id,method=method,params=params or {})
def execute(rows,factory=None):
    output=io.StringIO();audios=[]
    def audio_factory(device,callback):
        a=Audio(callback);audios.append(a);return a
    run_worker(Commands(rows,audios),output,factory or audio_factory,lambda model,assets:Recognizer())
    return [json.loads(x) for x in output.getvalue().splitlines()],audios

def test_stop_closes_capture_before_ack_and_no_update_after_ack(tmp_path,monkeypatch):
    monkeypatch.chdir(tmp_path)
    rows,audios=execute([request("load","l",{"model":{}}),request("start","a",{"runId":"r","deviceId":"0"}),request("stop","s",{"runId":"r"})])
    stop_index=next(i for i,x in enumerate(rows) if x.get("id")=="s")
    assert rows[stop_index]["ok"] is True and audios[0].closed
    assert not [x for x in rows[stop_index+1:] if x.get("event")=="speech"]
    assert any(x.get("event")=="speech" for x in rows[:stop_index])
    assert list(tmp_path.iterdir())==[]

def test_load_never_opens_microphone():
    rows,audios=execute([request("load","l",{"model":{}})])
    assert rows[0]["ok"] is True and audios==[]

def test_pause_and_close_release_input_at_each_stop_acknowledgment():
    captures = []
    observed = []

    def audio_factory(device, callback):
        assert all(capture.closed for capture in captures)
        capture = Audio(callback)
        captures.append(capture)
        return capture

    class Output(io.StringIO):
        def write(self, line):
            row = json.loads(line)
            if row.get("id") in {"load", "pause", "close", "shutdown"}:
                observed.append((row["id"], row["ok"], tuple(capture.closed for capture in captures)))
            return super().write(line)

    commands = [
        request("load", "load", {"model": {}}),
        request("start", "start", {"runId": "first", "deviceId": "0"}),
        request("stop", "pause", {"runId": "first"}),
        request("start", "resume", {"runId": "second", "deviceId": "0"}),
        request("stop", "close", {"runId": "second"}),
        request("shutdown", "shutdown"),
    ]
    source = io.BytesIO("".join(json.dumps(command) + "\n" for command in commands).encode())
    assert run_worker(source, Output(), audio_factory, lambda *_: Recognizer()) == 0
    assert observed == [
        ("load", True, ()),
        ("pause", True, (True,)),
        ("close", True, (True, True)),
        ("shutdown", True, (True, True)),
    ]

@pytest.mark.parametrize("code",["device-unavailable","permission-denied","overloaded"])
def test_microphone_error_is_structured(code):
    def fail(device,cb):raise AudioFailure(code,"test")
    rows,_=execute([request("load","l",{"model":{}}),request("start","s",{"runId":"r","deviceId":"0"})],fail)
    assert rows[-1]["error"]["code"]==code

def test_eof_closes_capture():
    _,audios=execute([request("load","l",{"model":{}}),request("start","s",{"runId":"r","deviceId":"0"})])
    assert audios[0].closed

def test_second_start_cannot_replace_live_microphone():
    rows,audios=execute([request("load","l",{"model":{}}),request("start","s",{"runId":"r","deviceId":"0"}),request("start","bad",{"runId":"r2","deviceId":"0"})])
    assert next(x for x in rows if x.get("id")=="bad")["ok"] is False
    assert len(audios)==1 and audios[0].closed


def test_fast_activity_can_report_quiet_while_recognition_is_blocked():
    quiet_sent = threading.Event()
    received = []

    class Output(io.StringIO):
        def write(self, line):
            row = json.loads(line)
            if row.get("event") == "speech-activity" and not row["data"]["speaking"]:
                quiet_sent.set()
            return super().write(line)

    class SpeechThenQuiet:
        def __init__(self, callback):
            self.callback = callback

        def start(self):
            self.callback(np.ones(320, dtype=np.float32), 16000)
            self.callback(np.zeros(320, dtype=np.float32), 16000)

        def close(self):
            pass

    class Detector:
        def reset(self):
            pass

        def observe(self, samples):
            return bool(samples[0])

    class WaitingRecognizer(Recognizer):
        def feed(self, samples, end_ms):
            assert quiet_sent.wait(2)
            received.append((bool(samples[0]), end_ms))
            return super().feed(samples, end_ms)

    output = Output()
    commands = [
        request("load", "load", {"model": {}}),
        request("start", "start", {"runId": "first", "deviceId": "0"}),
        request("stop", "pause", {"runId": "first"}),
    ]
    assert run_worker(Commands(commands, []), output, lambda _, callback: SpeechThenQuiet(callback),
                      lambda *_: WaitingRecognizer(), activity_factory=lambda _: Detector(), fast_activity=True) == 0
    events = [row for row in map(json.loads, output.getvalue().splitlines()) if "event" in row]
    assert [(row["event"], row["data"]["audioEndMs"]) for row in events[:2]] == [
        ("speech-activity", 20), ("speech-activity", 40),
    ]
    assert received == [(True, 20), (False, 40)]


def test_voice_pace_bridges_short_gap_and_stops_on_long_pause(monkeypatch):
    repo = Path(__file__).resolve().parents[2]
    assets = repo / "tools/speech-assets"
    if not (assets / "silero_vad.onnx").is_file():
        pytest.skip("Verified VAD asset unavailable")

    samples_per_ms = 16
    frame_samples = 20 * samples_per_ms
    lead_ms, speech_ms, short_gap_ms, long_gap_ms = 200, 700, 320, 800

    def silence(ms):
        return np.zeros(ms * samples_per_ms, dtype=np.float32)

    # Use the same 700 ms speech excerpt on both sides of each inserted gap.
    with wave.open(str(repo / "tests/fixtures/speech/reading.wav"), "rb") as source:
        source.setpos(540 * samples_per_ms)
        speech = np.frombuffer(source.readframes(speech_ms * samples_per_ms), dtype="<i2").astype(np.float32) / 32768
    samples = np.concatenate((
        silence(lead_ms), speech, silence(short_gap_ms), speech, silence(long_gap_ms), speech,
    ))
    long_pause_start_ms = lead_ms + 2 * speech_ms + short_gap_ms
    long_pause_end_ms = long_pause_start_ms + long_gap_ms
    events = []

    def replay(_stdin, _stdout, _audio, _recognizer, assets_dir, _replay, activity_factory, **options):
        assert options["voice_pace"]
        detector = activity_factory(assets_dir)
        for start in range(0, len(samples), frame_samples):
            end = start + frame_samples
            speaking = detector.observe(samples[start:end])
            if speaking is not None:
                events.append((speaking, end // samples_per_ms))
        return 0

    monkeypatch.setattr(worker, "run_worker", replay)
    monkeypatch.setattr(sys, "argv", ["peek-speech", "--voice-pace", "--assets-dir", str(assets)])
    assert worker.main() == 0
    assert [speaking for speaking, _ in events] == [True, False, True]
    assert long_pause_start_ms < events[1][1] < long_pause_end_ms
    assert events[2][1] >= long_pause_end_ms
