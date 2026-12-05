"""Private replay-only worker for the known-script comparison."""
import argparse
from contextlib import ExitStack
import json
from pathlib import Path
import re
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "speech"))
from peek_speech.parakeet_reading import MODEL_ID, ParakeetReadingRecognizer
from peek_speech.worker import run_worker


class ScriptMatcher:
    """Restricted speech decoding with an unknown path and a local exact-match gate."""

    def __init__(self, path, source):
        from vosk import KaldiRecognizer, Model, SetLogLevel

        SetLogLevel(-1)
        self.model = Model(str(path))
        self.words = re.findall(r"[a-z]+(?:'[a-z]+)*", source.lower())
        unavailable = [word for word in set(self.words) if self.model.vosk_model_find_word(word) < 0]
        if unavailable or self.model.vosk_model_find_word("[unk]") < 0:
            raise ValueError(f"Grammar vocabulary unavailable: {sorted(unavailable)}")
        # Vosk builds a bigram graph. The local gate below limits which paths
        # can move the cursor, since the decoder graph covers the entire script.
        phrases = sorted({" ".join(self.words[i:i + 3]) for i in range(len(self.words))})
        self.decoder = KaldiRecognizer(self.model, 16000, json.dumps([*phrases, "[unk]"]))
        self.decoder.SetWords(True)
        self.decoder.SetPartialWords(True)
        self.reset()

    def reset(self):
        self.decoder.Reset()
        self.position = -1
        self.evidence_end_ms = -1
        self.candidate = None
        self.revision = 0

    def feed(self, samples, audio_ms):
        if not len(samples):
            return []
        pcm = np.rint(np.clip(samples * 4, -1, 32767 / 32768) * 32768).astype("<i2")
        endpoint = self.decoder.AcceptWaveform(pcm.tobytes())
        result = json.loads(self.decoder.Result() if endpoint else self.decoder.PartialResult())
        heard = result.get("result" if endpoint else "partial_result", [])
        proof = self.match(heard, audio_ms, endpoint)
        if proof is None:
            return []
        self.revision += 1
        return [{"segmentId": "script", "revision": self.revision, "text": json.dumps(proof),
                 "isFinal": False, "audioEndMs": audio_ms}]

    def match(self, heard, audio_ms, endpoint):
        # Unknown, ambiguous, unconfident, or stale evidence leaves the cursor
        # where it was. No elapsed-time rule alone can advance it.
        matches = []
        for end in range(max(1, len(heard) - 5), len(heard)):
            pair = heard[end - 1:end + 1]
            evidence_start = round(pair[-1]["start"] * 1000)
            evidence_end = round(pair[-1]["end"] * 1000)
            confidence = min(word["conf"] for word in pair)
            if (confidence < .85 or evidence_start >= evidence_end or evidence_end <= self.evidence_end_ms + 30 or
                    evidence_start < self.evidence_end_ms - 90 or evidence_end > audio_ms):
                continue
            recent = [word["word"] for word in pair]
            positions = [i for i in range(max(1, self.position + 1), min(len(self.words), self.position + 9))
                         if self.words[i - 1:i + 1] == recent]
            if len(positions) == 1:
                matches.append((positions[0], evidence_start, evidence_end, confidence))
        if not matches:
            self.candidate = None
            return None
        index, start, end, confidence = max(matches, key=lambda match: (match[2], match[0]))
        previous = self.candidate
        if not previous or previous[0] != index or abs(previous[1] - end) > 60:
            self.candidate = (index, end, audio_ms)
        if not endpoint and audio_ms - self.candidate[2] < 60:
            return None
        self.position, self.evidence_end_ms = index, end
        self.candidate = None
        return {"position": index + 1, "evidenceStartMs": start, "evidenceEndMs": end,
                "confidence": confidence, "endpoint": bool(endpoint)}

    def finish(self, audio_ms):
        # A file EOF has no equivalent while someone is reading live.
        return []


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("engine", choices=("current", "matcher"))
    parser.add_argument("--replay", required=True, type=Path)
    parser.add_argument("--script", required=True, type=Path)
    parser.add_argument("--vosk-model", required=True, type=Path)
    parser.add_argument("--assets-dir", required=True, type=Path)
    args = parser.parse_args()
    with ExitStack() as resources:
        def load(model, _assets):
            if args.engine == "matcher":
                return ScriptMatcher(args.vosk_model, args.script.read_text(encoding="utf-8"))
            if model.get("runtime") != "parakeet-vulkan-replay" or model.get("id") != MODEL_ID:
                raise ValueError("The comparison requires the current Windows Parakeet model")
            return ParakeetReadingRecognizer(Path(model["modelFile"]), model["deviceName"], resources)

        return run_worker(sys.stdin.buffer, sys.stdout, None, load, args.assets_dir, args.replay,
                          replay_origin=lambda ns: print(f"PEEK_REPLAY_ORIGIN_NS={ns}", file=sys.stderr, flush=True))


if __name__ == "__main__":
    raise SystemExit(main())
