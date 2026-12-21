# Independent Block A review and fix verification

Reviewed: 8128dc1c5aee501318a4ea3bdd7d8ec0eb42c796, all Block A additions from the empty tree.
Method: one independent fresh-context reviewer (gpt-6.2-astra), read-only. The main agent implemented fixes; no second review was requested under the Native single-review workflow.

No Critical issues; four Important issues and one Minor issue.

## Important findings fixed

1. VAD/decoder boundaries: real Zipformer finalized 775 ms into the next utterance after five seconds of silence, losing its onset. An ordered VAD closure event now flushes pending audio/decoder lookahead and starts a fresh stream before another onset. Automatic decoder endpoints are disabled because VAD owns the boundary. Real two-utterance regressions for both candidates failed before the fix and passed afterward.
2. Fault recovery/double close: Python retained a dead active capture after an asynchronous fault, blocking reload/restart, and stop could close hardware a second time. A guarded close path owns hardware closure; the command loop joins/reaps faulted captures. Reload, restart and concurrent stop/fault regressions all failed before the fix and passed afterward.
3. Capture evidence: unknown versions and a checksummed text file could qualify. Passing now requires concrete versions, video-recording evidence, checksum, real video geometry/frame count independently measured by ffprobe, matching frame count and complete human all-frame/scenario observations. Unknown versions, fake video and fabricated frame count tests failed before the fix and passed afterward. The small generated ten-frame fixture is synthetic unit-test input, never capture qualification.
4. Annotation measurement: word delay compared the entire reading prefix against each local segment. It now accumulates segments and replaces current revisions, ignoring stale/finalized updates. A revised-partial/two-final-segment test failed before the fix and passed afterward. Unannotated sample delays remain null.

## Deferred minor

SpeechPort.close() emits a worker-exited error notification on successful intentional disposal. Its promise resolves and the process is stopped, but downstream subscribers should distinguish disposal from unexpected exit. Deferred: separate graceful cleanup, suppress expected exit and make concurrent close idempotent, with a regression test. This is not claimed fixed.

## Declined-to-judge rulings

- Actual first-frame visibility, OBS/call microphone concurrency, both Mac architectures and annotated human-reading targets remain required but unqualified. Invalid capture attempts establish neither exposure nor exclusion. These stay not-tested, with product qualification blocked.
- Tracking, visual settling, product UI and release qualification are later-block work. The explicit user instruction stops before Block B. These were not implemented or claimed validated; integration remains future work.

## Final verification

See the [archived execution log](https://github.com/Abhishek-Sonje/peek/blob/4e9acae8f5762a2fc9c0c9355612baf8738c0edf/docs/superpowers/plans/peek-execution-status.md) for the final observed whole-suite, build and evidence results. The original reviewer verdict was changes required. Four Important findings were resolved by RED-to-GREEN regressions; this is not a claim of a second reviewer approval. Both gates remain not-tested.
