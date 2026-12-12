"""Parakeet recognition on Vulkan for live reading and replay."""
from array import array
from contextlib import ExitStack

from .audio import AudioFailure
from .models import verify_file

MODEL_ID = "parakeet-unified-en-0.6b-Q4_K_M"
MODEL_ASSET = {
    "bytes": 477274496,
    "sha256": "a8bf3de2b393bd14ead5a858c3748d5e3b07a20fdeabdd3b498fba4f463fa929",
}


class ParakeetReadingRecognizer:
    def __init__(self, model_path, device_name, resources):
        verify_file(model_path, MODEL_ASSET)
        try:
            from transcribe_cpp import BackendError, ModelFileNotFound, ModelLoadError, OutOfMemory
        except Exception as exc:
            if device_name is not None:
                raise
            raise AudioFailure("runtime-unavailable", str(exc)) from exc
        try:
            self._open(model_path, device_name, resources)
        except AudioFailure:
            raise
        except Exception as exc:
            if device_name is not None:
                raise
            if isinstance(exc, (BackendError, OutOfMemory)):
                raise AudioFailure("vulkan-unavailable", str(exc)) from exc
            if isinstance(exc, (ModelFileNotFound, ModelLoadError)):
                raise
            raise AudioFailure("runtime-unavailable", str(exc)) from exc

    def _open(self, model_path, device_name, resources):
        from transcribe_cpp import Model, ParakeetBufferedStreamOptions, backends

        devices = [entry for entry in backends() if entry.kind == "vulkan"]
        if device_name is None:
            device = max((entry for entry in devices if entry.device_type == "gpu"),
                         key=lambda entry: entry.memory_free, default=None)
            if device is None:
                raise AudioFailure("vulkan-unavailable", "No dedicated Vulkan GPU is available")
        else:
            matches = [entry for entry in devices if device_name.lower() in entry.description.lower()]
            if len(matches) != 1:
                raise ValueError(f"Cannot select the benchmark graphics device: {device_name}")
            device = matches[0]
        model = resources.enter_context(Model(model_path, backend="vulkan", device=device))
        session = resources.enter_context(model.session(n_threads=4))
        options = ParakeetBufferedStreamOptions(left_ms=5600, chunk_ms=160, right_ms=160)
        # Exercise the full buffered window and its smaller startup shapes.
        # A half-second warmup left costly first-use work in the live stream.
        warm_chunk = array("f", [0]) * 2560
        with session.stream(language="en", family=options) as warm:
            for _ in range(40):
                warm.feed(warm_chunk)
            warm.finalize()
        self.session = session
        self.options = options
        self.stream_resources = resources.enter_context(ExitStack())
        self.reset()

    def reset(self):
        self.release_stream()
        self.stream = self.stream_resources.enter_context(self.session.stream(language="en", family=self.options))
        self.revision = 0
        self.previous = ""

    def release_stream(self):
        self.stream_resources.close()
        self.stream = None

    def recognize_tail(self, samples):
        return self.session.run(samples, language="en", timestamps="none").text

    def _update(self, text, is_final, end_ms):
        if not is_final and text == self.previous:
            return []
        self.previous = text
        self.revision += 1
        return [{
            "segmentId": "0",
            "revision": self.revision,
            "text": text,
            "isFinal": is_final,
            "audioEndMs": end_ms,
        }]

    def feed(self, samples, end_ms):
        if not len(samples):
            return []
        if self.stream is None:
            self.reset()
        pcm = array("f")
        pcm.frombytes(samples.astype("float32", copy=False).tobytes())
        change = self.stream.feed(pcm)
        if change.committed_changed or change.tentative_changed:
            return self._update(self.stream.text().display, False, end_ms)
        return []

    def finish(self, end_ms):
        if self.stream is None:
            return []
        try:
            self.stream.finalize()
            return self._update(self.stream.text().committed, True, end_ms)
        finally:
            self.stream_resources.close()
            self.stream = None
