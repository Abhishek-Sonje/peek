# Peek Tracking and Session Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn real or replayed speech updates into reliable reading positions and enforce the approved session lifecycle.

**Architecture:** Keep preparation and matching pure TypeScript, independent of Electron and React. A session controller owns the single microphone run and rejects stale events. A command-line adapter proves real speech integration before the desktop UI exists.

**Tech Stack:** TypeScript/Vitest and the SpeechPort contract from A2; inherit versions from the [master plan](2026-11-20-peek-implementation-plan.md).

**Spec:** [Approved Peek design](../specs/2026-11-19-peek-design.md), reading/recovery rules and session behavior.

## Global Constraints

All master constraints apply. "The saved script is immutable during a session; recognized speech changes the reading position, not the script text." "Do not continuously search the whole document and leap on common phrases." B1–B3 can run with deterministic fixtures while capture qualification is pending. B4 needs a working local decoder from A2 and supplies real following-delay evidence for Gate S. Gate C remains a separate requirement.

## Review Focus

1. CRLF, curly apostrophes, and multi-token normalization must map back to the original visible words: B1.
2. A revised or duplicated ASR partial must replace earlier text instead of appending it: B2.
3. Common phrases occurring twice must not select a distant or tied location: B2.
4. Late speech from an old run must not move a paused, closed, or newly selected script: B3.
5. Silence near the end must not be mistaken for completion without confirmed final-word evidence: B3/B4.

## File map and interfaces

```text
src/domain/script/{types,prepare,normalize}.ts        immutable display/matching maps
src/domain/tracking/{types,matcher,tracker}.ts       bounded matching and evidence
src/domain/session/{types,controller}.ts             one-session state machine
tests/fixtures/tracking/cases.ts                     named script/update fixtures
tests/{script,tracking,session}/*.test.ts             behavioral tests
tools/read-script.ts                                real worker-to-tracker CLI
speech/peek_speech/replay_audio.py                   paced WAV source for the speech worker
tests/fixtures/speech/reading.txt                    script for the existing licensed WAV replay
docs/evidence/tracking.json                         fixture and real-reading results
```

Public types:

```ts
type DisplayWord = {index:number; start:number; end:number; paragraph:number; sentence:number};
type MatchToken = {text:string; wordIndex:number};
type PreparedScript = {id:string; version:number; source:string; words:DisplayWord[]; tokens:MatchToken[]};
type TrackingResult = {wordIndex:number; mode:'following'|'holding'|'completed'; reason:string};
type TrackerConfig = {backParagraphs:1; forwardParagraphs:2; minScore:0.8; jumpMargin:0.15; jumpMatches:3};
```

Offsets are UTF-16 string offsets for DOM Range compatibility. Visible text always comes from `source`, never reconstructed normalized tokens. `prepareScript(id:string,source:string,version:number):PreparedScript` and `createTracker(script:PreparedScript,config?:TrackerConfig):Tracker` are the B1/B2 entry points. Tracker exports `beginRun(runId:string):void`, `push(update:SpeechUpdate,nowMs:number):TrackingResult`, `seekParagraph(delta:-1|1):TrackingResult`, `reset():TrackingResult`, `snapshot():TrackingResult`, and `tick(nowMs:number):TrackingResult`.

### B1: Prepare scripts without losing display positions

**Files:** create all script-domain files, `tests/script/prepare.test.ts`, and the shared named fixtures file.

**Interfaces:** produces prepareScript and all script types above. `normalizeSpeech(text:string):string[]` lives in `normalize.ts` and is also used by B2.

- [ ] **1. Write tests** covering empty/whitespace-only scripts, CRLF paragraphs, punctuation, curly apostrophes, and canonical English numbers. Require these exact outcomes:

```ts
expect(prepareScript('s', 'Today,\r\n\r\nwe begin.', 1).words.map(w => w.paragraph)).toEqual([0, 1, 1]);
expect(normalizeSpeech('We’re twenty four')).toEqual(['we', 'are', '24']);
expect(prepared.source.slice(prepared.words[0].start, prepared.words[0].end)).toBe('Today,');
expect(prepareScript('s', '   ', 1).words).toEqual([]);
```

Define `prepared` from the first fixture in that test. Additional fixtures assert NFKC/case normalization never changes stored source text and every match token maps to a valid display word.

- [ ] **2. Run** `npm test -- tests/script/prepare.test.ts`; expect failures at missing preparation/normalization functions.
- [ ] **3. Implement** preparation with stable source offsets, paragraph/sentence boundaries, and a separate normalized matching stream. Expand common English contractions consistently on both sides. Canonicalize ordinary integers from zero through 999,999, including grouped written digits; use deterministic exact parsing, not an LLM. Leave unfamiliar names or ambiguous spoken numbers unchanged and let the matcher hold/reconnect. Multiple normalized tokens may map to one display word; grouped spoken number tokens map to their last contributing display word. Empty scripts are valid editor data but cannot start a session.
- [ ] **4. Run** the focused tests and `npm run typecheck`; expect all offsets and normalization assertions to pass.
- [ ] **5. Commit** the script domain and tests with `feat: prepare scripts with stable reading positions`.

### B2: Conservative, bounded voice alignment

**Files:** create all tracking-domain files; `tests/tracking/continuation.test.ts`, `recovery.test.ts`, `revisions.test.ts`; extend the fixture file with fixed transcripts and expected positions.

**Interfaces:** produces Tracker above. Import SpeechUpdate from A2. No file writes, microphone calls, UI timers, or Electron imports occur here.

- [ ] **1. Write behavioral fixtures** for ordinary continuation, silence, fillers, a substituted phrase, a 20-second detour, return, nearby sentence repetition, forward paragraph skip, a distant identical phrase, revised partials, and duplicate revisions. Use a local `u(runId,segmentId,revision,text,isFinal=false):SpeechUpdate` fixture factory that fills `v:1` and deterministic timing values. Assertions include:

```ts
expect(afterDuplicate.wordIndex).toBe(beforeDuplicate.wordIndex);
expect(afterUnrelatedSpeech.wordIndex).toBe(beforeDetour.wordIndex);
expect(afterClearNearbyReturn.mode).toBe('following');
expect(afterAmbiguousRepeatedPhrase.wordIndex).toBe(beforeAmbiguity.wordIndex);
expect(script.source).toBe(originalSource);
```

Each `before`/`after` value is produced by the named fixture's explicit sequence of tracker.push calls in the same test; compare expected exact word indices from the fixture, not just these invariants.

- [ ] **2. Run** `npm test -- tests/tracking`; expect the recovery/revision assertions to fail before implementing the matcher.
- [ ] **3. Implement** `matchSpeech(script:PreparedScript,cursor:number,tokens:string[],config:TrackerConfig):MatchDecision` in `matcher.ts`; `MatchDecision={kind:'advance'|'hold',wordIndex:number,score:number,matched:number,margin:number}`. Search only the current paragraph, one behind, and two ahead. Use a prebuilt local token-anchor index and weighted edit alignment over at most the last 12 recognized tokens; examine at most 64 nearby candidate anchors so a very long paragraph does not freeze the UI. Return hold on a tie rather than choosing an arbitrary location.

Continuation within the next three visible words requires score ≥0.8 and at least two matching context tokens; previously confirmed context can supply the first token. Larger forward/backward movement additionally requires at least three matched non-filler tokens and a ≥0.15 margin over the runner-up. Discard isolated fillers (`um`, `uh`, `erm`) for matching. Treat confidence as internal evidence, not a user-facing accuracy percentage. Numeric defaults can be tuned only with recorded fixture/benchmark changes and a documented reason.

Track `(runId,segmentId,revision)`. A newer revision replaces that segment's hypothesis; duplicate/older revisions do nothing. Do not append revised text or reconsume an unchanged suffix. Keep a confirmed anchor so a shrinking hypothesis cannot cause a large rewind without new matching evidence. `tick` may update status; it never advances a word merely because time passed.

- [ ] **4. Run** `npm test -- tests/tracking` and `npm run typecheck`. Expect exact positions in all fixtures, no timer advancement, and bounded matching on a 20,000-word fixture. Measure matching compute time separately from speech latency; aim for <20 ms per update on the reference laptop.
- [ ] **5. Commit** with `feat: follow speech with bounded script alignment`.

### B3: One session and one microphone run

**Files:** create `src/domain/session/{types,controller}.ts` and `tests/session/controller.test.ts`.

**Interfaces:** `createSessionController(deps:{speech:SpeechPort,now:()=>number,newId:()=>string}):SessionController`. Controller methods are `select(script:PreparedScript)`, `prepare(model:ModelRef)`, `play(deviceId:string)`, `pause()`, `seekParagraph(delta:-1|1)`, `restart()`, `summon()`, and `close()`, all returning `Promise<SessionSnapshot>`; also `snapshot():SessionSnapshot`, `tick():void`, and `subscribe(listener:(snapshot:SessionSnapshot)=>void):()=>void`. `SessionSnapshot={sessionId:string|null,scriptId:string|null,phase:'idle'|'selecting'|'preparing'|'ready'|'following'|'holding'|'paused'|'hidden'|'completed'|'error',wordIndex:number,runId:string|null,error:SpeechError|null}`.

- [ ] **1. Write tests** with an injected fake SpeechPort and clock. Assert:

```ts
expect(speech.start).not.toHaveBeenCalled(); // after select + prepare
expect(speech.stop).toHaveBeenCalledWith(oldRunId); // pause/hide/close
expect(afterLateOldRunEvent.wordIndex).toBe(positionBeforeLateEvent);
expect(afterReopen.phase).toBe('paused');
expect(afterSilenceNearEnd.phase).not.toBe('completed');
```

Also test rapid double Play, model-load failure, a late final event during script switching, seek while following, empty-script Play, and device removal. Fixture setup defines the snapshots/IDs from actual controller actions.

- [ ] **2. Run** `npm test -- tests/session/controller.test.ts`; expect failures until controller transitions exist.
- [ ] **3. Implement** serialized commands. Every Play/resume/seek-to-listening allocates a new runId and resets recognition evidence while preserving the intended cursor. Invalidate the old runId **before** awaiting stop, so flushed/late events cannot move the pointer. A second Play cannot open a second input stream. Seek restarts listening only if the preceding phase was following/holding; otherwise remain paused. Hide stops capture; reopen preserves position and requires Play. Close ends the session. Restart returns to word zero without automatically listening.

Complete only after confidently matching the last word with at least two tokens of final-phrase evidence, followed by an ASR final event or 300 ms of stable final-word evidence. Silence without that evidence never completes. On completion, stop/invalidate the run before publishing completed. The window layer may show completion for 500 ms, then hide. Errors pause safely and expose a specific retry path.

- [ ] **4. Run** session tests plus all prior domain/worker tests. Expect zero active fake captures after Pause/Close and no updates accepted from stale runIds.
- [ ] **5. Commit** with `feat: enforce safe teleprompter session lifecycle`.

### B4: Real speech-following CLI

**Files:** create `tools/read-script.ts`, `speech/peek_speech/replay_audio.py`, `speech/tests/test_replay_audio.py`, `tests/session/speech-integration.test.ts`, `tests/fixtures/speech/reading.txt`, and `docs/evidence/tracking.json`. Update the worker entry point to select the replay source when explicitly requested. Pin `tsx` in the npm development dependencies and lockfile, and add package script `read:script` using `tsx tools/read-script.ts`.

**Prerequisite:** A2 has a local decoder that loads and emits real updates with a working capture lifecycle. Gate S is the outcome to assess after measuring real tracking and compiling the A2 and B4 results.

**Interfaces:** consume prepareScript, SessionController, and real SpeechPort. CLI arguments are `--script`, `--model`, `--device`, and optional `--replay <wav>`. Print `{phase,wordIndex,visibleWord,receivedAtMs}` on change. For following-delay evidence, timestamp receipt of the accepted tracking update on the CLI's monotonic clock and distinguish it from manual position changes.

- [ ] **1. Add tests.** A fake process emits revised partials, detour text, and a stale event after pause. Assert the printed sequence matches the expected positions and capture starts once. Test that the replay adapter starts only on explicit start, feeds the worker in input order at source cadence, and closes on stop or EOF without opening a microphone. Create `tests/fixtures/speech/reading.txt` from the `transcript` in the existing `tests/fixtures/speech/reading.json` for use with `reading.wav`.
- [ ] **2. Run** `npm test -- tests/session/speech-integration.test.ts` and `uv run --project speech pytest speech/tests/test_replay_audio.py -q`. Expect failures before the CLI and replay adapters exist.
- [ ] **3. Implement** the CLI with stop-on-exit and sanitized errors. Add the opt-in WAV adapter and wire `--replay` to the worker's source selection. The adapter opens the file on explicit start and feeds PCM at the file's sample cadence through the existing bounded queue, resampler and real decoder. It closes the file on stop and signals the decoder to drain and finalize at EOF. Both sources emit real SpeechPort updates through the same controller. Audio pacing applies only to delivery of the WAV samples. Every accepted position comes from tracker evidence.
- [ ] **4. Run** the focused tests and exercise both sources with the working A2 model ID in place of `<candidate-id>`:

  - Replay smoke: `npm run read:script -- --script tests/fixtures/speech/reading.txt --model <candidate-id> --replay tests/fixtures/speech/reading.wav`. The licensed sample demonstrates integration and cleanup. Its absent word timings leave it unqualified for latency.
  - Live test: `npm run read:script -- --script docs/benchmarks/reading-150.txt --model <candidate-id> --device default`. Exercise the approved pause/repeat/skip/detour reading and verify capture closes on exit.
  - Gate S measurement: run consented readings with verified word-end annotations at the target paces, including the OBS and separate call workloads in the master plan. Replay annotated A2 audio through the same decoder and tracker where available. Map the audio sample timeline to the CLI's monotonic clock and measure from each annotated word end to receipt of the first tracking update that accepts that word. Record median and p95 against 500 ms and 1,000 ms, report unmatched words and coverage, and keep real speech false jumps and rejoin times in the evidence. Record missing annotations, hardware or workloads as not-tested. Gate S requires the combined A2 and B4 evidence.
- [ ] **5. Commit** with `test: verify live script following without the UI`.
