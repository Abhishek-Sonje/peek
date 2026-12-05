"""Replay-only Zipformer fragment probe alongside the unchanged Parakeet decoder."""
import argparse
from contextlib import ExitStack
import json
from pathlib import Path
from queue import Empty, Queue
import sys
from threading import Event, Thread
import time

import numpy as np
import sherpa_onnx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "speech"))
from peek_speech.audio import StreamResampler
from peek_speech.models import model_ref
from peek_speech.parakeet_reading import MODEL_ID, ParakeetReadingRecognizer
from peek_speech.worker import run_worker


class WordFragmentProbe:
    def __init__(self, cache):
        model = model_ref("zipformer-en-20m-int8", cache / "models")
        self.model = sherpa_onnx.OnlineRecognizer.from_transducer(
            **model["files"], num_threads=2, decoding_method="modified_beam_search",
            max_active_paths=4, enable_endpoint_detection=False,
        )
        warm = self.model.create_stream()
        warm.accept_waveform(16000, np.zeros(16000, dtype=np.float32))
        while self.model.is_ready(warm):
            self.model.decode_stream(warm)

    def open(self, origin_ns):
        self.origin_ns = origin_ns
        self.queue = Queue(maxsize=50)
        self.done = Event()
        self.failure = None
        self.peak_ms = 0
        self.thread = Thread(target=self.read, name="peek-prefix-replay", daemon=True)
        self.thread.start()
        print(f"PEEK_REPLAY_ORIGIN_NS={origin_ns}", file=sys.stderr, flush=True)

    def put(self, samples, rate, end_frame):
        if self.failure is None:
            self.queue.put_nowait((samples, rate, end_frame))
            self.peak_ms = max(self.peak_ms, self.queue.qsize() * 1000 * len(samples) / rate)

    @staticmethod
    def report(label, row):
        print(f"{label}={json.dumps(row, separators=(',', ':'))}", file=sys.stderr, flush=True)

    def read(self):
        stream = self.model.create_stream()
        resampler = None
        previous = None
        step = 0
        try:
            while True:
                try:
                    samples, rate, end_frame = self.queue.get(timeout=.02)
                except Empty:
                    if self.done.is_set():
                        break
                    continue
                if resampler is None:
                    resampler = StreamResampler(rate)
                stream.accept_waveform(16000, np.clip(resampler.process(samples) * 4, -1, 1))
                audio_ms = end_frame * 1000 / rate
                while self.model.is_ready(stream):
                    began_ns = time.perf_counter_ns()
                    self.model.decode_stream(stream)
                    result = self.model.get_result_all(stream)
                    step += 1
                    if step == 1:
                        self.report("PREFIX_FIRST_STEP", {"audioMs": audio_ms,
                                    "stepMs": (time.perf_counter_ns() - began_ns) / 1e6})
                    tokens = list(result.tokens)
                    if not tokens:
                        continue
                    if len(tokens) != len(result.ys_probs) or len(tokens) != len(result.timestamps):
                        raise ValueError("Zipformer did not expose per-token scores and times")
                    start = next((i for i in range(len(tokens) - 1, -1, -1)
                                  if tokens[i].startswith((" ", "▁"))), None)
                    if start is None:
                        continue
                    fragment = "".join(tokens[start:]).strip(" ▁").lower()
                    stamp_ms = result.timestamps[start] * 1000
                    key = (fragment, stamp_ms)
                    if previous == key:
                        continue
                    previous = key
                    # The Node matcher will accept only strict prefixes of its local script window.
                    # Only the latest fragment and its scores cross the process boundary.
                    if fragment.isascii() and fragment.isalpha() and len(fragment) >= 3:
                        self.report("PREFIX_SCORE", {
                            "fragment": fragment, "tokenStartMs": stamp_ms, "audioMs": audio_ms,
                            "score": min(result.ys_probs[start:]),
                            "computeMs": (time.perf_counter_ns() - began_ns) / 1e6,
                        })
        except Exception as exc:
            self.failure = exc
            self.report("PREFIX_FAILURE", {"message": str(exc)})

    def close(self):
        if hasattr(self, "thread"):
            self.done.set()
            self.thread.join()
            self.report("PREFIX_PEAK_QUEUE", {"ms": self.peak_ms})
        if self.failure is not None:
            raise self.failure


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--replay", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--assets-dir", type=Path, required=True)
    args = parser.parse_args()
    probe = WordFragmentProbe(args.cache)

    class Pair(ParakeetReadingRecognizer):
        def finish(self, end_ms):
            probe.close()
            return super().finish(end_ms)

    with ExitStack() as resources:
        def load(model, _assets):
            if model.get("id") != MODEL_ID or model.get("runtime") != "parakeet-vulkan-replay":
                raise ValueError("The replay requires the current Parakeet baseline")
            return Pair(Path(model["modelFile"]), model["deviceName"], resources)

        return run_worker(sys.stdin.buffer, sys.stdout, None, load, args.assets_dir, args.replay,
                          replay_origin=probe.open, replay_tap=probe.put)


if __name__ == "__main__":
    raise SystemExit(main())
