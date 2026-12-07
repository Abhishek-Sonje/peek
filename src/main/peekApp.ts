import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {app, BrowserWindow, ipcMain, screen} from 'electron';
import type {ModelRef, SpeechPort} from '../shared/speech';
import {createLiveReading, type ReaderState} from './liveReading';
import {openPeekSettings, type PeekSettings} from './peekSettings';
import {createProtectedWindow} from './platform/protectedWindow';
import {createScriptLibrary} from './scriptLibrary';

type Reading = Exclude<Awaited<ReturnType<ReturnType<typeof createLiveReading>['load']>>, {error: string}>;
type ActiveScript = {id: string; source: string; reading: Reading};
const popupHeight = 134;

export async function openPeek(root: string, python: string, speech: SpeechPort, model: ModelRef, device: string) {
  const assets = join(root, 'src/renderer');
  const userData = app.getPath('userData');
  const library = createScriptLibrary(join(userData, 'scripts.json'));
  const preferences = await openPeekSettings(join(userData, 'settings.json'), device);
  let main: BrowserWindow;
  let popup: BrowserWindow;
  let active: ActiveScript | undefined;
  let state: ReaderState | undefined;
  let closing = false;
  let transitioning = false;
  let importing: AbortController | undefined;
  let placed = false;

  const reader = createLiveReading(speech, model, device, next => {
    const speedChanged = state?.pace?.wpm !== next.pace?.wpm;
    state = next;
    send(popup, {state});
    if (active && speedChanged) send(main, {currentWpm: next.pace?.wpm});
  }, {voicePaceExperiment: true, currentDevice: () => preferences.get().deviceId});

  function send(window: BrowserWindow | undefined, message: object) {
    if (window && !window.isDestroyed()) window.webContents.send('peek:update', message);
  }

  async function libraryView() {
    const scripts = await library.list();
    const index = scripts.findIndex(script => script.id === active?.id);
    return {scripts, currentId: active?.id, next: index >= 0 ? scripts[index + 1] : undefined};
  }

  async function publishLibrary() {
    const view = await libraryView();
    send(popup, view);
    return view;
  }

  function positionPopup() {
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const width = Math.min(700, area.width);
    const y = preferences.get().placement === 'bottom' ? area.y + area.height - popupHeight - 8 : area.y + 8;
    popup.setBounds({x: area.x + Math.floor((area.width - width) / 2), y, width, height: popupHeight});
    placed = true;
  }

  function revealReader(focus: boolean) {
    if (!placed) positionPopup();
    main.hide();
    if (focus) popup.show();
    else popup.showInactive();
  }

  async function showMain() {
    if (closing || !main || main.isDestroyed()) return;
    popup?.hide();
    main.show();
    send(main, {focusLibrary: true});
    await reader.pauseForHide();
  }

  async function present(id: unknown, command: 'present' | 'switch' | 'restart') {
    if (transitioning || closing) return {error: 'Wait for the current reader action to finish.'};
    transitioning = true;
    try {
      const entry = await library.get(id);
      if (!entry) return {error: 'Choose a script from the library.'};
      await reader.pauseForHide();
      const fresh = command === 'present';
      if (fresh || command === 'restart' || entry.id !== active?.id || entry.source !== active?.source) {
        const reading = await reader.load(entry.source, true);
        if ('error' in reading) return reading;
        active = {id: entry.id, source: entry.source, reading};
        if (fresh) reader.controlVoicePace('pace-wpm', preferences.get().defaultWpm);
        send(popup, {reading, state});
      }
      const view = await publishLibrary();
      const currentWpm = state?.pace?.wpm;
      send(main, {...view, currentWpm});
      if (fresh) revealReader(true);
      return {...view, currentWpm};
    } finally {
      transitioning = false;
    }
  }

  async function importFiles() {
    if (importing) return {error: 'Finish the open file picker first.'};
    const handle = main.getNativeWindowHandle().readBigUInt64LE().toString();
    importing = new AbortController();
    try {
      const {stdout} = await promisify(execFile)(python, [join(root, 'speech/voice_pace_picker.py'), handle],
        {windowsHide: true, encoding: 'utf8', signal: importing.signal, maxBuffer: 1_048_576});
      const files: unknown = JSON.parse(stdout);
      if (!Array.isArray(files) || !files.every(file => typeof file === 'string')) throw Error('Invalid picker response');
      return files.length ? await library.import(files) : {};
    } catch {
      return {error: 'Could not import files through the protected Windows file picker.'};
    } finally {
      importing = undefined;
    }
  }

  async function changeSettings(values: Partial<PeekSettings>) {
    const before = preferences.get();
    const settings = await preferences.update(values);
    if (before.placement !== settings.placement) placed = false;
    send(popup, {settings});
    return {settings};
  }

  function hideReader() {
    popup.hide();
    return reader.pauseForHide();
  }

  async function quit(exitCode = 0) {
    if (closing) return;
    closing = true;
    importing?.abort();
    try { await reader.close(); }
    finally { app.exit(exitCode); }
  }

  app.on('before-quit', event => {
    event.preventDefault();
    void quit().catch(() => {});
  });
  app.on('second-instance', () => { void showMain().catch(() => {}); });

  ipcMain.handle('peek:command', async (event, action: unknown, argument: unknown) => {
    const contents = event.sender;
    if (closing || event.senderFrame !== contents.mainFrame) return;
    const detail = (argument ?? {}) as Record<string, unknown>;
    try {
      if (main && contents === main.webContents) {
        switch (action) {
          case 'library': return {...await libraryView(), settings: preferences.get(), currentWpm: active ? state?.pace?.wpm : undefined};
          case 'entry': return {entry: await library.get(detail.id)};
          case 'devices': return {devices: await speech.listDevices()};
          case 'settings': {
            const {deviceId, defaultWpm, textSize, placement, motion, transparency} = detail as Partial<PeekSettings>;
            const changes = Object.fromEntries(Object.entries({deviceId, defaultWpm, textSize, placement, motion, transparency})
              .filter(([, value]) => value !== undefined));
            return await changeSettings(changes);
          }
          case 'save': {
            const result = await library.save(detail.title, detail.source, detail.id);
            return 'error' in result ? result : {...result, ...await publishLibrary()};
          }
          case 'import': return {...await importFiles(), ...await publishLibrary()};
          case 'move':
            await library.move(detail.id, detail.direction);
            return await publishLibrary();
          case 'remove': {
            const result = await library.remove(detail.id);
            if ('error' in result) return result;
            if (detail.id === active?.id) active = undefined;
            return {...await publishLibrary(), currentWpm: active ? state?.pace?.wpm : undefined};
          }
          case 'present': return await present(detail.id, 'present');
          case 'resume':
            if (active && !transitioning && !importing) revealReader(true);
            return libraryView();
        }
      }
      if (popup && contents === popup.webContents) {
        if (action === 'reader') return {...await libraryView(), state, reading: active?.reading, settings: preferences.get()};
        if (!active || transitioning || !popup.isVisible()) return;
        switch (action) {
          case 'mic': await reader.toggleMicrophone(); return;
          case 'resize': popup.setContentSize(popup.getContentSize()[0], argument === true ? 207 : popupHeight); return;
          case 'main': await showMain(); return;
          case 'hide': await hideReader(); await showMain(); return;
          case 'restart': return await present(active.id, 'restart');
          case 'next': {
            const {next} = await libraryView();
            if (next) return await present(next.id, 'switch');
            return;
          }
          case 'pace-step':
          case 'pace-line':
          case 'pace-paragraph': reader.controlVoicePace(action, argument); return;
        }
      }
    } catch {
      return {error: 'Peek could not complete that action. Try again.'};
    }
  });

  function bind(window: BrowserWindow) {
    window.setMenu(null);
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('render-process-gone', () => { void quit(1).catch(() => {}); });
  }

  await createProtectedWindow(options => {
    popup = new BrowserWindow({
      ...options, title: 'Peek Voice Pace', width: 700, height: popupHeight,
      frame: false, resizable: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: {...options.webPreferences, preload: join(assets, 'peek-preload.cjs'), backgroundThrottling: false},
    });
    bind(popup);
    popup.on('close', event => {
      event.preventDefault();
      void showMain().catch(() => {});
    });
    popup.on('minimize', () => { void hideReader().catch(() => {}); });
    return popup;
  }, join(assets, 'peek-reader.html'), undefined, false);

  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  await createProtectedWindow(options => {
    main = new BrowserWindow({
      ...options, title: 'Peek', type: 'normal', skipTaskbar: false, alwaysOnTop: false,
      width: Math.min(area.width, 860), height: Math.min(area.height, 680), minWidth: 420, minHeight: 390,
      backgroundColor: '#fbfcfe',
      webPreferences: {...options.webPreferences, preload: join(assets, 'peek-preload.cjs')},
    });
    bind(main);
    main.on('close', event => {
      event.preventDefault();
      void quit().catch(() => {});
    });
    return main;
  }, join(assets, 'peek-main.html'));
}
