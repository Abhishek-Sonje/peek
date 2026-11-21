# Peek Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local, voice-following desktop teleprompter for Windows and macOS that stays out of qualified screen recordings and calls.

**Architecture:** Electron owns native windows, local persistence, shortcuts, downloads, and a narrow renderer bridge. A bundled Python process captures microphone audio and runs streaming recognition locally. A pure TypeScript tracker aligns recognition updates with an immutable script; React renders its confirmed position.

**Tech Stack:** Node 24 LTS for development; Electron 45.4.1, React 19.3.1, TypeScript 7.0.2, electron-vite 6.0.0, electron-builder 26.18.0, Vitest 5.1.1. Speech worker: Python 3.12, sherpa-onnx 2.0.2, sounddevice 0.5.6, soxr 1.1.0, PyInstaller 6.22.3; pytest for worker tests. Pin transitive dependencies in npm and uv lockfiles during the first task. These are planning choices verified against official registries on 20 November 2026, not installed product dependencies.

**Spec:** [Approved Peek design](../specs/2026-11-19-peek-design.md).

## Global Constraints

- "Target Windows and macOS; test first on the user's current Windows laptop."
- "English speech and scripts for the first version."
- "Use local speech models."
- "Use the two-line reading layout selected in the mockup: current line plus next line."
- "The island and script must stay out of recordings and live screen sharing. Initial targets are Google Meet, Zoom, OBS, and OpenScreen."
- "The saved script is immutable during a session; recognized speech changes the reading position, not the script text."
- "The browser preview's demo pace is only a simulation control; the real app follows speech instead of offering a fixed speaking speed."
- No account, cloud recognition, telemetry, built-in recorder, or production reuse of the throwaway Stageshow code.
- No compatibility or model-performance claim before real measurement. A local screenshot does not prove capture exclusion.
- No microphone capture before Play, while paused/hidden, after Close, or after completion. Off-script Holding keeps listening.
- Keep scripts after restarts and upgrades; report failed saves honestly. Model location is configurable.
- All source paths in the stage plans are relative to the future repository root described below. No such app repository is created by this planning turn.

## Review Focus

1. Late recognition after Pause, Close, seek, or script switching must never move the new session. Pinned by B3 and C5.
2. Repeated/common phrases and revised partial transcripts must not create false forward/backward jumps. Pinned by B2.
3. Camera-adjacent placement and highlight ends must survive fractional display scaling, a disconnected monitor, and font changes. Pinned by C2 and C3.
4. Out-of-order autosaves, disk-full errors, and process termination during a write must preserve the newest acknowledged script. Pinned by C1.
5. Cancelled/corrupt model downloads and lost microphone devices must not leave an active capture or an apparently ready model. Pinned by A2 and C4.

## Execution map and gates

This is one product with three separately testable deliverables. Read this overview and the approved design before executing any stage.

| Order | Detailed plan | Independently testable result |
| --- | --- | --- |
| A | [Feasibility and local speech worker](2026-11-20-peek-plan-a-feasibility.md) | A real protected-window probe, a real offline speech worker, and an evidence report. |
| B | [Script tracking and session behavior](2026-11-20-peek-plan-b-tracking.md) | A tested alignment/session engine and a command-line speech-following demonstration. |
| C | [Desktop app and release qualification](2026-11-20-peek-plan-c-desktop.md) | Library, island, settings, and qualified installers for the supported configurations. |

**Gate C — capture:** Record actual pass/fail evidence for the required apps and capture modes. Missing Mac hardware is **not tested**, never a pass. If macOS whole-display capture exposes Peek, A still produces a useful failure report, but the full-app stage is blocked until a viable implementation exists or the user explicitly changes the requirement. Do not substitute selected-window sharing or quietly drop macOS.

**Gate S — speech:** At least one real local model must meet the initial targets below and handle microphone concurrency. A2 establishes a working decoder and measures its capture lifecycle and resource use. B4 measures accepted following delay and recovery with that decoder and the actual tracker. A deterministic fake decoder can test the integration and lifecycle.

B's pure tracker can be implemented independently of capture while Gate C is pending. B4 requires a working local decoder from A2 and contributes the evidence needed to qualify Gate S. Stage C requires both gates or explicit approval of a documented scope change.

## Repository and environment

Planned root: `C:\Users\HP\Documents\Codex\2026-11-19\use-brainstorming-to-help-me-clarify\work\peek-app`. At execution, inspect applicable AGENTS.md instructions and existing Git boundaries first. Initialize an isolated repository there if it is still empty; do not attach an unrelated repository, create a remote, or publish anything. Use focused local commits after each completed task. A source location outside this workspace can be selected before execution if desired.

Use npm with a checked-in `package-lock.json`. Use uv to create an isolated Python 3.12 environment under `speech/.venv` and check in `speech/uv.lock`; do not replace the machine's default Python 3.14. uv is not currently installed. Installing normal build dependencies belongs to execution, not this plan-writing turn. At repository initialization, copy the approved spec to `docs/superpowers/specs/2026-11-19-peek-design.md` and these four plans to `docs/superpowers/plans/`, converting their internal links to repository-relative links. Commit them with the first runnable probe so the spec travels with the source.

The first laptop has Ryzen 5 4600H, 24 GB installed RAM, GTX 1650 Ti 4 GB, and Windows 11 x64. On 20 November, C: had approximately 12.6 GiB free and D: 253.8 GiB; inspect again before model/build downloads. Keep models and large caches on a selected roomy drive rather than assuming C: has capacity.

Proposed package targets: Windows 11 x64; macOS 13+ arm64 and x64. Electron 44+ requires macOS 13+. Both Mac architectures need native worker builds and qualification. Access to Mac build/test machines is an execution dependency; the present Windows machine cannot certify them. Build workers natively per OS/architecture; PyInstaller is not a cross-compiler. Do not buy services, obtain signing credentials, or invite meeting participants as an implicit setup step.

## Initial engineering targets

These are proposed acceptance targets, not existing benchmark results. Measure a 60-second warm reading at 110, 150, and 190 words/minute, with OBS recording 1080p and a separate call-concurrency run.

- Median following delay ≤500 ms and p95 ≤1,000 ms from an annotated word's audio end to receipt of its accepted tracking update; measure visual settling separately.
- No queued-audio backlog exceeding one second; report overload and hold instead of silently falling farther behind.
- Rejoin a distinct nearby phrase within three seconds after enough matching words have been spoken.
- Zero false jumps in the curated silence, detour, duplicate-phrase, and stale-event fixtures. Report real-speech errors separately; do not turn fixture success into an accuracy percentage.
- Target ≤3 GiB combined steady-state Peek RSS on the reference laptop. Record startup/warm-up time and normalized CPU use; model choice follows evidence.

## Git commit requirements for every block

The user explicitly requests a well-committed project. Initialize local Git at the planned app root, then make small, coherent commits after each verified task or independently testable fix. Use clear `feat:`, `fix:`, `test:`, `docs:`, or `chore:` messages. Keep relevant source, tests, configuration, lockfiles, documentation, and execution notes together; separate unrelated work. Inspect working and staged diffs and stage intended paths explicitly.

Include a `.gitignore` from A1 covering dependencies, virtual environments, model weights/caches, build output/installers, temporary files, private recordings, and secrets. Small redistributable test fixtures with provenance may be tracked. Existing unrelated user changes must remain untouched.

Before each block handoff, run appropriate checks plus `git diff --check`, inspect `git status --short` and `git log -n 10 --oneline`, and commit all completed work. Report any incomplete work or pre-existing user changes separately; never erase changes just to obtain a clean status. Include the final HEAD hash and a brief commit summary. Progress notes should refer to the preceding checkpoint; do not create endless commits to record a status file's own hash. Clearly label any necessary WIP checkpoint and its unverified status.

These requirements authorize local commits throughout implementation. GitHub repository creation and pushes are not added by this instruction.

## Self-review and handoff

Self-review performed against every design section: capture and speech evidence in A; reading/recovery/session rules in B; storage, UI, settings, placement, downloads, lifecycle, packaging, and real capture regression in C. Interfaces are shared through named contracts, not repeated ad hoc across tasks. Planned tests have not yet run: commands and expected results in the stage plans are future execution instructions.

Execution choice is not yet selected. **Native** means the current agent implements the tasks in order, with a whole-change independent review before delivery. **Subagent-driven** means a fresh implementer and reviewer for each task, plus a whole-change review. Native is recommended initially because the feasibility gates need short feedback cycles and the worker/session interfaces are tightly coupled.

## Primary references checked during planning

- [Electron content protection and macOS limitation](https://www.electronjs.org/docs/latest/api/browser-window#winsetcontentprotectionenable-macos-windows)
- [Electron platform changes](https://www.electronjs.org/docs/latest/breaking-changes)
- [Electron renderer/main-process security](https://www.electronjs.org/docs/latest/tutorial/security)
- [Sherpa Nemotron streaming configurations](https://k2-fsa.github.io/sherpa/onnx/nemo/nemotron-streaming.html)
- [Sherpa streaming Zipformer models](https://k2-fsa.github.io/sherpa/onnx/pretrained_models/online-transducer/zipformer-transducer-models.html)
- [Sherpa Python installation on Windows and macOS](https://k2-fsa.github.io/sherpa/onnx/python/install.html)
- [Official microphone example](https://github.com/k2-fsa/sherpa-onnx/blob/master/python-api-examples/speech-recognition-from-microphone-with-endpoint-detection.py)
- [PyInstaller platform-specific builds](https://pyinstaller.org/en/stable/usage.html#supporting-multiple-platforms)
- [electron-builder v26 bundled resources](https://www.electron.build/v26/docs/contents/)
- [uv managed Python](https://docs.astral.sh/uv/guides/install-python/)
