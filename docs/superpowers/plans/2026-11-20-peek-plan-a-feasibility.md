# Peek Feasibility and Speech Worker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Establish capture feasibility and a usable real local speech worker before building the full app.

**Architecture:** A minimal Electron window exercises the production protection boundary. A separate Python worker exposes streaming recognition over versioned NDJSON on stdin/stdout. Evidence files, not API success alone, determine feasibility.

**Tech Stack:** Inherit the exact versions and build environment from the [master plan](2026-11-20-peek-implementation-plan.md).

**Spec:** [Approved design](../specs/2026-11-19-peek-design.md), especially capture exclusion, local models, and first test machine.

## Global Constraints

All master-plan constraints apply. "A shared framework cannot make that restriction disappear." Windows is the first test platform; macOS remains a requirement. Do not build the library or polished UI in this stage. Nothing described here has been executed yet.

## Review Focus

1. A first-frame flash counts as exposure: A1 checks protection-before-show, A3 checks actual captured frames.
2. A successful protection request is not capture verification: A1 and A3 maintain separate states.
3. A recorder and Peek can contend for the microphone: A2 tests acquisition failures and A3 exercises concurrency.
4. Partial/revised messages and overloaded audio must remain bounded: A2 tests protocol framing and backpressure.
5. Windows execution cannot prove Mac behavior: A3 treats absent Mac evidence as not-tested.

## File map and shared contracts

Paths are relative to the planned `work/peek-app` repository. Scaffold/configuration belongs to A1, where a runnable native window needs it.

```text
.gitignore, package.json, package-lock.json, tsconfig.json, electron.vite.config.ts
src/main/platform/protectedWindow.ts          protection-before-display factory
src/main/speech/SpeechPort.ts                 worker facade and process lifecycle
src/shared/speech.ts, protocol/v1.schema.json  shared wire contract
src/probes/capture-main.ts, capture.html      controlled test window
speech/pyproject.toml, uv.lock                isolated, pinned worker environment
speech/peek_speech/{protocol,audio,models,worker,benchmark}.py
speech/worker.spec                           PyInstaller worker configuration
tools/models.lock.json                       verified model assets and metadata
tools/verify-capture.mjs                      evidence validator
docs/evidence/{capture,speech,feasibility}.json
```

`SpeechUpdate = {v:1, runId:string, segmentId:string, revision:number, text:string, isFinal:boolean, audioEndMs:number, producedAtMs:number}`. Revisions increase within a segment; text replaces that segment's previous text. Audio time is relative to the run's first input sample. Production time is relative to worker startup; never subtract it from a renderer clock without an explicit clock mapping.

`ModelRef = {id:string, root:string, files:{encoder:string, decoder:string, joiner:string, tokens:string}, runtime:'sherpa-online-transducer'}`. `DeviceInfo = {id:string, name:string, defaultSampleRate:number}`. ModelRef paths are main-process-owned absolute paths, never arbitrary renderer inputs.

`createSpeechPort(options:{executable:string,args:string[],assetDirectory:string,spawn?:SpawnWorker}):SpeechPort` creates the facade; SpawnWorker is an injectable child-process adapter for tests, with the production default using node:child_process.spawn. `SpeechPort` exports `listDevices():Promise<DeviceInfo[]>`, `loadModel(model:ModelRef):Promise<void>`, `start(input:{runId:string,deviceId:string}):Promise<void>`, `stop(runId:string):Promise<void>`, `onUpdate(fn:(u:SpeechUpdate)=>void):()=>void`, `onError(fn:(e:SpeechError)=>void):()=>void`, and `close():Promise<void>`. `SpeechError={runId?:string,code:'device-unavailable'|'permission-denied'|'overloaded'|'model-invalid'|'worker-exited',message:string}`.

Requests are `{v:1,id:string,method:'devices'|'load'|'start'|'stop'|'shutdown',params:object}`. Responses echo `id` with either `{ok:true,result:object}` or `{ok:false,error:SpeechError}`; updates are `{v:1,event:'speech',data:SpeechUpdate}`. Enforce a 1 MiB line limit; diagnostics go to stderr. Stop acknowledges only after the input stream is closed. No audio is sent to a network service.

### A1: A real protected-window probe

**Files:** create the root configuration above; `src/main/platform/protectedWindow.ts`; `src/probes/capture-main.ts`, `src/probes/capture.html`; `tests/probes/window-order.test.ts`.

**Interfaces:** produce `createProtectedWindow(factory:WindowFactory, htmlPath:string):Promise<ProtectedWindow>`. `WindowFactory` accepts Electron-compatible constructor options and returns an injectable window with `setContentProtection`, `loadFile`, `show`, `hide`, and `destroy`. `ProtectedWindow` exposes `window` and `requestState:'requested'`; it does not claim verification.

- [x] **1. Add the minimal scaffold and failing boundary tests.** Configure `npm test` as `vitest run`, `typecheck` as `tsc --noEmit`, and `build` as `electron-vite build`. Initially configure only the `src/probes/capture-main.ts` main-process entry, emitted as `out/main/capture.js`; `probe:capture` runs the build and then `electron out/main/capture.js`. The probe loads `src/probes/capture.html` from the app repository; it is a development probe, not a distributable. C5 adds the product entries. Initialize Git only inside the new app root and include the spec/plan copies described by the master plan. Tests assert:

```ts
expect(events).toEqual(['construct-hidden', 'protect', 'load', 'show']);
expect(result.requestState).toBe('requested');
expect(eventsAfterProtectionError).not.toContain('show');
```

- [x] **2. Run** `npm test -- tests/probes/window-order.test.ts`. Expect FAIL until the factory exists; scaffolding errors are not the intended red result.
- [x] **3. Implement** the factory with `show:false`, `contextIsolation:true`, `sandbox:true`, and `nodeIntegration:false`. Apply `setContentProtection(true)` before loading/showing. On an exception, destroy and report the error. Deny child-window creation. The probe renders a unique test nonce, switches between picker/reading/controls, and sits above a moving test slide. These are probe states, not the product UI. Use the same factory for every later script-bearing window.
- [x] **4. Run** the focused test, `npm run typecheck`, and `npm run probe:capture`. Expect passing tests and a locally visible test island. Record this as **request exercised**, not **invisible**. Inspect the window through CUA.
- [x] **5. Commit** the config, factory, tests, and probe with `feat: add protected desktop capture probe`.

### A2: Local streaming worker and benchmark

**Files:** create the shared contracts, `SpeechPort.ts` and `.test.ts`; all `speech/peek_speech` files above; `speech/tests/test_protocol.py`, `test_audio.py`, `test_worker.py`; `tools/models.lock.json`; `tests/fixtures/speech/README.md`; `docs/evidence/speech.json`.

**Interfaces:** produce createSpeechPort/SpeechPort above; Python `run_worker(stdin,stdout,audio_factory,recognizer_factory)->int`, `main()->int` in `worker.py`, and `benchmark(model_id:str,wav_path:str,annotation_path:str)->dict` in `benchmark.py`. Inject audio/recognizer factories for deterministic lifecycle tests. Production factories use sounddevice and sherpa-onnx. The worker main accepts `--assets-dir` for its verified common VAD asset; development uses `tools/speech-assets`, and packaged builds use the bundled `speech-assets` resource directory.

- [x] **1. Write tests** for split/coalesced NDJSON lines, revised partials, unknown versions, microphone errors, and stopping during capture. Tests include:

```python
assert stop_reply["ok"] is True and fake_audio.closed
assert updates_after_stop == []
assert malformed_line_reply["ok"] is False
assert overload_error["code"] == "overloaded"
assert captured_audio_files == []
```

The TypeScript process test starts a fake worker, checks a request's matching response ID, kills it, and asserts all pending requests reject with `worker-exited`.

- [x] **2. Run** `uv run --project speech pytest speech/tests -q` and `npm test -- src/main/speech/SpeechPort.test.ts`. Expect failures at the missing implementations.
- [x] **3. Implement** the contract and a bounded capture queue. Capture mono audio at the device's supported rate; stream-resample to 16 kHz with soxr when necessary. Use local Silero VAD through sherpa-onnx with 200 ms pre-roll and 300 ms trailing audio so silence does not generate recognition progress and leading consonants are retained. Keep callback work minimal; decode off the callback thread. A queue exceeding one second emits overload and closes capture. Loading/warming a model must not open the microphone. Flush a final segment on a normal stop, but do not emit it after the stop acknowledgment.

Start with two actual candidates: Nemotron English 0.6B **160 ms INT8** and the English streaming Zipformer **20M 2023-02-17** INT8 model. Use official Sherpa release assets/documentation linked in the master plan. Lock archive URLs, byte counts, SHA-256, runtime file names, origin/license, and VAD assets after downloading and inspecting them. Do not invent hashes or model sizes. Test CPU with two and four inference threads. Compare GPU only if a compatible runtime is already available; record unavailable providers without changing drivers or installing a CUDA stack implicitly.

Use official licensed sample audio for decoder plumbing. Gate S also requires a real microphone reading of the test script on the reference laptop, including the user's voice when available. Keep consented test audio/annotations under the test fixture directory; normal sessions never save audio.

- [ ] **4. Run** both focused test commands, then `uv run --project speech python -m peek_speech.benchmark --model nemotron-en-160-int8 --wav tests/fixtures/speech/reading.wav --annotations tests/fixtures/speech/reading.json --output docs/evidence/speech.json`, and repeat with `zipformer-en-20m-int8`. Record real partials, decoder and resource measurements, and the live microphone lifecycle alongside OBS and a call when available. Hand a working local decoder to B4 for accepted tracking measurements. Gate S requires the combined A2 and B4 evidence against the master-plan targets. Record incomplete or failed targets and revise the candidate/runtime choice as needed before app integration.
- [x] **5. Commit** the worker, port, fixture provenance, and sanitized benchmark evidence with `feat: add local streaming speech worker`.

### A3: Capture evidence and go/no-go report

**Files:** create `tools/verify-capture.mjs`, `tests/probes/capture-evidence.test.ts`, and `docs/evidence/{capture,feasibility}.json`.

**Interfaces:** `CaptureCase={os,osVersion,arch,app,appVersion,mode,scenario,status:'passed'|'failed'|'not-tested',observation,evidencePath}`. `verifyCapture(cases:CaptureCase[],required:CaptureKey[]):{status:'passed'|'failed'|'not-tested',missing:CaptureKey[]}` is importable from the validator. Exit codes: 0 passed, 1 failed, 2 not-tested. `feasibility.json` records independent Gate C/Gate S results, reasons, tested versions, and blockers.

- [x] **1. Add failing tests:**

```ts
expect(verifyCapture([], required).status).toBe('not-tested');
expect(verifyCapture([exposedCase], [exposedKey]).status).toBe('failed');
expect(verifyCapture([blankRectangleCase], [exposedKey]).status).toBe('failed');
expect(verifyCapture([backgroundVisibleCase], [exposedKey]).status).toBe('passed');
```

Define these fixtures in the same test; a passed case requires an existing evidence file and all scenario observations, not a boolean entered without proof.

- [x] **2. Run** `npm test -- tests/probes/capture-evidence.test.ts`; expect FAIL before the validator is implemented.
- [ ] **3. Implement** the validator and conduct controlled capture tests: Meet in Chrome (tab/window/display), Zoom desktop (window/display), OBS (window/display), and OpenScreen (window/display). For every qualified OS/architecture, show/hide the island, switch scripts, reveal controls, and enter full-screen slides. Use only a test desktop/slide and test script; no third-party invitations or private meeting recordings. Inspect the saved video or a user-controlled receiving device. Pass only when underlying content is visible with no nonce, controls, black rectangle, or flash. Fail fast on a reproduced macOS full-display limitation; mark remaining unrun cases not-tested and investigate public supported alternatives before further broad build work. A filter inside Peek's own ScreenCaptureKit stream does not prove exclusion from someone else's recorder.
- [x] **4. Run** focused tests and `npm run verify:capture`. Expect unit tests PASS; the evidence command may legitimately return 1 or 2. Write the actual decision to `feasibility.json`. Do not convert unresolved Mac cases to green. Gate C failure/unavailability blocks stage C and triggers a concrete product decision; no scope change is assumed here.
- [x] **5. Commit** the validator and evidence with `test: record capture and speech feasibility`.
