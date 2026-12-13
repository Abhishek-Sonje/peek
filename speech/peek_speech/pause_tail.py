"""One local tail transcription for each sustained quiet period."""
from collections import deque
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import sys
import time
import wave

import numpy as np


# Voice Pace already waits for about 450 ms of silence before reporting quiet.
_QUIET_BEFORE_TRANSCRIBE_MS = 150


class PauseRecorder:
    """Opt-in local copy of each pause tail for scoring. Set PEEK_TRACE_DIR to enable."""

    def __init__(self, directory, run_id):
        self.directory = Path(directory)
        self.run_id = run_id

    def audio(self, quiet_ms, samples):
        pcm = np.rint(np.clip(samples, -1, 32767 / 32768) * 32768).astype("<i2")
        name = f"pause-{self.run_id}-{round(quiet_ms)}.wav"
        self._safely(lambda: self._write_wav(name, pcm))

    def text(self, quiet_ms, text, decode_ms):
        row = {"runId": self.run_id, "quietAtMs": quiet_ms, "text": text, "decodeMs": decode_ms}
        self._safely(lambda: self._append(row))

    def _write_wav(self, name, pcm):
        self.directory.mkdir(parents=True, exist_ok=True)
        with wave.open(str(self.directory / name), "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(16000)
            wav.writeframes(pcm.tobytes())

    def _append(self, row):
        self.directory.mkdir(parents=True, exist_ok=True)
        with (self.directory / "decoder.jsonl").open("a", encoding="utf-8") as file:
            file.write(json.dumps(row) + "\n")

    def _safely(self, write):
        # Tracing must never cost a correction.
        try:
            write()
        except OSError as exc:
            print(f"Pause trace failed: {exc}", file=sys.stderr, flush=True)


class PauseTail:
    def __init__(self, transcribe, publish, recorder=None):
        self.transcribe = transcribe
        self.publish = publish
        self.recorder = recorder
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
            if self.recorder is not None and self.snapshot is not None:
                self.recorder.audio(end_ms, self.snapshot)

        if self.job is not None and self.job[1].done():
            quiet, result = self.job
            self.job = None
            if quiet == self.quiet_at_ms:
                self.publish(quiet, result.result())

        if (self.job is None and self.quiet_at_ms is not None and self.snapshot is not None
                and end_ms - self.quiet_at_ms >= _QUIET_BEFORE_TRANSCRIBE_MS):
            self.job = (self.quiet_at_ms, self.pool.submit(self._decode, self.quiet_at_ms, self.snapshot))
            self.snapshot = None

    def _decode(self, quiet_ms, samples):
        started = time.perf_counter()
        text = self.transcribe(samples)
        if self.recorder is not None:
            self.recorder.text(quiet_ms, text, (time.perf_counter() - started) * 1000)
        return text

    def close(self):
        self.pool.shutdown(wait=True, cancel_futures=True)
