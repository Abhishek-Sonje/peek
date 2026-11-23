import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import {expect, test, vi} from 'vitest';
import {readScript} from '../../tools/read-script';
import {passage} from '../fixtures/tracking/cases';

const worker = fileURLToPath(new URL('../fixtures/replay-worker.mjs', import.meta.url));
const root = dirname(worker);

async function run(mode: 'eof' | 'abort' | 'early' | 'drain-error', drainReplay = false) {
  const rows: Array<{phase?: string; wordIndex?: number; audioEndMs?: number; receivedAtMs?: number}> = [];
  const abort = new AbortController();
  let writes = '';
  let time = 0;
  const code = await readScript({
    source: mode === 'early' || mode === 'drain-error' ? 'Today we open the red door.' : passage,
    drainReplay, signal: abort.signal, device: 'test', now: () => ++time,
    model: {id: 'fake', root, runtime: 'sherpa-online-transducer', files: {encoder: worker, decoder: worker, joiner: worker, tokens: worker}},
    worker: {executable: process.execPath, args: [worker, mode], assetDirectory: root, spawn: (file, args, options) => {
      const child = spawn(file, args, options);
      const write = child.stdin.write.bind(child.stdin);
      vi.spyOn(child.stdin, 'write').mockImplementation((data, callback) => {
        writes += String(data);
        return write(data, callback);
      });
      return child;
    }},
    print: row => {
      const event = row as (typeof rows)[number];
      rows.push(event);
      if (mode === 'abort' && event.wordIndex === 5) abort.abort();
    },
  });
  return {rows, code, methods: writes.trim().split('\n').map(line => JSON.parse(line).method)};
}

test('CLI follows worker revisions, holds on a detour and drains at EOF', async () => {
  const {code, rows, methods} = await run('eof');
  expect(code).toBe(0);
  expect(methods).toEqual(['load', 'start', 'stop', 'shutdown']);
  expect(rows.filter(row => row.audioEndMs && row.phase).map(row => row.wordIndex)).toEqual([1, 5, 9]);
  expect(rows).toContainEqual(expect.objectContaining({phase: 'holding', wordIndex: 5}));
  expect(rows.at(-1)).toEqual({event: 'replay-ended', audioEndMs: 800, peakQueueMs: 40});
});

test('CLI cancels capture and ignores the event flushed during stop', async () => {
  const {code, rows, methods} = await run('abort');
  expect(code).toBe(0);
  expect(methods).toEqual(['load', 'start', 'stop', 'shutdown']);
  expect(rows.filter(row => row.audioEndMs).map(row => row.wordIndex)).toEqual([1, 5]);
});

test('benchmark waits for WAV EOF after the tracker reaches the last word', async () => {
  const {code, rows, methods} = await run('early', true);
  expect(code).toBe(0);
  expect(methods).toEqual(['load', 'start', 'stop', 'shutdown']);
  expect(rows).toContainEqual({event: 'replay-ended', audioEndMs: 800, peakQueueMs: 40});
  expect(rows.at(-1)).toMatchObject({phase: 'completed', wordIndex: 5});
});

test('benchmark releases the stop barrier on cancellation', async () => {
  const {code, methods} = await run('abort', true);
  expect(code).toBe(0);
  expect(methods).toEqual(['load', 'start', 'stop', 'shutdown']);
});

test('benchmark fails if replay overloads after the tracker reaches the last word', async () => {
  const {code, rows, methods} = await run('drain-error', true);
  expect(code).toBe(1);
  expect(methods).toEqual(['load', 'start', 'stop', 'shutdown']);
  expect(rows).toContainEqual({event: 'replay-error', error: 'overloaded'});
});
