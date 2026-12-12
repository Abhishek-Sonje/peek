import type {SpeechError, SpeechPort} from '../../shared/speech';
import {createTracker} from '../tracking/tracker';
import type {Tracker, TrackingResult} from '../tracking/types';
import type {AcceptedSpeech, SessionController, SessionSnapshot, SpeechDecision} from './types';

const idle: SessionSnapshot = {sessionId: null, scriptId: null, phase: 'idle', wordIndex: 0, runId: null, error: null};
const errorCodes = new Set(['model-invalid', 'vulkan-unavailable', 'runtime-unavailable', 'device-unavailable', 'permission-denied', 'overloaded', 'worker-exited']);

export function createSessionController(deps: {
  speech: SpeechPort;
  now: () => number;
  newId: () => string;
  onAccepted?: (event: AcceptedSpeech) => void;
  onDecision?: (event: SpeechDecision) => void;
}): SessionController {
  const {speech, now, newId} = deps;
  let state = idle;
  let tracker: Tracker | undefined;
  let playable = false;
  let modelLoaded = false;
  let deviceId: string | undefined;
  let run: string | null = null;
  let latestRun: string | null = null;
  const acceptedPositions = new Set<number>();
  let stopping: string | null = null;
  let drainingPause: string | null = null;
  let tail: Promise<unknown> = Promise.resolve();
  const listeners = new Set<(snapshot: SessionSnapshot) => void>();

  function snapshot() {
    return {...state, runId: run, ...(stopping && {captureStopping: true as const}),
      error: state.error && {...state.error}};
  }

  function notify() {
    for (const listener of listeners) listener(snapshot());
  }

  function publish(change: Partial<SessionSnapshot>) {
    state = {...state, ...change};
    notify();
  }

  function fail(cause: unknown, fallback: SpeechError['code'] = 'worker-exited') {
    const error = cause as Partial<SpeechError> | null;
    if (fallback === 'model-invalid' || error?.code === 'worker-exited') modelLoaded = false;
    publish({
      phase: 'error', error: error?.code && errorCodes.has(error.code) && typeof error.message === 'string'
        ? {code: error.code, message: error.message}
        : {code: fallback, message: cause instanceof Error ? cause.message : 'Speech operation failed'},
    });
  }

  function command(action: () => Promise<void>, fallback?: SpeechError['code']) {
    const next = tail.then(async () => {
      try { await action(); }
      catch (cause) { fail(cause, fallback); }
      return snapshot();
    });
    tail = next.catch(() => {});
    return next;
  }

  function retireRun() {
    if (run) stopping = run;
    run = null;
  }

  async function stop() {
    retireRun();
    if (stopping) {
      await speech.stop(stopping);
      stopping = null;
    }
  }

  async function start(device: string, mode?: 'voice-pace') {
    if (!tracker || !playable || !modelLoaded || run || state.phase === 'hidden' || state.phase === 'completed') return;
    await stop();
    deviceId = device;
    const id = newId();
    tracker.beginRun(id);
    latestRun = id;
    acceptedPositions.clear();
    run = id;
    publish({phase: 'following', error: null});
    try { await speech.start({runId: id, deviceId: device, ...(mode && {mode})}); }
    catch (cause) {
      if (run === id) run = null;
      throw cause;
    }
  }

  function apply(result: TrackingResult, accepted = false) {
    if (result.mode === 'completed') {
      const completedRun = run;
      retireRun();
      void command(async () => {
        if (stopping !== completedRun) return;
        await stop();
        publish({phase: 'completed', wordIndex: result.wordIndex});
      });
    } else if (accepted || result.wordIndex !== state.wordIndex || result.mode !== state.phase) {
      publish({phase: result.mode, wordIndex: result.wordIndex});
    }
  }

  speech.onUpdate(update => {
    const updateRun = run ?? drainingPause;
    if (!updateRun || update.runId !== updateRun || !tracker) return;
    const receivedAtMs = now();
    const previous = deps.onDecision && tracker.snapshot();
    const result = tracker.push(update, receivedAtMs);
    const accepted = (result.reason === 'matched' || result.reason === 'final-phrase') &&
      (result.wordIndex !== state.wordIndex || !acceptedPositions.has(result.wordIndex));
    if (accepted) {
      acceptedPositions.add(result.wordIndex);
      deps.onAccepted?.({update, receivedAtMs, wordIndex: result.wordIndex});
    }
    if (previous) deps.onDecision?.({update, receivedAtMs, previous, result: {...result}, accepted});
    if (drainingPause) {
      if (accepted) publish({wordIndex: result.wordIndex});
    } else apply(result, accepted);
  });

  speech.onError(error => {
    if (error.runId && error.runId !== run) return;
    if (!run && !state.sessionId) return;
    const failedRun = run;
    const sessionId = state.sessionId;
    retireRun();
    void command(async () => {
      if (state.sessionId !== sessionId) return;
      if (error.runId && error.code !== 'worker-exited' && latestRun !== failedRun) return;
      if (error.code === 'worker-exited') {
        run = null;
        stopping = null;
      }
      else await stop();
      fail(error);
    });
    if (error.code === 'overloaded' && failedRun) notify();
  });

  return {
    snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    tick() {
      if (!run || !tracker) return;
      const result = tracker.tick(now());
      if (result.mode === 'completed') apply(result);
    },
    select(script) {
      return command(async () => {
        await stop();
        tracker = createTracker(script);
        playable = script.tokens.length > 0;
        publish({sessionId: newId(), scriptId: script.id, phase: 'ready', wordIndex: 0, error: null});
      });
    },
    prepare(model) {
      return command(async () => {
        await stop();
        publish({phase: 'preparing', error: null});
        modelLoaded = false;
        await speech.loadModel(model);
        modelLoaded = true;
        publish({phase: tracker ? 'ready' : 'selecting'});
      }, 'model-invalid');
    },
    play: (device, mode) => command(() => start(device, mode)),
    pause(options) {
      return command(async () => {
        if (!run && !stopping) return;
        drainingPause = options?.drain ? run : null;
        try { await stop(); }
        finally { drainingPause = null; }
        publish({phase: 'paused'});
      });
    },
    seekParagraph(delta) {
      return command(async () => {
        if (!tracker) return;
        const resume = run ? deviceId : undefined;
        await stop();
        const {wordIndex} = tracker.seekParagraph(delta);
        publish({wordIndex, phase: state.phase === 'hidden' ? 'hidden' : 'paused', error: null});
        if (resume !== undefined) await start(resume);
      });
    },
    restart() {
      return command(async () => {
        if (!tracker) return;
        await stop();
        tracker.reset();
        publish({wordIndex: 0, phase: state.phase === 'hidden' ? 'hidden' : 'paused', error: null});
      });
    },
    summon() {
      return command(async () => {
        if (state.phase === 'hidden') {
          publish({phase: tracker ? 'paused' : 'selecting'});
        } else if (state.phase === 'idle') {
          publish({phase: 'selecting'});
        } else if (state.phase === 'completed') {
          tracker = undefined;
          playable = false;
          publish({...idle, phase: 'selecting'});
        } else {
          await stop();
          publish({phase: 'hidden'});
        }
      });
    },
    close() {
      return command(async () => {
        await stop();
        tracker = undefined;
        playable = false;
        publish(idle);
      });
    },
  };
}
