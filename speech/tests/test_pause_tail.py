from threading import Event

import numpy as np

from peek_speech.pause_tail import PauseTail


SAMPLES = np.ones(320, dtype=np.float32)


def test_brief_gap_does_not_start_transcription():
    calls = []
    tail = PauseTail(lambda samples: calls.append(samples), lambda *_: None)
    try:
        tail.activity(True, 20)
        tail.feed(SAMPLES, 20)
        tail.activity(False, 60)
        tail.feed(SAMPLES, 60)
        tail.feed(SAMPLES, 380)
        tail.activity(True, 400)
        tail.feed(SAMPLES, 400)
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
        tail.feed(np.zeros_like(SAMPLES), 800)
        assert tail.job is None

        tail.feed(np.zeros_like(SAMPLES), 820)
        assert tail.job is not None
        tail.job[1].result(timeout=2)

        tail.feed(np.zeros_like(SAMPLES), 1100)
        tail.activity(True, 1340)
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
        tail.feed(np.zeros_like(SAMPLES), 400)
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
