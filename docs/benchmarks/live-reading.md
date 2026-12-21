# Block A live reading benchmarks

See the [Parakeet live results](../evidence/speech-parakeet-live.json) for the baseline and the [local speech setup guide](../local-speech-setup.md) to run the current reader from source.

This is an opt-in Block A benchmark, separate from normal worker sessions. The user approved saving this benchmark voice locally on 20 November 2026. No microphone is opened by setup, model warmup, device enumeration, or automated tests.

1. Double-click `tools/start-reading-test.cmd`. It uses the current Windows default input device and warms Zipformer with two CPU threads.
2. Read the displayed passage first. Press Enter when ready, then start reading after the countdown says READ NOW. Aim for about one minute. After finishing, stay quiet until MICROPHONE CLOSED appears. Input stops automatically after 62 seconds; Ctrl+C cancels.
3. Tell Codex whether you finished, and mention any error. Leave the result files in place for local analysis. There is no need to record the screen again.

The launcher saves `reading.wav`, `reading.json` (reference text with empty word annotations), and `live.json` (real partials and CPU/RSS/queue/decode observations) under a new `D:/PeekCache/recordings/reading-*` directory. Voice and raw transcripts stay outside the repository. Nothing is uploaded. Model loading occurs before Enter; the microphone closes before final decode and file writing. Existing recordings are never overwritten. Default input selection can be overridden with a device ID using the CLI's `--device` option; `--list-devices` enumerates without opening capture.

The live run measures actual microphone input with one model. The saved WAV permits the same audio to be replayed through both candidates at two and four threads using `peek_speech.benchmark`. Those later replays measure decoder behavior, not simultaneous live capture. A completed passage needs user confirmation; its actual speaking rate is not inferred from the requested duration. The extra two seconds allow the sentence tail to finish.

Verified word-end annotations are still required for word-emission latency. First-partial time is not following delay. Accepted tracking and visual settling remain unmeasured until Block B. The 110/190 WPM readings, OBS/call speech workload, combined Electron/worker memory, and Mac checks remain outstanding. No Gate S pass or model recommendation is implied by preparation.

## Live Nemotron follow-up

The four-thread Nemotron follow-up exceeded the one-second queue limit during the user's microphone test. The harness closed capture. The `nemotron` launcher option remains useful for reproducing this configuration. Use paced file screening before asking for a new microphone reading. See [overload evidence](../evidence/speech-live-overload.json) for the reproduced failure and the replacement-engine comparison.

## Live Vosk baseline

Use the supplied `start-vosk-reading-test.cmd` or run `tools/start-reading-test.cmd vosk`. The same passage appears after model warmup. Press Enter, start speaking at READ NOW, and let the test finish after 62 seconds. Keep OBS recording and calls off for this baseline. Successful results go to a new `D:/PeekCache/recordings/reading-vosk-*` folder. The microphone closes automatically. On an input error the launcher prints the reason and ends the test.

This benchmark launcher uses the existing `vosk==0.3.45` package at `D:/PeekCache/word-timing/packages` and the extracted `vosk-model-small-en-us-0.15` model alongside it. Those files are separate from the speech worker's dependencies. Audio and transcript evidence remain local. The live run will measure the queue, real decoder updates, and sampled CPU and memory. Verified word boundaries are still required for a following-delay measurement.

The first Vosk live baseline is complete. It captured 62 seconds and peaked at 340 ms of queued audio. See [the results and independent transcript check](../evidence/speech-vosk-live.json).

## Live Parakeet baseline

Open `start-parakeet-reading-test.cmd` or run `tools/start-reading-test.cmd parakeet`. Wait for the 6.4-second audio warmup to finish, then press Enter. Read the same passage after READ NOW. Keep OBS recording and calls off. Capture ends after 62 seconds. Successful results are saved locally under `D:/PeekCache/recordings/reading-parakeet-*`.

This launcher selects the reference laptop's GTX 1650 Ti Vulkan device, checks the model against the Handy catalog's size and SHA-256, and uses the separate transcribe.cpp 0.4.1 runtime in `D:/PeekCache/handy-reference`. The [two warmed replays](../evidence/speech-parakeet-full-warmup.json) passed the queue check using saved audio. Live testing still needs a user start.

The first live run is complete. It stayed within the queue budget, but a later replay of that same recording overloaded. Use the [live results and repeat comparison](../evidence/speech-parakeet-live.json) to assess reliability.
