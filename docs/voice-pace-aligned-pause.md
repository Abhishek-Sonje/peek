# Voice Pace pause tracking: diagnosis and redesign

## Bottom line

The matcher is the biggest problem I can prove. It needs the last words of the transcript to match the script exactly, so one wrong word at the end means it cannot land correctly. The highlight also runs about 480 ms past your last word before it freezes.

The candidate is a fuzzy aligner behind `PEEK_ALIGNED_PAUSE=1`, on top of `main`. It does much better in simulation. **It is not proven on your voice and is not ready to launch.** Your recordings and the 64-pause replay are not in the repo, and the Parakeet model could not be downloaded here, so I could not trace your actual misses one by one. The findings below show how the pipeline fails, not how often each failure happens to you.

## Where the misses come from

| Stage | Finding | How it was checked |
| --- | --- | --- |
| Highlight movement | Quiet is reported 550 to 570 ms after speech ends and speech 70 to 90 ms after it starts. The highlight overshoots by about 480 ms, or 1.2 words at 150 WPM, even with a perfect WPM setting. | Real Silero VAD and `PauseTail` on the repo's one LibriSpeech clip, with artificial cuts and noise |
| Audio window | Clipping of the last word is unlikely. The 4 s window keeps about half a second after speech ends, and no pause went undetected (21 cuts, 3 noise levels). | Same |
| Model | Unknown for your mic. A wrong or missing last word leaves the current matcher exactly right about 1% of the time, usually one short. A wrong second-last word means it does not move. | Simulated transcripts |
| Alignment | Even with a perfect transcript it lands exactly 87 to 89% of the time. It searches only the current paragraph, plus the previous paragraph's final word near the boundary. | Simulated transcripts |
| Rejection | If the longest matching ending appears twice in the paragraph, it holds, even when one copy is beside the highlight. | Code |
| Lateness | The result arrives about 720 ms plus decode time after you stop. If you resume sooner, it is dropped. | VAD run; decode time on your GPU is unmeasured |

To get your 2 in 5 from transcription errors alone, about 20% of words would have to be wrong. Your repo's earlier full-take Parakeet runs differed from the script by 9 to 13%, where the current matcher scores about 60%. Either tail transcripts on your mic are worse than those takes, or late results and other causes take a share. The trace below separates these.

Your guarded rewind fixes the boundary case you found. It leaves the exact-match requirement in place, so it gains only 0 to 2 points in the table below.

## Designs compared

Exact last-word accuracy, **simulated**: random word errors, 8-word transcripts, highlight 1 to 5 words ahead, the three benchmark scripts.

| Words transcribed wrong | 0% | 5% | 10% | 20% | 30% |
| --- | --- | --- | --- | --- | --- |
| Current | 87 | 73 | 61 | 39 | 26 |
| Current + step back the overshoot | 91 | 79 | 69 | 51 | 38 |
| Your rewind trial | 89 | 74 | 63 | 40 | 26 |
| Exact match, whole script, nearest wins | 100 | 92 | 84 | 72 | 58 |
| **Fuzzy aligner** | 100 | 98 | 96 | 92 | 88 |

By situation, exact %, also simulated:

| Situation | Current | Aligner |
| --- | ---: | ---: |
| Clean transcript | 89 | 100 |
| Last word slightly wrong | 1 | 92 |
| Second-last word wrong | 17 | 100 |
| Repeated phrases | 82 | 99 |
| About 11 words skipped | 70 | 88 |
| Earlier sentence re-read | 58 | 100 |
| 4 script words, then 4 off script | 0 | 78 |
| Completely off script | 0 | 0 |
| One unrelated word after the last one | 89 | **52** |

On README prose that was not used for tuning, the aligner scored 100, 98, 95, 90, 86. These figures are still optimistic: I tuned about a dozen constants against this same kind of error, and real mishearings cluster more than random ones.

| Design | What it addresses | Cost | Verdict |
| --- | --- | --- | --- |
| Step back the overshoot | Highlight running on. Does not read words, so does nothing for repeats, skips or asides. | None | Included, as the fallback too |
| Exact match over the whole script | Paragraph limits and repeats. Still fails on wrong words. | Negligible | Too brittle |
| Fuzzy alignment with a position prior | Wrong, split or joined words, paragraph limits, repeats, moderate skips | About 4 ms (5 ms p95) on a 24,000-character script here; same single transcription | **Built** |
| Continuous alignment from streaming partials | Late results and accumulated drift | Continuous GPU. Your repeatability runs showed 59% median GPU use; earlier following delay was 390 ms median | Next, if results often arrive too late |
| Word timestamps and probabilities | Telling an extra word from a misheard one; spotting a dropped last word | `transcribe-cpp` 0.4.1 exposes them; untested with your model | Next, if those cases show up |
| Scoring candidate words against the audio | Mishearings text matching cannot resolve | I found no API for it in the Python wrapper; likely a second model | Not yet justified |
| Highlight a phrase when unsure | Makes errors less jarring, does not improve exact accuracy | UI work | Optional; the aligner already reports when it is unsure |

The built design is the hybrid: WPM moves the highlight, speech evidence anchors it at each pause.

| Design | Repeated phrases | Skipped words | Off script |
| --- | --- | --- | --- |
| Current | Holds | Follows within the paragraph if the ending is exact | Stays where the highlight ran |
| Step back | No effect | A forward skip gets slightly worse | Steps back only |
| Exact, whole script | Nearest copy | Follows anywhere if exact | Holds unless the words are in the script |
| Fuzzy aligner | Nearest copy; holds if two are about equal | Up to 25 ahead or 40 back | Usually holds; an aside can push it past |
| Streaming partials (expected) | Continuity separates copies | Needs a rule to reacquire | Needs a rule to stop |
| Word timestamps (expected) | No change | No change | Gaps may help mark an aside |
| Phrase highlight | No change | No change | Shows the uncertainty |

## What changes with the flag on

1. At quiet, the highlight steps back 480 ms worth of words, never past where that stretch of speech began.
2. The transcript's ending is aligned to the script from 40 words behind to 25 ahead, ignoring paragraphs. Similar spellings and sounds get partial credit. Nearer positions win ties.
3. Weak or ambiguous evidence leaves the highlight at the stepped-back estimate.

Model, WPM control, VAD settings, the 150 ms wait and the single transcription call are unchanged. The resumed-speech, manual-navigation, script-load and stale-run guards are the same code. With the flag off, behavior matches `main`.

### Where it is worse, or still fails

- **An extra word or short aside after your last word can push it one or more words past.** With one unrelated trailing word, exact accuracy drops from 89% (current) to 52%, though it stays within one word.
- **A last word the model drops lands one short**, even if the highlight was already correct.
- It guesses where the current design and your trial hold. That trades holds for occasional wrong moves.
- After skipping about 11 words and speaking 4, it is exact 88% of the time. When it cannot match a forward skip, stepping back moves it further from you.
- If you go completely off script, neither design can find your last script word.
- Jumps over 25 words ahead or 40 behind are not searched.
- Very short pauses behave as before.
- With the flag on, 14 existing tests fail, because positions shift by the step-back and the matcher now moves in cases those tests require it to hold. Review that policy change before adopting it.

## Test it on your pauses

The patch applies to `main` (`3add7b0`), not to `codex/voice-pace-guarded-rewind`; both change the same function in `voicePace.ts`. In PowerShell:

```powershell
git checkout main
git apply voice-pace-aligned-pause.patch
$env:PEEK_TRACE_DIR = "$PWD\recordings\pauses"
npm start
# read and pause as you normally would, then close Peek
npm run pauses -- label recordings/pauses
npm run pauses -- score recordings/pauses
```

Collect with `PEEK_ALIGNED_PAUSE` unset. The score command replays both designs on the same recorded inputs. Afterwards, do a short session with `$env:PEEK_ALIGNED_PAUSE = "1"` to judge how the step-back feels.

The trace folder holds your voice clips and script text in plain files. It stays local and is ignored by git under `recordings/`; delete it when done, and unset `PEEK_TRACE_DIR`.

Labeling plays each clip and hides what the matchers did. The score reports exact, within one word, wrong jumps, holds, time from end of speech to the right word, and each miss by cause:

| Cause reported | What to do next |
| --- | --- |
| Word cut off in audio | Audio window or VAD |
| No result before speech resumed | Streaming anchors; drop the 150 ms wait |
| Model missed or misheard the last word | Word timestamps, then a longer second decode or another model |
| Word in transcript, matcher missed or rejected it | Tune the aligner |

**My launch bar:** 100 or more fresh labeled pauses that were not used for tuning, at least 90% exact (the 95% interval then starts near 83%), at least 97% within one word, and no more than 2 wrong jumps. If you tune on a set, collect a new one to decide.

### Your 64 saved pauses

The new scorer cannot read your old replay's format, which I have not seen. To convert it, write three files in one folder. Word numbers here start at 0, so your word 63 is 62.

```
reader.jsonl  {"type":"quiet","runId":"old","quietAtMs":1,"frozen":66,"wpm":150,"source":"<script>","at":0}
              {"type":"tail","runId":"old","quietAtMs":1,"text":"<transcript>","at":0}
labels.jsonl  {"key":"old-1","truth":62}
```

Give each pause its own `quietAtMs`. Without clips, the timing columns stay empty.

## What was run

- Typecheck and Electron build pass.
- 147 of 149 JavaScript tests pass with the flag off. The other two need an Electron window that cannot start as root here, and fail the same way on untouched `main`.
- 29 Python worker tests pass, 1 skipped.
- The full chain ran once with a stand-in for Parakeet: real worker and VAD, reader, trace, labeling and scoring.
- Not run: Parakeet, Windows, your GPU, your microphone, or a visual check of the highlight.
