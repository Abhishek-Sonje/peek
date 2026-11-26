import {expect, test, vi} from 'vitest';
import {createSessionController} from '../../src/domain/session/controller';
import type {AcceptedSpeech, SpeechDecision} from '../../src/domain/session/types';
import {prepareScript} from '../../src/domain/script/prepare';
import type {ModelRef, SpeechError, SpeechPort, SpeechUpdate} from '../../src/shared/speech';
import {passage, u} from '../fixtures/tracking/cases';

const model: ModelRef = {
  id: 'fake', root: '', files: {encoder: '', decoder: '', joiner: '', tokens: ''}, runtime: 'sherpa-online-transducer',
};

function fixture(onAccepted?: (event: AcceptedSpeech) => void, onDecision?: (event: SpeechDecision) => void) {
  let update: (event: SpeechUpdate) => void;
  let error: (event: SpeechError) => void;
  let now = 0;
  let id = 0;
  const speech = {
    start: vi.fn(async (_: {runId: string; deviceId: string}) => {}),
    stop: vi.fn(async (run: string) => update(u(run, 'late', 10, 'carry the lantern slowly', true))),
    loadModel: vi.fn(async () => {}),
    listDevices: vi.fn(async () => []),
    close: vi.fn(async () => {}),
    onUpdate(fn: (event: SpeechUpdate) => void) {update = fn; return () => {};},
    onError(fn: (event: SpeechError) => void) {error = fn; return () => {};},
  } satisfies SpeechPort;
  const controller = createSessionController({speech, now: () => now, newId: () => String(++id), onAccepted, onDecision});
  return {speech, controller, send: (event: SpeechUpdate) => update(event), fault: (event: SpeechError) => error(event), clock: (ms: number) => { now = ms; }};
}

test('loads without capture, serializes Play, hides, reopens, and rejects flushed speech', async () => {
  const {controller, speech, send} = fixture();
  await controller.select(prepareScript('s', passage, 1));
  await controller.prepare(model);
  expect(speech.start).not.toHaveBeenCalled();
  const [started] = await Promise.all([controller.play('test'), controller.play('test')]);
  expect(speech.start).toHaveBeenCalledTimes(1);
  send(u(started.runId!, 'a', 1, 'today we open'));
  expect((await controller.summon()).phase).toBe('hidden');
  expect(speech.stop).toHaveBeenCalledWith(started.runId);
  send(u(started.runId!, 'a', 2, 'today we open the red door', true));
  expect(await controller.summon()).toMatchObject({phase: 'paused', wordIndex: 2, runId: null});
  const resumed = await controller.play('test');
  expect(resumed.runId).not.toBe(started.runId);
  expect(await controller.pause()).toMatchObject({phase: 'paused', wordIndex: 2, runId: null});
  await controller.play('test');
  expect((await controller.close()).phase).toBe('idle');
  expect(speech.stop).toHaveBeenCalledTimes(3);
});

test('seek while following restarts capture, and switching ignores late final speech', async () => {
  const {controller, speech, send} = fixture();
  await controller.select(prepareScript('s', passage, 1));
  await controller.prepare(model);
  const start = await controller.play('test');
  const seek = await controller.seekParagraph(1);
  expect(seek).toMatchObject({phase: 'following', wordIndex: 10});
  expect(seek.runId).not.toBe(start.runId);
  expect(speech.stop).toHaveBeenCalledWith(start.runId);
  await controller.select(prepareScript('new', 'Carry the lantern slowly.', 1));
  send(u(seek.runId!, 'a', 1, 'carry the lantern slowly', true));
  expect(controller.snapshot()).toMatchObject({phase: 'ready', wordIndex: 0, scriptId: 'new'});
  expect(await controller.restart()).toMatchObject({phase: 'paused', wordIndex: 0, runId: null});
});

test('failed load, empty scripts and device loss prevent unsafe capture', async () => {
  const {controller, speech, fault} = fixture();
  await controller.select(prepareScript('empty', '   ', 1));
  speech.loadModel.mockRejectedValueOnce(Error('load failed'));
  expect(await controller.prepare(model)).toMatchObject({phase: 'error', error: {code: 'model-invalid'}});
  await controller.prepare(model);
  await controller.play('test');
  expect(speech.start).not.toHaveBeenCalled();
  await controller.select(prepareScript('s', passage, 1));
  const started = await controller.play('test');
  fault({runId: started.runId!, code: 'device-unavailable', message: 'Removed'});
  expect(await controller.pause()).toMatchObject({phase: 'error', runId: null, error: {code: 'device-unavailable'}});
  expect(speech.stop).toHaveBeenCalledWith(started.runId);
});

test('silence near the end holds, and completion is published after stopping', async () => {
  const {controller, speech, send, clock} = fixture();
  await controller.select(prepareScript('s', 'Today we open the red door.', 1));
  await controller.prepare(model);
  const start = await controller.play('test');
  send(u(start.runId!, 'a', 1, 'today we open the red'));
  clock(20_000);
  controller.tick();
  expect(controller.snapshot()).toMatchObject({phase: 'following', wordIndex: 4});
  send(u(start.runId!, 'a', 2, 'today we open the red door', true));
  expect(controller.snapshot().phase).toBe('following');
  expect(await controller.pause()).toMatchObject({phase: 'completed', wordIndex: 5, runId: null});
  expect(speech.stop).toHaveBeenCalledWith(start.runId);
});

test('completion from a session being replaced cannot complete its successor', async () => {
  const {controller, send} = fixture();
  await controller.select(prepareScript('old', 'Today we open the red door.', 1));
  await controller.prepare(model);
  const start = await controller.play('test');
  const selecting = controller.select(prepareScript('new', passage, 1));
  send(u(start.runId!, 'a', 1, 'today we open the red door', true));
  await selecting;
  expect(await controller.pause()).toMatchObject({phase: 'ready', scriptId: 'new', wordIndex: 0});
});

test('an old run fault cannot overwrite a newer queued Play', async () => {
  const {controller, fault} = fixture();
  await controller.select(prepareScript('s', passage, 1));
  await controller.prepare(model);
  const started = await controller.play('test');
  void controller.pause();
  const resumed = controller.play('test');
  fault({runId: started.runId!, code: 'device-unavailable', message: 'Old run fault'});
  const newRun = (await resumed).runId;
  expect(newRun).not.toBe(started.runId);
  expect(await controller.play('test')).toMatchObject({phase: 'following', runId: newRun, error: null});
});

test('timestamps first confirmation even if it lands on the initial display word', async () => {
  const accepted = vi.fn();
  const {controller, clock, send} = fixture(accepted);
  await controller.select(prepareScript('s', "We're opening the red door.", 1));
  await controller.prepare(model);
  const {runId} = await controller.play('test');
  clock(314);
  send(u(runId!, 'a', 1, 'we are'));
  send(u(runId!, 'a', 2, 'we are'));
  expect(accepted).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({wordIndex: 0, receivedAtMs: 314}));
});

test('decision observer receives the accepted update and subsequent hold on the same clock', async () => {
  const onDecision = vi.fn();
  const {controller, send, clock} = fixture(undefined, onDecision);
  await controller.select(prepareScript('s', passage, 1));
  await controller.prepare(model);
  const {runId} = await controller.play('test');
  clock(101);
  send(u(runId!, 'a', 1, 'today we open'));
  clock(202);
  send(u(runId!, 'a', 2, 'unrelated words go elsewhere'));
  expect(onDecision).toHaveBeenNthCalledWith(1, expect.objectContaining({
    receivedAtMs: 101, accepted: true, result: expect.objectContaining({wordIndex: 2, reason: 'matched'}),
  }));
  expect(onDecision).toHaveBeenNthCalledWith(2, expect.objectContaining({
    receivedAtMs: 202, accepted: false, previous: expect.objectContaining({wordIndex: 2}),
    result: expect.objectContaining({wordIndex: 2, mode: 'holding', reason: 'uncertain'}),
  }));
});
