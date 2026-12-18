import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {app, BrowserWindow, ipcMain, screen} from 'electron';
import type {ModelRef, SpeechPort} from '../shared/speech';
import {createLiveReading, type ReaderState} from './liveReading';
import type {ModelDownload} from './modelDownload';
import {openPeekSettings, type PeekSettings} from './peekSettings';
import {createProtectedWindow} from './platform/protectedWindow';
import {createScriptLibrary} from './scriptLibrary';
import {changeShortcut, globalHotkeys, shortcutRows, type ShortcutId} from './peekShortcuts';
import {createWindowsReaderControls} from './platform/windowsReaderControls';

type Reading = Exclude<Awaited<ReturnType<ReturnType<typeof createLiveReading>['load']>>, {error: string}>;
type ActiveScript = {id: string; source: string; reading: Reading};
const popupHeight = 144;

export async function openPeek(root: string, helperExecutable: string, speech: SpeechPort, model: ModelRef, device: string,
  helpers = {hotkeys: join(root, 'speech/voice_pace_hotkey.py'), picker: join(root, 'speech/voice_pace_picker.py')},
  modelDownload?: ModelDownload) {
  const assets = join(root, 'src/renderer');
  const icon = join(assets, 'brand/peek-app-icon.png');
  const userData = app.getPath('userData');
  const library = createScriptLibrary(join(userData, 'scripts.json'));
  const preferences = await openPeekSettings(join(userData, 'settings.json'), device);
  let main: BrowserWindow;
  let popup: BrowserWindow;
  let active: ActiveScript | undefined;
  let state: ReaderState | undefined;
  let closing = false;
  let transitioning = false;
  let loadingScript = false;
  let setupComplete = preferences.get().setupComplete;
  let importing: AbortController | undefined;
  let placed = false;
  let readerHeight = popupHeight;
  let panelShift = 0;
  let lastPopupSize: {height: number; panelOpen: boolean} | undefined;
  let finder: {wasVisible: boolean; foreground?: string} | undefined;
  let hotkeys: ReturnType<typeof createWindowsReaderControls> | undefined;
  let unavailable = new Set<string>();
  let bindingPending = false;
  let visibilityTask: Promise<void> | undefined;
  let inactiveRestore: {reveal: boolean} | undefined;
  const shortcuts = () => shortcutRows(preferences.get().shortcuts, unavailable);

  const reader = createLiveReading(speech, model, device, next => {
    const speedChanged = state?.pace?.wpm !== next.pace?.wpm;
    state = next;
    if (loadingScript) return;
    send(popup, {state});
    if (active && speedChanged) send(main, {currentWpm: next.pace?.wpm});
  }, {
    voicePaceExperiment: true,
    alignedPause: app.isPackaged || process.env.PEEK_ALIGNED_PAUSE !== '0',
    currentDevice: () => preferences.get().deviceId,
  });

  function send(window: BrowserWindow | undefined, message: object) {
    if (window && !window.isDestroyed()) window.webContents.send('peek:update', message);
  }

  modelDownload?.onUpdate(status => send(main, {modelDownload: status}));

  function viewOf(scripts: Awaited<ReturnType<typeof library.list>>) {
    const index = scripts.findIndex(script => script.id === active?.id);
    return {scripts, currentId: active?.id, next: index >= 0 ? scripts[index + 1] : undefined};
  }

  async function libraryView() {
    return viewOf(await library.list());
  }

  async function publishLibrary() {
    const view = await libraryView();
    send(popup, view);
    return view;
  }

  function positionPopup() {
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const width = Math.min(700, area.width);
    const height = Math.min(readerHeight, area.height);
    const inset = Math.min(8, area.height - height);
    const y = preferences.get().placement === 'bottom' ? area.y + area.height - height - inset : area.y + inset;
    panelShift = 0;
    popup.setBounds({x: area.x + Math.floor((area.width - width) / 2), y, width, height});
    placed = true;
  }

  function revealReader(focus: boolean) {
    if (!placed) positionPopup();
    main.hide();
    if (focus) popup.show();
    else popup.showInactive();
    hotkeys?.raise();
    if (focus) send(popup, {focusReader: true});
  }

  async function showMain() {
    if (closing || !main || main.isDestroyed()) return;
    if (inactiveRestore) inactiveRestore.reveal = false;
    if (finder) dismissFinder(false, false);
    popup?.hide();
    main.show();
    send(main, {focusLibrary: true});
    await reader.pauseForHide();
  }

  function clearActiveScript() {
    active = undefined;
    if (!finder) popup.hide();
    send(popup, {reading: null});
  }

  async function present(id: unknown, command: 'present' | 'switch' | 'restart' | 'resume',
    options: {inactiveRestore?: {reveal: boolean}} = {}) {
    if (transitioning || closing) return {error: 'Wait for the current reader action to finish.'};
    if (modelDownload && modelDownload.snapshot().phase !== 'ready') {
      return {error: 'Download Parakeet from the Library before presenting.'};
    }
    transitioning = true;
    try {
      await reader.pauseForHide();
      return await library.withCurrentScript(id, async (entry, scripts) => {
        if (closing) return {error: 'The reader is closing.'};
        if (!entry) {
          if (command !== 'resume') return {error: 'Choose a script from the library.'};
          if (id === active?.id) clearActiveScript();
        } else {
          const fresh = command === 'present' || !active;
          if (fresh || command === 'restart' || entry.id !== active?.id || entry.source !== active?.source) {
            loadingScript = true;
            try {
              const reading = await reader.load(entry.source, command === 'resume' ? 'resume-edit' : true);
              if ('error' in reading) return reading;
              if (command === 'present' && !setupComplete && state?.phase === 'error') {
                if (state.error === 'vulkan-unavailable') {
                  return {error: 'Voice Pace needs a dedicated Vulkan GPU. Check your graphics driver and available GPU memory, then try Present again.'};
                }
                if (state.error === 'runtime-unavailable') {
                  return {error: 'Peek could not start the bundled speech runtime. Reinstall Peek and try again.'};
                }
                return {error: 'Peek could not prepare the model. Reopen Peek and try Present again.'};
              }
              active = {id: entry.id, source: entry.source, reading};
              if (fresh) reader.controlVoicePace('pace-wpm', preferences.get().defaultWpm);
              send(popup, {reading, state});
            } finally {
              loadingScript = false;
            }
          }
        }
        const view = viewOf(scripts);
        send(popup, view);
        const currentWpm = active ? state?.pace?.wpm : undefined;
        send(main, {...view, currentWpm});
        if (entry && !closing && (command === 'present' || command === 'resume') &&
            (options.inactiveRestore?.reveal ?? true)) revealReader(!options.inactiveRestore);
        if (command === 'present' && !setupComplete && state?.phase === 'ready') {
          setupComplete = true;
          await preferences.update({setupComplete: true}).catch(() => {});
        }
        return {...view, currentWpm, setupComplete};
      });
    } finally {
      transitioning = false;
    }
  }

  async function importFiles() {
    if (importing) return {error: 'Finish the open file picker first.'};
    const handle = main.getNativeWindowHandle().readBigUInt64LE().toString();
    importing = new AbortController();
    try {
      let files: unknown;
      try {
        const {stdout} = await promisify(execFile)(helperExecutable, [helpers.picker, handle],
          {windowsHide: true, encoding: 'utf8', signal: importing.signal, maxBuffer: 1_048_576});
        files = JSON.parse(stdout);
        if (!Array.isArray(files) || !files.every(file => typeof file === 'string')) throw Error('Invalid picker response');
      } catch {
        return {error: 'Could not open the Windows file picker. Try again or paste the script.'};
      }
      return files.length ? await library.import(files) : {};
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

  function resizePopup({height, panelOpen}: {height?: unknown; panelOpen?: unknown}) {
    if (typeof height !== 'number' || !Number.isFinite(height)) return;
    lastPopupSize = {height, panelOpen: panelOpen === true};
    const bounds = popup.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    const target = Math.min(Math.max(popupHeight, Math.ceil(height * popup.webContents.getZoomFactor())), 440, area.height);
    const width = Math.min(bounds.width, area.width);
    const x = Math.max(area.x, Math.min(bounds.x, area.x + area.width - width));
    // Preserve the compact reader's position, including any drag while a panel is open.
    const anchorY = bounds.y - panelShift;
    const y = Math.max(area.y, Math.min(anchorY, area.y + area.height - target));
    panelShift = panelOpen === true ? y - anchorY : 0;
    if (panelOpen !== true) readerHeight = target;
    if (x !== bounds.x || y !== bounds.y || width !== bounds.width || target !== bounds.height) {
      popup.setBounds({x, y, width, height: target});
    }
  }

  function fitPopupToDisplay() {
    if (!closing && placed && lastPopupSize && !popup.isDestroyed()) resizePopup(lastPopupSize);
  }

  function dismissFinder(accepted: boolean, restoreFocus = true) {
    if (!finder) return;
    const {wasVisible, foreground} = finder;
    const wasFocused = popup.isFocused();
    finder = undefined;
    if (restoreFocus && wasFocused && foreground) hotkeys?.restore(foreground);
    if (!accepted && !wasVisible) popup.hide();
    send(popup, {finderOpen: false, restoreReaderFocus: restoreFocus && !foreground && wasVisible});
  }

  async function findScript(foreground?: string, animate = false) {
    if (closing || transitioning || importing || visibilityTask || !popup) return;
    if (finder) {
      if (foreground) hotkeys?.focus();
      else popup.focus();
      send(popup, {focusFinder: true});
      return;
    }
    const request = {wasVisible: popup.isVisible(), foreground};
    finder = request;
    try {
      await reader.pauseForHide();
      if (finder !== request || closing) return;
      const scripts = await library.list();
      if (finder !== request || closing) return;
      if (active && !scripts.some(script => script.id === active?.id)) {
        clearActiveScript();
        request.wasVisible = false;
        send(main, {...viewOf(scripts), currentWpm: undefined});
      }
      const view = viewOf(scripts);
      if (!placed) positionPopup();
      send(popup, {...view, finderOpen: true, ...(animate && {animateFinder: true})});
      popup.show();
      if (foreground) hotkeys?.focus();
      else popup.focus();
      hotkeys?.raise();
    } catch {
      if (finder === request) dismissFinder(false);
      send(popup, {error: 'Could not open the script picker.'});
    }
  }

  async function chooseScript(id: unknown) {
    if (!finder || transitioning) return;
    const result = await present(id, 'switch');
    if (!('error' in result)) {
      main.hide();
      dismissFinder(true);
    }
    return result;
  }

  function hideReader() {
    if (finder) dismissFinder(false);
    popup.hide();
    send(popup, {closeCommands: true});
    return reader.pauseForHide();
  }

  async function toggleVisibility() {
    if (closing || (!active && !finder) || importing || !popup) return;
    if (inactiveRestore) {
      inactiveRestore.reveal = !inactiveRestore.reveal;
      return;
    }
    if (popup.isVisible()) {
      visibilityTask ??= hideReader().finally(() => { visibilityTask = undefined; });
      await visibilityTask;
      return;
    }
    if (transitioning) return;
    const restore = inactiveRestore = {reveal: true};
    try {
      if (visibilityTask) await visibilityTask;
      if (!closing && active && !popup.isVisible()) {
        const result = await present(active.id, 'resume', {inactiveRestore: restore});
        if ('error' in result) send(popup, result);
      }
    } finally {
      inactiveRestore = undefined;
    }
  }

  async function nextScript() {
    if (!active || !popup.isVisible() || finder || transitioning || visibilityTask) return;
    const {next} = await libraryView();
    if (next && popup.isVisible() && !finder) return present(next.id, 'switch');
  }

  async function onHotkey(id: ShortcutId, foreground: string) {
    if (closing || importing || bindingPending) return;
    if (id === 'hide') return toggleVisibility();
    if (id === 'next') return nextScript();
    if (id === 'mic' && active && popup.isVisible() && !transitioning && !finder && !visibilityTask) {
      await reader.toggleMicrophone();
    }
    if (id === 'find-global') {
      const hwnd = popup.getNativeWindowHandle().readBigUInt64LE().toString();
      await findScript(foreground === hwnd || foreground === '0' ? undefined : foreground);
    }
  }

  function announceShortcuts() {
    const rows = shortcuts();
    send(main, {shortcuts: rows});
    send(popup, {shortcuts: rows});
  }

  async function updateBindings(action: unknown, detail: Record<string, unknown>) {
    if (bindingPending) return {error: 'Wait for the current shortcut change to finish.'};
    const previous = preferences.get().shortcuts;
    const change = action === 'reset-shortcuts' ? {overrides: {}} : changeShortcut(previous, detail.id, detail.key, action === 'reset-shortcut');
    if ('error' in change) return change;
    bindingPending = true;
    try {
      const reply = await hotkeys?.configure(change.overrides);
      unavailable = new Set(reply?.unavailable ?? Object.keys(globalHotkeys(change.overrides)));
      if (reply?.failed.length) {
        const labels = shortcutRows(change.overrides).filter(row => reply.failed.includes(row.id)).map(row => row.key);
        const failed = labels.join(', ');
        return {error: failed + ' is unavailable in Windows. Your previous assignments are still in use.'};
      }
      try { await preferences.update({shortcuts: change.overrides}); }
      catch (error) {
        const restored = await hotkeys?.configure(previous, false);
        unavailable = new Set(restored?.unavailable ?? Object.keys(globalHotkeys(previous)));
        throw error;
      }
      return {shortcuts: shortcuts()};
    } finally {
      bindingPending = false;
      announceShortcuts();
    }
  }

  async function quit(exitCode = 0) {
    if (closing) return;
    closing = true;
    screen.removeListener('display-removed', fitPopupToDisplay);
    screen.removeListener('display-metrics-changed', fitPopupToDisplay);
    importing?.abort();
    hotkeys?.stop();
    try { await Promise.allSettled([reader.close(), modelDownload?.close()]); }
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
          case 'library': return {...await libraryView(), settings: preferences.get(), shortcuts: shortcuts(),
            currentWpm: active ? state?.pace?.wpm : undefined, modelDownload: modelDownload?.snapshot(), setupComplete};
          case 'download-model': return {modelDownload: await modelDownload?.start()};
          case 'cancel-model-download': modelDownload?.cancel(); return {};
          case 'shortcut':
          case 'reset-shortcut':
          case 'reset-shortcuts': return await updateBindings(action, detail);
          case 'entry': return {entry: await library.get(detail.id)};
          case 'devices': return {devices: await speech.listDevices()};
          case 'settings': {
            const {deviceId, defaultWpm, textSize, placement, motion, opacity, transparency} = detail as Partial<PeekSettings>;
            const changes = Object.fromEntries(Object.entries({deviceId, defaultWpm, textSize, placement, motion, opacity, transparency})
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
            if (transitioning) return {error: 'Wait for the current reader action to finish.'};
            const result = await library.remove(detail.id);
            if ('error' in result) return result;
            if (detail.id === active?.id) clearActiveScript();
            return {...await publishLibrary(), currentWpm: active ? state?.pace?.wpm : undefined};
          }
          case 'present': return await present(detail.id, 'present');
          case 'resume':
            if (visibilityTask) await visibilityTask;
            if (active && !transitioning && !importing && !finder) return await present(active.id, 'resume');
            return libraryView();
        }
      }
      if (popup && contents === popup.webContents) {
        if (action === 'reader') return {...await libraryView(), state, reading: active?.reading ?? null,
          settings: preferences.get(), shortcuts: shortcuts()};
        if (action === 'resize') { resizePopup(detail); return; }
        if (action === 'pin') return await changeSettings({pinHelp: argument === true});
        if (action === 'find') { await findScript(undefined, detail.animate === true); return; }
        if (action === 'dismiss-find' && !transitioning) { dismissFinder(false); return; }
        if (action === 'choose') return await chooseScript(detail.id);
        if (!active || transitioning || finder || visibilityTask || !popup.isVisible()) return;
        switch (action) {
          case 'mic': await reader.toggleMicrophone(); return;
          case 'main': await showMain(); return;
          case 'hide':
            if (shortcuts().some(row => row.id === 'hide' && row.key && !row.unavailable)) await toggleVisibility();
            else await showMain();
            return;
          case 'restart': return await present(active.id, 'restart');
          case 'next': return await nextScript();
          case 'pace-step':
          case 'pace-line':
          case 'pace-paragraph': reader.controlVoicePace(action, argument); return;
        }
      }
    } catch {
      if (action === 'save') return {error: 'Could not save the script. Try again.'};
      if (action === 'import') return {error: 'Could not import the selected files. Try again.'};
      return {error: 'Peek could not complete that action. Try again.'};
    }
  });

  function bind(window: BrowserWindow) {
    window.setMenu(null);
    window.on('system-context-menu', event => event.preventDefault());
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('render-process-gone', () => { void quit(1).catch(() => {}); });
  }

  await createProtectedWindow(options => {
    popup = new BrowserWindow({
      ...options, title: 'Peek reader', icon, width: 700, height: popupHeight,
      frame: false, resizable: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: {...options.webPreferences, preload: join(assets, 'peek-preload.cjs'), backgroundThrottling: false},
    });
    bind(popup);
    popup.on('close', event => {
      event.preventDefault();
      void showMain().catch(() => {});
    });
    popup.on('minimize', () => { void hideReader().catch(() => {}); });
    popup.on('blur', () => {
      if (finder) dismissFinder(false, false);
      send(popup, {closeCommands: true});
    });
    const visibility = (visible: boolean) => {
      send(popup, {visible});
      hotkeys?.setVisible(visible);
    };
    popup.on('show', () => visibility(true));
    popup.on('hide', () => visibility(false));
    return popup;
  }, join(assets, 'peek-reader.html'), undefined, false);
  screen.on('display-removed', fitPopupToDisplay);
  screen.on('display-metrics-changed', fitPopupToDisplay);

  const hwnd = popup!.getNativeWindowHandle().readBigUInt64LE().toString();
  unavailable = new Set(Object.keys(globalHotkeys(preferences.get().shortcuts)));
  hotkeys = createWindowsReaderControls(helperExecutable, helpers.hotkeys, hwnd,
    (id, foreground) => { void onHotkey(id, foreground).catch(() => send(popup, {error: 'Could not complete the shortcut action.'})); },
    unavailableKeys => {
      unavailable = new Set(unavailableKeys);
      announceShortcuts();
    },
    () => {
      unavailable = new Set(Object.keys(globalHotkeys(preferences.get().shortcuts)));
      announceShortcuts();
    });
  const registered = await hotkeys.configure(preferences.get().shortcuts, false);
  if (registered) unavailable = new Set(registered.unavailable);
  announceShortcuts();

  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  await createProtectedWindow(options => {
    main = new BrowserWindow({
      ...options, title: 'Peek', icon, type: 'normal', skipTaskbar: false, alwaysOnTop: false,
      width: Math.min(area.width, 860), height: Math.min(area.height, 680), minWidth: 420, minHeight: 390,
      backgroundColor: '#ffffff',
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
