"""One local tail transcription for each sustained quiet period."""
from collections import deque
from concurrent.futures import ThreadPoolExecutor

import numpy as np


# Voice Pace already waits for about 450 ms of silence before reporting quiet.
_QUIET_BEFORE_TRANSCRIBE_MS = 150


class PauseTail:
    def __init__(self, transcribe, publish):
        self.transcribe = transcribe
        self.publish = publish
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="peek-pause-tail")
        self.audio = deque()
        self.frames = 0
        self.speech_start_ms = None
        self.quiet_at_ms = None
        self.snapshot = None
        self.job = None
        self.max_frames = 4 * 16000

    def activity(self, speaking, end_ms):
        if speaking:
            self.speech_start_ms = end_ms
            self.quiet_at_ms = None
            self.snapshot = None
        elif self.speech_start_ms is not None:
            self.quiet_at_ms = end_ms

    def feed(self, samples, end_ms):
        if len(samples):
            self.audio.append(samples)
            self.frames += len(samples)
            while self.frames - len(self.audio[0]) >= self.max_frames:
                self.frames -= len(self.audio.popleft())
        if self.quiet_at_ms == end_ms:
            # Include the small VAD hangover. Extra silence used to decide
            # whether a pause is sustained never enters the decoder.
            self.snapshot = np.concatenate(tuple(self.audio))[-self.max_frames:] if self.frames else None

        if self.job is not None and self.job[1].done():
            quiet, result = self.job
            self.job = None
            if quiet == self.quiet_at_ms:
                self.publish(quiet, result.result())

        if (self.job is None and self.quiet_at_ms is not None and self.snapshot is not None
                and end_ms - self.quiet_at_ms >= _QUIET_BEFORE_TRANSCRIBE_MS):
            self.job = (self.quiet_at_ms, self.pool.submit(self.transcribe, self.snapshot))
            self.snapshot = None

    def close(self):
        self.pool.shutdown(wait=True, cancel_futures=True)
