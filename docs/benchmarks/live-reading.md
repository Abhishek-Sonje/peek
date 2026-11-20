# First live reading

This is an opt-in Block A benchmark, separate from normal worker sessions. The user approved saving this benchmark voice locally on 20 November 2026. No microphone is opened by setup, model warmup, device enumeration, or automated tests.

1. Double-click `tools/start-reading-test.cmd`. It uses the current Windows default input device and warms Zipformer with two CPU threads.
2. Read the displayed passage first. Press Enter when ready, then start reading after the countdown says READ NOW. Aim for about one minute. After finishing, stay quiet until MICROPHONE CLOSED appears. Input stops automatically after 62 seconds; Ctrl+C cancels.
3. Tell Codex whether you finished, and mention any error. Leave the result files in place for local analysis. There is no need to record the screen again.

The launcher saves `reading.wav`, `reading.json` (reference text with empty word annotations), and `live.json` (real partials and CPU/RSS/queue/decode observations) under a new `D:/PeekCache/recordings/reading-*` directory. Voice and raw transcripts stay outside the repository. Nothing is uploaded. Model loading occurs before Enter; the microphone closes before final decode and file writing. Existing recordings are never overwritten. Default input selection can be overridden with a device ID using the CLI's `--device` option; `--list-devices` enumerates without opening capture.

The live run measures actual microphone input with one model. The saved WAV permits the same audio to be replayed through both candidates at two and four threads using `peek_speech.benchmark`. Those later replays measure decoder behavior, not simultaneous live capture. A completed passage needs user confirmation; its actual speaking rate is not inferred from the requested duration. The extra two seconds allow the sentence tail to finish.

Verified word-end annotations are still required for word-emission latency. First-partial time is not following delay. Accepted tracking and visual settling remain unmeasured until Block B. The 110/190 WPM readings, OBS/call speech workload, combined Electron/worker memory, and Mac checks remain outstanding. No Gate S pass or model recommendation is implied by preparation.

## Live Nemotron follow-up

The four-thread Nemotron follow-up exceeded the one-second queue limit during the user's microphone test. The harness closed capture. The `nemotron` launcher option remains useful for reproducing this configuration. Use paced file screening before asking for a new microphone reading. See [overload evidence](../evidence/speech-live-overload.json) for the reproduced failure and the replacement-engine comparison.
