# Peek Windows x64 beta release notes

`0.1.0-beta.6` is an unsigned Windows 11 x64 prerelease. See the [GitHub release](https://github.com/Abhishek-Sonje/peek/releases/tag/v0.1.0-beta.6) for the installer and SHA-256. Capture behavior varies by app and mode. The [capture matrix](evidence/capture.json) records the hands-on checks and outstanding formal evidence.

- **Set up offline reading.** Download the 477 MB English Parakeet model from the Library. Peek retries a stalled download from the saved offset. If the automatic retry fails, choose **Resume download**. Peek verifies the complete model before opening the reader. Voice Pace runs offline after setup and requires a dedicated GPU with a working Vulkan driver and enough available graphics memory to load the model. Peek stores the model in `%LOCALAPPDATA%\Peek Voice Pace\models`.
- **Prepare and present a script.** Paste text or import a `.txt` file. Choose **Save script** to keep edits, then select **Present**. The reader opens with the microphone off.
- **Finish reading.** At the final word, the marker holds and the reader stays open. If the mic is on, use **Mic** or the microphone shortcut (**F7** by default) to stop listening.
- **Exit Peek.** Closing the Library exits the app. Open Peek again from Windows Start.

ASIO audio, in-app model removal, a model folder picker, system tray access, and script autosave are deferred. Physical handoff between monitors at different Windows scale settings remains unverified.
