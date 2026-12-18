import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {app, BrowserWindow, ipcMain, screen, type IpcMainInvokeEvent} from 'electron';
import {expect, test, vi} from 'vitest';
import {openPeek} from '../../src/main/peekApp';
import type {ShortcutId} from '../../src/main/peekShortcuts';
import {createScriptLibrary} from '../../src/main/scriptLibrary';
import type {ModelRef, SpeechPort} from '../../src/shared/speech';

type Press = (id: ShortcutId, foreground: string) => void;
const {registerHotkeys, focusPopup, restoreForeground, afterLibraryRead} = vi.hoisted(() => ({
  registerHotkeys: vi.fn<(press: Press) => void>(),
  focusPopup: vi.fn(),
  restoreForeground: vi.fn(),
  afterLibraryRead: vi.fn<() => Promise<void>>(),
}));

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {...actual, async readFile(path: string, encoding: BufferEncoding) {
    const contents = await actual.readFile(path, encoding);
    if (path.endsWith('scripts.json')) await afterLibraryRead();
    return contents;
  }};
});

vi.mock('electron', async () => {
  const {EventEmitter} = await import('node:events');
  const application = Object.assign(new EventEmitter(), {getPath: vi.fn(), exit: vi.fn()});
  Object.defineProperty(application, 'isPackaged', {configurable: true, get: () => false});
  const windows: Window[] = [];
  class Window extends EventEmitter {
    static getAllWindows() {return windows;}
    #visible = false;
    #bounds = {x: 0, y: 0, width: 700, height: 144};
    webContents = Object.assign(new EventEmitter(), {mainFrame: {}, send: vi.fn(), setWindowOpenHandler() {}, getZoomFactor: () => 1});
    constructor() {
      super();
      windows.push(this);
    }
    setMenu() {}
    setContentProtection() {}
    async loadFile() {}
    getNativeWindowHandle() {return Buffer.alloc(8);}
    show = vi.fn(() => {this.#visible = true; this.emit('show');});
    showInactive = vi.fn(() => {this.#visible = true; this.emit('show');});
    focus = vi.fn();
    hide() {this.#visible = false; this.emit('hide');}
    isFocused() {return false;}
    isVisible() {return this.#visible;}
    isDestroyed() {return false;}
    getBounds() {return this.#bounds;}
    setBounds(bounds: {x: number; y: number; width: number; height: number}) {this.#bounds = bounds;}
  }
  return {
    app: application, BrowserWindow: Window, ipcMain: {handle: vi.fn()},
    screen: Object.assign(new EventEmitter(), {
      getCursorScreenPoint() {return {x: 0, y: 0};},
      getDisplayNearestPoint() {return {workArea: {x: 0, y: 0, width: 1600, height: 900}};},
      getDisplayMatching() {return this.getDisplayNearestPoint();},
    }),
  };
});

vi.mock('../../src/main/platform/windowsReaderControls', () => ({
  createWindowsReaderControls: (_python: string, _path: string, _hwnd: string, onKey: Press) => {
    registerHotkeys(onKey);
    return {
      async configure() {return {unavailable: [], failed: []};},
      raise() {},
      focus: focusPopup,
      restore: restoreForeground,
      setVisible() {},
      stop() {},
    };
  },
}));

const model: ModelRef = {id: 'test', runtime: 'parakeet-vulkan-live', modelFile: '', deviceName: 'test'};
const original = 'Today we read the checklist and pack each bag.';
const revised = 'Before noon, today we read the checklist and pack each bag.';

const edits = [
  {name: 'a title-only edit', source: original, saved: original, held: 4, target: 4, restarted: undefined},
  {name: 'an insertion before a unique passage', source: original, saved: revised, held: 4, target: 6, restarted: false},
  {name: 'an insertion that moves the held word beyond the old length', source: original, saved: revised, held: 8, target: 10, restarted: false},
  {name: 'removal of the held word', source: original, saved: 'Today we read the map and pack each bag.', held: 4, target: 0, restarted: true},
  {name: 'repeated context', source: 'We open the red door. We open the red door.', saved: 'We open the red door.', held: 3, target: 0, restarted: true},
];
const restoreCases = ['Return to reader', 'F8'].flatMap(restore => edits.map(edit => ({restore, ...edit})));

async function withPeek(run: (context: {
  dir: string;
  popup: BrowserWindow;
  main: BrowserWindow;
  request: (window: BrowserWindow, action: string, argument?: object | number) => ReturnType<Parameters<typeof ipcMain.handle>[1]>;
  press: Press;
  speech: SpeechPort;
}) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'peek-return-reader-'));
  const speech: SpeechPort = {
    loadModel: vi.fn(async () => {}),
    listDevices: vi.fn(async () => []),
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    onUpdate() {return () => {};},
    onActivity: vi.fn(() => () => {}),
    onPauseTail: vi.fn(() => () => {}),
    onError() {return () => {};},
  };
  const windows = BrowserWindow.getAllWindows();
  windows.length = 0;
  vi.mocked(app.getPath).mockReturnValue(dir);
  vi.mocked(app.exit).mockClear();
  focusPopup.mockClear();
  restoreForeground.mockClear();
  try {
    await openPeek(process.cwd(), 'unused-python', speech, model, 'test-mic');
    const [popup, main] = windows;
    const [, handle] = vi.mocked(ipcMain.handle).mock.lastCall!;
    const request = (window: BrowserWindow, action: string, argument?: object | number) => handle({
      sender: window.webContents, senderFrame: window.webContents.mainFrame,
    } as IpcMainInvokeEvent, action, argument);
    const [press] = registerHotkeys.mock.lastCall!;
    await run({dir, popup, main, request, press, speech});
  } finally {
    app.emit('before-quit', {preventDefault() {}});
    await vi.waitFor(() => expect(app.exit).toHaveBeenCalled());
    app.removeAllListeners();
    await rm(dir, {recursive: true, force: true});
  }
}

test.each([
  {name: 'normal development launch', packaged: false, override: undefined, quiet: 8, settled: 6},
  {name: 'development comparison', packaged: false, override: '0', quiet: 10, settled: 5},
  {name: 'packaged launch', packaged: true, override: '0', quiet: 8, settled: 6},
])('$name settles the reader during a speech pause', async ({packaged, override, quiet, settled}) => {
  const isPackaged = vi.spyOn(app, 'isPackaged', 'get').mockReturnValue(packaged);
  vi.stubEnv('PEEK_ALIGNED_PAUSE', override);
  try {
    await withPeek(async ({popup, main, request, speech}) => {
      const source = 'The morning train arrived as heavy rain began. I found a window seat and watched the lights fade.';
      const {id} = await request(main, 'save', {title: 'Pause test', source});
      await request(main, 'present', {id});
      await request(popup, 'mic');

      const {runId} = vi.mocked(speech.start).mock.calls[0][0];
      const [activity] = vi.mocked(speech.onActivity!).mock.calls[0];
      const [tail] = vi.mocked(speech.onPauseTail!).mock.calls[0];
      const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
      try {
        activity({runId, speaking: true, audioEndMs: 0});
        clock.mockReturnValue(5000);
        activity({runId, speaking: false, audioEndMs: 4000});
        expect(await request(popup, 'reader')).toMatchObject({state: {displayWordIndex: quiet}});
        tail({runId, quietAtMs: 4000, text: 'um the morning train arrived as heavy rein'});
        clock.mockReturnValue(6000);
        expect(await request(popup, 'reader')).toMatchObject({
          state: {mic: 'on', displayWordIndex: settled, pace: {speaking: false}},
        });
      } finally {
        clock.mockRestore();
      }
    });
  } finally {
    isPackaged.mockRestore();
    vi.unstubAllEnvs();
  }
});

test('first presentation keeps setup open on a GPU error and completes after recovery with the mic off', async () => {
  await withPeek(async ({dir, popup, main, request, speech}) => {
    vi.mocked(speech.loadModel).mockRejectedValueOnce({code: 'vulkan-unavailable', message: 'No Vulkan GPU'});
    expect(await request(main, 'library')).toMatchObject({setupComplete: false});
    const {id} = await request(main, 'save', {title: 'First script', source: original});

    expect(await request(main, 'present', {id})).toMatchObject({error: expect.stringContaining('Vulkan GPU')});
    expect(popup.isVisible()).toBe(false);
    expect(await request(main, 'library')).toMatchObject({setupComplete: false});

    expect(await request(main, 'present', {id})).toMatchObject({setupComplete: true});
    expect(popup.isVisible()).toBe(true);
    expect(await request(popup, 'reader')).toMatchObject({state: {mic: 'off', phase: 'ready'}});
    expect(speech.start).not.toHaveBeenCalled();
    expect(JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'))).toMatchObject({setupComplete: true});
  });
});

test.each(restoreCases)('$restore reconciles saved words after $name', async ({restore, source, saved, held, target, restarted}) => {
  await withPeek(async ({popup, main, request, press, speech}) => {
    const {id} = await request(main, 'save', {title: 'Original', source});
    await request(main, 'present', {id});
    await request(popup, 'pace-line', held);
    await request(popup, 'mic');
    await request(popup, 'main');
    expect(speech.stop).toHaveBeenCalledTimes(1);

    await request(main, 'save', {id, title: 'Edited', source: saved});
    vi.mocked(popup.webContents.send).mockClear();
    vi.mocked(popup.show).mockClear();
    if (restore === 'F8') {
      press('hide', '123');
      await vi.waitFor(() => expect(popup.showInactive).toHaveBeenCalledOnce());
      expect(popup.show).not.toHaveBeenCalled();
      expect(popup.focus).not.toHaveBeenCalled();
      expect(focusPopup).not.toHaveBeenCalled();
      expect(popup.webContents.send).not.toHaveBeenCalledWith('peek:update', {focusReader: true});
    } else {
      expect(await request(main, 'resume')).not.toHaveProperty('error');
      expect(popup.show).toHaveBeenCalledOnce();
    }
    if (saved === source) {
      expect(popup.webContents.send).not.toHaveBeenCalledWith('peek:update', expect.objectContaining({
        reading: expect.anything(),
      }));
    } else {
      const firstNewPosition = vi.mocked(popup.webContents.send).mock.calls
        .map(([, message]) => message).find(message => message?.state?.pace?.position === target);
      expect(firstNewPosition).toMatchObject({
        reading: expect.objectContaining({restartedAfterEdit: restarted}),
      });
    }

    const result = await request(popup, 'reader');
    expect(result.reading.words.map((word: {text: string}) => word.text).join(' ')).toBe(saved);
    expect(result.reading.restartedAfterEdit).toBe(restarted);
    expect(result.state).toMatchObject({mic: 'off', displayWordIndex: target, pace: {position: target}});
    expect(popup.isVisible()).toBe(true);
    expect(speech.start).toHaveBeenCalledTimes(1);
    expect(speech.loadModel).toHaveBeenCalledTimes(1);
  });
});

test('a save that completes during F8 restore is used to map the held position', async () => {
  await withPeek(async ({popup, main, request, press}) => {
    const {id} = await request(main, 'save', {title: 'Original', source: original});
    await request(main, 'present', {id});
    await request(popup, 'pace-line', 4);
    await request(popup, 'main');

    let markReadingStarted!: () => void;
    let releaseRead!: () => void;
    const readingStarted = new Promise<void>(resolve => {markReadingStarted = resolve;});
    const pendingRead = new Promise<void>(resolve => {releaseRead = resolve;});
    afterLibraryRead.mockImplementationOnce(() => {
      markReadingStarted();
      return pendingRead;
    });
    press('hide', '123');
    try {
      await readingStarted;
      expect(await request(main, 'save', {id, title: 'Edited', source: revised})).not.toHaveProperty('error');
      expect(popup.isVisible()).toBe(false);
    } finally {
      releaseRead();
    }
    await vi.waitFor(() => expect(popup.showInactive).toHaveBeenCalledOnce());
    const {reading, state} = await request(popup, 'reader');
    expect(reading.words.map((word: {text: string}) => word.text).join(' ')).toBe(revised);
    expect(state).toMatchObject({mic: 'off', pace: {position: 6}});
  });
});

test.each([2, 3])('%i rapid F8 presses leave the reader in the requested visibility', async count => {
  await withPeek(async ({popup, main, request, press}) => {
    const {id} = await request(main, 'save', {title: 'Original', source: original});
    await request(main, 'present', {id});
    await request(popup, 'main');
    vi.mocked(main.webContents.send).mockClear();

    for (let index = 0; index < count; index++) press('hide', '123');

    await vi.waitFor(() => expect(main.webContents.send).toHaveBeenCalledWith('peek:update', expect.objectContaining({currentId: id})));
    expect(popup.isVisible()).toBe(count === 3);
    expect(popup.showInactive).toHaveBeenCalledTimes(count === 3 ? 1 : 0);
  });
});

test.each(['the Library', 'the saved library file'])('F8 leaves the reader hidden after deletion from %s', async (from) => {
  await withPeek(async ({dir, popup, main, request, press, speech}) => {
    const {id} = await request(main, 'save', {title: 'Original', source: original});
    const {id: remainingId} = await request(main, 'save', {title: 'Remaining', source: revised});
    await request(main, 'present', {id});
    await request(popup, 'mic');
    await request(popup, 'main');
    vi.mocked(popup.webContents.send).mockClear();
    vi.mocked(popup.show).mockClear();

    const result = from === 'the Library'
      ? await request(main, 'remove', {id})
      : await createScriptLibrary(join(dir, 'scripts.json')).remove(id);
    expect(result).not.toHaveProperty('error');
    press('hide', '123');
    await vi.waitFor(() => expect(popup.webContents.send).toHaveBeenCalledWith('peek:update', {reading: null}));
    expect(popup.isVisible()).toBe(false);
    expect(main.isVisible()).toBe(true);
    expect(popup.show).not.toHaveBeenCalled();
    expect(popup.showInactive).not.toHaveBeenCalled();
    expect(focusPopup).not.toHaveBeenCalled();

    await request(popup, 'find');
    expect(popup.webContents.send).toHaveBeenCalledWith('peek:update', {
      finderOpen: true, scripts: [{id: remainingId, title: 'Remaining'}], currentId: undefined, next: undefined,
    });
    expect(await request(popup, 'reader')).toMatchObject({reading: null, state: {mic: 'off'}});
    expect(speech.start).toHaveBeenCalledOnce();
    expect(speech.stop).toHaveBeenCalledOnce();
  });
});

test('opening the picker directly clears deleted text before showing the popup', async () => {
  await withPeek(async ({dir, popup, main, request}) => {
    const {id} = await request(main, 'save', {title: 'Original', source: original});
    await request(main, 'present', {id});
    await request(popup, 'main');
    vi.mocked(popup.webContents.send).mockClear();

    await createScriptLibrary(join(dir, 'scripts.json')).remove(id);
    await request(popup, 'find');

    const updates = vi.mocked(popup.webContents.send).mock.calls.map(([, message]) => message);
    const cleared = updates.findIndex(message => message.reading === null);
    expect(cleared).toBeGreaterThanOrEqual(0);
    expect(updates.findIndex(message => message.visible === true)).toBeGreaterThan(cleared);
    expect(updates).toContainEqual({finderOpen: true, scripts: [], currentId: undefined, next: undefined});
    await request(popup, 'dismiss-find');
    expect(popup.isVisible()).toBe(false);
  });
});

test('closing the picker preserves the bottom reader position and any drag while expanded', async () => {
  await withPeek(async ({popup, main, request}) => {
    const {id} = await request(main, 'save', {title: 'Original', source: original});
    await request(main, 'settings', {placement: 'bottom'});
    await request(popup, 'resize', {height: 160, panelOpen: false});
    await request(main, 'present', {id});
    const compact = popup.getBounds();
    expect(compact).toEqual({x: 450, y: 732, width: 700, height: 160});

    await request(popup, 'find');
    await request(popup, 'resize', {height: 320, panelOpen: true});
    expect(popup.getBounds()).toMatchObject({y: 580, height: 320});
    popup.setBounds({...popup.getBounds(), x: 490, y: 520});
    await request(popup, 'resize', {height: 320, panelOpen: true});
    await request(popup, 'dismiss-find');
    await request(popup, 'resize', {height: 160, panelOpen: false});
    expect(popup.getBounds()).toEqual({...compact, x: 490, y: 672});
  });
});

test('picker cancellation restores the opening window and a blur respects the new window', async () => {
  await withPeek(async ({popup, press, request}) => {
    const isFocused = vi.spyOn(popup, 'isFocused').mockReturnValue(true);
    press('find-global', '123');
    await vi.waitFor(() => expect(popup.webContents.send).toHaveBeenCalledWith('peek:update',
      expect.objectContaining({finderOpen: true})));
    await request(popup, 'dismiss-find');
    expect(restoreForeground).toHaveBeenCalledExactlyOnceWith('123');
    expect(popup.isVisible()).toBe(false);

    vi.mocked(popup.webContents.send).mockClear();
    press('find-global', '456');
    await vi.waitFor(() => expect(popup.webContents.send).toHaveBeenCalledWith('peek:update',
      expect.objectContaining({finderOpen: true})));
    isFocused.mockReturnValue(false);
    popup.emit('blur');
    expect(popup.webContents.send).toHaveBeenCalledWith('peek:update', {finderOpen: false, restoreReaderFocus: false});
    expect(popup.webContents.send).toHaveBeenCalledWith('peek:update', {closeCommands: true});
    expect(popup.isVisible()).toBe(false);
    expect(restoreForeground).toHaveBeenCalledTimes(1);
  });
});

test('the reader fits a smaller remaining display with a negative desktop origin', async () => {
  await withPeek(async ({popup, main, request}) => {
    const {id} = await request(main, 'save', {title: 'Original', source: original});
    await request(popup, 'resize', {height: 164, panelOpen: false});
    await request(main, 'present', {id});
    await request(popup, 'find');
    await request(popup, 'resize', {height: 320, panelOpen: true});
    const remaining = {workArea: {x: -640, y: 40, width: 600, height: 540}} as ReturnType<typeof screen.getDisplayMatching>;
    const display = vi.spyOn(screen, 'getDisplayMatching').mockReturnValue(remaining);
    try {
      screen.emit('display-removed');
      expect(popup.getBounds()).toEqual({x: -640, y: 40, width: 600, height: 320});
      await request(popup, 'dismiss-find');
      await request(popup, 'resize', {height: 164, panelOpen: false});
      expect(popup.getBounds()).toEqual({x: -640, y: 40, width: 600, height: 164});
    } finally {
      display.mockRestore();
    }
  });
});
