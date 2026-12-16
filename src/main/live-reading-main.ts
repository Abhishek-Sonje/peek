import {spawn} from 'node:child_process';
import {delimiter, join, resolve} from 'node:path';
import {app, BrowserWindow, dialog, ipcMain, screen} from 'electron';
import {createLiveReading} from './liveReading';
import {createModelDownload} from './modelDownload';
import {openPeek} from './peekApp';
import {createProtectedWindow} from './platform/protectedWindow';
import {createSpeechPort} from './speech/SpeechPort';
import {model as betaModel} from '../../tools/windows-beta-assets.json';
import type {ParakeetModelRef} from '../shared/speech';

async function open() {
  if (process.platform !== 'win32') throw Error('This local reader is available on Windows.');
  const packaged = app.isPackaged;
  const voicePaceExperiment = packaged || process.argv.includes('--voice-pace-experiment');
  const phraseExperiment = !voicePaceExperiment && process.argv.includes('--phrase-experiment');
  const slidingExperiment = !voicePaceExperiment && !phraseExperiment && process.argv.includes('--sliding-experiment');
  const cueExperiment = !voicePaceExperiment && !phraseExperiment && !slidingExperiment && process.argv.includes('--cue-experiment');
  // Keep the existing profile name for installed and development Voice Pace builds.
  const profileName = voicePaceExperiment ? 'Peek Live Reader - Voice Pace' : phraseExperiment ? 'Peek Live Reader - Phrase Guide'
    : slidingExperiment ? 'Peek Live Reader - Sliding Highlight'
    : cueExperiment ? 'Peek Live Reader - Cue Experiment' : 'Peek Live Reader';
  app.setName(voicePaceExperiment ? 'Peek' : profileName);
  const dataOverride = app.commandLine.getSwitchValue('user-data-dir');
  app.setPath('userData', dataOverride ? resolve(dataOverride) : join(app.getPath('appData'), profileName));
  if (voicePaceExperiment && !app.requestSingleInstanceLock()) {
    app.exit(0);
    return;
  }
  await app.whenReady();

  const root = packaged ? app.getAppPath() : process.cwd();
  const assets = join(root, 'src/renderer');
  const cache = 'D:/PeekCache/handy-reference';
  const pythonPath = [process.env.PEEK_TRANSCRIBE_PYTHONPATH ?? join(cache, 'python'), process.env.PYTHONPATH]
    .filter(Boolean).join(delimiter);
  const env = {...process.env};
  if (packaged) {
    for (const name of Object.keys(env)) {
      if (/^(PYTHON|TRANSCRIBE_|GGML_|VK_)/i.test(name)) delete env[name];
    }
  } else env.PYTHONPATH = pythonPath;
  const activityArg = voicePaceExperiment ? ['--voice-pace']
    : slidingExperiment ? ['--fast-cue-activity'] : cueExperiment ? ['--cue-activity'] : [];
  const executable = packaged ? join(process.resourcesPath, 'bin/peek-runtime/peek-runtime.exe')
    : process.env.PEEK_PYTHON ?? join(root, 'speech/.venv/Scripts/python.exe');
  const speechAssets = packaged ? join(process.resourcesPath, 'speech-assets') : join(root, 'tools/speech-assets');
  const port = createSpeechPort({
    executable,
    args: [...(packaged ? [] : [join(root, 'speech/entrypoint.py')]), '--parakeet-live', ...activityArg],
    assetDirectory: speechAssets,
    requestTimeoutMs: phraseExperiment || voicePaceExperiment ? 75_000 : 25_000,
    spawn: (file, args, options) => spawn(file, args, {...options, env}),
  });
  const modelDirectory = dataOverride || !process.env.LOCALAPPDATA ? join(app.getPath('userData'), 'models')
    : join(process.env.LOCALAPPDATA, 'Peek Voice Pace', 'models');
  const modelDownload = packaged ? createModelDownload(modelDirectory, betaModel) : undefined;
  const model: ParakeetModelRef = {
    id: betaModel.id,
    runtime: 'parakeet-vulkan-live',
    modelFile: modelDownload?.modelFile ?? process.env.PEEK_PARAKEET_MODEL
      ?? join(cache, 'verified-parakeet-unified-en-0.6b-Q4_K_M.gguf'),
    ...(packaged ? {} : {deviceName: process.env.PEEK_VULKAN_DEVICE ?? 'GTX 1650 Ti'}),
  };
  const device = process.env.PEEK_MIC_DEVICE ?? 'default';
  if (voicePaceExperiment) {
    const helpers = packaged ? {hotkeys: '--hotkeys', picker: '--picker'} : undefined;
    try { await openPeek(root, executable, port, model, device, helpers, modelDownload); }
    catch (error) {
      await Promise.allSettled([port.close(), modelDownload?.close()]);
      throw error;
    }
    return;
  }

  let window: BrowserWindow;
  let closeTask: Promise<void> | undefined;
  const reading = createLiveReading(port, model, device, state => {
    if (window && !window.isDestroyed()) window.webContents.send('live-reading:state', state);
  }, {cueExperiment, slidingExperiment, phraseExperiment});

  function close() {
    closeTask ??= reading.close().catch(() => {}).finally(() => app.exit());
    return closeTask;
  }
  app.on('before-quit', event => {
    event.preventDefault();
    void close();
  });
  ipcMain.handle('live-reading:command', async (event, command: unknown, source: unknown) => {
    if (!window || closeTask || event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame) return;
    switch (command) {
      case 'load': {
        const result = await reading.load(source);
        if ('words' in result) window.setContentSize(window.getContentSize()[0], 184);
        return result;
      }
      case 'start':
        if (window.isVisible() && !window.isMinimized()) return reading.start();
        return;
      case 'pause': return reading.pause();
      case 'set-cue': return reading.setCueMode(source);
      case 'close': void close();
    }
  });
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.min(area.width, 620);
  await createProtectedWindow(options => {
    window = new BrowserWindow({
      ...options, title: profileName, x: area.x + Math.floor((area.width - width) / 2), y: area.y + 8,
      width, height: 270, frame: false, resizable: false,
      webPreferences: {...options.webPreferences, preload: join(assets, 'live-reading-preload.cjs')},
    });
    if (cueExperiment || slidingExperiment || phraseExperiment) {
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
  }, join(assets, 'live-reading.html'));
}

void open().catch(cause => {
  const message = cause instanceof Error ? cause.message : 'Peek could not open the live reader.';
  if (app.isPackaged) dialog.showErrorBox('Could not open Peek', message);
  else console.error(message);
  app.exit(1);
});
