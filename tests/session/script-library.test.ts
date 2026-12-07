import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {createLiveReading} from '../../src/main/liveReading';
import {createScriptLibrary} from '../../src/main/scriptLibrary';
import {createVoicePaceLibrary} from '../../src/main/voicePaceLibrary';

let folder: string;
let libraryFile: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'peek-library-'));
  libraryFile = join(folder, 'scripts.json');
});

afterEach(async () => { await rm(folder, {recursive: true, force: true}); });

test('title collisions, edits and reordering survive a fresh library instance', async () => {
  const library = createScriptLibrary(libraryFile);
  const original = 'Opening, slowly.\r\n\r\nSecond paragraph!';
  const [first, second] = await Promise.all([
    library.save('Camera intro', original),
    library.save('camera intro', 'A second script.'),
  ]);
  expect(first.id).toBeDefined();
  expect(second.id).toBeDefined();
  await library.move(second.id, -1);
  expect(await library.save('New title', original, first.id)).toEqual({id: first.id});
  const reopened = createScriptLibrary(libraryFile);
  expect(await reopened.list()).toEqual([
    {id: second.id, title: 'camera intro (2)'}, {id: first.id, title: 'New title'},
  ]);
  expect((await reopened.get(first.id))?.source).toBe(original);
});

test('removing one script retains the relative order and content of the others', async () => {
  const library = createScriptLibrary(libraryFile);
  const first = await library.save('First', 'One.');
  const middle = await library.save('Middle', 'Two.');
  const last = await library.save('Last', 'Three.');
  expect(await library.remove(middle.id)).toEqual({removed: true});
  const reopened = createScriptLibrary(libraryFile);
  expect(await reopened.list()).toEqual([{id: first.id, title: 'First'}, {id: last.id, title: 'Last'}]);
  expect((await reopened.get(last.id))?.source).toBe('Three.');
  expect(await reopened.remove(middle.id)).toHaveProperty('error');
});

test('batch import copies valid text and reports each failure without losing successes', async () => {
  const library = createScriptLibrary(libraryFile);
  const utf8 = join(folder, 'Opening.txt');
  const utf16 = join(folder, 'Ending.txt');
  const missing = join(folder, 'Missing.txt');
  const empty = join(folder, 'Empty.txt');
  const oversized = join(folder, 'Too big.txt');
  const invalid = join(folder, 'Bad encoding.txt');
  const opening = 'Ready, everyone?\r\n\r\nLet’s go!';
  const ending = 'That’s all.\n\nThank you!';
  await Promise.all([
    writeFile(utf8, opening),
    writeFile(utf16, Buffer.from('\ufeff' + ending, 'utf16le')),
    writeFile(empty, '...'),
    writeFile(oversized, 'a'.repeat(24_001)),
    writeFile(invalid, Buffer.from([0xc3, 0x28])),
  ]);
  const result = await library.import([utf8, missing, utf16, empty, oversized, invalid]);
  expect(result.failures.map(failure => failure.file)).toEqual([
    'Missing.txt', 'Empty.txt', 'Too big.txt', 'Bad encoding.txt',
  ]);
  await writeFile(utf8, 'Source file changed after import.');
  await rm(utf16);
  const reopened = createScriptLibrary(libraryFile);
  const imported = await reopened.list();
  expect(imported.map(row => row.title)).toEqual(['Opening', 'Ending']);
  expect(imported.map(row => row.id)).toEqual(result.imported);
  expect((await reopened.get(imported[0].id))?.source).toBe(opening);
  expect((await reopened.get(imported[1].id))?.source).toBe(ending);
});

test('an invalid library file is retained and a failed write does not hide the error', async () => {
  const contents = '{"version":1,"scripts":[null]}';
  await writeFile(libraryFile, contents);
  const library = createScriptLibrary(libraryFile);
  await expect(library.save('Title', 'Content.')).rejects.toThrow('Invalid script library file');
  expect(await readFile(libraryFile, 'utf8')).toBe(contents);
});

test('library cancel holds position and Next follows saved order with the mic off', async () => {
  const library = createScriptLibrary(libraryFile);
  const a = await library.save('Opening', 'This is the opening script.');
  const b = await library.save('Middle', 'This is the middle script.');
  const c = await library.save('Ending', 'Goodbye for now.');
  await library.move(c.id, -1);
  const publish = vi.fn();
  const stop = vi.fn(async () => {});
  const start = vi.fn(async () => {});
  const reader = createLiveReading({
    start, stop,
    async loadModel() {},
    async listDevices() {return [];},
    async close() {},
    onUpdate() {return () => {};},
    onError() {return () => {};},
  }, {id: 'test', runtime: 'parakeet-vulkan-live', modelFile: '', deviceName: 'test'}, 'default', publish, {
    voicePaceExperiment: true,
  });
  const controls = createVoicePaceLibrary(library, reader, async () => [], () => {});
  try {
    await controls.run({action: 'open'});
    expect(await controls.run({action: 'read', id: a.id})).toMatchObject({currentId: a.id, next: {id: c.id}});
    reader.controlVoicePace('pace-wpm', 175);
    reader.controlVoicePace('pace-line', 3);
    await reader.start();
    await controls.run({action: 'open'});
    expect(stop).toHaveBeenCalledOnce();
    expect(reader.toggleMicrophone()).toBeUndefined();
    expect(await controls.run({action: 'close'})).toMatchObject({closed: true, reading: undefined});
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({mic: 'off',
      pace: expect.objectContaining({position: 3, wpm: 175})}));
    await reader.start();
    expect(await controls.run({action: 'next'})).toMatchObject({currentId: c.id, next: {id: b.id}, closed: true});
    expect(stop).toHaveBeenCalledTimes(2);
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({mic: 'off',
      pace: expect.objectContaining({position: 0, wpm: 175})}));
    expect(await controls.run({action: 'next'})).toMatchObject({currentId: b.id, next: undefined});
    expect(start).toHaveBeenCalledTimes(2);
  } finally {
    await reader.close();
  }
});
