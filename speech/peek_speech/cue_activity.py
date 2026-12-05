"""Report speech and quiet for reader cues while preserving decoder input."""
from queue import Empty, Full, Queue
from threading import Event, Thread

from .audio import AudioFailure, StreamResampler
from .models import create_vad, verified_vad_path


class CueActivity:
    def __init__(self, assets, *, silence_seconds=.45):
        self.detector = create_vad(verified_vad_path(assets), silence_seconds=silence_seconds)
        self.speaking = False

    def reset(self):
        self.detector.reset()
        self.speaking = False

    def observe(self, samples):
        if not len(samples):
            return None
        self.detector.accept_waveform(samples)
        speaking = self.detector.is_speech_detected()
        while not self.detector.empty():
            self.detector.pop()
        if speaking == self.speaking:
            return None
        self.speaking = speaking
        return speaking


class CaptureActivity:
    """Detect pauses ahead of the decoder without blocking the audio callback."""

    def __init__(self, detector, report, fail, on_samples=None):
        self.detector = detector
        self.report = report
        self.fail = fail
        self.on_samples = on_samples
        self.pending = Queue(maxsize=50)
        self.done = Event()
        self.thread = Thread(target=self.run, name="peek-activity", daemon=True)
        self.thread.start()

    def put(self, samples, rate, end_sample):
        try:
            self.pending.put_nowait((samples, rate, end_sample))
        except Full as exc:
            raise AudioFailure("overloaded", "Speech activity fell behind the audio input") from exc

    def run(self):
        resampler = None
        try:
            while True:
                try:
                    samples, rate, end_sample = self.pending.get(timeout=.02)
                except Empty:
                    if self.done.is_set():
                        return
                    continue
                if resampler is None:
                    resampler = StreamResampler(rate)
                converted = resampler.process(samples)
                end_ms = end_sample / rate * 1000
                speaking = self.detector.observe(converted)
                if speaking is not None:
                    self.report(speaking, end_ms)
                if self.on_samples is not None:
                    self.on_samples(converted, end_ms)
        except Exception as exc:
            self.fail(exc)

    def close(self):
        self.done.set()
        self.thread.join()
