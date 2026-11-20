"""Explicitly started benchmark capture; separate from normal worker sessions."""
import argparse
from contextlib import ExitStack
import hashlib
import json
import os
from pathlib import Path
import sys
import threading
import time
import wave

import numpy as np
import psutil
from .audio import AudioFailure, BoundedAudioQueue, Microphone, StreamResampler, list_devices
from .models import StreamingRecognizer, model_ref
from .parakeet_reading import MODEL_ID as PARAKEET_MODEL_ID


def run_reading(recognizer, device_id, seconds, audio_path, *, confirm, microphone_factory=Microphone, on_started=None):
    """Capture only after confirmation. Hardware closes on success, fault, or Ctrl+C.

    This opt-in tool saves benchmark audio/transcripts. The production worker does
    not import this module. Device callbacks enqueue only; decoding runs here.
    """
    if not 0 < seconds <= 120:
        raise ValueError("Reading duration must be between zero and 120 seconds")
    audio_path = Path(audio_path)
    if audio_path.exists():
        raise FileExistsError(audio_path)
    if not confirm():
        return None
    done = threading.Event()
    errors = []
    rate = 0
    captured = 0
    audio_queue = None
    peak_queued = 0
    chunks = []
    updates = []
    resampler = None
    decode_seconds = 0
    processed = 0
    process = psutil.Process()
    rss = process.memory_info().rss
    cpu_start = process.cpu_times()
    started = time.perf_counter()

    def callback(samples, input_rate):
        nonlocal rate, captured, audio_queue, peak_queued
        if done.is_set():
            return
        try:
            if isinstance(samples, Exception):
                raise samples
            if audio_queue is None:
                rate = input_rate
                audio_queue = BoundedAudioQueue(rate)
            if rate != input_rate:
                raise AudioFailure("device-unavailable", "Input rate changed during reading")
            remaining = round(seconds * rate) - captured
            samples = samples[:remaining]
            captured += len(samples)
            with audio_queue.condition:
                audio_queue.put(samples, captured)
                peak_queued = max(peak_queued, audio_queue.samples)
            if captured >= round(seconds * rate):
                done.set()
        except Exception as exc:
            errors.append(exc)
            done.set()

    microphone = None
    closed = False
    try:
        microphone = microphone_factory(device_id, callback)
        microphone.start()
        if on_started is not None:
            on_started()
        while True:
            if errors:
                raise errors[0]
            if done.is_set() and not closed:
                microphone.close()
                closed = True
            if done.is_set() and (audio_queue is None or audio_queue.empty()):
                break
            if time.perf_counter() - started > seconds + 10:
                raise AudioFailure("device-unavailable", "Input did not deliver the requested duration")
            if audio_queue is None:
                done.wait(.01)
                continue
            item = audio_queue.get()
            if item is None:
                continue
            samples, end_sample = item
            chunks.append(samples)
            processed = end_sample
            if resampler is None:
                resampler = StreamResampler(rate)
            decode_start = time.perf_counter()
            result = recognizer.feed(resampler.process(samples), end_sample * 1000 / rate)
            decode_seconds += time.perf_counter() - decode_start
            for update in result:
                updates.append(dict(update, receivedAtMs=(time.perf_counter() - started) * 1000))
            rss = max(rss, process.memory_info().rss)
    finally:
        done.set()
        if microphone is not None and not closed:
            microphone.close()
    # Recheck after closing: a callback can report a fault during the last decode.
    if errors:
        raise errors[0]
    end_ms = processed * 1000 / rate
    decode_start = time.perf_counter()
    result = recognizer.feed(resampler.finish(), end_ms) + recognizer.finish(end_ms)
    decode_seconds += time.perf_counter() - decode_start
    for update in result:
        updates.append(dict(update, receivedAtMs=(time.perf_counter() - started) * 1000))
    elapsed = time.perf_counter() - started
    cpu_end = process.cpu_times()
    audio_path.parent.mkdir(parents=True, exist_ok=True)
    with audio_path.open("xb") as file:
        with wave.open(file, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(rate)
            for chunk in chunks:
                wav.writeframes(np.rint(np.clip(chunk, -1, 32767 / 32768) * 32768).astype("<i2").tobytes())
    with audio_path.open("rb") as file:
        digest = hashlib.file_digest(file, "sha256").hexdigest()
    return {
        "kind": "consented-live-reading", "captureDurationSeconds": processed / rate,
        "audioFile": audio_path.name, "audioSha256": digest, "inputRate": rate,
        "maxQueuedAudioMs": peak_queued * 1000 / rate, "wallSeconds": elapsed,
        "decodeRtf": decode_seconds / (processed / rate),
        "peakObservedWorkerRssBytes": max(rss, process.memory_info().rss),
        "normalizedCpuPercent": 100 * ((cpu_end.user + cpu_end.system) - (cpu_start.user + cpu_start.system)) / elapsed / (os.cpu_count() or 1),
        "firstPartialMs": next((u["receivedAtMs"] for u in updates if not u["isFinal"]), None),
        "updates": updates, "audioSaved": True, "microphoneClosed": True,
        "acceptedTrackingDelayMs": None, "recognizerWordDelayMs": None, "gateS": "not-tested",
        "limitations": ["No verified word-end annotations; no following-delay claim",
                        "Tracker/visual settling belong to Block B", "RSS is worker only"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--list-devices", action="store_true")
    parser.add_argument("--device")
    parser.add_argument("--output-dir")
    parser.add_argument("--save-audio", action="store_true", help="Explicit consent to local benchmark audio/transcript storage")
    parser.add_argument("--seconds", type=float, default=62)
    parser.add_argument("--model", choices=["zipformer-en-20m-int8", "nemotron-en-160-int8", "vosk-model-small-en-us-0.15", PARAKEET_MODEL_ID],
                        default="zipformer-en-20m-int8")
    parser.add_argument("--threads", type=int, choices=[1, 2, 4])
    parser.add_argument("--vosk-model-dir", type=Path, help="Existing local directory for the optional Vosk benchmark")
    parser.add_argument("--parakeet-model-file", type=Path)
    parser.add_argument("--parakeet-device", help="Unique Vulkan device name for the Parakeet benchmark")
    parser.add_argument("--workload", choices=["baseline", "obs", "test-call"], default="baseline")
    args = parser.parse_args()
    if args.list_devices:
        print(json.dumps(list_devices(), indent=2))
        return
    if not args.save_audio or not args.device or not args.output_dir:
        parser.error("--device, --output-dir and explicit --save-audio are required; microphone remains off")
    use_vosk = args.model == "vosk-model-small-en-us-0.15"
    use_parakeet = args.model == PARAKEET_MODEL_ID
    if args.threads is None:
        args.threads = 1 if use_vosk else 4 if use_parakeet else 2
    if use_vosk and (args.threads != 1 or args.vosk_model_dir is None or not args.vosk_model_dir.is_dir()):
        parser.error("The Vosk benchmark needs one CPU thread and a valid --vosk-model-dir")
    if not use_vosk and args.threads == 1:
        parser.error("The Sherpa benchmark uses 2 or 4 CPU threads")
    if use_parakeet and (args.threads != 4 or not args.parakeet_device or
                         args.parakeet_model_file is None or not args.parakeet_model_file.is_file()):
        parser.error("Use the Parakeet launcher to select the verified local model file and Vulkan device")
    if args.device == "default":
        import sounddevice as sd
        args.device = str(sd.default.device[0])
    device = next((d for d in list_devices() if d["id"] == args.device), None)
    if device is None:
        parser.error("Selected input is unavailable; microphone remains off. Use --list-devices.")
    print(f"Input: {device['name']} (device {device['id']})")
    output = Path(args.output_dir)
    if output.exists():
        parser.error("Use a new output directory so previous evidence cannot be overwritten")
    repo = Path(__file__).resolve().parents[2]
    script = (repo / "docs/benchmarks/reading-150.txt").read_text(encoding="utf-8").strip()
    print("BENCHMARK ONLY: local audio and transcript will be saved. No network upload.")
    print("Microphone is OFF. Loading and warming model...", flush=True)

    def confirm():
        answer = input("\nMicrophone OFF. Press Enter to START, or type q then Enter to quit: ")
        if answer.strip():
            return False
        for count in (3, 2, 1):
            print(count, flush=True)
            time.sleep(1)
        return True

    with ExitStack() as resources:
        loaded = time.perf_counter()
        if use_vosk:
            from .vosk_reading import VoskReadingRecognizer
            try:
                recognizer = VoskReadingRecognizer(args.vosk_model_dir)
            except ImportError:
                parser.error("The optional Vosk package is unavailable. Use the Vosk benchmark launcher.")
        elif use_parakeet:
            from .parakeet_reading import ParakeetReadingRecognizer
            try:
                recognizer = ParakeetReadingRecognizer(args.parakeet_model_file, args.parakeet_device, resources)
            except (ImportError, ValueError) as exc:
                parser.error(f"Parakeet is unavailable. {exc}")
        else:
            recognizer = StreamingRecognizer(model_ref(args.model), repo / "tools/speech-assets", args.threads)
        load_ms = (time.perf_counter() - loaded) * 1000
        print("\nRead the following passage at your normal pace, aiming for about one minute:\n")
        print(script)
        print(f"\nInput will stop automatically after {args.seconds:g} seconds. Ctrl+C cancels and closes input.")
        result = run_reading(recognizer, args.device, args.seconds, output / "reading.wav", confirm=confirm,
                             on_started=lambda: print("READ NOW. Recording locally.", flush=True))
    if result is None:
        print("Cancelled. Microphone was not opened.")
        return
    print("MICROPHONE CLOSED. Reading saved.", flush=True)
    result.update(modelId=args.model, threads=args.threads, provider="vulkan" if use_parakeet else "cpu", loadAndWarmMs=load_ms,
                  workload=args.workload, workloadVerification="user-declared", referenceWordCount=len(script.split()),
                  readingCompletion="unverified", script=script)
    if use_parakeet:
        result.update(backendDevice=args.parakeet_device, decoderWarmAudioSeconds=6.4)
    (output / "live.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    (output / "reading.json").write_text(json.dumps({"text": script, "words": [], "provenance": "User-consented local benchmark; word ends not annotated"}, indent=2) + "\n", encoding="utf-8")
    print(f"Results: {output.resolve()}")
    print("Tell Codex whether you finished the passage, and any microphone/recognition problems.")


if __name__ == "__main__":
    try:
        main()
    except AudioFailure as exc:
        print(f"Reading stopped. {exc}. No recording was saved.", file=sys.stderr)
        raise SystemExit(1)
    except KeyboardInterrupt:
        print("\nCancelled; microphone closed. No successful reading result recorded.")
        raise SystemExit(130)
