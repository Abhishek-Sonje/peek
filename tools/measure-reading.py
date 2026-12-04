"""Run the local Windows reading measurement and write aggregate replay evidence."""

import argparse
from collections import defaultdict
from datetime import datetime
import hashlib
import json
import math
import os
from pathlib import Path
from statistics import median
import subprocess
import sys
import tempfile
from threading import Thread
from time import perf_counter

import psutil


ROOT = Path(__file__).resolve().parent.parent
INTERVAL_SECONDS = 0.25
SETTLE_SECONDS = 5
RSS_TARGET = 3 * 1024**3


def verify_recording(metadata_path):
    with metadata_path.open(encoding="utf-8") as metadata_file:
        metadata = json.load(metadata_file)
    wav = metadata_path.parent / metadata["audioFile"]
    with wav.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != metadata["audioSha256"].lower():
            raise ValueError("approved WAV checksum mismatch")
    return wav.resolve()


def read_events(stream, events):
    for line in stream:
        if not line.startswith("{"):
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(event, dict) and isinstance(event.get("event"), str):
            events.append((perf_counter(), event))


def sample_tree(root, process_types):
    started = perf_counter()
    working_sets = {}
    unreadable = []
    try:
        processes = [root, *root.children(recursive=True)]
    except psutil.Error:
        processes = [root]
    for process in processes:
        try:
            working_sets[process.pid] = process.memory_info().rss
        except psutil.Error:
            unreadable.append(process.pid)
            continue
        if process.pid not in process_types:
            try:
                process_types[process.pid] = next(
                    (argument.partition("=")[2] for argument in process.cmdline() if argument.startswith("--type=")),
                    "other",
                )
            except psutil.Error:
                process_types[process.pid] = "unknown"
    return started, perf_counter(), working_sets, unreadable


def replay_memory(samples, ready, expected_host_pid, process_types):
    identities = {
        "electron-main": ready.get("hostPid"),
        "reading-renderer": ready.get("rendererPid"),
        "speech-worker": ready.get("workerPid"),
    }
    failures = [
        f"{role} missing from at least one steady-state sample"
        for role, pid in identities.items()
        if not pid or not samples or any(pid not in sample[2] for sample in samples)
    ]
    if ready.get("hostPid") and ready["hostPid"] != expected_host_pid:
        failures.append("Electron main PID does not identify the launched host")
    known_pids = [pid for pid in identities.values() if pid]
    if len(set(known_pids)) != len(known_pids):
        failures.append("Required process identities overlap")
    if any(sample[3] for sample in samples):
        failures.append("An enumerated process had no readable RSS")

    by_pid = defaultdict(list)
    totals = []
    for _, _, rss, _ in samples:
        totals.append(sum(rss.values()))
        for pid, value in rss.items():
            by_pid[pid].append(value)
    roles = {pid: role for role, pid in identities.items()}
    roles.setdefault(ready.get("workerLauncherPid"), "speech-worker-launcher")
    processes = [
        {"pid": pid, "role": roles.get(pid, process_types.get(pid, "unknown")),
         "samples": len(values), "peakRssBytes": max(values)}
        for pid, values in sorted(by_pid.items())
    ]
    return {
        "status": "incomplete" if failures else "complete",
        "failures": failures,
        "samples": len(samples),
        "intervalMs": INTERVAL_SECONDS * 1000,
        "windowSeconds": round(samples[-1][1] - samples[0][0], 3) if samples else 0,
        "maxSampleAcquisitionMs": round(max((end - start) * 1000 for start, end, _, _ in samples), 3)
        if samples else None,
        "processes": processes,
        "medianCombinedRssBytes": median(totals) if not failures else None,
        "peakCombinedRssBytes": max(totals) if not failures else None,
        "targetBytes": RSS_TARGET,
        "withinTarget": max(totals) <= RSS_TARGET if not failures else None,
    }


def summarize(events, samples, process_types, launched, pid, returncode, failure=None):
    milestones = {event["event"]: (at, event) for at, event in events}
    ready_at, ready = milestones.get("ready", (None, {}))
    start_at = milestones.get("replay-start", (None, {}))[0]
    end_at = milestones.get("replay-end", (None, {}))[0]
    result = milestones.get("result", (None, {}))[1]
    memory_samples = [
        sample for sample in samples
        if start_at is not None and end_at is not None and sample[0] >= start_at + SETTLE_SECONDS
        and sample[1] <= end_at
    ]
    memory = replay_memory(memory_samples, ready, pid, process_types)
    failures = list(memory["failures"])
    if returncode != 0 or not result or ready_at is None:
        failures.append(failure or milestones.get("failure", (None, {}))[1].get("reason") or "reading did not finish")
    visual = sorted(result.get("visualMs", []))
    if not visual or result.get("unobserved"):
        failures.append("compositor frame evidence is incomplete")
    return {
        "status": "incomplete" if failures else "complete",
        "failures": failures,
        "electronExitCode": returncode,
        "electronVersion": ready.get("electron"),
        "protection": ready.get("protection"),
        "launchToReadyMs": round((ready_at - launched) * 1000, 2) if ready_at is not None else None,
        "replay": {key: result[key] for key in ("audioEndMs", "peakQueueMs", "lastWordIndex", "scriptWords")
                   if key in result},
        "steadyStateRss": memory,
        "visualSettling": {
            "proposedFrames": result.get("proposedFrames", 0),
            "observedFrames": len(visual),
            "supersededFrames": result.get("superseded", 0),
            "unobservedFrames": result.get("unobserved", 0),
            "medianMs": round(median(visual), 2) if visual else None,
            "p95Ms": round(visual[math.ceil(len(visual) * 0.95) - 1], 2) if visual else None,
            "maxMs": round(visual[-1], 2) if visual else None,
        },
    }


def measure(args, wav):
    events = []
    samples = []
    process_types = {}
    before = psutil.sensors_battery()
    with tempfile.TemporaryDirectory(prefix="peek-reading-", ignore_cleanup_errors=True) as profile:
        launched = perf_counter()
        try:
            child = subprocess.Popen(
                [ROOT / "node_modules/electron/dist/electron.exe", ROOT / "out/main/reading-measurement.js",
                 wav, args.script.resolve(), args.model.resolve(), os.environ.get("PEEK_PYTHON", sys.executable),
                 profile],
                cwd=ROOT, stdout=subprocess.PIPE, text=True, encoding="utf-8", errors="replace",
            )
        except OSError:
            return summarize(events, samples, process_types, launched, None, None, "Electron failed to launch")
        reader = Thread(target=read_events, args=(child.stdout, events), daemon=True)
        reader.start()
        deadline = launched + 165
        root = None
        failure = None
        try:
            root = psutil.Process(child.pid)
            while child.poll() is None and perf_counter() < deadline:
                sample = sample_tree(root, process_types)
                samples.append(sample)
                remaining = INTERVAL_SECONDS - (perf_counter() - sample[0])
                if remaining > 0:
                    try:
                        child.wait(timeout=remaining)
                    except subprocess.TimeoutExpired:
                        pass
        except psutil.NoSuchProcess:
            failure = "Electron host exited before it could be sampled"
        finally:
            if child.poll() is None:
                failure = failure or "reading exceeded the measurement timeout"
                descendants = root.children(recursive=True) if root else []
                child.kill()
                for process in descendants:
                    try:
                        process.kill()
                    except psutil.NoSuchProcess:
                        pass
                psutil.wait_procs(descendants, timeout=3)
                child.wait(timeout=5)
            reader.join(timeout=3)
            child.stdout.close()
    after = psutil.sensors_battery()
    return {
        **summarize(events, samples, process_types, launched, child.pid, child.returncode, failure),
        "acBefore": before.power_plugged if before else None,
        "acAfter": after.power_plugged if after else None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--recording-metadata", required=True, type=Path, help="Approved take's local live.json")
    parser.add_argument("--script", required=True, type=Path)
    parser.add_argument("--model", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path, help="New aggregate JSON report")
    args = parser.parse_args()
    date = datetime.now().astimezone().isoformat(timespec="seconds")
    wav = verify_recording(args.recording_metadata.resolve())
    with args.output.open("x", encoding="utf-8") as output:
        report = {"measuredAt": date, "source": "checksum-verified saved WAV", **measure(args, wav)}
        json.dump(report, output, indent=2)
        output.write("\n")
    print(f"Reading measurement {report['status']}: {args.output}")
    return int(report["status"] != "complete")


if __name__ == "__main__":
    raise SystemExit(main())
