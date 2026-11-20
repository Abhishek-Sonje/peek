# Peek - Block A

Local feasibility code for a Windows/macOS speech-following teleprompter. This is a protected-window probe and real local speech worker; the library, tracker and product island are later blocks. **Gate C and Gate S remain unqualified. The user reports the tool-window change resolved the Alt+Tab entry; the corrected H toggle is also user-confirmed. The user accepts their Windows OBS recording result and explicitly skips further video-recording testing and agent file review. Other app/platform qualification and live speech evidence remain separate.**

## Run on this Windows laptop

From this repository root:

```powershell
npm ci
npm test
npm run typecheck
npm run probe:capture
```

Node 24 LTS. The main-only electron-vite build warns that renderer/preload entries are absent; that is intentional for the native development probe. Click the probe and press/release H to hide it; it stays hidden until H is pressed again. Escape exits while visible. Hide Peek on the probe and Show Peek on the test slide provide a mouse fallback. The standalone probe temporarily reserves an unmodified H globally only while hidden so it can be restored without focus, then releases the key. A shortcut conflict keeps keyboard-triggered hiding visible; the Hide Peek / Show Peek buttons still work. The handler does not cancel key-down, because the actual Electron runtime otherwise omits its matching key-up. npm test includes a hidden real-Electron regression and verifies the sandboxed button bridge. The two buttons switch probe state and test script. Protection is requested before loading/display, and failures destroy the window. CUA inspected the nonce/picker; protected window screenshots omit its pixels and are not capture qualification.

## Speech development

An isolated Python 3.12 environment and pinned packages are in speech/uv.lock. This run installed uv under D:/PeekCache/tools and managed Python under D:/PeekCache/python; it did not replace the default Python. Large caches/models use D:/PeekCache (about 254 GiB free at start).

```powershell
$env:UV_CACHE_DIR='D:/PeekCache/uv'
$env:UV_PYTHON_INSTALL_DIR='D:/PeekCache/python'
& D:/PeekCache/tools/uv.exe sync --project speech --python 3.12 --locked
& D:/PeekCache/tools/uv.exe run --project speech pytest speech/tests -q
& speech/.venv/Scripts/python.exe tools/prepare-models.py
& speech/.venv/Scripts/python.exe -m peek_speech.worker --assets-dir tools/speech-assets
```

prepare-models.py verifies download/extracted hashes from tools/models.lock.json, including the common VAD. --root selects another roomy drive; pass that root to Python model_ref(cache_root=...) or edit the main-owned development configuration accordingly. No model weights, caches or private recordings are in Git. License/origin links and measured asset sizes/hashes are locked. Native recognition runs offline after setup; the worker never opens the network.

The worker speaks protocol/v1.schema.json NDJSON. load does not open the microphone. start is the explicit Play equivalent in test tools. stop closes capture and joins decoding before acknowledgment. shutdown/EOF close capture. Audio buffers are transient, bounded to one second, resampled using streaming soxr; Silero preserves 200 ms pre-roll and approximately 300 ms trailing audio in 512-sample windows. Silence provides no recognition progress. Partial text replaces its segment at increasing revisions. audioEndMs is relative to the run's first input sample, including silence; producedAtMs is relative to worker startup. They are different clocks. The TypeScript facade rejects stale runs/revisions, bounds protocol frames and pending requests, and handles process failure. Known deferred minor: successful close currently emits worker-exited to error subscribers; distinguish intentional disposal until graceful cleanup is separated.

Run each real sample benchmark independently (2 or 4 CPU threads):

```powershell
& D:/PeekCache/tools/uv.exe run --project speech python -m peek_speech.benchmark --model zipformer-en-20m-int8 --threads 2 --wav tests/fixtures/speech/reading.wav --annotations tests/fixtures/speech/reading.json --output docs/evidence/speech-zipformer-2.json
```

Repeat with nemotron-en-160-int8. The licensed 6.625-second sample has no verified word-end timestamps, so following delay is null. Raw updates contain real recognition errors. The measured sample RTF/RSS cannot pass Gate S. Live lifecycle smoke (explicit microphone acquisition, no recording/text saved): tools/smoke-speech.py --device <enumerated-id> --seconds 2 --output <json-path>. Device IDs are host-local; enumerate them first.

Build the worker natively per OS/architecture:

```powershell
& D:/PeekCache/tools/uv.exe run --project speech pyinstaller --noconfirm --distpath speech/dist --workpath speech/build speech/worker.spec
```

Windows x64 build and packaged devices/shutdown smoke passed. Package full ASR/microphone use and both Mac architectures still need native qualification. Pass --assets-dir pointing to the verified VAD directory beside the future bundle; product packaging is Block C.

## Evidence and stopping point

For the user-consented first microphone reading, double-click `tools/start-reading-test.cmd`. It warms the model with input off, shows a 150-word passage, and waits for Enter. After the countdown, read when READ NOW appears; capture stops after 62 seconds. Audio and transcript evidence are saved only for this explicit benchmark under D:/PeekCache/recordings, outside Git. See [live-reading instructions](docs/benchmarks/live-reading.md). This preparation is not a completed live benchmark or a Gate S pass.

Latest capture ruling: the user accepts their current Windows OBS entire-display result and working H/buttons, and requests skipping repeat recording/file review. Respect that acceptance; older pending-retest notes below are historical. Other apps/platforms remain unverified. No further desktop automation or video tests are part of this step.

node tools/verify-capture.mjs docs/evidence/capture.json exits 0 for passed, 1 for reproduced failure, and 2 for missing/unproven evidence. On this Windows npm version the npm run verify:capture wrapper returns 1 for the direct validator's exit 2. Qualification requires concrete tested versions and evidenceType video-recording, an existing video checksum, ffprobe-decoded geometry/frame count matching the reviewer's frame count, and explicit all-frame/scenario observations. ffprobe must be on PATH; missing media tooling or proof stays not-tested. A recording of the user-controlled receiving view is acceptable; a still image cannot prove the first-frame condition. The matrix covers 27 OS/architecture/app/mode cases: all cases remain unqualified pending recorded proof. The initial user-reported Alt+Tab thumbnail failure is retained in manual-report history; the user reports the Windows tool-window mitigation works. An invalid baseline is recorded separately, not labelled exposure or success.

See docs/evidence/{capture,speech,feasibility}.json and docs/superpowers/plans/peek-execution-status.md for exact checks and blockers. OBS testing used a separate portable copy of installed 32.0.4 under D:/PeekCache/obs-test. Its test process was stopped and test WebSocket server disabled; the user's normal OBS profile was untouched. An earlier Windows Firewall prompt blocked agent capture work; the agent did not operate it. The user now performs manual capture checks. No Mac access, user-voice annotated samples or call receiving endpoint was available. Windows protected windows now request toolbar/tool-window style and skipTaskbar while retaining focus, intended to remove the Alt+Tab entry. The constructor-options regression passed, but actual task-switcher behavior needs user restart/retest. Block B has not begun.
