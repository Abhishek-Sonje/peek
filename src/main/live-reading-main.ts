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
let stopWindowControls: (() => void) | undefined;

function close(exitCode = 0) {
  closeTask ??= (async () => {
    stopWindowControls?.();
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
  let raiseReader: (() => void) | undefined;
  app.setName(title);
  app.setPath('userData', join(app.getPath('appData'), title));
  if (voicePaceExperiment) {
    if (!app.requestSingleInstanceLock()) {
      app.exit(0);
      return;
    }
    app.on('second-instance', () => {
      if (closeTask || !readerWindow || readerWindow.isDestroyed()) return;
      readerWindow.show();
      raiseReader?.();
    });
  }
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

  type ShortcutStatus = 'pending' | 'available' | 'unavailable';
  let visibilityShortcut: ShortcutStatus = 'pending';
  let enableMicShortcut: (() => void) | undefined;

  function setVisibilityShortcut(status: ShortcutStatus) {
    visibilityShortcut = status;
    if (readerWindow && !readerWindow.isDestroyed()) {
      readerWindow.webContents.send('live-reading:visibility-shortcut', status);
    }
  }

  function toggleVisibility() {
    const window = readerWindow;
    if (closeTask || !window || window.isDestroyed()) return;
    if (window.isVisible() && !window.isMinimized()) {
      void reading?.pauseForHide();
      window.hide();
    } else {
      window.showInactive();
      raiseReader?.();
    }
  }

  function registerWindowControls() {
    if (!readerWindow || readerWindow.isDestroyed()) return;
    const hwnd = readerWindow.getNativeWindowHandle().readBigUInt64LE().toString();
    const child = spawn(python, [join(root, 'speech/voice_pace_hotkey.py'), hwnd],
      {stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true});
    const replies = createInterface({input: child.stdout});
    const unavailable = () => {
      if (closeTask) return;
      setVisibilityShortcut('unavailable');
      reading?.setMicShortcut('unavailable');
    };
    const deadline = setTimeout(() => {
      if (visibilityShortcut === 'pending') {
        unavailable();
        child.stdin.end();
      }
    }, 3000);
    replies.on('line', line => {
      if (closeTask || child.stdin.writableEnded) return;
      switch (line) {
        case 'visibility-ready':
        case 'visibility-unavailable':
          clearTimeout(deadline);
          setVisibilityShortcut(line === 'visibility-ready' ? 'available' : 'unavailable');
          break;
        case 'mic-ready': reading?.setMicShortcut('available'); break;
        case 'mic-unavailable': reading?.setMicShortcut('unavailable'); break;
        case 'visibility-toggle': toggleVisibility(); break;
        case 'mic-toggle':
          if (readerWindow?.isVisible() && !readerWindow.isMinimized()) void reading?.toggleMicrophone();
          break;
      }
    });
    child.stderr.resume();
    child.stdin.on('error', unavailable);
    child.on('error', unavailable);
    child.on('exit', () => { clearTimeout(deadline); unavailable(); });
    enableMicShortcut = () => {
      if (child.stdin.writable) child.stdin.write('enable-mic\n');
    };
    raiseReader = () => {
      if (child.stdin.writable) child.stdin.write('raise-reader\n');
    };
    stopWindowControls = () => {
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
    function resizeForScript(editing: boolean) {
      if (!window || closeTask || window.isDestroyed()) return;
      const [width] = window.getContentSize();
      window.setContentSize(width, editing ? 280 : voicePaceExperiment ? (width < 600 ? 212 : 168) : 184);
    }
    switch (command) {
      case 'load': {
        const result = await reading.load(source);
        if ('words' in result && !closeTask && !window.isDestroyed()) {
          resizeForScript(false);
          enableMicShortcut?.();
        }
        return result;
      }
      case 'edit-script':
        if (!await reading.editScript()) return false;
        resizeForScript(true);
        return true;
      case 'cancel-edit':
        if (!reading.cancelEdit()) return false;
        resizeForScript(false);
        return true;
      case 'restart-script': return reading.restartScript();
      case 'start':
        if (window.isVisible() && !window.isMinimized()) return reading.start();
        return;
      case 'toggle-visibility':
        if (visibilityShortcut === 'available') toggleVisibility();
        return;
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
    if (voicePaceExperiment) {
      const sendVisibility = (visible: boolean) => contents.send('live-reading:window-visibility', visible);
      window.on('show', () => sendVisibility(true));
      window.on('hide', () => sendVisibility(false));
      window.on('minimize', () => {
        sendVisibility(false);
        void reading?.pauseForHide();
      });
      window.on('restore', () => sendVisibility(window.isVisible()));
    }
    window.once('closed', () => void close());
    return window;
  }, join(assets, 'live-reading.html'), voicePaceExperiment ? {voicePace: '1'} : undefined);
  if (voicePaceExperiment && !closeTask) registerWindowControls();
}

app.on('before-quit', event => {
  event.preventDefault();
  void close();
});
void open().catch(cause => {
  console.error(cause instanceof Error ? cause.message : 'Peek could not open the live reader.');
  void close(1);
});
