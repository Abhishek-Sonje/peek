import {createHash} from 'node:crypto';
import {createReadStream, createWriteStream} from 'node:fs';
import {lstat, mkdir, rename, rm, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {Readable, Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import type {ReadableStream as NodeReadableStream} from 'node:stream/web';

type ModelAsset = {name: string; url: string; bytes: number; sha256: string};
type ModelStatus = {
  phase: 'checking' | 'missing' | 'downloading' | 'ready' | 'error';
  received: number;
  total: number;
  message?: string;
};

const downloadIdleMs = 45_000;
const progressIntervalMs = 200;

class ModelDownloadError extends Error {
  constructor(message: string, readonly retryable = false) { super(message); }
}

function retryable(error: unknown) {
  if (error instanceof ModelDownloadError) return error.retryable;
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return error instanceof TypeError || code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'ERR_STREAM_PREMATURE_CLOSE';
}

function ignoreMissing(error: NodeJS.ErrnoException) {
  if (error.code !== 'ENOENT') throw error;
}

export function createModelDownload(directory: string, asset: ModelAsset,
  fetchModel: (url: string, options: RequestInit) => Promise<Response> = (url, options) => fetch(url, options)) {
  const modelFile = join(directory, asset.name);
  const partial = modelFile + '.partial';
  let status: ModelStatus = {phase: 'checking', received: 0, total: asset.bytes};
  let listener: ((status: ModelStatus) => void) | undefined;
  let active: {controller: AbortController; task: Promise<void>} | undefined;
  let closed = false;

  function publish(phase: ModelStatus['phase'], received = 0, message?: string) {
    status = {phase, received, total: asset.bytes, message};
    if (!closed) listener?.(status);
  }

  async function validModel(path: string, signal?: AbortSignal) {
    const file = await stat(path).catch(ignoreMissing);
    if (!file?.isFile() || file.size !== asset.bytes) return false;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path, {signal})) hash.update(chunk);
    return hash.digest('hex') === asset.sha256;
  }

  async function partialSize() {
    const file = await lstat(partial).catch(ignoreMissing);
    if (!file) return 0;
    if (file.isFile() && file.size <= asset.bytes) return file.size;
    await rm(partial, {force: true});
    return 0;
  }

  async function transfer(offset: number, signal: AbortSignal, refreshTimeout: () => void) {
    if (offset === asset.bytes) return;
    const response = await fetchModel(asset.url, offset
      ? {signal, headers: {Range: 'bytes=' + offset + '-'}}
      : {signal});
    const expectedRange = 'bytes ' + offset + '-' + (asset.bytes - 1) + '/' + asset.bytes;
    const resumed = offset > 0 && response.status === 206 && response.headers.get('content-range') === expectedRange;
    if (!response.body || (response.status !== 200 && !resumed)) {
      await response.body?.cancel().catch(() => {});
      if (response.status === 416 || response.status === 206) {
        await rm(partial, {force: true});
        throw new ModelDownloadError('The download server returned an unexpected range. Try again to restart.');
      }
      throw new ModelDownloadError('The download server could not provide Parakeet. Try again.');
    }

    // A server that ignores Range sends a fresh body. Discard the saved prefix by truncating it.
    let received = resumed ? offset : 0;
    if (!resumed && offset) publish('downloading');
    let lastUpdate = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        refreshTimeout();
        received += chunk.length;
        if (received > asset.bytes) {
          done(new ModelDownloadError('The downloaded file did not match the Parakeet model. Try again.'));
          return;
        }
        const now = Date.now();
        if (now - lastUpdate >= progressIntervalMs) {
          lastUpdate = now;
          publish('downloading', received);
        }
        done(null, chunk);
      },
    });
    const body = Readable.fromWeb(response.body as unknown as NodeReadableStream<Uint8Array>);
    try {
      await pipeline(body, meter, createWriteStream(partial, {flags: resumed ? 'a' : 'w'}), {signal});
    } catch (error) {
      if (received > asset.bytes) await rm(partial, {force: true});
      throw error;
    }
    if (received !== asset.bytes) {
      throw new ModelDownloadError('The download ended early. Try again to resume.', true);
    }
  }

  async function attempt(offset: number, cancel: AbortSignal) {
    const idle = new AbortController();
    const timeout = setTimeout(() => idle.abort(), downloadIdleMs);
    try {
      await transfer(offset, AbortSignal.any([cancel, idle.signal]), () => timeout.refresh());
    } catch (error) {
      if (idle.signal.aborted && !cancel.aborted) {
        throw new ModelDownloadError('The download stalled. Check your connection and try again to resume.', true);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  const checked = validModel(modelFile).then(
    ready => publish(ready ? 'ready' : 'missing', ready ? asset.bytes : 0),
    () => publish('error', 0, 'Peek could not read the local model. Check storage access and try again.'),
  );

  async function download(controller: AbortController) {
    const {signal} = controller;
    let result: {phase: 'ready' | 'missing' | 'error'; received: number; message?: string};
    try {
      await mkdir(directory, {recursive: true});
      const offset = await partialSize();
      if (offset) publish('downloading', offset, 'Resuming Parakeet download…');
      try {
        await attempt(offset, signal);
      } catch (error) {
        if (signal.aborted || !retryable(error)) throw error;
        const saved = await partialSize();
        if (!saved) throw error;
        publish('downloading', saved, 'Connection interrupted. Resuming Parakeet…');
        await attempt(saved, signal);
      }
      if (!await validModel(partial, signal)) {
        await rm(partial, {force: true});
        throw new ModelDownloadError('The downloaded file did not match the Parakeet model. Try again.');
      }
      signal.throwIfAborted();
      await rename(partial, modelFile);
      result = {phase: 'ready', received: asset.bytes};
    } catch (error) {
      let message = error instanceof ModelDownloadError ? error.message
        : 'Could not download Parakeet. Check your connection and try again.';
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'ENOSPC') message = 'There is not enough free disk space to download Parakeet.';
      if (code === 'EACCES' || code === 'EPERM') message = 'Peek could not save the model. Check storage access and try again.';
      if (signal.aborted && !closed) await rm(partial, {force: true}).catch(() => {});
      result = signal.aborted ? {phase: 'missing', received: 0}
        : {phase: 'error', received: await partialSize().catch(() => 0), message};
    }
    active = undefined;
    publish(result.phase, result.received, result.message);
  }

  return {
    modelFile,
    snapshot: () => status,
    onUpdate(callback: (status: ModelStatus) => void) { listener = callback; },
    async start() {
      await checked;
      if (closed || active || status.phase === 'ready') return status;
      const controller = new AbortController();
      publish('downloading');
      active = {controller, task: download(controller)};
      return status;
    },
    cancel() { active?.controller.abort(); },
    async close() {
      closed = true;
      active?.controller.abort();
      await active?.task;
    },
  };
}

export type ModelDownload = ReturnType<typeof createModelDownload>;
