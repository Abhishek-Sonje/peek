# Peek

**An offline teleprompter that follows your voice.**

Keep your script just below your webcam while you record a demo, present slides or talk through an idea on a call. Peek moves as you speak, holds your place when you pause and picks up from there when you continue.

![Animated Peek demo. The reader holds on a word during a pause, resumes when the speaker continues, and keeps following after Wi-Fi disconnects.](docs/media/peek-readme-demo.gif)

[Windows setup](#windows-x64-beta-installer) · [Build from source](#build-from-source) · [Report an issue](https://github.com/Abhishek-Sonje/peek/issues/new)

## Windows x64 beta installer

**What you’ll need**

Windows 11 x64, a microphone and a dedicated GPU with a working Vulkan driver. The beta supports English scripts and speech. You’ll need internet access for setup, including a one-time **477 MB** speech model download.

1. **Install Peek.** Check [GitHub Releases](https://github.com/Abhishek-Sonje/peek/releases) for a Windows installer. Open **Peek** from the Start menu after installing. [Windows beta release notes](docs/windows-beta-release-notes.md)
2. **Add your script.** Paste and save your text or import a `.txt` file. In the Library, choose **Download Parakeet** to set up voice tracking.
3. **Start reading.** Choose **Present**, drag the reader just below your webcam and click **Start mic** or press **F7**. Press **F7** again when you’re done. The mic stays on through pauses and at the end of the script until you stop it.

## Good to know

**Can I use Peek offline?**

Yes. Once the speech model is ready, Peek can follow your voice offline. Your scripts are stored on your PC, and speech is processed on your device. Peek discards microphone audio after processing by default.

**Will the reader show up when I share my screen?**

Peek asks Windows to hide the reader from capture. Results depend on the app, version and capture mode. Check what the audience sees in a test share or recording before the real thing. [Capture test matrix](docs/evidence/capture.json)

**Can I get back to the same word if I hide the reader?**

Yes. Press **F8** to hide it. Press **F8** again to return to your reading position with the mic off.

## Build from source

On Windows, install **Node.js 24**, **PowerShell 7** and **uv**. From the repository root, run:

```powershell
npm ci
npm run package:windows-beta
```

The packaging script prepares the speech runtime and produces an unsigned installer in `release/`. Build files go to `build/windows-beta/`.

<details>
<summary>Development commands and project docs</summary>

Run `npm test` and `npm run typecheck` for the app checks. Use `npm start` to open the development reader after configuring the local speech runtime. The beta and the development reader share a profile, so close one before opening the other.

- [Windows beta handoff and release build](docs/windows-beta-handoff.md)
- [Development handoff and local speech setup](docs/superpowers/plans/peek-execution-status.md)
- [Live-reading benchmarks](docs/benchmarks/live-reading.md)
- [Windows pre-release checks](docs/evidence/windows-pre-release-checks.md)
- [Design system](docs/peek_design.md)

</details>

## License

Peek is available under the [MIT License](LICENSE). Third-party components retain their own licenses.
