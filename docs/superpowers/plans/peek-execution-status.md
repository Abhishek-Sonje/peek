# Peek execution status

## Current handoff (8 December 2026)

Peek now opens to a protected Library. **Present** starts a new session at word one with the default WPM and mic off. **Return to reader** resumes the active session at its held word and current speed. The app still uses `%APPDATA%\Peek Live Reader - Voice Pace\scripts.json`. The Windows run used a separate profile, and the existing six scripts kept their saved order and file contents. Settings are stored alongside the library in `settings.json`.

### Launch on Windows

```powershell
Set-Location 'C:/Users/HP/Documents/Codex/2026-11-19/use-brainstorming-to-help-me-clarify/work/peek-app'
npm start
```

`npm run read:pace` opens the same app. The reader defaults to the top center of the display under the pointer. Use its grip to align the fixed reading point with the webcam. Settings includes microphone, default speed, popup text size and position, motion, opacity, reduced transparency, and shortcuts. Reader opacity ranges from 80% to 100% and defaults to 96%. Reduced transparency makes the popup fully opaque while keeping the saved opacity.

### Keyboard workflow

- In Library search, **Up / Down** selects, **Enter** presents, and **Alt+Up / Alt+Down** reorders in the saved list. Tab reaches paste, import, edit, reorder, remove, and Present. A removal requires confirmation.
- In Settings, type a shortcut into its assignment field and press **Enter**. Each row has Clear and Reset. Windows registration conflicts leave the previous assignment in place. If a global binding is unavailable at launch or when the popup opens, its key remains usable in the focused reader and Settings shows the fallback.
- The footer has Mic, current WPM, Next, and More. More shows the assigned keys for its commands. Open shortcut help to pin the legend.
- The picker pauses capture before taking focus. **Esc** holds the word and leaves the mic off. Choosing another script, using Next, or restarting goes to word one with the current WPM and mic off. Next stops at the end of the saved order.

| Default | Scope | Action |
| --- | --- | --- |
| **Space / F7** | Space in the reader. F7 over other apps while the reader is visible. | Start or pause. Pause releases the mic and holds the word. |
| **F8** | Works over other apps | Hide or restore. Restoring leaves the mic off and keeps the foreground app. |
| **F9** | Works over other apps while the reader is visible | Next script. |
| **Up / Down**, **Page Up / Page Down** | Peek focused | Previous or next displayed line or paragraph. |
| **− / +** | Peek focused | Adjust current speed by 5 WPM. |
| **Ctrl+Home** | Peek focused | Restart. |
| **Ctrl+K** | Peek focused | Find a script by title. |
| **Ctrl+Alt+K** | Works over other apps | Open the picker and return focus on cancel or selection. |
| **?**, **Esc** | Peek focused | Show shortcut help or dismiss the topmost panel. |
| **Ctrl+Shift+L** | Peek focused | Open the main app and pause capture. |

### Windows verification

- Baseline `bad34c7` opened the installed reader and displayed the six existing titles. Its selected word aligned with the centered marker and the mic was off.
- An isolated Windows Electron run used keyboard input to prepare three scripts, select two files in the native picker, edit, reorder and relaunch. It checked the default and current WPM, line and paragraph navigation, Restart, Return to reader, the More menu, pinning, and confirm/cancel removal. Present used the installed Parakeet model and the real microphone.
- F7, F8, F9, and Ctrl+Alt+K worked from a separate maximized slide window. Picker cancel and selection returned focus to the slide. Cancel held the same word. F8 restore and script switches left the mic off. The keyboard pass checked remap, clear, reset, and duplicate and Windows registration conflicts. When a second process held F10, the failed remap left F9 and its reader hint in use.
- A second keyboard run verified microphone enumeration and exercised the saved large text, bottom placement, reduced motion and opaque reader settings.
- Windows 11 build 26300 reported `WDA_EXCLUDEFROMCAPTURE` for Library/Settings, the shared reader/picker/menu window, and the separate native .txt dialog. GDI desktop-copy captures of the slide area matched with the reader shown and hidden, and with the picker open and closed. App-specific capture results remain scoped to the surfaces and sharing modes recorded in the matrix. [Capture matrix](../../evidence/capture.json)
- A Windows keyboard check saved 84% opacity across restart and confirmed that reduced transparency displayed the reader at 100% while preserving the slider value.
- All 100 Vitest tests, typecheck, and Electron build passed. Impeccable's detector reported no findings on the new surfaces.

The user check is the webcam alignment and paced reading feel with their own scripts. Repeat the receiver-side check for any specific Meet, Zoom, OBS, or other capture mode that needs qualification for these new surfaces. Gate S and Gate C remain open.

## Previous handoff (7 December 2026)

Windows Voice Pace includes a local reading list on `block-b`. Skill setup is in `d3e8b63` and the redesign is in `6188c25`, following the functionality baseline at `ba90d76`. Gate S and Gate C remain open and the rest of Block C stays gated.

### Try the Windows popup

Launch it from PowerShell.

```powershell
Set-Location 'C:/Users/HP/Documents/Codex/2026-11-19/use-brainstorming-to-help-me-clarify/work/peek-app'
npm run read:pace
```

Peek opens near the top center of the display under the pointer. Drag the header grip to line it up with an offset camera. Open or add a script from **Scripts**. The mic stays off until **Start** or **F7**. The reading marker sits directly over the center of the strip. Upcoming words approach from the right, with extra space at paragraph breaks. When Windows requests reduced motion, the same marker centers each selected word without sliding.

The popup uses a cool-white translucent surface, charcoal text and blue reading and focus accents. Reduced transparency uses an opaque surface. The footer shows the actual mic state and current speed. Use the line, paragraph and speed shortcuts with Peek focused. The reading mode menu is available with the mic off. **Current reader** opens the two-line comparison view.

| Shortcut | Behavior |
| --- | --- |
| **F8** | Hides or restores Peek from any app when Windows registers the key. Hiding pauses capture and keeps the script and position. Restoring keeps the mic off and leaves focus with the active app. |
| **F7** | Starts, pauses or resumes capture. When Windows registers it, F7 works with another app focused and a held key counts once. If registration fails, the footer marks it unavailable and the on-screen mic button still works. |
| **F9** | Opens the next script in the saved order with Peek focused. It keeps your WPM and leaves the mic off. |
| **Up / Down** | Goes to the first word on the previous or next wrapped line. |
| **Page Up / Page Down** | Goes to the start of the previous or next paragraph. |
| **− / +** | Adjusts the pace by 5 WPM on the main keyboard or numpad. The range is 80–300 WPM and the default is 150. A change during speech uses the current fractional reading position. |

The strip holds when speech goes quiet and manual moves land directly. After Peek reports quiet, the local Parakeet worker waits 150 ms before using the last four seconds of audio to correct once from a unique ending of at least three words. The match stays within the selected paragraph, with an allowance for the previous paragraph’s final word when the cursor is within the first two words of the next paragraph. Resumed speech, manual navigation and mic-off cancel pending corrections. The audio tail stays in memory.

Peek fades in over 150 ms at startup and on F8 restore while keeping the reading point fixed. Reduced motion shows it immediately. Launching Voice Pace again opens the existing reader.

### Local script library

- **Paste a script** creates an entry with a title. **Import .txt files** opens a protected Windows multi-select picker. Peek copies UTF-8 and BOM-marked UTF-16 text locally, keeps duplicate titles distinguishable, and names any files that failed. Scripts and their order are stored in `%APPDATA%\Peek Live Reader - Voice Pace\scripts.json`.
- Search by title, use Up and Down to highlight a result, and press Enter to read. The move buttons change the saved order. **Edit script** updates the highlighted entry in place. **Restart current** returns the active script to the first word with the mic off.
- Opening **Scripts** releases the mic. Esc returns to the held word. If you saved changes to the current script’s text, it opens at the first word. Selecting another script or using **Next** starts it at the first word and keeps your WPM. Next is disabled at the end.

### Design and verification

- The Vercel Skills CLI verified and installed project-scoped **impeccable**, **design-taste-frontend**, **apple-design** and **animate** for Codex. The sources and revisions are in `skills-lock.json`. Impeccable critique and audit used the running Electron popup. The main findings were the moving reading point, shortcut discoverability and dense controls. The post-polish detector returned no findings. Design Taste Frontend informed the type scale, aligned edges and control grouping. Apple Design and Animate informed the tinted surface, uninterrupted transform and reduced-motion treatment. [Apple HIG Materials](https://developer.apple.com/design/human-interface-guidelines/materials) · [Apple HIG Motion](https://developer.apple.com/design/human-interface-guidelines/motion)
- The native Windows Electron check used synthetic script text and a simulated worker on the normal speech protocol. It covered short and long words, punctuation, paragraph crossing, both endpoints, quiet hold and correction, direct line and paragraph jumps, a 150→155 WPM change while moving, speed adjustment while paused, and switching modes. It passed at the display’s 125% scale and with Electron forced to 150%. It also exercised Chromium’s reduced-motion preference in the native window. Motion continued while a separate window had focus.
- A Windows F7 key injection from that separate foreground window released and resumed simulated capture at the same selected word, then released it again. The real installed model separately reached Ready with the mic off through the normal launch path.
- The native drag grip returned `HTCAPTION` in hit testing. The window kept its offset when script load reduced its height. The protected HWND reported `WDA_EXCLUDEFROMCAPTURE` and was absent from Windows desktop captures of both a white slide and a dark patterned background. For the visual review, the Electron renderer’s alpha image was composed over those captures. A renderer blur trial left the pixels unchanged, so the popup uses a tinted surface with a fine edge and subtle shadow. The native accessibility tree exposed the intended control names.
- A Windows integration check posted simulated hotkey messages to the registered helper. It verified the F8 fade frame by frame, rapid toggles, reduced motion, capture release and saved position, and capture exclusion. Peek stayed above a regular window through focus changes, and F8 brought Peek above a competing always-on-top window.
- An isolated Windows Electron run verified paste, batch import with simulated picker results, partial failure reporting, editing, reordering, persistence after app restart and source-file changes, search, Esc, and a mid-read Next switch. The native picker reported `WDA_EXCLUDEFROMCAPTURE` in a separate window check. Completing a two-file selection through the actual picker remains unverified.
- All 93 JavaScript tests, typecheck, the Electron build and the staged diff check passed. The renderer uses local files and system fonts. No runtime dependency was added.

The remaining design check is how the fixed point and preview feel while speaking on camera at the user’s natural pace. This pass used one physical display and simulated speech for the motion checks. The Windows app-specific recording and sharing matrix remains part of Gate C.

### Project status

**End goal.** Ship an offline English teleprompter for Windows and macOS with a saved-script library, user-selected local model downloads, and a smooth two-line reading island near the camera. It must follow speech, hold through departures, recover on return, and stay out of the supported recording and sharing modes for OBS, OpenScreen, Zoom, and Google Meet. [Approved design](../specs/2026-11-19-peek-design.md) · [Implementation plan](2026-11-20-peek-implementation-plan.md)

| Area | Current evidence | Remaining work |
| --- | --- | --- |
| Block A | Windows protection probe, capture validator, and local speech worker implemented. Windows x64 worker built and passed its packaged device/shutdown smoke test. | Native macOS builds and qualification require access to Mac hardware for arm64 and x64. |
| Block B | Script preparation, tracker, session controller, and live/replay CLI implemented. Windows live timing passed at 151.4 WPM on 12 listening-verified words, with 389.2 ms median, 572.6 ms p95, and a 300 ms peak queue. The tracker directly accepted 129 of 150 positions and held up to 1.89 s. The speaker verified both advances of at least three words as catch-up. The cursor held throughout a 3.63 s detour and resumed in 1.12 s. [Live timing](../../evidence/speech-parakeet-live-150wpm.json) · [Recovery](../../evidence/speech-parakeet-live-rejoin.json) | Gate S remains open for live 190 WPM, Meet following-delay verification, and native macOS qualification. Desktop resource and frame measurements below cover the narrow Windows build. |
| 110 WPM baseline | **Passed on the tested Windows setup.** The 118.3 WPM live take was within the preselected 100–120 WPM band. It completed all five paragraphs with 97 of 110 directly accepted positions and a 240 ms peak queue. All 7,500 native WASAPI packets passed. Nine listening-confirmed and directly accepted script words gave 393.9 ms median and 572.5 ms p95. [Live 110 WPM evidence](../../evidence/speech-parakeet-live-110wpm.json) | The live 190 WPM baseline remains open. |
| OBS speech workload | **Passed on the tested Windows setup.** The 158.7 WPM live take completed the 150-word passage with 136 directly accepted positions and a 230 ms peak queue. All 8,500 native packets passed and OBS recorded throughout at 1080p30. All 12 fixed word ends were listening-confirmed, with 493.9 ms median and 563.2 ms p95. The 189.2 WPM replay remains high-speed evidence. [Live OBS](../../evidence/speech-parakeet-obs-natural-150wpm.json) · [Replay](../../evidence/speech-parakeet-obs-190wpm.json) | Live 190 WPM remains open. |
| Meet speech workload | A 151.8 WPM live reading completed with 130 of 150 positions, a 240 ms peak queue, and a 2.73 s longest hold. WebRTC audio-source counters and outbound audio packets corroborated use throughout the 66 s Peek capture. [Meet evidence](../../evidence/speech-parakeet-meet-150wpm.json) | Listening review produced lower bounds of 384.9 ms median and 585.0 ms p95 across 11 accepts. Exact following delay remains unverified. |
| Gate C | The user verified from a separate receiving device that the Peek popup stayed out of the Windows Google Meet whole-display share on Chrome 122.0.6261.129. Hide, probe-state switching, and script switching worked locally. The user's Windows OBS entire-display result is accepted for that setup, with repeat recording and file review waived. [Capture matrix](../../evidence/capture.json) | The user did not save Meet footage. Formal Meet qualification stays open. The capture artifact validator returns exit 2 with 27 unqualified cases. |
| OpenScreen capture | The user verified Peek exclusion in both single-window and whole-display capture on OpenScreen 1.5.0.0, Windows 11 build 26300 x64. The test script, probe controls and F8 worked. The user saved no clips and waived recording review for these two setups. [Capture matrix](../../evidence/capture.json) | Formal Gate C qualification remains open. |
| Block C | The protected replay measurement is complete. The user approved a second local Windows scope exception at `6a28abb` for a single pasted script and explicit live following. [Measurement evidence](../../evidence/speech-desktop-reading-measurement.json) | Both gates and the remaining Block C, release qualification, and macOS work remain open. [Desktop plan](2026-11-20-peek-plan-c-desktop.md) |

### Local Windows live reading exception

Run `npm run read:live`. Paste one script, load it, then choose **Start** after the installed Parakeet model is ready. The protected two-line reader follows the existing tracker. **Pause** holds the current word and waits for the worker to release input. **Resume** starts a fresh run at that word. **Close** releases input before shutting down the worker and closing the window. The script is kept in memory.

Deterministic tests cover capture release at the worker acknowledgment and rejection of stale speech during Pause, Resume, and Close. A native Electron smoke test exercised paste, two-line rendering, highlight movement, pause, resume, and close through the worker protocol with a simulated microphone. The installed Parakeet model reached Ready in the native reader with the real microphone off.

**Manual nearby-jump check (4 December 2026).** The test used the existing red-door and silver-birds fixture with the tracker at `c63dc5f`. The user started the microphone. Both attempts highlighted `door.` and later words from the intervening text. The first closed on `the`. The restart paused on `brighten.` with the microphone off. Neither highlighted `circle`. The user reported that the jump stalled and repeating the current sentence also appeared to stall. The test copy logged displayed highlights and reader status. The live audio and recognizer text were not saved, so the cause of the manual stalls remains open.

**Follow-up diagnosis.** The tracker accepted an appended exact landing and missed the same landing when a partial revised its three trailing words. The bug reproduced in a regression that finished on `lantern` before the fix and `circle` after it. The tracker follow-up is in `7048071`. A paced synthetic WAV through the real Parakeet worker produced “Silverbird Circle” and the tracker held on `door.`. A second synthetic WAV with small gaps between the landing words produced all three words and landed on `circle` on a partial with no fourth word. All 62 TypeScript tests, typecheck and build passed.

**Post-fix manual observation.** The rebuilt reader highlighted `circle` while listening and held it in the Paused state. The log includes other highlighted words between `door.` and `circle`. The reader did not save audio or recognizer text, so the live three-word-only condition awaits user confirmation. The temporary test copy paused capture 30 seconds after Start, even during speech. The regular Windows reader has no elapsed-time cutoff.

### Windows reader following profile (5 December 2026)

The approved tempo-adjusted 150 WPM WAV and its 12 existing confirmed word ends were replayed through the current Windows tracker and live-reader renderer at `6a16a4c`. All 12 marked words were accepted on their first placeable Parakeet partial. The replay finished with 132 directly accepted script positions and a 120 ms peak audio queue. [Profile evidence](../../evidence/speech-desktop-following-profile.json)

| Milestone from the saved word end | Median | p95 |
| --- | ---: | ---: |
| First placeable Parakeet partial | 519.9 ms | 631.3 ms |
| Tracker acceptance | 520.3 ms | 631.8 ms |
| First observed highlight frame | 526.3 ms | 645.6 ms |

The emitting call consumed audio through 405 ms past the marked word end at the median and spent 113.1 ms in the decoder feed call. The median from usable partial to tracker acceptance was 0.38 ms. Acceptance to the observed highlight frame took 8.12 ms median and 13.79 ms p95. Seven frame timestamps came from the Electron subscription callback and five from targeted compositor snapshots. These are elapsed times through frame observation and exclude display scan-out.

The dominant measured wait is before the first usable decoder output. The earlier 80 ms lookahead comparison on the same WAV lost five direct accepts, so this profile supplies no evidence of a coverage-preserving reduction from that setting. The timing instrumentation ran in a temporary copy with the regular reader layout. No new recording or listening review was needed.

**Decoder decision.** Continue with the warmed Parakeet Unified Q4 benchmark on the GTX 1650 Ti Vulkan device, four CPU threads, 160 ms chunks and 160 ms lookahead, on AC. The verified 150 WPM offline replay missed the median target on 12 words. The instrumented replay pointed to partial output timing and decoder compute, with under 1 ms from emission to cursor publication. Cutting lookahead to 80 ms lost five accepted positions and missed the median target on repeat. An 80 ms chunk overloaded the queue; 120 ms right context and 4,000 ms left context were rejected at initialization. A single exploratory six-thread replay had about 521 ms median with the same accepted positions and about 116 ms median decoder-call time. The four-thread setup later met both targets on natural live speech. [Replay trace evidence](../../evidence/speech-parakeet-replay-delay-breakdown.json)

### Temporary Windows Voice Pace comparison (6 December 2026)

Run `npm run read:pace` on the Windows reference laptop. Paste and load a script. Voice Pace uses 150 WPM by default and accepts 80–300 WPM. Detected speech moves the highlight across paragraphs and stops at the final word. With Peek focused, Page Up and Page Down select paragraphs, and Up and Down select the first word of the previous or next displayed line. Arrow keys retain their normal behavior in the script and WPM fields. F7 uses the same microphone controls as the on-screen button and works with another app focused once a script is loaded. Mic-off releases capture, keeps the selected word, and lets the selector switch to Current reader.

The loaded Parakeet model processes a rolling four-second audio tail only after 640 ms of detected quiet. It can correct to a unique ending of at least three words. From the first two words of a paragraph it can also settle on the previous paragraph’s last word. New speech, manual navigation, or mic-off cancels the pending correction. The worker keeps the tail in memory.

With two paragraph breaks added to the test script and quiet inserted at two existing marks in the approved steady WAV, the Windows renderer gave the last word 375 ms at 160 WPM and showed the next line in advance. At the marked pause, Parakeet settled from word 13 back to word 12. A result deliberately delivered after resumed speech left the position unchanged. The native reader also verified a wrapped-line jump with capture off. Physical F7 taps cycled capture in the reader. A separate Windows foreground app was used to test native hotkey-message delivery through the real Start, Pause and Resume controls, keeping the selected word and ending with capture released. Both gates remain open.

### Temporary Windows Phrase guide comparison (5 December 2026)

Run `npm run read:phrase` on the reference Windows laptop. Paste a script, load it, and choose Start when ready. The selector switches between Phrase guide and Word highlight. Phrase guide divides the text at sentence, paragraph, and usable clause breaks. Its steady background marks the current phrase, and its underline shows the last Parakeet-confirmed word. The next phrase is visible beneath it. A buffered match can settle the underline within the held phrase while Pause releases the microphone. An accepted skip moves directly to its destination phrase.

The checksum-verified steady and off-script WAVs ran through the real Parakeet worker and the live reader session. The Electron renderer showed 23 phrase transitions in the steady take, reached word 150, and kept the word positions steady within each phrase. It held on word 33 throughout the 3.63 s detour and moved directly to the phrase containing word 36 about 1.14 s after speech returned to the script. An additional display check covered Pause, a buffered match, and switching back to the word highlight. These checks keep both gates open.

### Temporary Windows read-ahead cue experiment (5 December 2026)

Run `npm run read:cue` on the reference Windows laptop. Paste and load a script, then switch between the current highlight, fixed one-word cue, fixed two-word cue, and pace cue using the selector next to Start or Pause. The blue highlight tracks the confirmed word and an amber dotted underline marks the cue. Pace uses up to four recent intervals between consecutive confirmations and needs at least three consecutive confirmations to show a cue. The prediction uses the 520 ms median tracker delay measured above and can show one word ahead at most. Detected quiet, Pause, lost alignment, and confirmations at least 850 ms old clear the cue. A jump resets the estimate.

The checksum-verified 45 s [saved detour take](../../evidence/speech-parakeet-live-rejoin.json) exercised the actual Parakeet worker and reader session. All 47 visible cue updates matched the selected offset. Two quiet transitions cleared active cues. No cues appeared during the marked detour. After the tracker jumped from word 33 to word 36, the pace cue waited for consecutive confirmations before reappearing. A second replay cleared the cue on Pause before the worker acknowledged stopping. Deterministic checks covered the cap, forward and backward jump resets, stale confirmation, quiet, and Pause. An Electron renderer smoke test verified that a cue on the second line leaves the first-line confirmation marked. The live comparison awaits the user. Both gates remain open and the rest of Block C stays gated.

### Temporary Windows sliding highlight experiment (5 December 2026)

Run `npm run read:slide`, load a script, and choose Start. The selector switches between Sliding highlight and Current highlight. Both show one blue mark. The sliding mode estimates pace from consecutive Parakeet-confirmed words and advances one predicted word at a time, up to three words ahead. The pace estimate uses up to four recent confirmation intervals and the previously measured 520 ms median tracker delay. Lost alignment and confirmations 850 ms old stop prediction.

Silero's activity check uses a separate audio queue with a 160 ms minimum quiet setting. It freezes the displayed position during silence while Parakeet keeps receiving the same audio. A pause can move the highlight once to a nearby new tracker match within 650 ms. Late matches cannot restart the pace estimate. The Pause button freezes immediately, releases the microphone, and accepts at most one visible correction from the audio already buffered. Continuing after a detected pause requires a new speech onset and fresh consecutive matches.

The approved steady WAV matched its saved checksum. The current reader and the sliding build confirmed the same 132 position changes. Using the 12 existing word-end marks, the current reader marked all 12 exact words and the sliding reader marked 10. On those 10, the sliding mark arrived earlier for four words and at confirmation for six in the same pass. The paired median gain was 0 ms. The earliest sliding mark was 549 ms before the saved word end. The sliding mark moved backward 11 times, compared with zero in the current reader. These timings use the reader's published positions. An Electron smoke check separately verified that the renderer shows one mark for the sliding, frozen, and current positions.

On the checksum-verified off-script replay, both highlights held on word 33 through the 3.63 s detour and reached word 36 about 1.12 s after the marked return. The fast silence event arrived at 14.06 s of audio before the detour, 300 ms earlier than the prior cue detector on the same gap. Across the steady and detour sliding runs, the highlight reached the three-word cap, froze in all 19 detected quiet intervals, and corrected once in four of them. Nine of the quiet intervals contained delayed recognition updates. No quiet interval had more than one displayed correction. Deterministic tests also cover the cap, quiet freeze, Pause drain, and late-update guard. The live comparison awaits the user. Both gates remain open and the rest of Block C stays gated.

### Windows Parakeet resource audit

Three saved, checksum-verified 62-second replays measured **3.25–3.37 s decoder warm-up, 3.04–3.11% normalized CPU, and 179–185 MiB sampled peak worker RSS** on AC. All three used Parakeet Unified English 0.6B Q4_K_M with transcribe.cpp 0.4.1 on the GTX 1650 Ti Vulkan device, four CPU threads, 5,600 ms left context, 160 ms chunks, 160 ms lookahead, and 6.4 seconds of silent warm-up input. The runs used file input with no OBS or call workload. [Repeatability trials](../../evidence/speech-parakeet-repeatability.json)

The warm-up timer covered warm-stream creation, silent feeds and finalization after the model and session were created. CPU was user plus system time in the Python replay/decoder process divided by elapsed replay time and logical CPU count. RSS was the largest sampled working set of that same process, including the replay harness. The tracker, Electron processes and other applications were outside those CPU and RSS measurements. NVIDIA telemetry separately reported 1,211 MiB peak device-wide GPU memory in each trial.

At `ff29fed`, the audit had worker-only samples from the replay harness. The integrated measurement below puts Electron and the worker in the same reading session. [Engineering targets](2026-11-20-peek-implementation-plan.md#initial-engineering-targets)

### Windows desktop reading measurement

The user approved a measurement-only scope change from `ff29fed`. One always-on-top protected Electron reading window displayed a two-line script driven by the Block B tracker and the real warmed Parakeet speech worker. The approved 62-second WAV matched its saved SHA-256. It replayed through the last word of the 150-word script with a 120 ms peak audio queue. The laptop was on AC before and after the run.

| Metric | Observed on the local measurement build |
| --- | --- |
| Launch to ready | **13.58 s** from starting Electron to the observer receiving its ready event. Readiness required the initial script frame and a successful model load and warm-up. |
| Combined steady-state RSS | **512.14 MiB median, 521.86 MiB peak**, within the 3 GiB target for this run. The observer sampled the full Electron process tree at 250 ms intervals starting five seconds into replay. All 225 samples contained the Electron main process, reading renderer, Chromium GPU and utility processes, one additional descendant with an undetermined role, the Windows Python launcher, and the actual speech worker. |
| Visual settling | **15.10 ms median, 29.96 ms p95, 36.46 ms max** across all 129 highlight updates. Time ran from tracker acceptance to the first Electron compositor frame containing the matching highlight marker. |

The memory total is the sum of Windows working sets within each sampling interval. It can count shared pages in more than one process and excludes dedicated GPU memory. Visual timing covers the measurement window's immediate highlight changes through the compositor callback. Display scan-out and the planned product animation are outside this measurement. Content protection was requested through the existing window factory. Both gates stay open. [Aggregate report with sampled PIDs](../../evidence/speech-desktop-reading-measurement.json)

To reproduce on the Windows reference checkout, run `npm run build`, then use the existing speech virtual environment to run `tools/measure-reading.py` with `--recording-metadata`, `--script docs/benchmarks/reading-150.txt`, `--model`, and a new `--output` JSON path. Use the approved take's local `live.json`, the verified Parakeet GGUF, and the transcribe.cpp 0.4.1 directory on `PYTHONPATH`. The observer reports incomplete and withholds the combined RSS verdict if the Electron host or actual worker is missing from a sample in the steady-state window.

**Next action.** Keep Meet following-delay qualification open. The diagnostic located both marker bands in the intended speaker loopback. The high band did not produce a qualifying mic match, and the low band could not supply intervals within 80 ms. A bounded reference is required before another Meet qualification reading.

**Windows probe shortcut smoke.** On 4 December 2026, the user confirmed that F8 worked on their Windows 11 build 26300 x64 setup with the Electron 45.4.1 probe. The probe reserves F8 for show and hide while it is running. Restoring with F8 preserves focus in the active app.

**Where to resume on this laptop.** The models and private recordings live under `D:/PeekCache`, with the verified Parakeet model under `handy-reference`. The native WASAPI helper, 150 WPM launcher, and reading guide are local to the earlier Block B workspace at `C:/Users/HP/Documents/Codex/2026-11-21/implement-peek-block-b-using-native`. Look in `work/parakeet-trace` for the microphone helper, `work/parakeet-live-150` for the runner, and `outputs/start-peek-live-150wpm.cmd` and `outputs/peek-150wpm-reading-guide.html` for the user entry points. The OBS harness is under `work/parakeet-obs-190`. Use an explicit user start for real microphone tests. Keep audio, video, raw transcripts, and individual listening marks outside Git. The last recorded full code checks passed 54 TypeScript and 43 Python tests, typecheck, and whitespace checks at `0c2c7d2`.

## Block A history

Native execution. Scope stops before Block B. Latest preceding checkpoint: 7d8cb8384affc6ec37c5744d0476957df622eb60.

## Pre-flight

- A1 produces a protection request; A3 alone qualifies external captures. No conflict.

- A2 produces speech updates; benchmarks cannot claim accepted tracking/visual delay until Block B exists.

- Ruling: Use the explicitly requested new isolated repository on branch block-a, without a second worktree — no existing repository or attachments — no unrelated checkout is affected.

- Ruling: Preserve the requested local branch at handoff; no merge/push menu — the user explicitly scopes delivery to local commits — integration remains unperformed.

- Ruling: Large caches and models go under D:/PeekCache; current C free 13,537,857,536 bytes and D free 272,565,260,288 bytes — model location is main-owned and documented — path may need editing on another machine.

- Ruling: Use a committed execution ledger here, with task briefs in the approved plan, instead of Bash-only bookkeeping helpers — Windows native shell and unborn repository — completion remains based on observed commands.

## Progress

- A1 implemented and committed; protection request exercised, external capture unqualified.

- A2 worker implemented; independent tests/benchmarks recorded; live qualification incomplete.

- A3 validator/report implemented; external matrix remains not-tested with explicit blockers.

## Gates

Gate C: not-tested. Gate S: not-tested. No product compatibility claims.

A1 checks: boundary RED 3/3 failed on missing implementation; GREEN 3/3 passed. npm run typecheck initially failed on electron-vite's missing @swc/core declarations; installed the declared optional compiler dependency and reran: PASS. npm run build PASS (expected main-only preload/renderer warning). npm run probe:capture launched native Electron; CUA accessibility observed nonce and picker. Window screenshot excludes protected pixels; this is not external recording evidence. A1 request exercised only.

## A2 checkpoint

Preceding checkpoint: 9946c7b09f0b0defbd58a15bab33a7c13cfa2c1e.

- Protocol/queue/lifecycle RED: 14 Python tests and 3 port tests failed on implementation stubs. GREEN: 18 Python and 3 focused port tests pass; npm run typecheck passes. VAD and benchmark helper RED: 4 failed, then green. VAD fixture corrected to end at a full 512-sample decision boundary; no production threshold was weakened.

- Real 6.625-second official licensed fixture decoded with both downloaded/hash-locked models on CPU 2/4 threads. Raw updates and measured startup/CPU/RSS/RTF in docs/evidence/speech-*.json. No accepted tracking or word-end latency claimed.

- Real WASAPI input lifecycle smoke: load/start/stop/shutdown all acknowledged; process exit 0; no post-stop updates; no audio/transcripts saved. This was an explicit test start, not background capture.

- PyInstaller Windows x64 build passed. Packaged worker devices/shutdown smoke passed (19 inputs enumerated, no microphone opened). Mac builds not-tested.

- Ruling: Official sample with no verified word timestamps is decoder plumbing evidence only - no consented human annotated reading exists - Gate S stays not-tested; sample results cannot qualify live tracking.

- Ruling: No compatible installed GPU runtime; use the pinned CPU Sherpa wheel without driver/CUDA changes - GPU comparison remains not-tested.

- A2 implementation and independently executable checks complete; 60-second readings at 110/150/190 WPM, OBS/call live-reading concurrency and user-voice evidence remain blocked. No model is recommended yet.

- A3 unit test RED observed 4 failures; validator implemented, unit suite 10/10 green. External recording qualification in progress.

## A3 checkpoint
Preceding checkpoint: 9c01837664a3dfc6b6807e1f59447fbef1fdd13a.
- Validator RED 4/4 tests failed on stub; GREEN full TypeScript suite 10/10 passed; typecheck/build passed. Main-only build warning is expected.
- Gate C: not-tested, 0/27 qualified cases. OBS 32.0.4 portable setup left the normal user profile untouched. Initial monitor source 0x0 was invalid; corrected DXGI source produced black video across the full desktop. WGC source then captured uncontrolled desktop and a Windows Firewall prompt rather than the controlled slide. These are invalid test attempts, not reproduced Peek exposure or exclusion.
- Ruling: Stop recorder UI testing at the Windows security prompt under computer-use rules; no permission/security controls were operated. Controlled retest requires human dismissal. All uncontrolled capture artifacts removed; test OBS/Peek processes stopped and isolated test WebSocket server disabled.
- Gate S: not-tested. Candidate sample timings are real; user-voice/annotated word delay and OBS/call reading concurrency are still unmeasured.
- Installed Chrome 122.0.6261.129, Zoom 7.1.9.48550, OpenScreen 1.5.0.0 found by executable metadata, not launched/tested. Mac arm64/x64 unavailable. No invitations, private meeting recordings, installers published, remote or pushes.
- Block B not started. Next executable step: human dismisses the OBS Firewall prompt; restore test slide and obtain valid baseline video before any capture assertion. For speech, obtain consented annotated readings and run recording/call concurrency. Stage C remains blocked by both gates.
- Independent whole-block review completed against 8128dc1: no Critical, four Important, one Minor. One regression-verified fix pass follows.

## Review fix: speech boundaries
Preceding checkpoint: 8128dc1c5aee501318a4ea3bdd7d8ec0eb42c796.
- Final: fixed VAD/decoder boundary loss - both real candidate two-utterance regressions RED to GREEN; full Python suite 24/24, TypeScript suite 12/12, typecheck/build PASS.
- Four real CPU sample benchmarks refreshed after the fix. Their word/accepted tracking delays remain null. Original measurements remain in Git history; no Gate S claim.
- Final rebuilt Windows worker loads real Zipformer and acknowledges shutdown, exit 0. Live microphone lifecycle smoke rerun: PASS with zero post-stop updates and no saved audio/text.

## Review fix: fault recovery
Preceding checkpoint: 9b5f588e86fe85e133aaad55b91e60ebe5ed572a.
- Final: fixed asynchronous capture recovery and hardware double-close - reload/restart/concurrent-stop regressions RED to GREEN (3/3). Full Python suite 24/24 and TypeScript suite 12/12 passed on this source; rebuilt worker smoke passed.

## Review fix: annotated segment measurement
Preceding checkpoint: 5e0571e5915fc452bce33dea911cd2e58aed13d2.
- Final: fixed word-delay accumulation across finalized/revised segments - two-segment revised-partial regression RED to GREEN; full Python suite 24/24. Unannotated live/accepted tracking delay stays null.

## Review fix: capture proof
Preceding checkpoint: 108627c997c604f807d97707b0a76b885b0abdae.
- Final: fixed insufficient capture proof - fake media, unknown versions and fabricated frame-count assertions RED to GREEN; TypeScript suite 12/12, typecheck/build PASS. Direct capture validator remains exit 2, not-tested.
- Ruling: For machine-verifiable evidence, require video-recording with concrete versions and ffprobe-decoded frames; a recorded receiving view is allowed, a still alone cannot establish first-frame safety. Cost: ffprobe and saved video are required for qualification; no app/mode/OS target is dropped.

## Final handoff checkpoint
Preceding checkpoint: 7d8cb8384affc6ec37c5744d0476957df622eb60.
- Independent whole-block review completed read-only by gpt-6.2-astra. No Critical findings. All four Important findings fixed in one pass with RED-to-GREEN regressions; no second reviewer approval is claimed. Details: docs/evidence/independent-review.md.
- Final: minor (deferred): successful SpeechPort.close emits worker-exited to error subscribers; close itself resolves and stops the worker. Separate graceful disposal and concurrent-close idempotence in later work. Downstream code should distinguish intentional disposal.
- Final: Ruling: reviewer set aside actual first-frame visibility, OBS/call concurrency, Mac architectures and human-reading targets because external evidence is unavailable; retain them as required/not-tested. Cost: qualification remains blocked.
- Final: Ruling: reviewer set aside tracking, visual settling, product UI and release qualification because they belong to later blocks; obey the user's stop-before-Block-B scope. Cost: no integration or release claim.
- Final observed checks on the source: uv run --project speech pytest speech/tests -q = 24 passed, including both real-model boundary regressions; npm test = 12 passed; npm run typecheck PASS; npm run build PASS (intentional main-only warning); refreshed four CPU sample runs; rebuilt PyInstaller worker real model load/shutdown PASS with exit 0; live WASAPI lifecycle smoke PASS. Default Python remains 3.14.0.
- Direct validator exit 2 (not-tested); Windows npm wrapper returns 1 for that status. Gate C and Gate S remain not-tested, Block B remains untouched. Known external dependencies and next executable steps are above and in feasibility.json.
- All completed source/tests/config/evidence committed locally. No remote or publication. Final HEAD is reported in the delivery report, not embedded into its own status commit.

## User-run capture feedback and Alt+Tab mitigation
Preceding checkpoint: 9ae7fad63177808d9200af6ec6a843cc15eebba5.
- User stopped computer use and took over manual recorder testing. No further native UI automation is authorized by the user handoff. A continuation found the old security prompt absent, but the user again stopped computer use; recorder testing remains with the user.
- User reports local probe visibility/interaction and no recorded probe during both buttons/H; a black probe entry appears during Alt+Tab. Recorder mode and whether that entry is present in saved video await clarification. No artifact inspected, so do not promote this to a matrix pass.
- Platform hypothesis confirmed in the pinned Electron 45.4.1 source: type toolbar applies WS_EX_TOOLWINDOW; Microsoft documents exclusion of that style from Alt+Tab. skipTaskbar alone is not used as the explanation. Native interactive tool-window style is now requested only on Windows; focus is retained for H/buttons.
- Regression pins constructor options, not actual OS capture behavior: RED 1 failed / 3 passed before implementation; GREEN full TypeScript suite 13/13, typecheck/build PASS. Python source unchanged; no new speech claim.
- Ruling: apply the small Windows-only native-window mitigation within Block A and keep human reproduction/retest separate from boundary tests. Cost: no claim that the actual Alt+Tab recording issue is fixed until the user restarts and verifies it.
- Capture/speech gates remain not-tested. Prior independent whole-block review predates this small window-options change; its review findings/fixes remain documented. Block B remains untouched.

### User clarification
- User confirms OBS entire-display capture and that saved video shows a black Peek thumbnail only while Alt+Tab is visible; the local Alt+Tab thumbnail shows Peek content. Ordinary desktop exclusion, both buttons and H succeed by user report.
- Gate C is now failed conservatively on that reported pre-mitigation exception (1 Windows OBS display case failed, 26 not-tested). No saved artifact has been inspected. New tool-window behavior remains unverified until the user restarts the probe and repeats the recording; a code change cannot clear the failed evidence by itself.
- Gate S remains not-tested. No native UI automation resumed.

## User-run H toggle correction
Preceding checkpoint: 4316d03e69a03a5740a0eca9da605c8679afebe1.
- User reports the task-switcher change works and its open window is no longer visible. This is provisional manual success; no recording artifact inspected. Prior failed thumbnail report remains historical, current Gate C returns to not-tested pending proof (27 unqualified cases). Gate S unchanged.
- H auto-reappearance reproduced deterministically in a main-entry integration test: old code scheduled island.show after 1000 ms. Six integration regressions failed before the fix. Removed the timer; H release hides and stays hidden. A temporary global H restores a hidden window and is released on restore/closed/will-quit. Shortcut conflicts leave it visible, and auto-repeat is ignored. These are standalone probe controls only, not Block B/C session behavior.
- Hide occurs on key release to avoid a held first H becoming the global restore trigger. After global restore, the matching key release is ignored rather than hiding it again.
- GREEN: npm test 19/19; typecheck/build PASS; main-only warning remains intentional. Python source unchanged, preceding 24/24 result remains applicable. User on-screen/recording retest still pending; no native UI automation performed.
- Ruling: keep the requested H-again restore usable after the window loses focus by reserving bare H only while the standalone test probe is hidden. Cost: that next unmodified H is temporarily consumed for restore; no bare-letter shortcut is held while visible. Do not ship this probe shortcut as the product shortcut.
- Next executable step is the user's restart, wait-more-than-five-seconds H test and saved recording check. Block B stays untouched.

## Real Electron H key-up regression
Preceding checkpoint: 5bf96c2c2d7cd09cae7c51ddb728c51b862fa0a2.
- User reports H never hides, with no shortcut-conflict message. Native H registration succeeded in an invisible diagnostic; no desktop keys were injected. Real hidden Electron A/B: allowing keyDown yields keyDown/keyUp; cancelling keyDown yields only keyDown. The old mock supplied keyUp unconditionally, so its green tests did not establish runtime behavior.
- A native regression against the shared keyboard handler failed before the correction: seen events contained only keyDown and no hide call. Fix: do not cancel keyDown; consume only the handled keyUp. The helper is shared with the capture-main entry, rather than duplicating the handler in a test.
- Added Hide Peek (protected window) / Show Peek (test slide) fallback via a five-line sandbox preload. IPC accepts hide only from the probe renderer and show only from the slide renderer; no arbitrary channels/arguments or Node integration. The button path can hide even if H registration is unavailable, since the slide provides restoration.
- Native fixture remains show:false/offscreen, never focuses a desktop window, saves no capture/audio and injects no OS keys. It now observes keyUp, one hide callback and both actual sandbox bridge messages. Three main-entry fallback/sender regressions also failed before implementation and pass afterward.
- GREEN: npm test 23/23 (including real Electron), typecheck/build PASS. Python unchanged, last speech suite 24/24. No native UI automation resumed; human visibility/capture retest is pending.
- Prior whole-block independent review predates these probe-control follow-ups. No broader UI/session work or Block B was started.

## User control retest confirmed
Preceding checkpoint: 17f2f7a2756e889dda86e209838001de3d34d7f4.
- User confirms the latest H behavior works. This closes the reported control regression by user retest; previous task-switcher success and normal entire-display exclusion reports are retained.
- The dedicated D:/PeekCache/capture folder still contains only the earlier invalid baseline recordings, so the successful user recording is not available there. Requested its local path for offline inspection; no desktop automation or microphone capture started.
- Remaining required Block A evidence: qualify the saved OBS recording, OBS window mode and remaining Meet/Chrome, Zoom, OpenScreen Windows cases; annotated real microphone benchmarks with both candidates/OBS/call concurrency; Mac arm64/x64 native builds and capture tests. Model/GPU/accepted-tracker limits remain documented; no invented gate pass.
- Gate C/S remain not-tested/unqualified. Known deferred minor: intentional SpeechPort.close emits worker-exited to subscribers. Block B remains untouched. This checkpoint changes only documentation; code remains at the observed 23 TypeScript/24 Python tests, typecheck/build results.

## User accepts recording verification and skips repeat tests
Preceding checkpoint: f8ac8c1d253a2c8ab70dcc6dc8970d8d2b507c83.
- User explicitly states recording has already been tested and instructs skipping video-recording testing. Accept the current user-tested Windows OBS display setup and corrected controls as user-verified. Do not ask for the file path or repeat recording/file-review work.
- Ruling: user's explicit acceptance overrides the artifact-review workflow for their current setup. Record it as accepted-user-verified, with agent review waived; do not invent hashes/frame counts or label other applications/modes/Mac architectures verified. Cost: there is no independent artifact qualification of that setup.
- The strict artifact-only validator is unchanged; its not-tested result is not a rejection of the user's acceptance. Remaining recording-matrix cases are unverified/deferred under the instruction, rather than new tests to perform automatically.
- Remaining Block A work is live speech qualification with consented annotated readings and microphone/recording/call workload measurements, native Mac dependencies, and the documented deferred minor. No microphone or desktop work started in this documentation update. Block B remains untouched.

## First reading preparation
Preceding checkpoint: 4df14aeed6500df98bb50f96590cfda9706010a7.
- User requests starting speech qualification and explicitly consents to local audio storage for this benchmark. Prepared a standalone CLI/Windows launcher and original 150-word passage. Model warmup/device enumeration do not acquire input; Enter and countdown precede capture. READ NOW appears only after input starts. Ctrl+C, faults and completion close input. A bounded one-second queue feeds real decoding off the callback thread; normal worker behavior is unchanged.
- Explicit benchmark storage is D:/PeekCache/recordings/reading-* outside Git, rather than adding private user audio to tracked fixtures. Save native mono PCM16 audio, reference text with empty word annotations, and real partial/resource/queue evidence. WAV replay labels now describe replay rather than assuming every input is the short official sample. A replay cannot establish live microphone concurrency.
- RED: six capture-boundary tests failed on the implementation stub. GREEN: nine focused tests passed, including cancel-before-open, clipping/native-rate PCM/resampling, device/overflow/decode faults, Ctrl+C, overwrite protection, and paced official audio through real Zipformer. The last test uses a prerecorded source adapter; it does not open the microphone or prove user-voice quality.
- Final observed Python suite: 33 passed (35.09 seconds). TypeScript suite: 23 passed; typecheck PASS. Hidden Electron test logged two GPU command-buffer diagnostics but passed. No Electron source/build inputs changed, so the existing successful build result was not rerun or relabeled.
- Real CLI warm/load/cancel with default input enumeration: exit 0, no output directory created. Microphone not opened. No user reading performed by the agent, no new video/desktop work, and no new Gate S pass. User's existing OBS acceptance remains in force. Prior independent review predates this benchmark harness; no additional reviewer approval is claimed.
- Next executable step: user double-clicks start-reading-test.cmd, presses Enter when ready, reads once, and reports completion/errors. Then analyze the saved voice through both CPU model candidates at 2/4 threads. Verified word ends, slower/faster readings, speech workloads, combined memory and Mac evidence remain outstanding. Block B remains untouched.

## First user reading and CPU comparison
Preceding checkpoint: 8b1a32c30446fef88f24c33039496363ec4585e8.
- User completed the first test. Verified the saved WAV checksum and live metadata. The capture contains 62 seconds of 44.1 kHz mono PCM16 audio. The microphone closed at completion, and the live Zipformer run reported a peak queue of 40 ms. Voice and raw transcripts are stored locally outside Git.
- Four sequential paced replays succeeded using the same WAV. Both Zipformer configurations yielded 53 finalized words and 117 word edits against the 150-word prompt. Both Nemotron configurations yielded 139 finalized words and 29 edits. The exact spoken words and rate were not independently transcribed.
- Two-thread Nemotron needed 73.52 seconds of decoding (RTF 1.186). Four threads needed 51.74 seconds (RTF 0.835), about 40% normalized CPU and 801 MiB sampled worker RSS. This is the next viable candidate to test live. Replays have no live queue measurements or accepted word-following timings.
- Low input level investigation: original peak −19.9 dBFS, RMS −43.4 dBFS. Unpaced Zipformer replay with 18 dB gain in memory reduced prompt edits to 90. The same experiment at original level reproduced the 117 edits. VAD forwarded 58.528 vs 59.360 seconds respectively. The source WAV checksum still matches. Aggregate measurements are in docs/evidence/speech-first-reading.json.
- Evidence checks passed for JSON parsing, cross-references, five-run roster and WAV checksum. This checkpoint records measurements only and uses the preceding source verification.
- Gate S remains not-tested. Remaining work includes verified word ends and speaking rate, low/high pace readings, live model and microphone concurrency, combined memory, and later tracker timing. No additional video test, microphone acquisition by the agent or desktop use occurred. Block B remains untouched.

## Nemotron live follow-up prepared
Preceding checkpoint: 266e6305de1e392a1b69d8ed92d4545a270bc0d8.
- The Windows benchmark launcher now accepts `nemotron` for the four-thread configuration and names its result folders separately. The real launcher loaded the model and cancelled at the prompt with exit 0 and no microphone acquisition. The original launcher defaults to Zipformer.
- A separate local Vosk model drafted 82 plausible word ends from the first recording. Original and amplified decodes agreed on these boundaries within 91 ms after filtering for confidence and script context. The Vosk install and model are isolated on D:/PeekCache. Voice and draft word timings remain outside Git.
- The archived four-thread Nemotron replay yielded a median estimate of 547 ms and p95 of 892 ms on 72 matched words. This uses estimated boundaries and stable decoder updates. Verified word ends and accepted tracking latency remain unavailable. Aggregate evidence and the timing method are in docs/evidence/speech-first-reading.json.
- Next step is the user-run Nemotron baseline. Gate S remains not-tested and Block B remains untouched.

## Nemotron overload and replacement screening
Preceding checkpoint: 3a1579c82294797cef9c70a0da48155de522aba6.
- The user-run four-thread Sherpa Nemotron attempt returned exit 1 after the audio queue filled. No recording was saved. The prior replay decode RTF described average throughput and missed bursts that exceed the live queue budget.
- A timed source replayed the earlier WAV through the real benchmark harness. The default padding reproduced overload 35.02 s into the input. A diagnostic 160 ms padding variant still overloaded at 30.18 s. Source cleanup succeeded in both. The configuration retains the one-second budget and the established endpoint settings.
- Vosk 0.3.45 with small-en-us-0.15 finished the same 62 s paced source with a 420 ms peak queue, decode RTF 0.198, and 45 script edits. This file replay uses the existing local Vosk install. Live latency, microphone concurrency and accuracy calibration remain open. Vosk is the next live validation candidate based on this queue headroom.
- Handy recommends Parakeet Unified for streaming English. Recovered the catalog's Q4 model after transfer timeouts and verified all 477,274,496 bytes against its published SHA-256. Tested official transcribe.cpp 0.4.1 at 320 ms audio lookahead. CPU overload occurred at 1.68 s in the input. The installed GTX 1650 Ti Vulkan backend overloaded at 3.60 s. No drivers were installed. Both runs closed the paced source. Other Parakeet settings and hardware are untested.
- Evidence checks passed for JSON parsing, cross-references and aggregation. See docs/evidence/speech-live-overload.json. This is a measurement checkpoint and changes no worker code.
- Gate S remains unqualified, including an observed live failure for this Nemotron configuration. OBS capture acceptance is recorded separately. Block B remains untouched.

## Vosk live baseline prepared
Preceding checkpoint: 58af1bda78049edf0bb67cc8d55362f443649f3e.
- Benchmark-only Vosk adapter and Windows launcher use the isolated installed Vosk 0.3.45 runtime and its small English model. The launcher waits for Enter before acquisition. Known audio faults now show the stop reason with an unsuccessful process exit. Production worker and model choice are outside this adapter.
- Vosk's real licensed fixture test failed on the adapter stub, then passed. Full Python speech suite: 34 passed in 44.43 s. Real launcher warm/cancel checks passed for Vosk, Nemotron and default Zipformer. No new recording directory was created in the warm/cancel checks.
- The new Vosk adapter completed the full existing 62 s recording through the bounded live harness at native input cadence, using a prerecorded source. Peak queue 380 ms, decode RTF 0.174, 45 script edits, about 306 MiB sampled worker RSS. The source closed. This is separate from the earlier 420 ms prototype result and leaves the live microphone run pending.
- Next step is the user's baseline reading with start-vosk-reading-test.cmd. Gate S remains unqualified and Block B remains untouched.

## Vosk live microphone baseline completed
Preceding checkpoint: a06e5b38990dc55e6e96d4f9944b449ebc141cfe.
- User completed the Vosk microphone baseline. Verified all 62 seconds of 44.1 kHz mono PCM16, source WAV checksum, microphone-close metadata and 173 decoder updates. Peak queue 340 ms, under the 1,000 ms limit. Decode RTF 0.161, normalized CPU 1.39%, sampled worker RSS 323 MiB.
- Vosk produced 77 word edits relative to the 150-word script on this take. An offline decode of the exact same WAV using the cached Parakeet model on installed Vulkan produced 14 script edits. These are prompt comparisons. A human transcript was unavailable.
- Parakeet produced 88 draft timing candidates after filtering for local agreement with Vosk and the prompt. The timestamps need human verification. They cannot establish accepted following delay. Audio, raw transcripts and draft timestamps remain local and outside Git.
- The live baseline queue check passes for Vosk. Speech qualification remains open for recognition quality, verified timings, additional paces and controlled speech workloads. Block B remains untouched.

## Fully warmed Parakeet benchmark
Preceding checkpoint: 85aae17a81efed8a2a55bdaaf0ab284ad9185fa9.
- Warmed through the full 5.92-second buffered window using 6.4 seconds of silent input before opening the paced source. The same Q4 model, four CPU threads, 320 ms lookahead and GTX 1650 Ti Vulkan backend completed both existing 62-second recordings. Peak queues 380 and 520 ms. Script edits 18 and 9. Model and raw data remained local.
- Independently drafted Vosk boundaries yielded estimated stable decoder delays of 488 ms median / 639 ms p95 on 65 matched words and 568 ms / 947 ms on 81 matched words. These are subset estimates with unverified boundaries. An exploratory Parakeet-derived timing check showed negative estimates on seven words and was set aside as a latency measure.
- Added only a benchmark adapter and launcher. The launcher checks model size/hash, uses the specific existing Vulkan device, warms before Enter and releases native resources after capture. It passed real startup and cancellation with no recording folder created. Full Python speech suite passed 34 tests in 56.26 s.
- The checked-in adapter completed the 6.625-second licensed fixture through the live harness with a simulated file source. Peak queue 120 ms, source closed, 18 decoded words and zero edits against the fixture transcript. The first diagnostic run completed decoding but failed to print its summary because the fixture uses a transcript field. Corrected the local scoring helper and reran successfully.
- The user's live test is now the dependency. Gate S remains unqualified, including one draft median above the target and missing verified full-workload results. Mac and other backend qualification remain open. Block B remains untouched.

## Parakeet live baseline and repeatability
Preceding checkpoint: e697b7bc1360bedf565f31e3d9e90bc628b23f85.
- Verified the user-run Vulkan benchmark WAV checksum, 62 seconds of 44.1 kHz mono input, 192 decoder updates and microphone-close metadata. Peak live queue 160 ms, 20 word edits against the 150-word script. Independent Vosk draft timings covered 74 contextual matches and estimated 614 ms median / 780 ms p95 to stable decoder output. Boundaries and microphone clock offset remain unverified.
- Later replay of the same WAV with the same 320 ms lookahead and warm-input configuration exceeded the queue at 2.02 s. Warmup took 17.31 s, compared with 3.59 and 4.27 s in the earlier successful file tests. No replay update file was produced; the initial scoring command failed because it expected that file. Later probes scored only completed replays. The cause of the slow run remains unknown.
- Runtime rejected experimental short left context before source start. The supported 160 ms lookahead configuration overloaded at 8.50 s. Moonshine Tiny Q8 also overloaded on CPU at 8.18 s and Vulkan at 15.78 s. The sources closed on overload. No mic was opened by these replays.
- Recorded aggregate evidence in docs/evidence/speech-parakeet-live.json. Gate S remains unqualified for repeatability, verified timings and real speech workloads. The existing recording can be used for further screening. Block B remains untouched.

## Block A closeout
Preceding checkpoint: b621aa5d713dd3ec34cbc0967b16495cae001b13.
- Three sequential replays of the checksum-verified live WAV completed at the reference input cadence. Peak queues 140, 140 and 160 ms, 20 script edits each. AC power was present before and after each trial, battery saver was off, and the GTX 1650 Ti was in P0 throughout the sampled active intervals. Median GPU clock 1,890 MHz and utilization 59% in all three. The earlier overload has no comparable telemetry, so its cause is unknown. No new microphone or video acquisition.
- Stable decoder delay estimated from 74 matched words was 472–478 ms median and 641–646 ms p95. Word ends remain unverified, so these are provisional estimates. Following delay, additional paces, controlled call/OBS speech workloads and combined product memory remain unqualified. Evidence and configuration are in docs/evidence/speech-parakeet-repeatability.json.
- Final checks passed: npm test 23/23 including the hidden real Electron regression, npm run typecheck, Electron build, and Python speech tests 34/34 including the real-model tests. The main-only build warned about the missing renderer/preload config as expected. Existing packaged Windows worker acknowledged device enumeration, verified Zipformer load and shutdown with exit 0. Default Python still reports 3.14.0.
- Direct capture validator returned planned exit 2 for incomplete artifact evidence. The current Windows OBS display setup, H toggle and task-switcher fix remain accepted on the user's report. The user's waiver of repeat recording/file review stands. Other modes and Mac builds/capture remain unqualified.
- Independent Block A review and four important fixes are recorded in docs/evidence/independent-review.md. Later keyboard and optional benchmark changes were checked with automated and real runtime tests. The original reviewer snapshot did not include these additions. The known graceful-close notification issue remains deferred.
- All independently scoped Block A implementation and evidence are ready for handoff. Gate C and Gate S have no formal pass. The two mixed implementation/qualification plan items remain open. Block B was not started.

## Block A review cleanup — microphone shutdown
Preceding checkpoint: 23138dfc74c6ccf0b41a0e6091a7fda3f518e6a0. The branch was clean and had no newer commits than the reviewed revision.
- A fake device that throws during close reproduced five failures covering stop, shutdown, EOF, a capture fault, and a failed start. The prior close flag could let a later stop succeed, and the exception could skip decoder cleanup or the asynchronous error event.
- The worker attempts native close once, finishes and joins the decoder, and retires on a failed close with a restart-required error and nonzero exit. It reports a terminal fault to an idle caller when an asynchronous close fails. Faulted final text is withheld. Known successful closes retain normal recovery.
- Red: five focused close-failure regressions failed. Green: worker and recovery tests 15/15 passed using fake devices. No microphone was acquired. Block B remains untouched.

## Block A review cleanup — capture matching
Preceding checkpoint: db17d82f388ad9588677bdc9fc734d044debd19c.
- Required cases may leave OS/app versions unspecified or use the existing not-tested markers. Those fields can match a concrete tested version. Explicit pins and the OS, architecture, app, mode and scenario still match exactly.
- Matching exposure continues to fail a case even if another matching version has a passing video. Passing still requires concrete tested versions, an independently counted video, its checksum and all existing observations.
- Red: both unpinned version regressions failed. Green: focused capture verifier tests 9/9 passed, including pinned version and mode checks. Direct validator on the real matrix returned exit 2 with 27 unqualified artifact cases. The accepted Windows OBS result and recording waiver remain recorded. No new video was captured.

## Block A review cleanup — Gate S plan and final checks
Preceding checkpoint: f905cfaf9c90a84d9e394d5b0644865c75e1f6a1.
- A2 supplies a working local decoder and lifecycle evidence. B4 adds a real WAV source adapter and the matching script fixture, then measures accepted following delay and recovery with the actual tracker. Gate S is assessed from A2 and B4 evidence. The desktop stage still requires both gates or an expressly agreed scope change. B4 remains a plan only.
- Final checks passed: 39 Python speech tests, 26 TypeScript tests, typecheck and the Electron build. The probe build retains the main-only renderer/preload warning. The Windows worker rebuilt with PyInstaller and loaded real Zipformer and shut down with exit 0 without acquiring a microphone. B4 source fixtures and the standing OBS acceptance were checked.
- Direct capture validator returned exit 2 with all 27 artifact cases unqualified. The user-accepted Windows OBS result is preserved. Remaining qualification needs verified word timings and accepted tracker measurements, additional speaking paces, controlled call/recording workloads, and the other capture cases and native Mac access. No repeat video recording or microphone acquisition. Block B was not started.

## Block B closeout

Native execution on branch `block-b`, started at the clean Block A commit `52ec0c7`. Implementation checkpoint `4dd0e93`. Scope ends at Block B.

- B1 prepared immutable source offsets, paragraph and sentence positions, and separate normalized match tokens. B2 added bounded alignment with deterministic tests for silence, fillers, substitution, repeats, paragraph skips, off-script recovery, partial rewrites and stale revisions. Warm matching on a 20,000-word script with 64 anchors took 0.676 ms median and 1.219 ms p95 across 1,000 calls, excluding indexing and normalization.
- B3 implemented serialized session controls with a stop barrier and fresh run IDs. Tests cover double Play, seek while following, Pause, hide and reopen, restart, script replacement, model and device errors, stale events, and evidence-based completion. Independent whole-change review reproduced a false completion on a rewritten hypothesis, inconsistent normalization across sentence boundaries, a stale error after resume and missing first-word acceptance. Fixes and regression checks are committed.
- B4 ran the licensed WAV and three checksum-verified approved recordings through the real Sherpa worker and tracker at source cadence. All five runs drained and exited normally. Queues peaked at 40–600 ms. Nemotron completed the licensed fixture. Zipformer completed one approved take, with only 9–12 directly accepted positions per longer take. See [tracking evidence](../../evidence/tracking.json) for each run and the qualification checks.
- Final checks passed with 47 TypeScript tests, 42 Python tests (including the existing optional local Vosk test), typecheck, the Electron probe build and Git whitespace validation. The probe build retains the existing main-only renderer/preload warning.
- Gate S remains unqualified. Verified word ends, a sample-zero clock mapping, real false-jump and rejoin labels, 110/150/190 WPM and live OBS/call workload runs, combined memory and native Mac tests remain outstanding. The existing user-accepted Windows OBS result and repeat-recording waiver stand. No new microphone acquisition or video recording occurred. Block C has not started.

## Block B follow-up — Zipformer on quiet input

Reviewed checkpoint `c775378`. The three approved WAV checksums matched their recorded values. Baseline replays reproduced 9, 12 and 11 accepted positions and maximum jumps of 39, 43 and 53 words. Two takes held at index 110 through EOF. After those two holds began, neither decoder produced the final script word or an acceptable trailing phrase. The 53-word jump followed an 18.50-second hold and an exact three-token ending in a noisy partial. It shows how the tracker caught up when recognition resumed.

The takes measured about −43 to −45 dBFS RMS. With the same audio and recognition settings, adding 12 dB in memory increased the number of finalized tokens from 38–60 to 93–116. The fix applies capped peak-aware gain to quiet Zipformer input before VAD and recognition. The matching rules stayed in place. An added regression covers quiet input, headroom on loud samples, silence and reset.

| Approved take | Accepted positions | Longest gap | Largest jump | Peak queue | EOF result |
| --- | ---: | ---: | ---: | ---: | --- |
| Initial Zipformer | 9 → 25 | 19.96 → 13.58 s | 39 → 34 words | 60 → 80 ms | Completed at 149 → held at 144 |
| Vosk | 12 → 21 | 21.66 → 10.12 s | 43 → 32 words | 40 → 60 ms | Held at 110 → held at 143 |
| Parakeet | 11 → 32 | 23.76 → 13.90 s | 53 → 35 words | 40 → 220 ms | Held at 110 → held at 144 |

The gaps use decoder input time from sample zero to EOF. Draft word ends suggest continued speech during the longest remaining holds on all three takes. None followed throughout. The first take lost completion when the boosted final hypothesis lacked sufficient context around the last word. All three comparison replays drained. One additional attempt reported overload after a long host timing interruption and succeeded on an isolated rerun. [Tracking evidence](../../evidence/tracking.json)

Passed 47 TypeScript tests, 43 Python tests, typecheck and whitespace validation over the full diff from `52ec0c7`. Gate S still needs reliable continuous following, verified timing and rejoin/false-jump assessment, the target speaking paces, controlled live OBS and call loads, memory and native Mac results. This work used the existing audio only and stopped before Block C.

## Block B follow-up — full Parakeet WAV replay

Checkpoint `7ae7465`, integration `26dfff2`. Parakeet Unified Q4 used the existing 6.4-second warmup on the GTX 1650 Ti Vulkan backend. All approved 62-second WAVs matched their recorded checksums. The CLI benchmark held the worker open through EOF after session completion to measure the queue over the whole WAV. The controller retired the run when the tracker completed. Boosted Zipformer results come from the prior checkpoint using the same WAVs and tracker rules. The Parakeet runs were on battery.

| Approved take | Direct accepts | Longest gap to EOF | Largest jump | Peak queue | Completion |
| --- | ---: | ---: | ---: | ---: | --- |
| Initial Zipformer take | 25 → 128 | 13.58 → 3.08 s | 34 → 7 words | 80 → 220 ms | Held at 144 → completed at 149 |
| Vosk take | 21 → 129 | 10.12 → 7.38 s | 32 → 4 words | 60 → 260 ms | Held at 143 → completed at 149 |
| Parakeet take | 32 → 128 | 13.90 → 8.54 s | 35 → 4 words | 220 → 240 ms | Held at 144 → completed at 149 |

Arrows show boosted Zipformer to Parakeet. For Parakeet, the longest gaps through the last accepted word were 3.08, 2.28 and 2.44 seconds. The 7.38 and 8.54 seconds in the table were after the final word. Parakeet advanced in every paragraph with zero backward moves. The repeat of the Parakeet take matched all 128 accepted indices and their decoder input times, with the same 240 ms peak queue. The first Vosk-take attempt hit the one-second queue limit before EOF. It overlapped TypeScript tests, and its cause remains unverified. The 260 ms figure is from the successful isolated retry. [Tracking evidence](../../evidence/tracking.json)

Passed 50 TypeScript tests, 43 Python tests, typecheck and whitespace validation from `52ec0c7`. The results measure offline tracker behavior. Gate S remains unqualified pending verified word boundaries and end-to-end timing, annotated false jumps and rejoin times, controlled pacing and live OBS/call loads, queue reliability under representative power and workloads, combined memory, visual settling and native Mac results. The comparison used existing audio. Block C has not started.

## Block B follow-up — plugged-in Parakeet live tracking

The user started a three-second input-level check and then one 66-second microphone take on AC at checkpoint `d65c9db`. The check measured −44.2 dBFS RMS and −22.8 dBFS peak with zero clipped samples or overflow. The same 150-word passage took about 51.36 seconds of speech according to the draft alignment, or about 175 WPM. The take therefore does not verify the 150 WPM condition.

- The live worker peaked at 200 ms of queued audio against the 1,000 ms cap. The tracker accepted 127 of 150 positions and completed. Eight interior gaps exceeded one second. The longest was 2.56 seconds at 39.72–42.28 s of decoder input. It ended in the largest forward move of five words. Both models placed the destination word before the move, which is consistent with catch-up. There were zero backward moves. Human verification of real false jumps remains open.
- The draft covers 146 word ends. The original and boosted Vosk estimates and the batch Parakeet estimate agreed within 100 ms for 22 word ends. This take has zero listening-verified boundaries. WASAPI returned identical ADC and callback timestamps for every block, so the true microphone capture offset is unknown.
- The 66 Vosk-drafted words with direct tracker acceptance had a 456.4 ms median and 593.2 ms p95 from audio-block delivery to tracker acceptance. Those optimistic bounds fall below the 500 ms and 1,000 ms targets. Gate S remains unqualified for true end-to-end timing, target pace, and representative live workloads. The audio and per-word draft remain local. [Aggregate evidence](../../evidence/speech-parakeet-live-tracker.json)

## Block B follow-up — native WASAPI capture clock

On the saved 175 WPM take, the tracker held from 39.72 s to 42.28 s of decoder input, then advanced from word 111 to 116. The models place the destination word end at 41.920 s and 41.970 s. This supports catch-up after a hold. Listening verification is pending.

The timestamp-only three-second probe used native WASAPI GetBuffer first-frame QPC. All 300 packets had continuous frame positions and increasing capture times with zero timestamp errors. Maximum adjacent-packet cadence residual was 0.0193 ms. Observed last-frame-to-worker delivery ranged from 0.28 to 3.98 ms. Python-to-Node QPC offset was bracketed between -0.0145 and +0.0253 ms. These are endpoint-clock observations. Word ends and absolute microphone or driver bias remain separate. The probe discarded its audio. The user-started 150 WPM run was prepared with paragraph pace cues. [Aggregate evidence](../../evidence/speech-parakeet-native-clock.json)

The user-started, plugged-in follow-up completed all 66 seconds. The 150-word passage took an estimated 54.64 seconds of speech, or 164.7 WPM. The tracker accepted 112 distinct positions, completed, and hit a 230 ms peak queue. The longest interior gap was 4.65 seconds and ended in a 16-word advance. The destination was already spoken according to the batch draft. The intervening words need review before classifying the advance. There were no backward moves.

All 6,600 packets passed the native-clock checks. Last-frame endpoint-to-worker delivery ranged from 0.208 to 3.749 ms, with a 2.024 ms p95. Observed clock sensitivity was 0.0404 ms before sample rounding. Model boundary variation on the 20 corroborated words moved the median from 341.4 to 371.4 ms and p95 from 445.7 to 472.7 ms. Those ranges describe sensitivity to model choices and observed clock variation.

The primary draft sample of 55 independently aligned, directly accepted words measured 452.0 ms median and 610.3 ms p95 against the 500 ms and 1,000 ms targets. There are 134 draft word ends and zero listening-verified boundaries on the new take. Gate S remains unqualified for verified timings, 150 WPM pacing, and controlled live workloads. Recordings and per-word details stayed local.

## Block B follow-up — exact Parakeet input and decision trace

The local benchmark logs sample-exact 16 kHz float32 decoder input, feed boundaries, full recognizer updates and tracker decisions with QPC stamps. The 20 ms replay of the saved native-clock WAV reconstructed the logged 1,056,000 samples byte for byte. It recorded 170 partials and one final, with 170 tracker decisions linked to their decoder revisions. Six intermediate positions advanced where the earlier live take held between words 74 and 90. The microphone was off for validation.

The user then started one 66-second take on AC. The passage took about 54.96 seconds of speech, or 163.8 script WPM. There were 147 batch-recognized words, or about 160.5 WPM by that count. The tracker accepted 120 distinct positions and completed, with zero backward moves and a 210 ms peak queue. The live trace stored 1,056,000 samples, 179 partials, a final, and 179 evaluated decisions. The decoder final arrived after tracker retirement. File digest and feed continuity checks passed.

The longest no-advance span ran from 42.74 to 45.30 s of decoder input, from word 115 to 120. The first explicit uncertain hold was at 43.38 s. All eight intervening partials left the tracker holding. The largest jump was six words, from 106 to 112 following a 2.39-second gap that began at 38.91 s. There were ten interior gaps of at least one second. The trace preserves the events needed to inspect them. Audio and raw text stayed local. Gate S remains unqualified. [Aggregate evidence](../../evidence/speech-parakeet-live-trace.json)

## Block B follow-up — one-word exact-phrase continuation

At the 43.380 s update of the saved live trace, the full hypothesis scored 0.775 and held. The last three tokens matched the script exactly through word 116. The fallback runs only when the tracker is already following, a revision adds one normalized token and retains the preceding two, and the unique exact phrase moves the cursor forward one displayed word. Three regression tests cover the trace pattern, repeated exact phrases, and off-script or two-word movement. The trace-pattern test failed before the fix. All 54 tests and typecheck passed after it.

With the same recorded hypotheses, the tracker accepted word 116 at 43.380 s, 640 ms after word 115. The previous 2.56-second gap split into 0.64 and 1.92 seconds. The longest gap on that trace fell to 2.39 seconds. Across five traces the fallback retained all previously accepted positions, preserved completion outcomes, and did not increase any largest jump. The native-clock 150 WPM qualification session was offered after the replay and regression checks passed. [Aggregate evidence](../../evidence/speech-parakeet-one-word-fallback.json)

The user-started qualification attempt completed 66 seconds on AC after the checks. The 150-word passage occupied an estimated 52.16 seconds of speech, about 172.5 WPM, so the run did not qualify the 150 WPM condition. The tracker accepted 130 positions, completed, and had a three-word maximum jump with zero backward moves. Longest interior no-advance gap was 1.44 seconds, from word 63 at 23.07 s to word 64 at 24.51 s of decoder input. No explicit holding decision appeared during that gap. Peak queue was 300 ms. The local trace verified 1,056,000 exact PCM frames, 164 partials, a final and 164 tracker decisions.

All 6,600 native capture packets passed validation. Across 73 accepted Vosk-drafted word ends, the provisional timing was 474.6 ms median and 628.8 ms p95. Both are below the timing targets on this sample. With zero listening-verified word ends and the faster pace, Gate S remains unqualified. The recording, per-word timings and raw trace stayed local.

## Block B follow-up — tempo-adjusted 150 WPM replay

The latest saved 66-second take matched its capture checksum. Batch Parakeet estimated 148 spoken words. Its transcript and both input levels of Vosk disagreed with the script at positions 29, 96, 134–135 and 145. Playback review is pending. FFmpeg atempo 0.881081081081 stretched the take without pitch transposition. A fresh batch alignment of the adjusted WAV measured 59.2 seconds over 148 estimated spoken words, or 150.0 WPM on that basis and 152.03 script WPM. Source and adjusted WAV digests and the replay invocation are pinned in the local manifest.

The first plugged-in paced replay completed and accepted 132 of 150 positions. Its longest interior no-advance gap was 2.08 seconds from word 116 to 120 at 47.540–49.620 s of decoder input. The queue peaked at 140 ms. The repeat reproduced each accepted position and its decoder input time, with a 200 ms peak queue.

Fresh alignment drafted 144 word ends on the adjusted WAV and corroborated 19 within 100 ms across model estimates. No ends were listening-verified. On 77 directly accepted independent Vosk drafts, the provisional first-run median and p95 were 477.6 and 641.6 ms, versus 475.5 and 634.6 ms on the repeat. Both runs were below the 500 and 1,000 ms targets on those drafts. Two first-run delays were negative and remain flagged for review. These runs contribute offline replay evidence to Gate S. Live 150 WPM and verified boundary qualification remain open. Audio, raw transcripts and per-word timelines stayed local. [Aggregate evidence](../../evidence/speech-parakeet-150wpm-replay.json)

The 1 December speaker review confirmed the omission at position 29, the one-word substitution at 96, the contraction spanning 134–135, and the presence of word 115 on the adjusted WAV. The possible substitution at 145 remains tentative. The omission and contraction support the 148-word tempo basis. The remaining words were outside this clip review. No marks qualified as exact word ends, so the draft delay statistics and Gate S status remain provisional. The detailed listening notes stayed local.

On 2 December the speaker confirmed all 12 proposed word ends without edits, with zero uncertain marks. The sample spans the passage and was selected from 77 directly accepted positions with stable Vosk draft times. Delay from the confirmed end to first direct tracker acceptance was 527.3 ms median and 630.8 ms p95 on the first replay, and 521.6 ms median and 622.7 ms p95 on the repeat. Both replays exceeded the 500 ms median target and met the 1,000 ms p95 target. The 12-word sample describes these offline replays. Gate S still needs a naturally spoken 150 WPM live run with validated capture timing, reviewed word ends meeting both delay targets, and continuous following with stalls, false jumps, rejoin and queue behavior measured. Controlled OBS and call workloads remain outstanding. The listening export, WAV and per-word results stayed local. [Aggregate evidence](../../evidence/speech-parakeet-150wpm-replay.json)

## Block B follow-up — Parakeet replay delay breakdown

The instrumented AC replay used the same checked WAV and 12 verified word ends as `7ccf1ac`. All 132 direct accepts reproduced the saved positions and decoder input times. On each of the 12 words, the tracker advanced on the first usable Parakeet partial. The baseline measured 531.3 ms median and 637.4 ms p95 to session cursor publication. At the median, the decoder had consumed input through 405 ms past the marked end and its emitting call took 116.3 ms. Scheduled input end to decode start was 5.3 ms at the median. From partial emission to cursor publication took at most 0.76 ms. Replay clock calibration was bounded within 0.0184 ms on this run. The uncertainty of the listening marks was unquantified. The longest hold was 2.08 s at words 116–120 with six uncertain updates between the two accepts.

Reducing right context from 160 to 80 ms gave 490.5/574.9 ms median/p95 on 11 direct samples and 506.2/583.8 ms on repeat. The repeat reproduced the same acceptance sequence and decoder input times. Both runs dropped from 132 to 127 direct accepts out of 150, held at word 144 on the partial for verified word 146 and next advanced to 148, and accepted word 12 about 39–50 ms before its marked end. Both flagged the last word against draft end estimates. The largest jump stayed at four words and the longest hold at 2.08 s. Peak queue was 160 ms on the trace baseline and 200/160 ms on the shorter-lookahead runs. All three completed. The false-jump screen used verified ends, the confirmed omission, and Vosk draft ends. Full real-speech false-jump labels remain open.

An 80 ms decode chunk overflowed the queue with the original lookahead. The runtime rejected a 4,000 ms left context and a 120 ms right context at initialization. The decoder and tracker settings remain as tested at the baseline. Gate S remains unqualified and no live run was scheduled. Audio, raw transcripts and per-word timelines stayed local. [Aggregate evidence](../../evidence/speech-parakeet-replay-delay-breakdown.json)

## Block B follow-up — naturally paced 150 WPM take

The user started the accepted-for-analysis take from the local reading guide on AC after requesting a restart. The guide kept the 13, 25, 37, 50 and 60 second paragraph cues. The restarted 66-second capture used the approved 150-word script, the four-thread Parakeet Unified Vulkan baseline and 160 ms of right context. Batch Parakeet estimated 149 spoken words across 59.04 seconds, or 151.4 WPM. The fixed 150-word numerator gives 152.4 script WPM.

The tracker completed and directly accepted 129 of 150 positions. There were six interior no-advance gaps of at least one second. The longest was 1.89 s at 47.08–48.97 s of decoder input, from word 116 to 120. The first uncertain decision in that gap came at 47.38 s. That four-word advance was the largest, with zero backward moves overall. The speaker heard both destination words in clips ending at the corresponding cursor advance. The two advances of at least three words were labeled as catch-up. Peak audio queue was 300 ms.

All 6,600 native WASAPI capture packets passed validation. Last-frame-to-worker delivery was 2.039 ms at p95 and 2.762 ms at maximum. The Python-to-Node QPC offset interval was −0.0145 to +0.0200 ms. Observed clock sensitivity including maximum packet-cadence residual and half-sample rounding was 0.5458 ms. The exact 1,056,000 decoder input frames and update-to-decision links passed the trace checks. A model-drafted sample of 91 directly accepted words measured 444.1 ms median and 608.3 ms p95. The tracker directly accepted all 12 positions fixed for the listening review. The speaker confirmed all 12 preselected ends at the proposed boundaries, with no adjustments or uncertain marks. The listening-verified live delay was 389.2 ms median and 572.6 ms p95, meeting the 500 ms and 1,000 ms targets on this sample. The observed QPC offset and timing grid contribute roughly 2.53 ms of half-width. Listening uncertainty, acoustic hardware bias and visual settling are unquantified. Gate S remains open for annotated rejoin timing, the remaining paces and representative live workloads. The recordings, review clips and per-word marks stayed local. [Aggregate evidence](../../evidence/speech-parakeet-live-150wpm.json)

## Block B follow-up — live off-script recovery

From `0896c5e` the user started one plugged-in 45-second take from the marked local guide. The approved script and four-thread Parakeet Unified Vulkan baseline with 160 ms right context were used. The test placed a seven-word detour after word 33 and marked words 34–39 as the return window. The end of word 37, “clearly,” completes the reference phrase for the three-second target. All 4,500 capture packets passed the native timestamp check. The exact 720,000 decoder input frames and 87 tracker decisions passed trace validation. Peak audio queue was 230 ms.

The model-drafted interval lasted 3.68 s from detour onset through the beginning of the return. The cursor stayed at word 33 with zero position changes across 13 evaluated partials, 12 with a holding decision. The first accepted return was word 36 about 776 ms after the return onset. Word 37 was accepted about 59 ms after its draft end using the two Vosk alignments. The tracker continued through paragraph 2. All 27 combinations of shifting the three draft markers by zero or ±250 ms preserved both verdicts. This sensitivity check measures tolerance to marker changes. Speaker confirmation was later scored against the same trace. Audio and review marks stayed local. [Aggregate evidence](../../evidence/speech-parakeet-live-rejoin.json)

The speaker moved both onset markers earlier to the start of the spoken words and confirmed the proposed end of word 37. All three boundaries were confirmed. The cursor stayed at word 33 through the 3.63 s annotated detour, with no moves across 13 partials. It first advanced to word 36 1.12 s after the corrected return onset, about 0.73 s before the reference phrase ended. It accepted word 37 58.5 ms after the confirmed end of “clearly” and continued reading. Both the hold and the three-second rejoin passed on this take. The two corrected onset marks fell outside the earlier draft sensitivity range. Gate S remains open for the remaining paces and live workloads.

## Block B follow-up — 190 WPM with OBS at 1080p

The preflight used an existing approved 150 WPM replay WAV and its matching script. FFmpeg atempo accelerated the WAV by 19/15 for roughly 190 WPM speech. The four-thread Parakeet Unified Vulkan baseline with 160 ms right context ran through the complete decoder and tracker. OBS 32.0.4 recorded a looping synthetic motion source at 1920×1080, 30 fps, using x264 veryfast and CRF 23. The isolated scene had no desktop, camera or microphone source. The inherited 45-second output timer interrupted an initial preflight. It was disabled only in the isolated OBS copy.

The successful preflight stayed on AC. OBS state and monotonic timestamps covered the entire 59.139-second WAV delivery. The verified H.264 output lasted 64.621 seconds. The tracker completed, directly accepted 132 of 150 positions, and peaked at 140 ms of queued audio. The new 190-word live passage has paragraph cues at 12, 24, 36, 48 and 60 seconds. Fifteen listening positions were fixed before recording. The subsequent live and tempo-adjusted attempts are recorded below. Audio and video stay local. [Aggregate evidence](../../evidence/speech-parakeet-obs-190wpm.json)

The user-started 190-word reading stopped within the passage. Batch Parakeet estimated 44 spoken words over 15.20 s, about 174 WPM for the excerpt. The tracker directly accepted 32 positions and did not complete. There were three interior holds of at least one second, the longest 1.44 s. The largest forward jump was four words, with zero backward moves. Peak audio queue was 170 ms. All 6,600 capture packets passed, and OBS stayed active across the entire 66-second capture. The output was 70.387 seconds of 1080p30 H.264. No listening verification was requested for this incomplete take.

At the user's request, the earlier complete 150-word live take was accelerated with FFmpeg atempo 1.254765100671. A batch count and independently drafted final word end gave 149 words over 47.25 s, or approximately 189.2 WPM. Batch-only timing included the quiet tail. The four-thread baseline replayed the adjusted audio while OBS recorded verified 1080p30. The tracker completed and directly accepted 124 of 150 positions. The longest of three one-second holds was 1.44 s at words 116–120. Largest jump was four words, with no backward moves, and the queue peaked at 120 ms.

Waveform matching bracketed nine of the twelve originally listening-confirmed word ends on the adjusted waveform. All nine were directly accepted. The estimated median was 406.3 ms and p95 was 534.0 ms. The bracket-based ranges were 390.0–411.3 ms for median and 528.4–541.0 ms for p95. Those ranges describe the acoustic correspondence and replay clock. The source listening uncertainty and effects of the tempo filter remain unquantified. There was no new listening review of the adjusted audio. This is OBS replay evidence. Natural live 190 WPM and representative call workloads remain open. Recordings, transcripts and per-word marks stayed local.

## Block B follow-up — Google Meet microphone workload

The user started a private Edge Meet call with the microphone on and then started Peek on AC. Peek used the existing four-thread Parakeet Unified Vulkan baseline with 160 ms right context. Windows application microphone activity did not identify Edge on this system. The level-check launcher was adjusted to preserve the live test when Windows activity was unavailable and to distinguish intact capture from suspect packet timestamps. The raw WebRTC dump stayed local.

The Meet-origin audio-source series covered Peek's entire monotonic recorder interval. Across 67 samples, Meet produced 66.66 s of audio over a 66.654 s diagnostic window. Every sampled interval advanced the audio counter. The matching outbound audio stream sent 3,044 packets in that window. The dump contained no identified Meet getUserMedia errors during the take. Peek recorded 66 s with no input failure, discontinuity, or missing or repeated device frames.

Batch Parakeet estimated 150 words in 59.28 s, or 151.8 WPM. The tracker completed, directly accepted 130 of 150 positions, and reached a 240 ms peak queue. Five interior gaps were at least one second. The longest was 2.73 s from word 116 to 122 and produced the largest forward jump of six words. There were no backward moves. False-jump labels were outside this measurement.

The native audio clock did not qualify for acoustic word-end delay. For 6,598 of 6,600 packets, the nominal last-frame timestamp was after the packet was already available to the native reader. The median signed last-frame-to-worker interval was −5.564 ms. The speaker confirmed all 12 preselected word ends, including one adjusted mark. Peek directly accepted 11 of the reviewed positions. Using the latest plausible native packet read as the latest word-end time gave a 384.9 ms lower bound for median following delay and a 585.0 ms lower bound for p95. Actual delay can be higher and the Meet timing targets remain unresolved. Audio and individual marks stay local. [Aggregate evidence](../../evidence/speech-parakeet-meet-150wpm.json)

## Block B follow-up — WASAPI timestamp-only Meet A/B

The historical median native read minus nominal last-frame timestamp was +0.8607 ms on the passing live baseline and −5.6526 ms on the confirmed Meet take. The short Meet level check flagged 300 of 300 reads. The saved Meet WebRTC counters verified microphone overlap for that earlier take. The 11 accepted listening marks still yield lower bounds of 384.9 ms median and 585.0 ms p95.

The two user-started three-second probes ran on AC with the same default eConsole capture endpoint, 48 kHz stereo float mix format, and 480-frame shared engine period. Each delivered 300 contiguous packets of 480 frames. The read-minus-nominal-last-frame median was +0.9390 ms before Meet and +6.5532 ms in the user's Meet condition. Neither arm produced the original early-read anomaly. Core Audio snapshots enumerated zero active Edge capture sessions in both arms, so the second arm's microphone state relied on the user's procedure. This pair does not establish that the original anomaly follows Meet.

The QPC-stamped playback submissions produced three distinct acoustic matches before Meet and two with Meet. Submission-to-acoustic buffering left the Meet marker upper bounds at approximately 222–224 ms at the matched frames. The earlier capture has no timed acoustic reference or attested engine state, so the probe gives no defensible upper bound for the saved Meet take. Its 11 marks were not rescored. Meet delay qualification remains open. The probe saved packet timing metadata and marker match results. Captured PCM was processed in memory. [Aggregate evidence](../../evidence/speech-parakeet-meet-timestamp-ab.json)

## Block B follow-up — calibrated Meet reading stopped at reference check

The user started a three-second reference check on AC before the planned 150 WPM reading. It ran inside the continuous capture intended for the take. The 80 ms causal interval budget left about 35 ms of the original 115.1 ms median headroom. The fixture accepted a tight reference and rejected a late reference and a noise-only signal.

The run considered 94 timestamped WASAPI playback submissions and matched zero distinct acoustic markers. Zero of 181 evaluated capture intervals had a usable bound. The guard closed the input before issuing READ NOW. It saved timing metadata without WAV or decoder PCM files. The measurement does not establish why the marker could not be matched. No new listening sample was requested. The original Meet microphone overlap and its 11-word delay lower bounds stand. Meet exact delay remains open. [Aggregate precheck](../../evidence/speech-parakeet-meet-reference-precheck.json)

## Block B follow-up — speaker loopback and mic chirps

A three-second user-started diagnostic outside Meet used the same default speaker and capture endpoint as the timestamp A/B. Both chirp shapes ran through the same low-buffer WASAPI renderer at the same 0.045 digital peak. The first attempt used a different lower-band matcher. The repeat restored the original thresholds and searched 520 ms after each marker submission. The 80 ms witness budget was retained. Only metadata was saved.

The intended Windows render endpoint loopback matched all four chirps. The mic matched both lower chirps on the nominal clock at 215.014 and 219.749 ms after submission. Their best and runner-up scores were 0.6789/0.4059 and 0.5104/0.3863. The guarded native-read upper intervals were 258.577 and 263.096 ms. Neither high chirp matched the mic. Their best and runner-up scores were 0.0855/0.0780 and 0.0887/0.0784. Both missed the original 0.44 score and 0.075 margin criteria. Capture delivered 300 contiguous mic packets with no timestamp flags.

This confirms speaker endpoint delivery and distinguishes the missing high-band match from the low-band arrivals beyond the witness budget. The exact cause of the high-band microphone mismatch was unresolved. The original Meet result is retained. The diagnostic did not qualify a reference or schedule a reading. [Aggregate diagnostic](../../evidence/speech-parakeet-meet-chirp-diagnostic.json)

## Block B follow-up — natural-paced live reading with OBS

From `44a0048`, the user started one reading on AC using the existing 150-word passage and the established 12-word timing sample. The guide showed the full passage without pacing cues. The warmed GTX 1650 Ti Vulkan decoder used four threads, 160 ms chunks and 160 ms lookahead. The same isolated OBS profile recorded a looping synthetic scene at 1080p30 without a desktop, camera or microphone source.

Batch Parakeet estimated 150 spoken words in 56.72 s, or 158.7 WPM. Start and end aligned and speech aligned at 149 of the 150 script positions across all five paragraphs. The tracker advanced through every paragraph and completed at word 150. All 8,500 native WASAPI packets passed, with no missing frames, discontinuities or early reads and a median last-frame-to-native-read interval of 0.95 ms. The Node-to-native QPC brackets agreed, yielding a half-width of approximately 0.023 ms. This measures clock agreement on this take. Acoustic hardware and driver bias remain uncalibrated.

All 90 OBS status samples were active and unpaused. OBS activity was confirmed 3.762 s before the first microphone frame and 358 ms after the last. FFprobe verified 89.254 s of H.264 at 1920×1080 and 30 fps. There was one 67 ms video packet gap at the end of the saved file. The saved decoder PCM digest, contiguous feed frame ranges and recognizer-to-tracker revision links passed.

| Measurement | Saved live without OBS | Natural-paced live with OBS |
| --- | ---: | ---: |
| Estimated pace | 151.4 WPM | 158.7 WPM |
| Direct positions | 129/150 | 136/150 |
| Holds ≥1 s | 6 | 7 |
| Longest hold | 1.89 s | 1.44 s |
| Largest forward jump | 4 words | 2 words |
| Peak audio queue | 300 ms | 230 ms |
| Listening-confirmed median | 389.2 ms | 493.9 ms |
| Listening-confirmed p95 | 572.6 ms | 563.2 ms |

The longest hold was from word 111 to word 113, beginning 44.51 s into the audio. There were no backward moves or forward jumps of three words or more. All 12 fixed positions were directly accepted in both takes. After the passage, timestamp and recording checks passed, the speaker confirmed all 12 boundaries and adjusted four. The OBS take met the 500 ms median target by 6.1 ms and the 1,000 ms p95 target by 436.8 ms. The combined marker grid, sample rounding and QPC bracket account for approximately ±2.53 ms. Human annotation, acoustic hardware and driver bias, and visual settling remain unquantified.

Across the 12 matched positions, the median of individual OBS-minus-baseline differences was +22.2 ms. The median of each take and the paired difference summarize different quantities. The readings differed in pace and delivery, so this comparison does not isolate OBS overhead. Audio, video, raw transcripts and individual marks remain local. The 189.2 WPM OBS replay evidence is retained and live 190 WPM remains open. [Aggregate live OBS evidence](../../evidence/speech-parakeet-obs-natural-150wpm.json)

## Block B follow-up — OBS-off 110 WPM baseline

From `9f5a30b`, the speaker started one plugged-in Windows take using the warmed four-thread Parakeet Unified Vulkan setup with 160 ms chunks and 160 ms lookahead. The 110-word passage had five finish cues at 12, 24, 36, 48 and 60 seconds. Two positions per paragraph were fixed before recording. OBS was closed before and after capture.

Batch Parakeet estimated 110 spoken words. The first-word onset and the Vosk ending corroborated at two input levels gave a 55.80 s reading span, or approximately 118.3 WPM. This falls within the preselected 100–120 WPM band. Speech aligned from the first to the last word across all five paragraphs, with 102 model-aligned script positions. Peek directly accepted 97 of 110 positions and completed at word 110.

Eleven cursor gaps lasted at least one second, including four paragraph transitions. The longest ran 2.08 s from word 66 to 67, between paragraphs three and four. The three largest advances each moved three words. Their destination onsets precede acceptance in the model estimates. No jump labels were listening-verified. There were no backward moves. Peak audio queue was 240 ms.

The three-second input check and all 7,500 packets of the 75-second native capture passed without timestamp errors, missing frames, discontinuities or reads before the last nominal sample. The median native delivery interval was 1.04 ms. The QPC half-bracket was 0.0132 ms. The exact decoder PCM checksum and recognizer-to-tracker links passed. A ten-word review was requested once passage coverage, pace and timestamps passed. Nine of the fixed positions were directly accepted. Recordings, transcripts and individual marks stay local. [Aggregate evidence](../../evidence/speech-parakeet-live-110wpm.json)

The speaker confirmed all ten clip boundaries and adjusted three. The boundary at position 49 belonged to a speaker-confirmed substitution. The decoder emitted the substituted word, Peek held at word 48 and resumed at word 50. The two acceptances were 650 ms apart on the decoder input timeline. Position 49 remains in the fixed sample and has no scored delay. The nine scored script positions gave **393.9 ms median** and **572.5 ms p95**, meeting the 500 ms and 1,000 ms targets. The marker grid, sample rounding and QPC bracket account for approximately ±2.52 ms. Listening uncertainty, microphone hardware and driver bias, and visual settling remain unquantified.
