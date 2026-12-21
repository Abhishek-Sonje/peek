# Peek Windows x64 beta release notes

`0.1.0-beta.5` is the first public Windows 11 x64 milestone. The installer is unsigned. See the [GitHub release](https://github.com/Abhishek-Sonje/peek/releases/tag/v0.1.0-beta.5) for the download and SHA-256. The GPU support range is pending release-candidate qualification. Capture behavior varies by app and mode. The [capture matrix](evidence/capture.json) records the hands-on checks and outstanding formal evidence.

- **Set up offline reading.** On Windows 11 x64, open Peek and download the 477 MB English Parakeet model from the Library. Voice Pace runs offline after setup and requires a dedicated GPU with a working Vulkan driver and enough available graphics memory to load the model. Peek stores the model in `%LOCALAPPDATA%\Peek Voice Pace\models`.
- **Prepare and present a script.** Paste text or import a `.txt` file. Choose **Save script** to keep edits, then select **Present**. The reader opens with the microphone off.
- **Finish reading.** At the final word, the marker holds and the reader stays open. If the mic is on, use **Mic** or the microphone shortcut (**F7** by default) to stop listening.
- **Exit Peek.** Closing the Library exits the app. Open Peek again from Windows Start.

ASIO audio, in-app model removal, a model folder picker, system tray access, and script autosave are deferred. Physical handoff between monitors at different Windows scale settings remains unverified.
