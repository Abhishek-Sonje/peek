# Peek Desktop App and Qualification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the approved library, two-line island, settings, and locally qualified desktop packages.

**Architecture:** Electron main owns persistence, downloads, platform behavior, and the B3 controller. A context-isolated preload exposes only named product operations. React windows consume immutable snapshots and render script text as text, with no renderer filesystem or arbitrary worker access.

**Tech Stack:** Inherit pinned versions from the [master plan](2026-11-20-peek-implementation-plan.md); use React Testing Library/jsdom for interaction tests and CUA for real-window/browser visual verification. Lock compatible ancillary dependencies when first introduced.

**Spec:** [Approved Peek design](../specs/2026-11-19-peek-design.md).

## Global Constraints

All master-plan constraints apply. Start this stage only after Gate C and Gate S pass, or the user has explicitly approved a documented scope change. "Store scripts and preferences in the operating system's application-data directory." "Presenting after setup must work without it" refers to the network. Model switching occurs between sessions. No demo pace slider belongs in the real island.

## Review Focus

1. Out-of-order autosaves, partial writes, and restart recovery: C1.
2. A previously selected monitor disappears or has negative desktop coordinates: C2.
3. Long unbroken text and fractional scaling clip highlight ends: C3.
4. Cancelled downloads, malicious archive paths, and active-model removal: C4.
5. Packaged-worker permission denial, late callbacks, and app exit leave no microphone process: C5.

## File map

```text
src/main/storage/{scripts,settings,atomicJson}.ts   durable local files
src/shared/{app,bridge}.ts                        renderer contracts
src/main/platform/{placement,shortcuts,tray}.ts    native behavior
src/main/windows.ts                              protected product windows
src/main/models/{catalog,download,installed}.ts   local model management
src/main/{ipc,index}.ts                           validated operations/composition
src/preload/index.ts                             narrow context bridge
src/renderer/{main,island}.{html,tsx}             local renderer entries/mounts
src/renderer/library/{Library,Editor}.tsx
src/renderer/island/{Picker,Reader,Highlight}.tsx
src/renderer/island/{layout,geometry}.ts
src/renderer/settings/Settings.tsx
src/renderer/styles/{tokens,app}.css
speech/peek_speech/install_model.py               controlled archive extraction
resources/{models.catalog.json,entitlements.mac.plist}
electron-builder.yml, tools/package-worker.mjs    native package resources
speech/entry.py                                 frozen worker entry point
tests/{storage,platform,renderer,models,integration}/
docs/evidence/{release,visual}/                   local verification evidence
```

### C1: Durable scripts and autosaving editor

**Files:** create storage modules; `src/shared/app.ts`; library/editor components; `tests/storage/scripts.test.ts` and `tests/renderer/editor.test.tsx`.

**Interfaces:** `ScriptRecord={id:string,title:string,text:string,revision:number,updatedAt:string}`. `createScriptStore(root:string):ScriptStore` exposes `list()`, `get(id)`, `create({title,text})`, `save({id,title,text,expectedRevision})`, and `delete(id)`, returning Promises of records or void. `Settings={modelDirectory:string,modelId:string|null,deviceId:string,displayId:string|null,anchor:{xFraction:number,yOffset:number},textSize:20|24|30,summonShortcut:string,launchAtLogin:boolean}`. `createSettingsStore(root)` exposes `read():Promise<Settings>` and `write(patch:Partial<Settings>):Promise<Settings>`.

- [ ] **1. Write tests** using temporary directories and an injected filesystem-failure seam. Assert persistence across a second store instance, rejection of stale revisions, the previous acknowledged content after an interrupted write, and truthful editor state:

```ts
expect(await reopened.get(saved.id)).toEqual(saved);
await expect(store.save(staleUpdate)).rejects.toMatchObject({code:'revision-conflict'});
expect(await store.get(id)).toEqual(lastAcknowledgedRecord); // failed rename
expect(screen.getByText('Could not save')).toBeVisible();
expect(screen.getByRole('button', {name:'Present'})).toBeDisabled();
```

Test fixtures define saved/stale records through actual store calls. Add a rapid typing test where the older save resolves last; the newest draft must remain visible and pending until acknowledged.

- [ ] **2. Run** `npm test -- tests/storage tests/renderer/editor.test.tsx`; expect the persistence and Present-state tests to fail before implementation.
- [ ] **3. Implement** one schema-versioned JSON file per script and a settings file under `app.getPath('userData')`. Serialize writes per script, check expectedRevision, write a sibling temp file, flush it, then rename. Keep a last-good backup and recover it explicitly if the current file is corrupt; never silently replace corrupt data with empty text. Limit script bodies to 1 MiB UTF-8 and show a specific error without losing the draft. Atomic-write retries for transient Windows access errors are bounded to three attempts. Ignore unfinished temp files during normal listing.

Build the title/list/plain editor from the approved sketch. Autosave after 400 ms idle and flush before Present. Order by last edited. Delete requires explicit confirmation. A session uses the selected saved revision as an immutable snapshot even if later edits occur. Do not connect renderer components directly to node:fs; C5 supplies the production bridge. Component tests inject the typed operations.

- [ ] **4. Run** the focused tests, typecheck, and the configured build. Expect restart persistence, correct revision conflict behavior, and no false Saved state. Reopen at least three scripts in the real app once C5 composes it.
- [ ] **5. Commit** with `feat: add durable scripts and autosaving editor`.

### C2: Island placement, shortcuts, and resident lifecycle

**Files:** create placement/shortcuts/tray modules, `src/main/windows.ts`, `tests/platform/placement.test.ts`, `shortcuts.test.ts`, and `lifecycle.test.ts`.

**Interfaces:** `placeIsland(displays:DisplayInfo[],settings:Settings,size:{width:number,height:number}):{displayId:string,x:number,y:number,width:number,height:number}`; `DisplayInfo={id:string,primary:boolean,workArea:{x:number,y:number,width:number,height:number},scaleFactor:number}` maps Electron IDs to strings and uses device-independent pixels. `createWindowHost(deps):WindowHost` exports `showLibrary()`, `showPicker()`, `showReader(snapshot:SessionSnapshot)`, `hideIsland()`, and `destroyAll()`. All script-bearing windows use A1's factory. `registerSummon(accelerator:string,onSummon:()=>void):{registered:boolean,dispose:()=>void}` reports conflicts.

- [ ] **1. Add tests** for a 560 px default island centered under the selected camera area, fallback after monitor removal, negative-origin displays, tiny work areas, conflicting shortcuts, and hiding during speech:

```ts
expect(position.displayId).toBe(primary.id); // saved display disconnected
expect(position.x).toBeGreaterThanOrEqual(selected.workArea.x); // may be negative
expect(registration.registered).toBe(false); // injected occupied accelerator
expect(snapshotAfterSummon.phase).toBe('hidden');
expect(activeCaptureCount).toBe(0);
```

Lifecycle fixture connects a fake WindowHost and the real B3 controller.

- [ ] **2. Run** `npm test -- tests/platform`; expect placement/lifecycle assertions to fail initially.
- [ ] **3. Implement** default top-center placement with an 8 DIP offset within the selected display's usable work area; persist a dragged anchor as a display-relative fraction and vertical offset. Clamp within that display, not global coordinate zero. Recalculate on display removal and size/DPI changes. Use a frameless, non-taskbar, always-on-top floating island; verify full-screen workspace behavior on Mac rather than assuming it. Avoid taking focus away from a presentation while normal tracking updates render.

Use Ctrl+Alt+P / Option+Command+P initially, with registration failure visible in settings and Present still usable. Dispatch summon through B3; a shortcut must never start listening. Close-library keeps the tray/menu-bar utility resident. Quit stops capture and closes the worker before process exit; after a three-second shutdown timeout, terminate the child and finish quitting. Launch-at-login defaults off. Opening a second app instance restores the existing utility rather than starting another worker.

- [ ] **4. Run** platform tests and typecheck. In CUA, verify summon/hide/reopen, no focus theft during reading, full-screen slides, and real display placement. Record actual multi-display/DPI coverage; a simulated display test does not certify untested hardware.
- [ ] **5. Commit** with `feat: add camera-adjacent island and desktop controls`.

### C3: Real two-line reader and smooth highlight

**Files:** create Picker/Reader/Highlight, layout/geometry modules, shared CSS tokens, `tests/renderer/reader.test.tsx`, `tests/renderer/layout.test.ts`, and a development-only reader harness.

**Interfaces:** `layoutScript(source:string,width:number,measure:(text:string)=>number):VisualLine[]`, with `VisualLine={start:number,end:number}` using original UTF-16 offsets. `getReadingFrame(script:PreparedScript,lines:VisualLine[],wordIndex:number):{current:VisualLine,next:VisualLine|null,highlight:{start:number,end:number}}`. `Reader` consumes `{script,snapshot,settings,onCommand}`; Picker consumes saved script summaries and selection/Play callbacks. `onCommand` is a typed product command, not an arbitrary Electron operation.

- [ ] **1. Add tests** for normal wrapping, the final line with no next line, a 200-character unbroken URL, font/width changes, and rendering source text without interpreting HTML. Assert:

```ts
expect(frame.next).toBeNull(); // final visual line
expect(lines.every(line => measure(source.slice(line.start,line.end)) <= width)).toBe(true);
expect(screen.queryByRole('slider', {name:/pace/i})).toBeNull();
expect(screen.getByText('<script>alert(1)</script>')).toBeVisible();
```

The development harness also exposes first/last words, narrow and wide words, and line transitions for actual browser geometry checks; do not use jsdom geometry to claim clipping is fixed.

- [ ] **2. Run** `npm test -- tests/renderer/reader.test.tsx tests/renderer/layout.test.ts`; expect the frame/wrapping assertions to fail before implementation.
- [ ] **3. Implement** measured natural line wrapping from the real script, not the mockup's fixed sentence array. Use grapheme boundaries for unbroken text that exceeds a line. Render only the current and next visual lines, with transition layers as needed. Map the active word's intersection with the line into a DOM Range so kerning and original punctuation are measured accurately. A very long word may span visual lines; highlight its current visible fragment without overflowing.

Use one retained rounded marker and at least 4 px of clipping-safe inset; no separate animated cap pieces. Start with the preview's 280 ms marker transition and 380 ms line transition, reducing durations when speech updates arrive faster so the visual does not accumulate lag. Retarget from the current animated position; never queue every intermediate word. Crossfade the marker on line changes and ease text movement, without scaling text. Respect prefers-reduced-motion. Controls appear on hover/focus and remain keyboard accessible. Apply 20/24/30 px text options with 28/36/40 px line heights. Use locally bundled Manrope from its official distribution, with its font license included; no renderer font downloads. The live reader has no simulation controls or confidence percentages. An empty picker shows Add a script and opens the library; a selected script has an explicit Play action, disabled while its model is unavailable/preparing. Renderer test files use jsdom and import `@testing-library/jest-dom/vitest` so visibility/disabled assertions run against the intended environment.

- [ ] **4. Run** the focused tests, typecheck, and build. Through CUA, inspect the harness and real island at normal and fractional render scales (1.25, 1.5, 1.75), different font sizes, first/final words, line changes, and rapid updates. Check actual visible marker bounds and save screenshots. Test fractional layout in the harness without changing the user's OS settings. No detached ends, clipped curves, stretched text, stale animation queue, or inaccessible controls.
- [ ] **5. Commit** with `feat: render a smooth two-line voice-following reader`.

### C4: Model setup and settings

**Files:** create model modules, `resources/models.catalog.json`, Settings.tsx, `speech/peek_speech/install_model.py`, `tests/models/download.test.ts`, `installed.test.ts`, `speech/tests/test_install_model.py`, and `tests/renderer/settings.test.tsx`.

**Interfaces:** `ModelCatalogEntry={id,name,artifactUrl,sha256,downloadBytes,unpackedBytes,files,license,qualification}`; reuse A2's verified assets/evidence. `installModel(id:string,directory:string,onProgress:(received:number,total:number)=>void,signal:AbortSignal):Promise<ModelRef>`, `listInstalled(directory):Promise<ModelRef[]>`, `removeModel(id:string):Promise<void>`. Settings operations choose a model directory through a native directory picker; renderer sends a catalog ID, never a download URL or filesystem deletion path. Python `unpack_model(archive_path:str,target_dir:str,allowed_files:list[str])->dict` is a separate installer mode of the bundled worker executable, not a speech request.

- [ ] **1. Write tests** for cancellation, wrong hashes, insufficient free space, archive traversal, restart after a partial download, switching during a session, and removing an active model:

```ts
expect(await listInstalled(root)).toEqual([]); // cancelled/corrupt install
await expect(removeActiveModel()).rejects.toMatchObject({code:'model-in-use'});
expect(screen.getByRole('button',{name:'Play'})).toBeDisabled(); // preparing
```

```python
assert rejects_archive_member('../outside.onnx')
assert not outside_file.exists()
```

Use a tiny locally generated fixture archive; these tests never download full models.

- [ ] **2. Run** `npm test -- tests/models tests/renderer/settings.test.tsx` and `uv run --project speech pytest speech/tests/test_install_model.py -q`; expect relevant missing-implementation failures.
- [ ] **3. Implement** streamed downloads to a dedicated staging directory, cancellation cleanup, SHA-256 verification, and safe extraction (Python tarfile data filter plus explicit approved file checks; reject symlinks/hardlinks and paths outside staging). Require free space for archive + unpacked files + 256 MiB reserve. Promote an install only after all expected files validate. An interrupted staging directory never appears Ready. Retry restarts cleanly; download resume is not required.

Show only models qualified by A2/B4, a measured recommended default, size/memory/hardware information, and provenance for any response estimate. Do not fill the catalog with invented percentages. At least two genuinely tested choices are the target; if only one qualifies, keep that limitation explicit before release. Settings include microphone, directory, reading size/position reset, shortcut, and launch-at-login. Changing/removing the active model is blocked; downloads may finish without switching it. Warm-up shows Preparing model and uses no microphone.

- [ ] **4. Run** focused tests and typecheck, then download one qualified model to a chosen directory, cancel/retry an alternative, restart, and present offline. Expect consistent installed state, correct storage location, and no recognition network traffic. Compare network behavior with the documented download path rather than disabling the user's network globally.
- [ ] **5. Commit** with `feat: manage local models and presentation settings`.

### C5: Compose, package, and qualify the app

**Files:** create main/preload/renderer entries, `src/shared/bridge.ts`, `src/main/ipc.ts`, `electron-builder.yml`, `tools/package-worker.mjs`, `speech/worker.spec`, macOS entitlements, `tests/integration/app.test.ts`, `tests/integration/bridge.test.ts`, and `docs/evidence/release.json`. Extend electron-vite configuration with separate library/island/preload builds and root package scripts.

**Interfaces:** expose `window.peek` via contextBridge with `openLibrary`, `listScripts`, `getScript`, `createScript`, `saveScript`, `deleteScript`, `presentScript({id,revision})`, `sessionCommand(command:SessionCommand):Promise<SessionSnapshot>`, `getSettings`, `updateSettings`, `chooseModelDirectory`, `listDevices`, `listModels`, `installModel(id)`, `cancelModelInstall(id)`, `removeModel(id)`, and `onSession(listener:(snapshot:SessionSnapshot)=>void):()=>void`. These map to C1/C4, A2, and B3 types. `SessionCommand={type:'play',deviceId:string}|{type:'pause'|'restart'|'previous-paragraph'|'next-paragraph'|'close'|'summon'}` is shared with Reader's onCommand. Every IPC payload is runtime-validated, sender-checked, and limited to named operations. The main process resolves the saved revision/model paths. Use explicit `{ok:true,value}` / `{ok:false,error:{code,message}}` response envelopes, unwrapped by preload into rejected promises preserving error codes; do not rely on Electron serializing custom Error properties.

- [ ] **1. Write integration tests** for unsaved/obsolete Present, renderer attempts to invoke unknown IPC operations, model errors, stale speech after switching scripts, and quitting during capture. Assert:

```ts
await expect(presentScript({id,revision:oldRevision})).rejects.toMatchObject({code:'revision-conflict'});
expect(activeCapturesAfterQuit).toBe(0);
expect(workerAliveAfterQuit).toBe(false);
expect(snapshotAfterLateUpdate.scriptId).toBe(newScriptId);
```

The integration harness composes the real store/controller with injectable platform/process adapters. Also assert that a completion timeout from a previous session cannot hide or close a newly started session. It does not replace the manual native-window/capture checks.

- [ ] **2. Run** `npm test -- tests/integration`; expect failures until the real composition and bridge exist.
- [ ] **3. Compose** the app with A1's protected-window factory, real SpeechPort, storage, settings, and host. Preload exposes no raw ipcRenderer, child_process, or filesystem. Load local bundled content under a restrictive CSP; deny unexpected navigation/new windows. Check/request Mac microphone permission in response to Play, never at startup; map denial to the existing permission-denied error without opening the input stream. Start the frozen worker by absolute resource path with `shell:false` and `windowsHide:true` on Windows. Place the onedir PyInstaller build under `process.resourcesPath/bin/peek-speech`; `speech/entry.py` imports and calls `peek_speech.worker.main()`. Users do not install Python. Add model/file-aware errors and bounded worker shutdown. Only close a completed session after the 500 ms display interval if its sessionId and completed phase still match; a new session invalidates that callback. Set the product main entry to `out/main/index.js`, retaining `out/main/capture.js` for the probe.

Configure `package:worker` as `node tools/package-worker.mjs` and `package` as `electron-builder`; build the worker with Python 3.12 and native dependencies on each target OS/architecture. Use v26 `extraResources`, include model/runtime/font license notices, and bundle the small verified VAD asset under `speech-assets`. Keep user-downloaded ASR model caches out of the installer. On Mac include the microphone purpose string, audio-input entitlement, and required signing of the app/helper/native libraries. Verify permission denial and a later allowed attempt in the **packaged** app; developer Python permission does not qualify the helper. Signing/notarization requires user-owned credentials at release time; do not purchase credentials or claim an unsigned local build is a signed release.

- [ ] **4. Run** `npm test`, `npm run typecheck`, `uv run --project speech pytest speech/tests -q`, `npm run build`, and `npm run package:worker`. On the native Windows build run `npm run package -- --win nsis --x64 --publish never`; on each native Mac architecture run the corresponding `--mac dmg --arm64` or `--mac dmg --x64`, also with `--publish never`. Do not upload anything. Inspect installation/launch, three-script persistence, model selection, offline reading, shortcuts, window placement, hover/keyboard controls, completion, errors, and exit through CUA. Repeat A3's actual capture matrix against packaged binaries and B4's speech/concurrency benchmarks. Mark missing hardware, credentials, or recordings not-tested; release.json must enumerate these blockers. A fresh independent whole-change review checks spec coverage and material bugs before delivery. No more testing/polishing rounds after passing checks unless a change or unresolved failure warrants them.
- [ ] **5. Commit** with `feat: package and qualify Peek desktop app`. Deliver only artifacts and support claims supported by the evidence; retain macOS/architecture blockers openly if they remain unresolved.
