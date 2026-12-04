from pathlib import Path
import runpy

import pytest


replay_memory = runpy.run_path(str(Path(__file__).resolve().parents[2] / "tools/measure-reading.py"))["replay_memory"]
READY = {"hostPid": 10, "rendererPid": 20, "workerPid": 30}


@pytest.mark.parametrize("missing_pid, role", [(10, "electron-main"), (30, "speech-worker")])
def test_missing_required_process_withholds_combined_rss(missing_pid, role):
    first = {10: 100, 20: 50, 30: 80}
    second = {pid: rss for pid, rss in first.items() if pid != missing_pid}
    report = replay_memory([(5, 5.01, first, []), (5.25, 5.26, second, [])], READY, 10, {})
    assert report["status"] == "incomplete"
    assert any(role in failure for failure in report["failures"])
    assert report["peakCombinedRssBytes"] is None
    assert report["withinTarget"] is None


def test_combined_peak_is_the_largest_sum_at_one_sampling_interval():
    samples = [
        (5, 5.01, {10: 100, 20: 50, 30: 80}, []),
        (5.25, 5.26, {10: 120, 20: 30, 30: 100}, []),
    ]
    report = replay_memory(samples, READY, 10, {})
    assert report["status"] == "complete"
    assert report["peakCombinedRssBytes"] == 250
    assert sum(process["peakRssBytes"] for process in report["processes"]) == 270
