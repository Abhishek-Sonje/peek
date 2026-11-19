# Peek — proposed first-version design

Date: 19 November 2026
Status: Approved for implementation planning on 20 November 2026, when the user requested moving to implementation planning. Builder completeness check passed. Agent-proposed defaults below are included in this approved design; their labels preserve provenance. Implementation has not started. The existing browser mockup is a throwaway layout study.

## Intent

Peek helps a speaker deliver a prepared script while keeping their gaze close to the camera. The speaker saves a script, summons a small island below their camera, selects a script, presses Play, and speaks. Local speech recognition tracks their position and moves the script with them. The overlay closes when the reading finishes.

The main value is a reliable reading companion during video recording and presentations. It should require little attention while speaking. Placing text near the camera approximates eye contact; it does not guarantee that every eye movement points directly at the lens.

## Decisions from the conversation

- Target Windows and macOS; test first on the user's current Windows laptop.
- English speech and scripts for the first version.
- Save multiple scripts locally and select the desired script before speaking.
- Summon the island with an app button or keyboard shortcut. Start from the first word when beginning a fresh session.
- Use local speech models. Offer a small model selection with meaningful comparisons rather than universal speed or accuracy percentages.
- Use the two-line reading layout selected in the mockup: current line plus next line.
- Make the highlight and scrolling smooth. The current mockup uses a continuous rounded highlight; the reported clipping at its ends has been corrected.
- Tolerate fillers and small substitutions. Hold position during larger departures; reconnect on a clear nearby match. Allow clear nearby forward skips and sentence repeats, with keyboard fallback.
- The island and script must stay out of recordings and live screen sharing. Initial targets are Google Meet, Zoom, OBS, and OpenScreen.
- Close the island normally when reading is complete.

Everything described below that was not explicitly settled in that list is a proposed design default, not a claim that the user already chose it.

## Goals and failure conditions

The speaker can prepare several scripts, launch a reading quickly, pause naturally, improvise briefly, and return without losing their place. The script stays legible near the camera. The app works offline after the necessary model has been downloaded.

The first version fails if it advances steadily while the speaker is silent, runs away during an explanation, repeatedly makes large false jumps, changes the saved script to match speech, exposes the script in a setup advertised as supported, or consumes enough resources to disrupt the speaker's call or recording.

## Scope

Include a local script library and editor, island script selection and reading, microphone selection, model download and switching, adjustable reading size, configurable shortcuts, and the manual controls needed to recover position.

Proposed exclusions: built-in screen or camera recording, video editing, script generation or rewriting, accounts, cloud sync, online speech processing, team collaboration, translation, and Linux. Peek accompanies the user's existing calling and recording apps.

## Approaches

### Shared desktop app with platform-specific integrations — recommended proposal

Share the library, editor, settings, reading interface, and tracking logic. Implement window placement, shortcuts, microphone integration, and capture exclusion as needed for each operating system. This keeps one product experience and reduces duplicated feature work. Platform behavior still needs separate testing.

### Separate native Windows and Mac apps

Use a separate implementation for each operating system. This gives more freedom to follow each platform's conventions but duplicates feature work, testing, and maintenance. It does not remove operating-system limits on capture exclusion.

The proposed design uses the shared app. This is the agent's recommendation based on the requested outcomes; the production framework and speech runtime remain builder choices. A browser-only implementation does not satisfy the requested system-wide overlay behavior.

## The interface

### 1. Script library and editor

Use one ordinary desktop window. A list of saved script titles sits beside a plain editor with a title field and script text. A new script starts empty. Pasting text is the primary way to add content; preserve paragraph breaks. Keep formatting minimal for the first version.

```text
Peek                                      Settings
--------------------------------------------------
New script       | Product introduction
                 | -------------------------------
Product intro    | Today, I want to show you ...
Weekly update    | ...
Demo walkthrough |
                 | Saved locally    [Present]
```

Proposed default: save edits automatically to local storage and show Saved / Saving / Could not save accurately. Do not start a session from unsaved text after a save failure. Deleting a script requires a clear confirmation; provide a way to abandon the action. Order scripts by last edited. A search field may be added if the list needs it; it is not a required launch feature.

Present opens that script's ready island. Closing the editor leaves Peek available in the system tray or menu bar so its shortcut can still work. Quit is a separate explicit action. Launch at login is optional and off by default.

### 2. Summoning and selecting a script

The global shortcut opens a compact script picker near the camera. Preselect the most recently presented script, but do not begin listening or scrolling automatically. The user can select another saved script and press Play. If there are no scripts, offer an action to open the editor.

```text
                   camera
              [Select a script]
              Product introduction
              Weekly update
              Demo walkthrough
                       [Play]
```

The app button and shortcut reach the same session behavior. With no existing session, summon the picker. If a reading is already visible, the shortcut pauses and hides it; pressing it again restores that session at its held position, without automatically listening. Changing scripts explicitly starts a fresh session. Proposed shortcut defaults are Ctrl+Alt+P on Windows and Option+Command+P on Mac, subject to collision checks. Let users change them. Report registration conflicts rather than silently failing.

### 3. Reading island

Use the compact dark rounded surface explored in the mockup. Place it at the top center of the selected display, just below the camera position. Start with the approximate preview dimensions: 560 px wide and 24 px script text, with two visible 36 px lines. Provide a small set of text-size choices; allow the island to be repositioned for an external camera or another display. Persist those preferences.

```text
                         camera
            +----------------------------------+
            | Product introduction   Following |
            | Today, I want to [show] you how   |
            | Peek helps you stay with ...     |
            | Pause              Back / Next  |
            +----------------------------------+
```

Display the current line and the next line. Previously spoken words are quieter, upcoming words stay readable, and the current word has a continuous rounded highlight. Keep enough inset that the highlight never loses its ends at a clipping boundary.

The word marker moves smoothly within a line. On a line change, text scrolls and the marker fades into the new position instead of sweeping backward across the island. Smooth movement must not invent progress or stretch the text. Respect reduced-motion preferences. The browser preview's demo pace is only a simulation control; the real app follows speech instead of offering a fixed speaking speed.

Keep script title and status small. Proposed statuses are Ready, Following, Paused, and Holding your place. Make pause/resume, previous/next paragraph, and close available by keyboard; reveal pointer controls on hover or keyboard focus to reduce reading clutter. Offer Restart from beginning in the session controls. Hiding and restoring an existing session must not start a second one.

### 4. Settings and model selection

Keep settings in the main window, outside the speaking flow. Include microphone choice, reading size and placement preferences, shortcut configuration, model management, and model download location.

Offer a recommended default and at most two alternatives that have actually passed Peek's live-tracking tests. Model names and exact choices are not finalized by this design. Candidate families already investigated include English-native streaming models and Whisper through a local runtime. Do not ship a model simply because it performs well at transcribing a completed recording.

For each model, show name, English support, actual download size, approximate memory needs, hardware compatibility, and a plain-language comparison based on consistent tests. Show a response-delay estimate only if it has been measured with a stated method; label reference-machine results as such. Put benchmark details behind a secondary disclosure. Do not present an unexplained percentage as a promise of speed or accuracy.

Let users download, cancel a download, retry failures, and remove an unused model. Download once, then run offline. Change models between sessions, not midway through a reading. If no model is available, complete setup in the main window. While a selected model loads, show Preparing model and keep Play disabled until it is ready; provide a retry action on failure. Model files can be stored on a different drive.

## Reading and recovery rules

The speech engine recognizes short, ongoing segments from the selected microphone locally. The alignment layer compares them with the saved script. The saved script is immutable during a session; recognized speech changes the reading position, not the script text.

Proposed matching scope: search the current paragraph, one paragraph behind, and up to two paragraphs ahead. Tune the implementation against actual reading samples. Prefer nearby positions and unique multiword evidence over isolated matching words.

| Speaker behavior | Peek behavior |
| --- | --- |
| Normal reading at a changing pace | Follow the matched words and animate toward the confirmed position. |
| Silence | Stop advancing. Keep the current text visible. |
| Fillers or small wording changes | Tolerate them and continue when surrounding words identify the position. |
| An explanation outside the script | Hold the last reliable position and keep listening. |
| Return to a clear nearby phrase | Reconnect automatically and continue. |
| Repeat a nearby sentence | Move back when the phrase makes the intended position clear. |
| Clearly read a later nearby paragraph | Skip forward automatically. |
| Uncertain or distant position | Hold; let the user move to the previous or next paragraph manually. |

Do not show an error dialog merely because the speaker improvises. Do not continuously search the whole document and leap on common phrases. Matching thresholds, normalization, and exact recovery heuristics are builder choices, provided they preserve these behaviors.

Play starts microphone listening and tracking. Pause stops microphone capture and holds position; resume continues from that position. Holding during an off-script explanation is different from Pause: it keeps listening for the return. Close stops listening, ends that session, and hides the island. Only one active reading session can exist.

Automatically finish only when the end of the script has been confidently matched. Stop microphone capture, briefly show completion, then close the island. Do not treat a long silence or recognition failure as completion. Keep the script saved for another reading. A session hidden using the shortcut can be reopened at its paused position while Peek remains running. Closing a session, quitting, or restarting the app does not automatically resume microphone listening; a fresh session starts from the first word.

Use microphone input, not the call's system-audio output. Do not claim speaker identification. Test with a call and recorder using the microphone concurrently, and handle microphone denial or removal with a clear paused state and recovery action.

## Capture invisibility and its feasibility gate

Required behavior: the speaker sees Peek, while a recording or audience sees the content underneath it, without script text, controls, a black rectangle, or a first-frame flash. Test whole-display capture and individual-window capture separately. Include the script picker and transient controls in the checks; protect other Peek windows containing scripts where the platform allows it.

Windows provides a capture-exclusion API, but compatibility still needs verification. The macOS behavior is unresolved: modern ScreenCaptureKit-based applications can ignore the commonly used window-protection setting. A shared framework cannot make that restriction disappear.

The first engineering milestone must establish a supported way to meet this requirement on each target platform before committing to a general compatibility claim. Test current versions of Meet in a specified browser, the Zoom desktop app, OBS, and OpenScreen, recording exact operating-system versions and capture modes. Proposed first Meet browser: Chrome. Check full-screen slide presentations and overlays appearing, hiding, and switching scripts during capture.

If a required combination fails, retain the requirement as unresolved. Do not silently replace whole-display invisibility with advice to share a single window, label it supported, or reduce macOS scope. Bring the actual findings back for a product decision. Where Peek can detect that its protection request failed, avoid displaying script text under a false protected status and provide a clear recovery path. Peek cannot reliably infer every external recorder's capture behavior, so do not show a universal live "invisible" guarantee.

## Local data and privacy defaults

Store scripts and preferences in the operating system's application-data directory. Keep models in the user's chosen model directory. Proposed default: no account, cloud processing, or telemetry. Use transient microphone buffers for recognition and discard them; do not save audio recordings by default. A model download uses the network; presenting after setup must work without it.

Persistence format, backups or crash-recovery mechanics, and packaging are builder choices. Preserve scripts across app updates. Clearly report storage errors rather than pretending that content was saved.

## Platforms and first test machine

Windows and macOS are product targets, not claims of verified support. The initial Windows baseline is Windows 11 x64. The builder should state the proposed minimum macOS version and supported processor architectures in the engineering plan, based on the speech runtime and capture approach. Do not silently remove the macOS target or imply that untested Mac configurations have been qualified.

The user's first test machine is an HP Pavilion Gaming 15 with Ryzen 5 4600H (6 cores, 12 threads), 24 GB installed RAM, GTX 1650 Ti with 4 GB VRAM, and a 1920×1080 screen. C: had about 5 GB free when inspected; D: had about 254 GB free. Offer a model location choice rather than assuming C: has room. CPU and GPU inference should be compared in the actual recording workload.

## Validation that defines a working first version

- Paste and save at least three scripts, restart the app, reopen them, and select the correct one from the island.
- Read a script at varying speeds with pauses, fillers, a changed phrase, a repeated sentence, a skipped paragraph, and an off-script explanation followed by a return. The pointer behaves according to the recovery table and never advances through silence on a timer.
- Inspect the highlight at the beginning and end of lines, on short and long words, at different reading sizes, and during line changes. No detached ends, clipped marker edges, or stretched text.
- Run the same reading while recording and while participating in a call on the first laptop. Measure following delay, long stalls, false jumps, recovery time, and resource use. Exact numerical performance thresholds should be proposed in the engineering plan and verified with a first real speech test; no benchmark has yet been established.
- Verify the capture-exclusion matrix described above from actual recordings or a receiving participant's view. The local preview alone is not evidence of audience invisibility.
- Test offline presenting, microphone permission failure, microphone removal, model download failure, unavailable models, shortcut conflicts, storage failure, Pause, Close, completion, and app restart.

## What the builder may decide

Choose the production desktop framework, local speech runtime, shortlisted models, file format, alignment implementation, numeric matching thresholds, packaging, signing approach, and low-level animation technique. The mockup is a visual reference, not an instruction to reuse its code or dependencies. Use task-appropriate skills discovered through the user's requested Vercel find-skills workflow.

Preserve the agreed scope and behavior. Record proposed performance targets, platform qualification limits, and the results of the capture feasibility work rather than treating untested assumptions as completed features.

## Sources for technical constraints

- [Microsoft: SetWindowDisplayAffinity](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity)
- [Electron: content protection and the ScreenCaptureKit limitation](https://www.electronjs.org/docs/latest/api/browser-window#winsetcontentprotectionenable-macos-windows)
- [OBS: macOS Screen Capture source](https://obsproject.com/kb/macos-screen-capture-source)
- [NVIDIA: English streaming speech model](https://huggingface.co/nvidia/nemotron-speech-streaming-en-0.6b)
- [whisper.cpp: local runtimes and supported platforms](https://github.com/ggml-org/whisper.cpp)
- [Handy: model suitability discussion](https://github.com/cjpais/Handy/discussions/1182)
