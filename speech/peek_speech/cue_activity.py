"""Report speech and quiet for reader cues while preserving decoder input."""
from .models import create_vad, verified_vad_path


class CueActivity:
    def __init__(self, assets):
        self.detector = create_vad(verified_vad_path(assets), silence_seconds=.45)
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
