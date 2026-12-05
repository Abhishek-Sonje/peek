"""Run the prefix probe against a completed, time-stamped Parakeet detour trace."""
import argparse
from bisect import bisect_right
import hashlib
import json
import math
from pathlib import Path
import runpy
from threading import Event
import time

Probe = runpy.run_path(Path(__file__).with_name("replay-word-prefix-worker.py"))["WordFragmentProbe"]
from peek_speech.replay_audio import WavReplay


def replay(cache, fixture, accepted, words):
    wav = Path(fixture["wav"])
    with wav.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != fixture["sha256"]:
            raise ValueError("Saved detour WAV failed its checksum.")
    times = [row["readyMs"] for row in accepted]
    if not times or times != sorted(times):
        raise ValueError("Expected a completed chronological Parakeet trace.")
    cues = []
    cue_positions = set()
    outcomes = {}
    stats = {}

    class ShadowProbe(Probe):
        def report(self, label, row):
            at_ms = (time.perf_counter_ns() - self.origin_ns) / 1e6
            if label != "PREFIX_SCORE":
                stats[label] = {**row, "readyMs": at_ms}
                return
            if at_ms < row["audioMs"]:
                raise ValueError("Prefix saw future audio.")
            index = bisect_right(times, at_ms) - 1
            outcome = "no-anchor"
            if index >= 0:
                anchor = accepted[index]
                if at_ms - anchor["readyMs"] >= 900:
                    outcome = "stale-anchor"
                elif row["score"] < math.log(.20):
                    outcome = "weak"
                else:
                    near = words[anchor["position"]:anchor["position"] + 3]
                    matches = [i for i, word in enumerate(near) if word.startswith(row["fragment"])]
                    outcome = "no-unique-prefix"
                    if len(matches) == 1 and near[matches[0]] != row["fragment"]:
                        position = anchor["position"] + matches[0] + 1
                        outcome = "already-cued"
                        if position not in cue_positions:
                            cue_positions.add(position)
                            cues.append({**row, "position": position, "anchor": anchor["position"],
                                         "readyMs": (time.perf_counter_ns() - self.origin_ns) / 1e6})
                            outcome = "cue"
            outcomes[outcome] = outcomes.get(outcome, 0) + 1

    done = Event()
    total = 0
    probe = ShadowProbe(cache)

    def feed(samples, rate):
        nonlocal total
        if isinstance(samples, Exception):
            raise samples
        total += len(samples)
        probe.put(samples, rate, total)

    stream = WavReplay(wav, feed, done.set, on_origin=probe.open)
    stream.start()
    completed = done.wait(100)
    stream.close()
    probe.close()
    if not completed:
        raise RuntimeError("Shadow replay stopped before the detour WAV ended.")
    return {"cues": cues, "outcomes": outcomes, "stats": stats}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--baseline", type=Path, required=True, help="Completed replay:script-match JSON")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--cache", type=Path, default=Path("D:/PeekCache"))
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Supply a fresh output path.")
    baseline = json.loads(args.baseline.read_text(encoding="utf-8"))
    index, fixture = next((i, row) for i, row in enumerate(baseline["fixtures"]) if row["name"] == "detour")
    current = baseline["trials"][2 * index]
    if not 0 < current["clockSpanMs"] < 2:
        raise ValueError("Parakeet clock trace did not meet calibration requirements.")
    script = Path("docs/benchmarks/reading-150.txt").read_text(encoding="utf-8")
    lexemes = ["".join(c for c in word.lower() if "a" <= c <= "z") for word in script.split()]
    marks = json.loads((Path(fixture["wav"]).parent / "verified-rejoin.json").read_text(encoding="utf-8"))["markersMs"]
    result = replay(args.cache, fixture, current["advance"], lexemes)
    during = [row for row in result["cues"] if marks["detourStart"] <= row["readyMs"] < marks["resumeStart"]]
    with args.output.open("x", encoding="utf-8") as handle:
        json.dump({"method": "Recorded Parakeet confirmations plus a fresh real-time prefix replay. No holding-state trace.",
                   "baseline": str(args.baseline), "fixture": fixture, "marks": marks,
                   "markedDetourCues": during, **result}, handle, indent=2)
    print(f"{len(result['cues'])} cues total and {len(during)} during the marked detour.")


if __name__ == "__main__":
    main()
