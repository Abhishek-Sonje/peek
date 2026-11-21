"""Explicit, interruptible PCM16 WAV input for the existing speech worker."""
import threading
import time
import wave

import numpy as np

from .audio import AudioFailure


class WavReplay:
    def __init__(self, path, callback, on_eof):
        self.path = path
        self.callback = callback
        self.on_eof = on_eof
        self.cancelled = threading.Event()
        self.thread = None

    def start(self):
        try:
            source = wave.open(str(self.path), "rb")
        except (OSError, EOFError, wave.Error) as exc:
            raise AudioFailure("device-unavailable", "Could not open replay WAV") from exc
        if source.getsampwidth() != 2 or source.getcomptype() != "NONE":
            source.close()
            raise AudioFailure("device-unavailable", "Replay requires PCM16 WAV")
        self.thread = threading.Thread(target=self._feed, args=(source,), name="peek-replay", daemon=True)
        try:
            self.thread.start()
        except Exception:
            source.close()
            self.thread = None
            raise

    def _feed(self, source):
        try:
            with source:
                rate = source.getframerate()
                channels = source.getnchannels()
                expected = source.getnframes()
                origin = time.monotonic()
                frames = 0
                while not self.cancelled.is_set():
                    pcm = source.readframes(max(1, rate // 50))
                    if not pcm:
                        if frames != expected:
                            raise ValueError("Truncated WAV")
                        break
                    samples = np.frombuffer(pcm, dtype="<i2").reshape(-1, channels)
                    mono = samples.mean(axis=1, dtype=np.float32) / 32768
                    frames += len(mono)
                    if self.cancelled.wait(max(0, origin + frames / rate - time.monotonic())):
                        return
                    self.callback(mono, rate)
            if not self.cancelled.is_set():
                self.on_eof()
        except (OSError, EOFError, ValueError, wave.Error):
            self.callback(AudioFailure("device-unavailable", "Could not read replay WAV"), 0)

    def close(self):
        self.cancelled.set()
        if self.thread:
            self.thread.join()
