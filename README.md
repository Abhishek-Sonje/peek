<p align="center">
  <img src="website/public/peek-app-icon.png" width="72" height="72" alt="">
</p>

<h1 align="center">Peek</h1>

<p align="center"><strong>An offline teleprompter that follows your voice.</strong></p>

<p align="center">
  <a href="https://github.com/Abhishek-Sonje/peek/releases/download/v0.1.0-beta.6/Peek-0.1.0-beta.6-Windows-x64-Setup.exe"><strong>↓ Download beta.6 for Windows</strong></a>
  · <a href="https://peek-teleprompter.vercel.app/">Try the web demo</a>
  · <a href="#build-from-source">Build from source</a>
</p>

Keep your script just below your webcam while you record a demo, present slides, or speak on a call. Peek follows your English speech, holds your place when you pause, and picks up where you left off.

<p align="center">
  <img src="docs/media/peek-readme-demo.gif" alt="Animated Peek demo. The reader holds on a word during a pause, resumes when the speaker continues, and keeps following after Wi-Fi disconnects.">
</p>

## Windows x64 beta installer

**Requirements** · Windows 11 x64, a microphone, and a dedicated GPU with a working Vulkan driver. Setup needs internet access for the one-time 477 MB English Parakeet model download.

The beta installer is unsigned. Windows may show a SmartScreen warning. [Release notes](https://github.com/Abhishek-Sonje/peek/releases/tag/v0.1.0-beta.6) · [SHA-256 checksum](https://github.com/Abhishek-Sonje/peek/releases/download/v0.1.0-beta.6/SHA256SUMS.txt)

1. **Install Peek** and open it from the Start menu.
2. **Add a script.** Paste your text or import a `.txt` file, then save it. In the Library, choose **Download Parakeet**. If the transfer stalls, choose **Resume download** when available.
3. **Present.** Choose **Present**, position the reader under your webcam, and press **F7** to start the mic. Press **F7** again to stop it.

## Using Peek

- **Read offline.** After setup, Peek stores your scripts and processes speech on your PC. It discards microphone audio after processing by default.
- **Pause or hide.** The mic stays on through pauses and at the final word until you stop it. Press **F8** to hide the reader. Press it again to return to the same word with the mic off.
- **Check the audience view.** Peek asks Windows to hide the reader from capture. Results depend on the app, version, and capture mode. Try a test share or recording before presenting. [Capture test matrix](docs/evidence/capture.json)

## Build from source

On Windows, install **Node.js 24**, **PowerShell 7**, and **uv**. From the repository root:

```powershell
npm ci
npm run package:windows-beta
```

The build prepares the speech runtime and writes an unsigned installer to `release/`. Intermediate files go to `build/windows-beta/`.

<details>
<summary>Development commands and project docs</summary>

Run `npm test` and `npm run typecheck` for app checks. After configuring the local speech runtime, run `npm start` to open the development reader. The beta and development reader share a profile, so close one before opening the other.

- [Windows release process](docs/windows-beta-handoff.md)
- [Local speech setup and development handoff](docs/superpowers/plans/peek-execution-status.md)
- [Live-reading benchmarks](docs/benchmarks/live-reading.md)
- [Windows pre-release checks](docs/evidence/windows-pre-release-checks.md)
- [Peek design system](docs/peek_design.md)

</details>

## Help and license

[Report an issue](https://github.com/Abhishek-Sonje/peek/issues/new) with the Peek version, Windows build, and GPU model. Keep private scripts and recordings out of public reports.

Peek uses the [MIT License](LICENSE). Third-party components retain their own licenses.
