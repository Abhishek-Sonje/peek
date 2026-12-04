import {expect, test, vi} from 'vitest';
import {createLiveReading} from '../../src/main/liveReading';
import type {ModelRef, SpeechPort, SpeechUpdate} from '../../src/shared/speech';
import {passage, u} from '../fixtures/tracking/cases';

const model: ModelRef = {id: 'test', runtime: 'parakeet-vulkan-live', modelFile: '', deviceName: 'test'};

function barrier() {
  let release!: () => void;
  const reached = new Promise<void>(resolve => {release = resolve;});
  return {reached, release};
}

test('live reading starts explicitly, releases input on Pause and Close, and discards retired speech', async () => {
  let update: (event: SpeechUpdate) => void = () => {};
  let activeRun: string | undefined;
  const stopped: string[] = [];
  const publish = vi.fn();
  let stopEntered = barrier();
  let permitRelease = barrier();
  const speech: SpeechPort = {
    async loadModel() {},
    async listDevices() {return [];},
    async start({runId}) {
      expect(activeRun).toBeUndefined();
      activeRun = runId;
    },
    async stop(runId) {
      expect(activeRun).toBe(runId);
      stopEntered.release();
      await permitRelease.reached;
      activeRun = undefined;
      stopped.push(runId);
      update(u(runId, 'a', 2, 'today we open the red door', true));
    },
    onUpdate(listener) {update = listener; return () => {};},
    onError() {return () => {};},
    close: vi.fn(async () => {expect(activeRun).toBeUndefined();}),
  };
  const reader = createLiveReading(speech, model, 'default', publish);

  try {
    expect(await reader.load('...')).toHaveProperty('error');
    expect(await reader.load(passage)).toHaveProperty('words');
    expect(activeRun).toBeUndefined();
    await reader.start();
    const firstRun = activeRun!;
    expect(firstRun).toBeDefined();
    update(u(firstRun, 'a', 1, 'today we open'));
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({phase: 'following', wordIndex: 2}));

    const pausing = reader.pause();
    await stopEntered.reached;
    update(u(firstRun, 'a', 2, 'today we open the red door', true));
    expect(activeRun).toBe(firstRun);
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({phase: 'following', wordIndex: 2}));
    permitRelease.release();
    await pausing;
    expect(activeRun).toBeUndefined();
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({phase: 'paused', wordIndex: 2}));

    await reader.start();
    const nextRun = activeRun!;
    expect(nextRun).toBeDefined();
    expect(nextRun).not.toBe(firstRun);
    update(u(firstRun, 'a', 3, 'today we open the red door', true));
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({phase: 'following', wordIndex: 2}));

    stopEntered = barrier();
    permitRelease = barrier();
    const closing = reader.close();
    expect(reader.close()).toBe(closing);
    await stopEntered.reached;
    update(u(nextRun, 'a', 1, 'today we open the red door', true));
    expect(speech.close).not.toHaveBeenCalled();
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({phase: 'following', wordIndex: 2}));
    permitRelease.release();
    await closing;
    expect(stopped).toEqual([firstRun, nextRun]);
    expect(speech.close).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({phase: 'following', wordIndex: 2}));
  } finally {
    permitRelease.release();
    await reader.close();
  }
});
