# Windows beta handoff

The Windows x64 beta candidate uses the Library and Voice Pace reader. It bundles the speech runtime and Silero VAD. The app verifies the separate English Parakeet download before enabling Present.

1. Agree on the Windows and GPU/driver support range, and on the capture modes to qualify. Record receiver-side results in the [capture matrix](evidence/capture.json). Run `node tools/verify-capture.mjs docs/evidence/capture.json` to evaluate the evidence. The matrix also tracks the original macOS scope.
2. Build from a clean checkout with `pwsh -NoProfile -File tools/build-windows-release.ps1`. Keep the build log, candidate checksum and verification record. The build script installs pinned dependencies, provisions VAD for the Python tests and verifies the installer.
3. Sign the installer and record its Authenticode status and new SHA-256. Check the public model download, first read, offline relaunch, interrupted setup, upgrades, uninstall and reinstall on a fresh supported Windows machine. Confirm that scripts, settings and the model survive those transitions. Check hardware error messages on an unsupported or constrained system.
4. Confirm the project license and review the distribution notices, including redistribution terms for the ASIO-enabled PortAudio binaries in the sounddevice wheel. The installer verification checks the pinned Silero, Parakeet, ONNX Runtime 1.28.2, and PortAudio 19.7.0 files. After qualification, tag the tested commit, publish the signed installer and checksum with the [release notes](windows-beta-release-notes.md), and verify the landing page download through installation.

The [original execution handoff](superpowers/plans/peek-execution-status.md) and [earlier Windows checks](evidence/windows-pre-release-checks.md) retain the development and test history.
