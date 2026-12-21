# Peek

Peek is an English teleprompter that follows your voice in a compact reader near the camera. In the Windows 11 x64 beta, save scripts locally, download the Parakeet model once, then present offline. At the final word, the reader stays open and you control when the mic turns off. Supported capture setups depend on release qualification. See the [Windows beta release notes](docs/windows-beta-release-notes.md).

See the [current Windows beta handoff](docs/windows-beta-handoff.md) for release checks and the [original execution handoff](docs/superpowers/plans/peek-execution-status.md) for development history.

## Windows x64 beta installer

Install the Windows x64 setup and open **Peek** from Start. The earlier beta.4 installer was named `Peek-Voice-Pace-0.1.0-beta.4-Windows-x64-Setup.exe` and appeared in Start as **Peek Voice Pace**. In the Library, choose **Download Parakeet (477 MB)** to install the model inside Peek. You can use Voice Pace offline once the model is ready. Setup bundles the speech runtime and Silero VAD. Voice Pace requires a dedicated GPU with a working Vulkan driver and enough available graphics memory to load and warm the model. On systems with multiple dedicated Vulkan GPUs, Peek selects the one with the most free memory reported by the runtime.

The beta uses the current reader profile at `%APPDATA%\Peek Live Reader - Voice Pace`. Scripts and preferences live there across installation, upgrades, and uninstall. The downloaded model is kept in `%LOCALAPPDATA%\Peek Voice Pace\models` across app updates. Close the development reader before opening the beta because they share a profile.

To build an unsigned installer locally on Windows x64, use Node.js, PowerShell 7, and uv.

```powershell
npm ci
npm run package:windows-beta
```

The build uses uv-managed Python 3.12 and the pinned Windows transcribe.cpp wheels. The build verifies the byte count and SHA-256 of [Silero VAD](https://github.com/snakers4/silero-vad) before bundling. Peek verifies the downloaded [Parakeet model](https://huggingface.co/handy-computer/parakeet-unified-en-0.6b-gguf) before marking it ready. The reader verifies both assets when preparing speech. Build files go to `build/windows-beta` and the installer goes to `release`.

To stage a verified unsigned candidate from a clean checkout, use Node.js 24.20.0, uv 0.13.9, PowerShell 7, FFmpeg 8.1.1 (`ffprobe`), and 7-Zip (`7z.exe`). Run `pwsh -NoProfile -File tools/build-windows-release.ps1`. The script runs the tests, checks the installer payload and packaged speech worker, and stages the installer, build log, and SHA-256 under `build/windows-candidate`. The [Windows release candidate workflow](.github/workflows/windows-release.yml) runs the same script on demand. The local Sherpa model cache and Vosk benchmark are optional for the Python suite.

## Run on this Windows laptop

From this repository root:

```powershell
npm ci
npm run typecheck
npm run build
npm test -- --maxWorkers=1
npm start
```

Use Node 24 LTS and put FFmpeg (including ffprobe) on PATH for the capture-evidence tests. Run the native capture probe separately with `npm run probe:capture`. The main-only electron-vite build warns that renderer/preload entries are absent; that is intentional for the native development probe. Click the probe and press/release H to hide it; it stays hidden until H is pressed again. Escape exits while visible. Hide Peek on the probe and Show Peek on the test slide provide a mouse fallback. The standalone probe temporarily reserves an unmodified H globally only while hidden so it can be restored without focus, then releases the key. A shortcut conflict keeps keyboard-triggered hiding visible; the Hide Peek / Show Peek buttons still work. The handler does not cancel key-down, because the actual Electron runtime otherwise omits its matching key-up. npm test includes a hidden real-Electron regression and verifies the sandboxed button bridge. The two buttons switch probe state and test script. Protection is requested before loading/display, and failures destroy the window. CUA inspected the nonce/picker; protected window screenshots omit its pixels and are not capture qualification.

## Local Windows live reader

On the reference Windows laptop, run `npm run read:live` from this checkout. Paste one English script into the Peek window and choose **Load script**. When the local Parakeet model is ready, choose **Start** and begin reading. **Pause** releases the microphone and keeps your place. **Resume** listens again from that position. **Close** releases the microphone and shuts down the worker. The script is held in memory for the open window.

The launcher uses the existing speech virtual environment, the verified Parakeet Q4 model and transcribe.cpp under `D:/PeekCache/handy-reference`, the GTX 1650 Ti Vulkan backend, and the default microphone. Set `PEEK_MIC_DEVICE` to an enumerated input ID if needed. For different local asset locations, set `PEEK_PYTHON`, `PEEK_TRANSCRIBE_PYTHONPATH`, or `PEEK_PARAKEET_MODEL`. This development entry point requests Windows capture protection before displaying the reader.

## Design

The [Peek design system](docs/peek_design.md) covers the desktop branding and the landing page. Inter and JetBrains Mono are bundled with their SIL Open Font Licenses so the desktop UI can load them offline.

## Voice Pace behavior

Voice Pace moves at the selected WPM while it detects speech. During a pause it holds the reading position and can use the recent speech to settle on a nearby word. Speech resuming, manual navigation, or pausing the microphone clears a pending correction. Reaching the final word caps the marker there. Use **Mic** or **F7** to stop listening.

The installed app and the normal development launch (`npm start`) use aligned pause correction. To compare with the earlier pause matcher in a development checkout, set `PEEK_ALIGNED_PAUSE=0` before launching.

## Speech development

An isolated Python 3.12 environment and pinned packages are in speech/uv.lock. This run installed uv under D:/PeekCache/tools and managed Python under D:/PeekCache/python; it did not replace the default Python. Large caches/models use D:/PeekCache (about 254 GiB free at start).

```powershell
$env:UV_CACHE_DIR='D:/PeekCache/uv'
$env:UV_PYTHON_INSTALL_DIR='D:/PeekCache/python'
& D:/PeekCache/tools/uv.exe sync --project speech --python 3.12 --locked
& speech/.venv/Scripts/python.exe tools/prepare-models.py
& D:/PeekCache/tools/uv.exe run --project speech pytest speech/tests -ra
& speech/.venv/Scripts/python.exe -m peek_speech.worker --assets-dir tools/speech-assets
```

Run `tools/prepare-models.py` before pytest to provision the VAD model and lock record in `tools/speech-assets`. It verifies the downloads and extracted hashes against `tools/models.lock.json`. The release build provisions VAD from the verified package assets before running the Python suite. The external model and Vosk benchmarks can skip when their prerequisites are absent. --root selects another roomy drive; pass that root to Python model_ref(cache_root=...) or edit the main-owned development configuration accordingly. No model weights, caches or private recordings are in Git. License/origin links and measured asset sizes/hashes are locked. Native recognition runs offline after setup; the worker never opens the network.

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

## Feasibility tools and evidence

The original Block A Windows benchmark launcher warms the selected model with input off, displays a 150-word passage, and waits for Enter. After the countdown, read when READ NOW appears. Capture stops after 62 seconds. Audio and transcript evidence for explicit benchmarks is stored under `D:/PeekCache/recordings`, outside Git. See the [Block A benchmark instructions](docs/benchmarks/live-reading.md) and the [current handoff](docs/superpowers/plans/peek-execution-status.md) for the newer Block B harness.

The user confirmed the H toggle and Alt+Tab fix and accepted their Windows OBS entire-display result, waiving repeat recording and file review for that setup. The remaining app, mode, and Mac cases require qualification.

node tools/verify-capture.mjs docs/evidence/capture.json exits 0 for passed, 1 for reproduced failure, and 2 for missing/unproven evidence. On this Windows npm version the npm run verify:capture wrapper returns 1 for the direct validator's exit 2. Qualification requires concrete tested versions and evidenceType video-recording, an existing video checksum, ffprobe-decoded geometry/frame count matching the reviewer's frame count, and explicit all-frame/scenario observations. ffprobe must be on PATH; missing media tooling or proof stays not-tested. A recording of the user-controlled receiving view is acceptable; a still image cannot prove the first-frame condition. The matrix covers 27 OS/architecture/app/mode cases: all cases remain unqualified pending recorded proof. The initial user-reported Alt+Tab thumbnail failure is retained in manual-report history; the user reports the Windows tool-window mitigation works. An invalid baseline is recorded separately, not labelled exposure or success.

The [Block A feasibility decision](docs/evidence/feasibility.json) and [Block A speech evidence](docs/evidence/speech.json) record the original checkpoint. The [execution handoff](docs/superpowers/plans/peek-execution-status.md) links to the newer Block B results.

## License

Peek is available under the [MIT License](LICENSE). Third-party components retain their own licenses.
