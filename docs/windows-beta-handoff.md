# Windows beta handoff

The first public milestone is the Windows 11 x64 beta. Native Apple silicon and Intel releases are deferred and tracked in the [macOS capture evidence](evidence/macos-capture-probe.md). The beta uses the Library and Voice Pace reader. It bundles the speech runtime and Silero VAD. The app verifies the separate English Parakeet download before enabling Present.

1. Confirm the supported GPU and driver range. Qualify the nine Windows receiver-side cases in the [capture matrix](evidence/capture.json) across OBS, Meet in Chrome, Zoom and OpenScreen. Run `npm run verify:capture -- --windows-beta` to evaluate the Windows cases. The full matrix retains the macOS cases.
2. Build from a clean checkout with `pwsh -NoProfile -File tools/build-windows-release.ps1`. Keep the build log, candidate checksum and verification record. The build script installs pinned dependencies, provisions VAD for the Python tests and verifies the installer.
3. Sign the installer and record its Authenticode status and new SHA-256. Check the public model download, first read, offline relaunch, interrupted setup, upgrades, uninstall and reinstall on a fresh supported Windows machine. Confirm that scripts, settings and the model survive those transitions. Check hardware error messages on an unsupported or constrained system.
4. The project uses the [MIT License](../LICENSE). The beta ships the standard x64 PortAudio library for MME, DirectSound, WDM/KS and WASAPI. ASIO is deferred. The installer verification checks the pinned Silero, Parakeet, ONNX Runtime 1.28.2, and PortAudio 19.7.0 files. After qualification, tag the tested commit, publish the signed installer and checksum with the [release notes](windows-beta-release-notes.md), and verify the landing page download through installation.

The [original execution handoff](superpowers/plans/peek-execution-status.md) and [earlier Windows checks](evidence/windows-pre-release-checks.md) retain the development and test history.
