import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect, test, vi} from 'vitest';
import {createModelDownload} from '../../src/main/modelDownload';

const model = Uint8Array.of(1, 2, 3, 4);
const asset = {
  name: 'parakeet.gguf',
  url: 'https://peek.invalid/parakeet.gguf',
  bytes: model.length,
  sha256: createHash('sha256').update(model).digest('hex'),
};

test('streams progress, installs only verified bytes, and reuses the model offline', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'peek-model-download-'));
  let body!: ReadableStreamDefaultController<Uint8Array>;
  const response = new ReadableStream<Uint8Array>({
    start(controller) { body = controller; },
  });
  const fetchAsset = vi.fn(async () => new Response(response));
  const download = createModelDownload(dir, asset, fetchAsset);
  const update = vi.fn();
  download.onUpdate(update);
  try {
    await Promise.all([download.start(), download.start()]);
    body.enqueue(model.slice(0, 2));
    await vi.waitFor(() => expect(download.snapshot()).toMatchObject({phase: 'downloading', received: 2}));
    expect(fetchAsset).toHaveBeenCalledTimes(1);
    expect(fetchAsset).toHaveBeenCalledWith(asset.url, {signal: expect.any(AbortSignal)});
    await expect(readFile(download.modelFile)).rejects.toMatchObject({code: 'ENOENT'});
    body.enqueue(model.slice(2));
    body.close();
    await vi.waitFor(() => expect(download.snapshot()).toMatchObject({phase: 'ready', received: 4}));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({phase: 'downloading', received: 2}));
    expect(await readFile(download.modelFile)).toEqual(Buffer.from(model));

    const offline = createModelDownload(dir, asset, vi.fn(async () => { throw Error('Offline'); }));
    expect(await offline.start()).toMatchObject({phase: 'ready'});
    await offline.close();
  } finally {
    await download.close();
    await rm(dir, {recursive: true, force: true});
  }
});

test('rejects a corrupt model, removes the partial file, and lets the user retry', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'peek-model-retry-'));
  const bad = Uint8Array.of(0, 0, 0, 0);
  await writeFile(join(dir, asset.name), bad);
  const fetchAsset = vi.fn(async () => new Response(model));
  fetchAsset.mockImplementationOnce(async () => new Response(bad));
  const download = createModelDownload(dir, asset, fetchAsset);
  try {
    await download.start();
    await vi.waitFor(() => expect(download.snapshot()).toMatchObject({phase: 'error', message: expect.stringContaining('did not match')}));
    await expect(readFile(download.modelFile + '.partial')).rejects.toMatchObject({code: 'ENOENT'});
    expect(await readFile(download.modelFile)).toEqual(Buffer.from(bad));
    await download.start();
    await vi.waitFor(() => expect(download.snapshot().phase).toBe('ready'));
    expect(await readFile(download.modelFile)).toEqual(Buffer.from(model));
  } finally {
    await download.close();
    await rm(dir, {recursive: true, force: true});
  }
});

test('cancels a partial download and leaves the download button available', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'peek-model-cancel-'));
  const response = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(model.slice(0, 2)); },
  });
  const download = createModelDownload(dir, asset, async () => new Response(response));
  try {
    await download.start();
    await vi.waitFor(() => expect(download.snapshot().received).toBe(2));
    download.cancel();
    await vi.waitFor(() => expect(download.snapshot().phase).toBe('missing'));
    await expect(readFile(download.modelFile + '.partial')).rejects.toMatchObject({code: 'ENOENT'});
    await expect(readFile(download.modelFile)).rejects.toMatchObject({code: 'ENOENT'});
  } finally {
    await download.close();
    await rm(dir, {recursive: true, force: true});
  }
});
