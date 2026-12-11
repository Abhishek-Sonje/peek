# macOS capture probe

The standalone [capture probe](../../src/probes/capture-main.ts) uses a test slide with a moving square and an island with dummy text and a visible nonce. The Windows live reader and its [platform guard](../../src/main/live-reading-main.ts) are outside this check.

## Native receiver test

1. On a Mac, record the macOS version and architecture, Electron version, sharing app and version, and receiving app and version. From a development checkout, run `npm ci` and `npm run probe:capture`. On the sender, confirm that both the moving slide and the dummy island are visible locally.
2. Start a **window share** of the controlled slide. Capture the receiving view from before the share begins. Confirm that the moving square provides a visible baseline. With the share running, show and hide the island, switch the dummy script and controls, and toggle slide fullscreen. Review the receiver recording frame by frame for the island and nonce.
3. Start a separate **entire-display share** of the same display. Repeat the same actions and record the receiving view from before sharing starts. Confirm that the sender's island overlaps the slide locally while it is visible, so the display test can detect an exposed island.
4. Record the outcome separately for each mode and tested OS, architecture, and app version. Store only dummy-content evidence, with receiver video checksums, frame counts, and observations. A missing moving baseline or a missing first frame leaves that case unverified.

## Status on 11 December 2026

The [capture evidence validator](../../tools/verify-capture.mjs) returned exit 2 for missing evidence. Native macOS sender and receiver access were unavailable in this check. Window share and entire-display share remain unverified on both Mac architectures. Each future result applies to the sharing mode and configuration observed on the receiver.
