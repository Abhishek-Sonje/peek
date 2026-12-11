# Windows pre-release checks

11 December 2026 · Windows 11 Home x64, build 26300 · Peek source `6797b2a`

## Clean development setup

A tracked-files-only copy on C: used empty npm and uv caches, Node 24.20.0, npm 11.14.1, and a newly downloaded CPython 3.12.16. The installed uv executable served as the bootstrap tool. The checkout used its own virtual environment and left the launcher's GPU setting unset.

- `npm ci`, `npm run typecheck`, `npm run build`, and `uv sync --project speech --python 3.12 --locked` passed. The clean Electron binary extraction failed when the test volume ran out of space. All 122 tests passed in the isolated checkout with the installed Electron binary.
- The clean worker rejected `load` because `tools/speech-assets/vad.lock.json` was absent. With the verified VAD supplied to that same worker, `load` failed again because `transcribe_cpp` was absent. The pinned speech environment installs the Sherpa dependencies, while the Voice Pace reader requires the separate transcribe.cpp bindings and native Vulkan runtime.
- The live launcher defaults to the verified Parakeet GGUF and native bindings under `D:/PeekCache/handy-reference`. The asset preparation tool provisions the VAD and Sherpa models. The Parakeet GGUF and Vulkan runtime need separate provisioning, and the launcher's default device name is `GTX 1650 Ti`. GPUs without a unique Vulkan match for that name fail model initialization with the default settings.

## Local reading with network requests blocked

The production reader renderer, Voice Pace controller, and Parakeet worker ran in the isolated checkout with the installed Electron binary and verified reference model, VAD and Vulkan runtime. Electron blocked HTTP, HTTPS and WebSocket requests for the test session, and a local HTTP probe confirmed the filter. The speech worker rejected Python network socket operations through an audit hook. These controls cover the tested app and worker paths. Host-wide disconnection and native DLL egress were outside the measurement.

The licensed WAV fixture followed by two seconds of silence ran for 8,625 ms at source cadence. The worker produced two speech activity events and one pause tail with a 40 ms peak queue. The reader advanced to the final word (18 of 18), and the renderer showed Mic off after Pause. This is replay evidence for the provisioned configuration.

## Native microphone release

The operator explicitly started both runs using the reader button. The microphone used the Windows MME host API on the configured default device. The harness captured only PortAudio stream state and protocol acknowledgments.

| Action | Observed result |
| --- | --- |
| Start and Pause | The stream became active. Pause closed the PortAudio stream and cleared the worker's stream reference before the stop acknowledgment. |
| Start again and Quit | The same input reopened. Application Quit closed the stream before the second stop acknowledgment and worker shutdown acknowledgment. The host then signaled the worker process, which exited. |

Native deny/grant and hot-unplug/reconnect still have the Phase 2 mock results. The Windows beta gate stays open for an independent clean setup that can provision and start the full reader. The [standalone macOS capture probe](macos-capture-probe.md) has its own qualification record.
