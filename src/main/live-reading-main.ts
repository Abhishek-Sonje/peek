import {spawn} from 'node:child_process';
import {delimiter, join} from 'node:path';
import {createInterface} from 'node:readline';
import {app, BrowserWindow, ipcMain, screen} from 'electron';
import {createLiveReading} from './liveReading';
import {createProtectedWindow} from './platform/protectedWindow';
import {createSpeechPort} from './speech/SpeechPort';

let reading: ReturnType<typeof createLiveReading> | undefined;
let closeTask: Promise<void> | undefined;
let readerWindow: BrowserWindow | undefined;
let closeMicShortcut: (() => void) | undefined;

function close(exitCode = 0) {
  closeTask ??= (async () => {
    closeMicShortcut?.();
    try { await reading?.close(); }
    finally {
      if (readerWindow && !readerWindow.isDestroyed()) readerWindow.destroy();
      app.exit(exitCode);
    }
  })().catch(() => { /* The speech port terminates an unavailable worker. */ });
  return closeTask;
}

async function open() {
  if (process.platform !== 'win32') throw Error('This local reader is available on Windows.');
  const voicePaceExperiment = process.argv.includes('--voice-pace-experiment');
  const phraseExperiment = !voicePaceExperiment && process.argv.includes('--phrase-experiment');
  const slidingExperiment = !voicePaceExperiment && !phraseExperiment && process.argv.includes('--sliding-experiment');
  const cueExperiment = !voicePaceExperiment && !phraseExperiment && !slidingExperiment && process.argv.includes('--cue-experiment');
  const title = voicePaceExperiment ? 'Peek Live Reader - Voice Pace' : phraseExperiment ? 'Peek Live Reader - Phrase Guide'
    : slidingExperiment ? 'Peek Live Reader - Sliding Highlight'
    : cueExperiment ? 'Peek Live Reader - Cue Experiment' : 'Peek Live Reader';
  app.setName(title);
  app.setPath('userData', join(app.getPath('appData'), title));
  await app.whenReady();

  const root = process.cwd();
  const assets = join(root, 'src/renderer');
  const cache = 'D:/PeekCache/handy-reference';
  const pythonPath = [process.env.PEEK_TRANSCRIBE_PYTHONPATH ?? join(cache, 'python'), process.env.PYTHONPATH]
    .filter(Boolean).join(delimiter);
  const activityArg = voicePaceExperiment ? ['--voice-pace']
    : slidingExperiment ? ['--fast-cue-activity'] : cueExperiment ? ['--cue-activity'] : [];
  const python = process.env.PEEK_PYTHON ?? join(root, 'speech/.venv/Scripts/python.exe');
  const port = createSpeechPort({
    executable: python,
    args: [join(root, 'speech/entrypoint.py'), '--parakeet-live', ...activityArg],
    assetDirectory: join(root, 'tools/speech-assets'),
    requestTimeoutMs: phraseExperiment || voicePaceExperiment ? 75_000 : 25_000,
    spawn: (file, args, options) => spawn(file, args, {...options, env: {...process.env, PYTHONPATH: pythonPath}}),
  });
  reading = createLiveReading(port, {
    id: 'parakeet-unified-en-0.6b-Q4_K_M',
    runtime: 'parakeet-vulkan-live',
    modelFile: process.env.PEEK_PARAKEET_MODEL ?? join(cache, 'verified-parakeet-unified-en-0.6b-Q4_K_M.gguf'),
    deviceName: process.env.PEEK_VULKAN_DEVICE ?? 'GTX 1650 Ti',
  }, process.env.PEEK_MIC_DEVICE ?? 'default', state => {
    if (readerWindow && !readerWindow.isDestroyed()) readerWindow.webContents.send('live-reading:state', state);
  }, {cueExperiment, slidingExperiment, phraseExperiment, voicePaceExperiment});

  function registerMicShortcut() {
    const child = spawn(python, [join(root, 'speech/voice_pace_hotkey.py')], {stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true});
    const replies = createInterface({input: child.stdout});
    let ready = false;
    const unavailable = () => { if (!closeTask) reading?.setMicShortcut('unavailable'); };
    const deadline = setTimeout(() => {
      if (ready) return;
      unavailable();
      child.stdin.end();
    }, 3000);
    replies.on('line', line => {
      if (closeTask) return;
      if (line === 'registered' && !child.stdin.writableEnded) {
        ready = true;
        clearTimeout(deadline);
        reading?.setMicShortcut('available');
      } else if (line === 'unavailable') unavailable();
      else if (line === 'toggle' && ready) void reading?.toggleMicrophone();
    });
    child.stderr.resume();
    child.stdin.on('error', unavailable);
    child.on('error', unavailable);
    child.on('exit', () => { clearTimeout(deadline); unavailable(); });
    return () => {
      clearTimeout(deadline);
      replies.close();
      child.stdin.end();
    };
  }

  ipcMain.handle('live-reading:command', async (event, command: unknown, source: unknown) => {
    const window = readerWindow;
    const contents = window?.webContents;
    if (!reading || closeTask || !window || !contents || event.sender !== contents ||
        event.senderFrame !== contents.mainFrame) return;
    switch (command) {
      case 'load': {
        const result = await reading.load(source);
        if ('words' in result && !closeTask && !window.isDestroyed()) {
          const [width] = window.getContentSize();
          window.setContentSize(width, voicePaceExperiment ? (width < 600 ? 212 : 168) : 184);
          if (voicePaceExperiment) closeMicShortcut ??= registerMicShortcut();
        }
        return result;
      }
      case 'start': return reading.start();
      case 'pause': return reading.pause();
      case 'set-cue': return reading.setCueMode(source);
      case 'pace-wpm':
      case 'pace-step':
      case 'pace-paragraph':
      case 'pace-line': return reading.controlVoicePace(command, source);
      case 'close': void close(); break;
    }
  });

  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.min(area.width, voicePaceExperiment ? 760 : 620);
  await createProtectedWindow(options => {
    const window = new BrowserWindow({
      ...options,
      title,
      x: area.x + Math.floor((area.width - width) / 2),
      y: area.y + 8,
      width,
      height: voicePaceExperiment ? 280 : 270,
      ...(voicePaceExperiment && {transparent: true, backgroundColor: '#00000000'}),
      frame: false,
      resizable: false,
      webPreferences: {
        ...options.webPreferences,
        preload: join(assets, 'live-reading-preload.cjs'),
        // The popup keeps reading while a slide or recording app has focus.
        ...(voicePaceExperiment && {backgroundThrottling: false}),
      },
    });
    readerWindow = window;
    if (cueExperiment || slidingExperiment || phraseExperiment || voicePaceExperiment) {
      window.on('page-title-updated', event => event.preventDefault());
    }
    const contents = window.webContents;
    contents.on('will-navigate', event => event.preventDefault());
    contents.once('did-finish-load', () => contents.once('did-start-navigation', () => void close()));
    contents.on('render-process-gone', () => void close());
    window.on('close', event => {
      event.preventDefault();
      void close();
    });
    window.once('closed', () => void close());
    return window;
  }, join(assets, 'live-reading.html'), voicePaceExperiment ? {voicePace: '1'} : undefined);
}

app.on('before-quit', event => {
  event.preventDefault();
  void close();
});
void open().catch(cause => {
  console.error(cause instanceof Error ? cause.message : 'Peek could not open the live reader.');
  void close(1);
});
