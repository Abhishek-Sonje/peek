import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {app, BrowserWindow, ipcMain, type IpcMainInvokeEvent} from 'electron';
import {expect, test, vi} from 'vitest';
import {openPeek} from '../../src/main/peekApp';
import type {ModelRef, SpeechPort} from '../../src/shared/speech';

vi.mock('electron', async () => {
  const {EventEmitter} = await import('node:events');
  const application = Object.assign(new EventEmitter(), {getPath: vi.fn(), exit: vi.fn()});
  const windows: Window[] = [];
  class Window extends EventEmitter {
    static getAllWindows() {return windows;}
    #visible = false;
    #bounds = {x: 0, y: 0, width: 700, height: 144};
    webContents = Object.assign(new EventEmitter(), {mainFrame: {}, send: vi.fn(), setWindowOpenHandler() {}});
    constructor() {
      super();
      windows.push(this);
    }
    setMenu() {}
    setContentProtection() {}
    async loadFile() {}
    getNativeWindowHandle() {return Buffer.alloc(8);}
    show() {this.#visible = true; this.emit('show');}
    hide() {this.#visible = false; this.emit('hide');}
    isVisible() {return this.#visible;}
    isDestroyed() {return false;}
    getBounds() {return this.#bounds;}
    setBounds(bounds: {x: number; y: number; width: number; height: number}) {this.#bounds = bounds;}
  }
  return {
    app: application, BrowserWindow: Window, ipcMain: {handle: vi.fn()},
    screen: {
      getCursorScreenPoint() {return {x: 0, y: 0};},
      getDisplayNearestPoint() {return {workArea: {x: 0, y: 0, width: 1600, height: 900}};},
    },
  };
});

vi.mock('../../src/main/platform/windowsReaderControls', () => ({
  createWindowsReaderControls: () => ({
    async configure() {return {unavailable: [], failed: []};},
    raise() {},
    setVisible() {},
    stop() {},
  }),
}));

const model: ModelRef = {id: 'test', runtime: 'parakeet-vulkan-live', modelFile: '', deviceName: 'test'};
const original = 'Today we read the checklist and pack each bag.';
const revised = 'Before noon, today we read the checklist and pack each bag.';

test.each([
  {name: 'a title-only edit', source: original, saved: original, held: 4, target: 4, restarted: undefined},
  {name: 'an insertion before a unique passage', source: original, saved: revised, held: 4, target: 6, restarted: false},
  {name: 'removal of the held word', source: original, saved: 'Today we read the map and pack each bag.', held: 4, target: 0, restarted: true},
  {name: 'repeated context', source: 'We open the red door. We open the red door.', saved: 'We open the red door.', held: 3, target: 0, restarted: true},
])('Return to reader loads saved words after $name', async ({source, saved, held, target, restarted}) => {
  const dir = await mkdtemp(join(tmpdir(), 'peek-return-reader-'));
  const speech: SpeechPort = {
    loadModel: vi.fn(async () => {}),
    listDevices: vi.fn(async () => []),
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    onUpdate() {return () => {};},
    onError() {return () => {};},
  };
  const windows = BrowserWindow.getAllWindows();
  windows.length = 0;
  vi.mocked(app.getPath).mockReturnValue(dir);
  vi.mocked(app.exit).mockClear();
  try {
    await openPeek(process.cwd(), 'unused-python', speech, model, 'test-mic');
    const [popup, main] = windows;
    const [, handle] = vi.mocked(ipcMain.handle).mock.lastCall!;
    const request = (window: BrowserWindow, action: string, argument?: object | number) => handle({
      sender: window.webContents, senderFrame: window.webContents.mainFrame,
    } as IpcMainInvokeEvent, action, argument);
    const {id} = await request(main, 'save', {title: 'Original', source});
    await request(main, 'present', {id});
    await request(popup, 'pace-line', held);
    await request(popup, 'mic');
    await request(popup, 'main');
    expect(speech.stop).toHaveBeenCalledTimes(1);

    await request(main, 'save', {id, title: 'Edited', source: saved});
    expect(await request(main, 'resume')).not.toHaveProperty('error');

    const result = await request(popup, 'reader');
    expect(result.reading.words.map((word: {text: string}) => word.text).join(' ')).toBe(saved);
    expect(result.reading.restartedAfterEdit).toBe(restarted);
    expect(result.state).toMatchObject({mic: 'off', displayWordIndex: target, pace: {position: target}});
    expect(popup.isVisible()).toBe(true);
    expect(speech.start).toHaveBeenCalledTimes(1);
    expect(speech.loadModel).toHaveBeenCalledTimes(1);
  } finally {
    app.emit('before-quit', {preventDefault() {}});
    await vi.waitFor(() => expect(app.exit).toHaveBeenCalled());
    app.removeAllListeners();
    await rm(dir, {recursive: true, force: true});
  }
});
