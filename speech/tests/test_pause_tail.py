import json
from threading import Event
import wave

import numpy as np

from peek_speech.pause_tail import PauseRecorder, PauseTail


SAMPLES = np.ones(320, dtype=np.float32)


def test_brief_gap_does_not_start_transcription():
    calls = []
    tail = PauseTail(lambda samples: calls.append(samples), lambda *_: None)
    try:
        tail.activity(True, 20)
        tail.feed(SAMPLES, 20)
        tail.activity(False, 60)
        tail.feed(SAMPLES, 60)
        tail.feed(SAMPLES, 180)
        tail.activity(True, 200)
        tail.feed(SAMPLES, 200)
    finally:
        tail.close()
    assert not calls


def test_tail_publishes_last_word_before_speech_resumes():
    published = []
    tail = PauseTail(lambda _samples: "we open the red door", lambda *result: published.append(result))
    try:
        tail.activity(True, 20)
        tail.feed(SAMPLES, 20)
        tail.activity(False, 460)
        tail.feed(SAMPLES, 460)
        tail.feed(np.zeros_like(SAMPLES), 600)
        assert tail.job is None

        tail.feed(np.zeros_like(SAMPLES), 620)
        assert tail.job is not None
        tail.job[1].result(timeout=2)

        tail.feed(np.zeros_like(SAMPLES), 850)
        tail.activity(True, 920)
        assert published == [(460, "we open the red door")]
    finally:
        tail.close()


def test_one_tail_uses_pre_pause_audio_and_drops_a_result_after_resumed_speech():
    began, release = Event(), Event()
    calls, published = [], []

    def transcribe(samples):
        calls.append(samples)
        began.set()
        assert release.wait(2)
        return "the red door"

    tail = PauseTail(transcribe, lambda *result: published.append(result))
    try:
        tail.activity(True, 20)
        tail.feed(SAMPLES, 20)
        tail.activity(False, 40)
        tail.feed(SAMPLES, 40)
        tail.feed(np.zeros_like(SAMPLES), 200)
        assert began.wait(2)
        tail.activity(True, 700)
        release.set()
        tail.job[1].result(timeout=2)
        tail.feed(SAMPLES, 720)
        assert len(calls) == 1
        assert np.array_equal(calls[0], np.ones(640, dtype=np.float32))
        assert not published
    finally:
        release.set()
        tail.close()


def test_an_enabled_recorder_keeps_the_audio_and_text_even_when_the_result_is_stale(tmp_path):
    began, release = Event(), Event()
    published = []

    def transcribe(_samples):
        began.set()
        assert release.wait(2)
        return "the red door"

    tail = PauseTail(transcribe, lambda *result: published.append(result), PauseRecorder(tmp_path, "run"))
    try:
        tail.activity(True, 20)
        tail.feed(SAMPLES, 20)
        tail.activity(False, 40)
        tail.feed(SAMPLES, 40)
        tail.feed(np.zeros_like(SAMPLES), 200)
        assert began.wait(2)
        tail.activity(True, 700)
        release.set()
        tail.job[1].result(timeout=2)
        tail.feed(SAMPLES, 720)
    finally:
        release.set()
        tail.close()
    assert not published
    with wave.open(str(tmp_path / "pause-run-40.wav")) as saved:
        assert (saved.getframerate(), saved.getnframes()) == (16000, 640)
    row = json.loads((tmp_path / "decoder.jsonl").read_text())
    assert (row["runId"], row["quietAtMs"], row["text"]) == ("run", 40, "the red door")
