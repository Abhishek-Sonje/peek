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

test('resumes saved bytes after the connection stalls', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'peek-model-stall-'));
  const stalled = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(model.slice(0, 2)); },
  });
  const fetchAsset = vi.fn(async (_url: string, _options: RequestInit) => new Response(model.slice(2), {
    status: 206,
    headers: {'Content-Range': 'bytes 2-3/4'},
  }));
  fetchAsset.mockResolvedValueOnce(new Response(stalled));
  const download = createModelDownload(dir, asset, fetchAsset);
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  try {
    await download.start();
    await vi.waitFor(() => expect(download.snapshot().received).toBe(2));
    await vi.advanceTimersByTimeAsync(45_000);
    await vi.waitFor(() => expect(fetchAsset).toHaveBeenCalledTimes(2));
    expect(fetchAsset.mock.calls[1][1].headers).toMatchObject({Range: 'bytes=2-'});
    await vi.waitFor(() => expect(download.snapshot().phase).toBe('ready'));
    expect(await readFile(download.modelFile)).toEqual(Buffer.from(model));
  } finally {
    await download.close();
    vi.useRealTimers();
    await rm(dir, {recursive: true, force: true});
  }
});

test('resumes a partial left by an earlier session with the final checksum still required', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'peek-model-resume-'));
  const fetchAsset = vi.fn(async (_url: string, _options: RequestInit) => new Response(Uint8Array.of(9, 9), {
    status: 206,
    headers: {'Content-Range': 'bytes 2-3/4'},
  }));
  const download = createModelDownload(dir, asset, fetchAsset);
  try {
    await writeFile(download.modelFile + '.partial', model.slice(0, 2));
    await download.start();
    await vi.waitFor(() => expect(download.snapshot()).toMatchObject({
      phase: 'error', received: 0, message: expect.stringContaining('did not match'),
    }));
    expect(fetchAsset.mock.calls[0][1].headers).toMatchObject({Range: 'bytes=2-'});
    await expect(readFile(download.modelFile)).rejects.toMatchObject({code: 'ENOENT'});
    await expect(readFile(download.modelFile + '.partial')).rejects.toMatchObject({code: 'ENOENT'});
  } finally {
    await download.close();
    await rm(dir, {recursive: true, force: true});
  }
});

test('restarts cleanly when the server ignores the saved byte range', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'peek-model-range-ignored-'));
  const fetchAsset = vi.fn(async (_url: string, _options: RequestInit) => new Response(model));
  const download = createModelDownload(dir, asset, fetchAsset);
  try {
    await writeFile(download.modelFile + '.partial', model.slice(0, 2));
    await download.start();
    await vi.waitFor(() => expect(download.snapshot().phase).toBe('ready'));
    expect(fetchAsset.mock.calls[0][1].headers).toMatchObject({Range: 'bytes=2-'});
    expect(await readFile(download.modelFile)).toEqual(Buffer.from(model));
  } finally {
    await download.close();
    await rm(dir, {recursive: true, force: true});
  }
});

test('rejects a mismatched range before appending the body', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'peek-model-wrong-range-'));
  const download = createModelDownload(dir, asset, async () => new Response(model.slice(1), {
    status: 206,
    headers: {'Content-Range': 'bytes 1-3/4'},
  }));
  try {
    await writeFile(download.modelFile + '.partial', model.slice(0, 2));
    await download.start();
    await vi.waitFor(() => expect(download.snapshot()).toMatchObject({
      phase: 'error', received: 0, message: expect.stringContaining('unexpected range'),
    }));
    await expect(readFile(download.modelFile)).rejects.toMatchObject({code: 'ENOENT'});
    await expect(readFile(download.modelFile + '.partial')).rejects.toMatchObject({code: 'ENOENT'});
  } finally {
    await download.close();
    await rm(dir, {recursive: true, force: true});
  }
});

test('keeps the saved prefix when the automatic retry fails and resumes on request', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'peek-model-manual-resume-'));
  const fetchAsset = vi.fn(async (_url: string, _options: RequestInit) => new Response(model.slice(2), {
    status: 206,
    headers: {'Content-Range': 'bytes 2-3/4'},
  }));
  fetchAsset.mockResolvedValueOnce(new Response(model.slice(0, 2))).mockResolvedValueOnce(new Response(null, {status: 503}));
  const download = createModelDownload(dir, asset, fetchAsset);
  try {
    await download.start();
    await vi.waitFor(() => expect(download.snapshot()).toMatchObject({phase: 'error', received: 2}));
    expect(fetchAsset).toHaveBeenCalledTimes(2);
    expect(await readFile(download.modelFile + '.partial')).toEqual(Buffer.from(model.slice(0, 2)));
    await download.start();
    await vi.waitFor(() => expect(download.snapshot().phase).toBe('ready'));
    expect(fetchAsset.mock.calls[2][1].headers).toMatchObject({Range: 'bytes=2-'});
    expect(await readFile(download.modelFile)).toEqual(Buffer.from(model));
  } finally {
    await download.close();
    await rm(dir, {recursive: true, force: true});
  }
});
