import {expect, test, vi} from 'vitest';
import {createLiveReading, type ReaderState} from '../../src/main/liveReading';
import type {ModelRef, PauseTail, SpeechActivity, SpeechError, SpeechPort, SpeechUpdate} from '../../src/shared/speech';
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

test('Pause immediately clears the cue and resume waits for fresh speech and alignment', async () => {
  let activity!: (event: SpeechActivity) => void;
  let update!: (event: SpeechUpdate) => void;
  let runId = '';
  let at = 600;
  const stopEntered = barrier();
  const releaseStop = barrier();
  const publish = vi.fn();
  const speech: SpeechPort = {
    async loadModel() {}, async listDevices() {return [];},
    async start(input) {runId = input.runId;},
    async stop() {stopEntered.release(); await releaseStop.reached;},
    async close() {},
    onUpdate(fn) {update = fn; return () => {};},
    onError() {return () => {};},
    onActivity(fn) {activity = fn; return () => {};},
  };
  const reader = createLiveReading(speech, model, 'default', publish, {cueExperiment: true, now: () => at});
  try {
    await reader.load(passage);
    reader.setCueMode('two');
    await reader.start();
    const firstRun = runId;
    activity({runId, speaking: true, audioEndMs: 0});
    update(u(runId, 'a', 1, 'today we open'));
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({wordIndex: 2, cueWordIndex: 4}));
    const pause = reader.pause();
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({wordIndex: 2, cueWordIndex: null}));
    await stopEntered.reached;
    activity({runId, speaking: true, audioEndMs: 150});
    update(u(runId, 'a', 2, 'today we open the red door'));
    releaseStop.release();
    await pause;
    await reader.start();
    activity({runId: firstRun, speaking: true, audioEndMs: 0});
    update(u(runId, 'a', 1, 'today we open the red'));
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({wordIndex: 4, cueWordIndex: null}));
    activity({runId, speaking: true, audioEndMs: 100});
    at = 1000;
    update(u(runId, 'a', 2, 'today we open the red door'));
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({wordIndex: 5, cueWordIndex: 7}));
  } finally {
    releaseStop.release();
    await reader.close();
  }
});

test('sliding Pause freezes immediately, accepts one draining correction, and ignores activity and later updates', async () => {
  let activity!: (event: SpeechActivity) => void;
  let update!: (event: SpeechUpdate) => void;
  let runId = '';
  let at = 0;
  const stopEntered = barrier();
  const releaseStop = barrier();
  const publish = vi.fn();
  const speech: SpeechPort = {
    async loadModel() {}, async listDevices() {return [];},
    async start(input) {runId = input.runId;},
    async stop() {stopEntered.release(); await releaseStop.reached;},
    async close() {},
    onUpdate(fn) {update = fn; return () => {};},
    onError() {return () => {};},
    onActivity(fn) {activity = fn; return () => {};},
  };
  const reader = createLiveReading(speech, model, 'default', publish, {slidingExperiment: true, now: () => at});
  const confirm = (revision: number, text: string) => {
    at = 450 + revision * 200;
    update({...u(runId, 'a', revision, text), audioEndMs: revision * 200});
  };
  try {
    await reader.load(passage);
    await reader.start();
    activity({runId, speaking: true, audioEndMs: 0});
    confirm(1, 'today we');
    confirm(2, 'today we open');
    confirm(3, 'today we open the');
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({wordIndex: 3, displayWordIndex: 4}));
    const pausing = reader.pause();
    await stopEntered.reached;
    activity({runId, speaking: true, audioEndMs: 660});
    confirm(4, 'today we open the red door');
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({wordIndex: 5, displayWordIndex: 5}));
    confirm(5, 'today we open the red door carry');
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({wordIndex: 6, displayWordIndex: 5}));
    releaseStop.release();
    await pausing;
    confirm(6, 'today we open the red door carry the');
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({phase: 'paused', wordIndex: 6, displayWordIndex: 5}));
    reader.setCueMode('current');
    expect(publish.mock.lastCall?.[0]).not.toHaveProperty('displayWordIndex');
  } finally {
    releaseStop.release();
    await reader.close();
  }
});

test('phrase mode waits for tracker confirmation, holds on mismatch and drains a pending match on Pause', async () => {
  let update!: (event: SpeechUpdate) => void;
  let runId = '';
  const stopEntered = barrier();
  const releaseStop = barrier();
  const publish = vi.fn();
  const speech: SpeechPort = {
    async loadModel() {}, async listDevices() {return [];},
    async start(input) {runId = input.runId;},
    async stop() {stopEntered.release(); await releaseStop.reached;},
    async close() {},
    onUpdate(fn) {update = fn; return () => {};},
    onError() {return () => {};},
  };
  const reader = createLiveReading(speech, model, 'default', publish, {phraseExperiment: true});
  try {
    expect(await reader.load(passage)).toHaveProperty('phraseExperiment', true);
    expect(runId).toBe('');
    await reader.start();
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({wordIndex: 0, positionConfirmed: false}));
    update(u(runId, 'a', 1, 'today we open'));
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({wordIndex: 2, positionConfirmed: true, holdPhrase: false}));
    update(u(runId, 'a', 2, 'today we open purple giraffes'));
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({phase: 'holding', wordIndex: 2}));
    const stopping = reader.pause();
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({wordIndex: 2, holdPhrase: true}));
    await stopEntered.reached;
    update(u(runId, 'a', 3, 'today we open the red', true));
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({wordIndex: 4, holdPhrase: true}));
    releaseStop.release();
    await stopping;
    update(u(runId, 'b', 1, 'today we open the red door', true));
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({phase: 'paused', wordIndex: 4, holdPhrase: true}));
  } finally {
    releaseStop.release();
    await reader.close();
  }
});

test('Voice Pace preserves the selected word through live speed steps and mic toggles', async () => {
  const opening = barrier();
  const closeEntered = barrier();
  const allowClose = barrier();
  const publish = vi.fn();
  let activity!: (event: SpeechActivity) => void;
  let runId = '';
  const speech: SpeechPort = {
    async loadModel() {}, async listDevices() {return [];},
    start: vi.fn(({runId: id}) => {runId = id; return opening.reached;}),
    stop: vi.fn(async () => { closeEntered.release(); await allowClose.reached; }),
    async close() {},
    onUpdate() {return () => {};},
    onActivity(fn) {activity = fn; return () => {};},
    onError() {return () => {};},
  };
  const reader = createLiveReading(speech, model, 'default', publish, {voicePaceExperiment: true, now: () => 0});
  try {
    await reader.load(passage);
    reader.controlVoicePace('pace-line', 3);
    reader.controlVoicePace('pace-step', 1);
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({mic: 'off', phase: 'ready', displayWordIndex: 3,
      pace: expect.objectContaining({wpm: 155})}));
    const starting = reader.toggleMicrophone();
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({mic: 'starting', displayWordIndex: 3}));
    expect(reader.toggleMicrophone()).toBeUndefined();
    opening.release();
    await starting;
    expect(speech.start).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({mic: 'on', displayWordIndex: 3}));
    reader.controlVoicePace('pace-step', -1);
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({mic: 'on', displayWordIndex: 3,
      pace: expect.objectContaining({wpm: 150, speaking: false})}));
    activity({runId, speaking: true, audioEndMs: 0});
    reader.controlVoicePace('pace-step', 1);
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({mic: 'on', displayWordIndex: 3,
      pace: expect.objectContaining({wpm: 155, speaking: true})}));
    expect(speech.stop).not.toHaveBeenCalled();
    const stopping = reader.toggleMicrophone();
    await closeEntered.reached;
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({mic: 'stopping', displayWordIndex: 3}));
    expect(reader.toggleMicrophone()).toBeUndefined();
    allowClose.release();
    await stopping;
    expect(speech.stop).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({mic: 'off', phase: 'paused', displayWordIndex: 3}));
    reader.controlVoicePace('pace-step', 1);
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({mic: 'off', phase: 'paused', displayWordIndex: 3,
      pace: expect.objectContaining({wpm: 160})}));
    expect(speech.start).toHaveBeenCalledTimes(1);
    await reader.toggleMicrophone();
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({mic: 'on', displayWordIndex: 3,
      pace: expect.objectContaining({wpm: 160})}));
  } finally {
    opening.release();
    allowClose.release();
    await reader.close();
  }
});

test.each(['permission-denied', 'device-unavailable'] as const)(
  'Voice Pace retries %s from the held position on the configured mic',
  async code => {
    let runId = '';
    let now = 0;
    let available = code !== 'permission-denied';
    let activity!: (event: SpeechActivity) => void;
    let fail!: (error: SpeechError) => void;
    let signalFailure!: () => void;
    const failed = new Promise<void>(resolve => {signalFailure = resolve;});
    const publish = vi.fn((state: ReaderState) => {
      if (state.phase === 'error' && state.mic === 'off') signalFailure();
    });
    const speech: SpeechPort = {
      loadModel: vi.fn(async () => {}),
      listDevices: vi.fn(async () => []),
      start: vi.fn(async input => {
        if (!available) throw {code, message: 'Input unavailable'};
        runId = input.runId;
      }),
      stop: vi.fn(async id => {expect(id).toBe(runId); runId = '';}),
      close: vi.fn(async () => {expect(runId).toBe('');}),
      onUpdate() {return () => {};},
      onActivity(fn) {activity = fn; return () => {};},
      onError(fn) {fail = fn; return () => {};},
    };
    const reader = createLiveReading(speech, model, 'default', publish, {
      voicePaceExperiment: true, currentDevice: () => 'selected-mic', now: () => now,
    });

    try {
      await reader.load(passage);
      reader.controlVoicePace('pace-line', 2);
      await reader.toggleMicrophone();
      if (available) {
        activity({runId, speaking: true, audioEndMs: 100});
        now = 230;
        fail({code, message: 'Input disconnected', runId});
        available = false;
      }
      await failed;
      expect(runId).toBe('');
      const position = code === 'device-unavailable' ? 2.575 : 2;
      expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({
        error: code, mic: 'off', displayWordIndex: 2,
        pace: expect.objectContaining({position, speaking: false}),
      }));

      available = true;
      expect(speech.start).toHaveBeenCalledTimes(1);
      await reader.toggleMicrophone();
      expect(speech.start).toHaveBeenCalledTimes(2);
      expect(speech.start).toHaveBeenLastCalledWith(expect.objectContaining({deviceId: 'selected-mic'}));
      expect(speech.loadModel).toHaveBeenCalledTimes(1);
      expect(speech.listDevices).not.toHaveBeenCalled();
      expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({
        error: undefined, mic: 'on', displayWordIndex: 2,
        pace: expect.objectContaining({position, speaking: false}),
      }));

      await reader.toggleMicrophone();
      expect(runId).toBe('');
      await reader.toggleMicrophone();
      expect(runId).not.toBe('');
      await reader.close();
      expect(speech.close).toHaveBeenCalledTimes(1);
    } finally {
      await reader.close();
    }
  },
);

test.each([
  {name: 'acknowledged stop', error: 'overloaded', micRetry: 'available'},
  {name: 'acknowledged stop after a pending start', error: 'overloaded', micRetry: 'available', pendingStart: true},
  {name: 'rejected stop', error: 'device-unavailable', micRetry: 'stop-failed'},
  {name: 'worker exit', error: 'worker-exited', micRetry: undefined},
] as const)(
  'Voice Pace handles overload with $name',
  async ({error, micRetry, pendingStart}) => {
    const startEntered = barrier();
    const allowStart = barrier();
    const stopEntered = barrier();
    const allowStop = barrier();
    let fail!: (event: SpeechError) => void;
    let activity!: (event: SpeechActivity) => void;
    let runId = '';
    let now = 0;
    const publish = vi.fn();
    const speech: SpeechPort = {
      loadModel: vi.fn(async () => {}),
      async listDevices() {return [];},
      start: vi.fn(async input => {
        runId = input.runId;
        startEntered.release();
        if (pendingStart) await allowStart.reached;
      }),
      stop: vi.fn(async () => {
        stopEntered.release();
        await allowStop.reached;
        if (error === 'device-unavailable') throw {code: error, message: 'Wrong active run'};
        if (error === 'worker-exited') {
          const error = {code: 'worker-exited', message: 'Worker exited while stopping'} as const;
          fail(error);
          throw error;
        }
      }),
      async close() {},
      onUpdate() {return () => {};},
      onActivity(fn) {activity = fn; return () => {};},
      onError(fn) {fail = fn; return () => {};},
    };
    const reader = createLiveReading(speech, model, 'default', publish, {
      voicePaceExperiment: true, now: () => now,
    });
    try {
      await reader.load(passage);
      reader.controlVoicePace('pace-line', 2);
      const starting = reader.toggleMicrophone();
      await startEntered.reached;
      if (!pendingStart) await starting;
      const firstRun = runId;
      activity({runId, speaking: true, audioEndMs: 100});
      now = 230;
      fail({code: 'overloaded', message: 'Speech worker fell behind', runId});
      expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({
        mic: 'stopping', micRetry: undefined, pace: expect.objectContaining({position: 2.575, speaking: false}),
      }));
      if (pendingStart) expect(speech.stop).not.toHaveBeenCalled();
      expect(reader.toggleMicrophone()).toBeUndefined();
      expect(speech.start).toHaveBeenCalledOnce();

      now = 800;
      allowStart.release();
      await starting;
      await stopEntered.reached;
      expect(speech.stop).toHaveBeenCalledExactlyOnceWith(firstRun);
      allowStop.release();
      await vi.waitFor(() => expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({
        error, micRetry, mic: 'off', pace: expect.objectContaining({position: 2.575, speaking: false}),
      })));
      expect(speech.start).toHaveBeenCalledOnce();
      if (micRetry !== 'available') {
        expect(reader.toggleMicrophone()).toBeUndefined();
        expect(speech.start).toHaveBeenCalledOnce();
      } else {
        await reader.toggleMicrophone();
        expect(speech.start).toHaveBeenCalledTimes(2);
        expect(runId).not.toBe(firstRun);
        expect(speech.loadModel).toHaveBeenCalledOnce();
        expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({
          error: undefined, mic: 'on', pace: expect.objectContaining({position: 2.575, speaking: false}),
        }));
      }
    } finally {
      allowStart.release();
      allowStop.release();
      await reader.close();
    }
  },
);

test.each(['model-invalid', 'worker-exited'] as const)('Voice Pace does not retry %s as a mic error', async code => {
  const speech: SpeechPort = {
    async loadModel() {if (code === 'model-invalid') throw {code, message: 'Missing model'};},
    async listDevices() {return [];},
    start: vi.fn(async () => {throw {code, message: 'Worker terminated'};}),
    async stop() {},
    async close() {},
    onUpdate() {return () => {};},
    onError() {return () => {};},
  };
  const publish = vi.fn();
  const reader = createLiveReading(speech, model, 'default', publish, {voicePaceExperiment: true});
  try {
    await reader.load(passage);
    await reader.toggleMicrophone();
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({error: code, mic: 'off'}));
    expect(reader.toggleMicrophone()).toBeUndefined();
    expect(speech.start).toHaveBeenCalledTimes(code === 'worker-exited' ? 1 : 0);
  } finally {
    await reader.close();
  }
});


test('Voice Pace rejects a previous run’s pause result during a new pause', async () => {
  let activity!: (event: SpeechActivity) => void;
  let tail!: (event: PauseTail) => void;
  let runId = '';
  let now = 0;
  const publish = vi.fn();
  const speech: SpeechPort = {
    async loadModel() {}, async listDevices() {return [];},
    async start(input) {runId = input.runId;},
    async stop() {},
    async close() {},
    onUpdate() {return () => {};},
    onError() {return () => {};},
    onActivity(fn) {activity = fn; return () => {};},
    onPauseTail(fn) {tail = fn; return () => {};},
  };
  const reader = createLiveReading(speech, model, 'default', publish, {voicePaceExperiment: true, now: () => now});
  try {
    await reader.load('Today we open the red door and walk through.');
    await reader.start();
    const previousRun = runId;
    await reader.pause();
    await reader.start();
    expect(runId).not.toBe(previousRun);
    activity({runId, speaking: true, audioEndMs: 100});
    now = 400;
    activity({runId, speaking: false, audioEndMs: 500});

    publish.mockClear();
    const result = {quietAtMs: 500, text: 'we open the red door'};
    tail({runId: previousRun, ...result});
    expect(publish).not.toHaveBeenCalled();
    tail({runId, ...result});
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({
      displayWordIndex: 5,
      pace: expect.objectContaining({jumpCount: 1}),
    }));
  } finally {
    await reader.close();
  }
});


test('hiding Voice Pace while start is pending releases the microphone when start completes', async () => {
  const startEntered = barrier();
  const permitStart = barrier();
  const publish = vi.fn();
  const stop = vi.fn(async () => {});
  const speech: SpeechPort = {
    async loadModel() {},
    async listDevices() {return [];},
    async start() {
      startEntered.release();
      await permitStart.reached;
    },
    stop,
    async close() {},
    onUpdate() {return () => {};},
    onError() {return () => {};},
  };
  const reader = createLiveReading(speech, model, 'default', publish, {voicePaceExperiment: true});
  try {
    await reader.load(passage);
    const starting = reader.start();
    await startEntered.reached;
    const hiding = reader.pauseForHide();
    expect(stop).not.toHaveBeenCalled();
    permitStart.release();
    await Promise.all([starting, hiding]);
    expect(stop).toHaveBeenCalledOnce();
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({phase: 'paused', mic: 'off'}));
  } finally {
    permitStart.release();
    await reader.close();
  }
});

test('Voice Pace can restart or replace a script without reopening the mic or model', async () => {
  const publish = vi.fn();
  const start = vi.fn(async () => {});
  const stop = vi.fn(async () => {});
  const loadModel = vi.fn(async () => {});
  const speech: SpeechPort = {
    start, stop, loadModel,
    async listDevices() {return [];},
    async close() {},
    onUpdate() {return () => {};},
    onError() {return () => {};},
  };
  const reader = createLiveReading(speech, model, 'default', publish, {voicePaceExperiment: true});
  try {
    await reader.load(passage);
    reader.controlVoicePace('pace-wpm', 165);
    reader.controlVoicePace('pace-line', 3);
    await reader.start();
    expect(await reader.restartScript()).toBe(true);
    expect(stop).toHaveBeenCalledOnce();
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({phase: 'ready', mic: 'off',
      pace: expect.objectContaining({position: 0, wpm: 165, speaking: false})}));

    reader.controlVoicePace('pace-line', 3);
    await reader.start();
    expect(await reader.editScript()).toBe(true);
    expect(stop).toHaveBeenCalledTimes(2);
    expect(reader.toggleMicrophone()).toBeUndefined();
    expect(reader.start()).toBeUndefined();
    expect(await reader.load('...')).toHaveProperty('error');
    expect(reader.cancelEdit()).toBe(true);
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({phase: 'paused', mic: 'off',
      pace: expect.objectContaining({position: 3})}));

    expect(await reader.editScript()).toBe(true);
    expect(await reader.load('Hello again.')).toHaveProperty('words', [
      {text: 'Hello', startsParagraph: true},
      {text: 'again.', startsParagraph: false},
    ]);
    reader.controlVoicePace('pace-line', 3);
    reader.controlVoicePace('pace-paragraph', 1);
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({phase: 'ready', mic: 'off',
      pace: expect.objectContaining({position: 0, paragraphCount: 1, wpm: 165})}));
    expect(start).toHaveBeenCalledTimes(2);
    expect(loadModel).toHaveBeenCalledOnce();
    await reader.toggleMicrophone();
    expect(start).toHaveBeenCalledTimes(3);
  } finally {
    await reader.close();
  }
});
