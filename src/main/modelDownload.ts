import {createHash} from 'node:crypto';
import {createReadStream, createWriteStream} from 'node:fs';
import {mkdir, rename, rm, stat} from 'node:fs/promises';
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

class ModelDownloadError extends Error {}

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

  async function validModel() {
    const file = await stat(modelFile).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!file?.isFile() || file.size !== asset.bytes) return false;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(modelFile)) hash.update(chunk);
    return hash.digest('hex') === asset.sha256;
  }

  async function transfer(signal: AbortSignal, refreshTimeout: () => void) {
    await mkdir(directory, {recursive: true});
    await rm(partial, {force: true});
    const response = await fetchModel(asset.url, {signal});
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {});
      throw new ModelDownloadError('The download server could not provide Parakeet. Try again.');
    }

    let received = 0;
    let lastUpdate = 0;
    const hash = createHash('sha256');
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        refreshTimeout();
        received += chunk.length;
        if (received > asset.bytes) {
          done(new ModelDownloadError('The downloaded file did not match the Parakeet model. Try again.'));
          return;
        }
        hash.update(chunk);
        const now = Date.now();
        if (now - lastUpdate >= progressIntervalMs) {
          lastUpdate = now;
          publish('downloading', received);
        }
        done(null, chunk);
      },
    });
    try {
      // The Node adapter cancels a pending web read when the user stops the download.
      const body = Readable.fromWeb(response.body as unknown as NodeReadableStream<Uint8Array>);
      await pipeline(body, meter, createWriteStream(partial, {flags: 'wx'}), {signal});
      if (received !== asset.bytes || hash.digest('hex') !== asset.sha256) {
        throw new ModelDownloadError('The downloaded file did not match the Parakeet model. Try again.');
      }
      signal.throwIfAborted();
      await rename(partial, modelFile);
    } finally {
      await rm(partial, {force: true}).catch(() => {});
    }
  }

  const checked = rm(partial, {force: true}).catch(() => {}).then(validModel).then(
    ready => publish(ready ? 'ready' : 'missing', ready ? asset.bytes : 0),
    () => publish('error', 0, 'Peek could not read the local model. Check storage access and try again.'),
  );

  async function download(controller: AbortController) {
    const {signal} = controller;
    const timeout = setTimeout(() => controller.abort(new DOMException('Download stalled', 'TimeoutError')), downloadIdleMs);
    let result: {phase: 'ready' | 'missing' | 'error'; message?: string};
    try {
      await transfer(signal, () => timeout.refresh());
      result = {phase: 'ready'};
    } catch (cause) {
      const error = cause instanceof Error ? cause as NodeJS.ErrnoException : undefined;
      if (signal.reason?.name === 'AbortError') result = {phase: 'missing'};
      else if (signal.reason?.name === 'TimeoutError') {
        result = {phase: 'error', message: 'The download stalled. Check your connection and try again.'};
      } else if (error?.code === 'ENOSPC') {
        result = {phase: 'error', message: 'There is not enough free disk space to download Parakeet.'};
      } else if (error?.code === 'EACCES' || error?.code === 'EPERM') {
        result = {phase: 'error', message: 'Peek could not save the model. Check storage access and try again.'};
      } else {
        const message = error instanceof ModelDownloadError ? error.message
          : 'Could not download Parakeet. Check your connection and try again.';
        result = {phase: 'error', message};
      }
    } finally {
      clearTimeout(timeout);
    }
    active = undefined;
    publish(result.phase, result.phase === 'ready' ? asset.bytes : 0, result.message);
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
