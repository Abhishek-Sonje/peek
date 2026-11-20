"""Optional benchmark-only Vosk recognizer."""
import json

import numpy as np


class VoskReadingRecognizer:
    def __init__(self, model_path):
        from vosk import KaldiRecognizer, Model, SetLogLevel

        SetLogLevel(-1)
        self.model = Model(str(model_path))
        warm = KaldiRecognizer(self.model, 16000)
        warm.AcceptWaveform(bytes(16000))
        self.decoder = KaldiRecognizer(self.model, 16000)
        self.segment = 0
        self.revision = 0
        self.previous = ""

    def _update(self, text, is_final, end_ms):
        if not is_final and text == self.previous:
            return []
        # An empty update clears a conjecture when it disappears.
        had_text = bool(self.previous)
        self.revision += 1
        update = {
            "segmentId": str(self.segment),
            "revision": self.revision,
            "text": text,
            "isFinal": is_final,
            "audioEndMs": end_ms,
        }
        self.previous = "" if is_final else text
        if is_final:
            self.segment += 1
            self.revision = 0
        return [update] if text or had_text else []

    def feed(self, samples, end_ms):
        if not len(samples):
            return []
        pcm = np.rint(np.clip(samples, -1, 32767 / 32768) * 32768).astype("<i2")
        if self.decoder.AcceptWaveform(pcm.tobytes()):
            return self._update(json.loads(self.decoder.Result())["text"], True, end_ms)
        return self._update(json.loads(self.decoder.PartialResult())["partial"], False, end_ms)

    def finish(self, end_ms):
        return self._update(json.loads(self.decoder.FinalResult())["text"], True, end_ms)
