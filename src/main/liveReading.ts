import {randomUUID} from 'node:crypto';
import {prepareScript} from '../domain/script/prepare';
import type {PreparedScript} from '../domain/script/types';
import {createSessionController} from '../domain/session/controller';
import type {SessionSnapshot} from '../domain/session/types';
import type {ModelRef, SpeechPort} from '../shared/speech';
import {createReaderCue, isCueMode, type CueMode} from './readerCue';
import {createSlidingHighlight} from './slidingHighlight';
import {createVoicePace} from './voicePace';

export type ReaderState = Pick<SessionSnapshot, 'phase' | 'wordIndex'> & {
  error?: string;
  cueWordIndex?: number | null;
  displayWordIndex?: number;
  positionConfirmed?: boolean;
  holdPhrase?: boolean;
  pace?: ReturnType<ReturnType<typeof createVoicePace>['snapshot']>;
  mic?: 'off' | 'starting' | 'on' | 'stopping';
  micShortcut?: 'pending' | 'available' | 'unavailable';
};

function isMicRetryError(code: string | undefined) {
  return code === 'permission-denied' || code === 'device-unavailable';
}

export function createLiveReading(speech: SpeechPort, model: ModelRef, deviceId: string,
  publish: (state: ReaderState) => void,
  options: {cueExperiment?: boolean; slidingExperiment?: boolean; phraseExperiment?: boolean;
    voicePaceExperiment?: boolean; currentDevice?: () => string; now?: () => number} = {}) {
  const now = options.now ?? (() => performance.now());
  const cue = options.cueExperiment ? createReaderCue() : undefined;
  const slider = options.slidingExperiment ? createSlidingHighlight() : undefined;
  const {phraseExperiment} = options;
  const voicePace = options.voicePaceExperiment ? createVoicePace() : undefined;
  let showVoicePace = Boolean(voicePace);
  let micTransition: 'starting' | 'stopping' | undefined;
  let micTask: Promise<unknown> | undefined;
  let micShortcut: ReaderState['micShortcut'] = 'pending';
  let script: PreparedScript | undefined;
  let showPhrase = Boolean(phraseExperiment);
  let positionConfirmed = false;
  let showSliding = Boolean(slider);
  let cueMode: CueMode = 'current';
  let wordCount = 0;
  let lastCue: number | null | undefined;
  let lastDisplay: number | undefined;
  let lastPace: ReaderState['pace'];
  let pausing = false;
  let modelReady = false;
  let editingScript = false;
  let selectingScript = false;
  const session = createSessionController({
    speech, now, newId: randomUUID,
    onAccepted: phraseExperiment ? () => { positionConfirmed = true; } : undefined,
    onDecision: cue || slider ? ({result, accepted, update, receivedAtMs}) => {
      if (result.mode !== 'following') cue?.loseAlignment();
      else if (accepted && !pausing) cue?.confirm(result.wordIndex, update.audioEndMs, receivedAtMs);
      if (result.mode === 'holding') slider?.loseAlignment();
      else if (accepted) slider?.confirm(result.wordIndex, update.audioEndMs, receivedAtMs);
    } : undefined,
  });
  let snapshot: SessionSnapshot = session.snapshot();
  function send(force: boolean) {
    const {phase, wordIndex, error} = snapshot;
    const cueWordIndex = cue ? (!pausing && phase === 'following' ? cue.word(cueMode, wordCount, now()) : null) : undefined;
    const pace = showVoicePace ? voicePace?.snapshot() : undefined;
    const displayWordIndex = pace?.wordIndex ??
      (slider && phase !== 'completed' && phase !== 'error' ? slider.word(wordCount, now()) : wordIndex);
    const paceChanged = pace && (!lastPace || pace.wordIndex !== lastPace.wordIndex || pace.paragraph !== lastPace.paragraph ||
      pace.speaking !== lastPace.speaking || pace.wpm !== lastPace.wpm || pace.atEnd !== lastPace.atEnd ||
      pace.jumpCount !== lastPace.jumpCount);
    if (force || cueWordIndex !== lastCue || (showSliding && displayWordIndex !== lastDisplay) || paceChanged) {
      lastCue = cueWordIndex;
      lastDisplay = displayWordIndex;
      lastPace = pace;
      publish({phase, wordIndex, error: error?.code, ...(cue && {cueWordIndex}),
        ...((showSliding || pace) && {displayWordIndex}),
        ...(pace && {pace: {...pace, sampledAt: performance.timeOrigin + pace.sampledAt}}),
        ...(voicePace && {mic: micTransition ?? (snapshot.runId ? 'on' : 'off'), micShortcut}),
        ...(phraseExperiment && {positionConfirmed, holdPhrase: pausing})});
    }
  }
  const unsubscribe = session.subscribe(next => {
    if (next.error?.code === 'worker-exited') modelReady = false;
    if (next.runId !== snapshot.runId) {
      cue?.reset();
      voicePace?.reset(now(), isMicRetryError(next.error?.code) || isMicRetryError(snapshot.error?.code));
      if (next.runId) slider?.reset(next.wordIndex);
    }
    snapshot = next;
    send(true);
  });
  const unsubscribeActivity = (cue || slider || voicePace) && speech.onActivity?.(event => {
    if (event.runId !== snapshot.runId || pausing) return;
    cue?.activity(event.speaking, event.audioEndMs);
    slider?.activity(event.speaking, event.audioEndMs, now());
    if (showVoicePace) voicePace?.activity(event, now());
    send(false);
  });
  const unsubscribeTail = voicePace && speech.onPauseTail?.(event => {
    if (showVoicePace && !pausing && event.runId === snapshot.runId) {
      voicePace.tail(event);
      send(false);
    }
  });
  const timer = setInterval(() => {
    session.tick();
    if (showVoicePace) voicePace?.tick(now());
    if (cue || slider || showVoicePace) send(false);
  }, 25);
  let closing: Promise<void> | undefined;

  function changeMic(transition: 'starting' | 'stopping', change: () => Promise<unknown>) {
    if (closing || micTransition) return;
    if (!voicePace) return change();
    micTransition = transition;
    send(true);
    micTask = Promise.resolve().then(change).finally(() => {
      micTransition = undefined;
      micTask = undefined;
      if (!closing) send(true);
    });
    return micTask;
  }

  const start = () => changeMic('starting', () => {
    pausing = false;
    return session.play(options.currentDevice?.() ?? deviceId, showVoicePace ? 'voice-pace' : undefined);
  });
  const pause = () => changeMic('stopping', () => {
    pausing = true;
    voicePace?.reset(now());
    cue?.reset();
    slider?.freeze(now());
    if (phraseExperiment || showVoicePace) send(true);
    else if (cue || slider) send(false);
    return session.pause(showSliding || showPhrase ? {drain: true} : undefined);
  });

  async function selectScript(prepared: PreparedScript) {
    selectingScript = true;
    try {
      if (snapshot.runId) {
        await pause();
        if (snapshot.error || closing) return false;
      }
      const next = await session.select(prepared);
      if (next.phase !== 'ready' || closing) return false;
      script = prepared;
      voicePace?.load(prepared, now());
      wordCount = prepared.words.length;
      if (!modelReady) modelReady = (await session.prepare(model)).phase === 'ready';
      else send(true);
      return !closing;
    } finally {
      selectingScript = false;
    }
  }

  return {
    async load(source: unknown, replace = false) {
      if (closing || selectingScript || micTransition || (script && !editingScript && !(voicePace && replace))) return {error: 'A script is already open.'};
      if (typeof source !== 'string' || source.length > 24000) {
        return {error: 'Paste a script of 24,000 characters or fewer.'};
      }
      const prepared = prepareScript('live-reading', source, 1);
      if (!prepared.tokens.length) return {error: 'Paste a script with words to read.'};
      const words = prepared.words.map(({start, end, paragraph}, index) => ({
        text: source.slice(start, end),
        startsParagraph: paragraph !== prepared.words[index - 1]?.paragraph,
      }));
      if (!await selectScript(prepared)) return {error: 'Could not load the script. Try again.'};
      editingScript = false;
      return {words, ...(cue && {cueExperiment: true}), ...(slider && {slidingExperiment: true}),
        ...(phraseExperiment && {phraseExperiment: true}), ...(voicePace && {voicePaceExperiment: true})};
    },
    async editScript() {
      if (!voicePace || closing || micTransition || selectingScript || editingScript) return false;
      editingScript = true;
      if (snapshot.runId) {
        await pause();
        if (snapshot.error || closing) {
          editingScript = false;
          return false;
        }
      }
      return true;
    },
    cancelEdit() {
      if (!editingScript || selectingScript || closing) return false;
      editingScript = false;
      return true;
    },
    restartScript() {
      if (!voicePace || !script || closing || micTransition || selectingScript || editingScript) return;
      return selectScript(script);
    },
    setCueMode(mode: unknown) {
      if (closing) return;
      if (voicePace && (mode === 'current' || mode === 'voice-pace')) {
        if (snapshot.runId || micTransition || editingScript || selectingScript || !script) return;
        showVoicePace = mode === 'voice-pace';
        if (snapshot.phase === 'completed' && showVoicePace) return session.select(script);
        send(true);
      } else if (phraseExperiment && (mode === 'current' || mode === 'phrase')) {
        showPhrase = mode === 'phrase';
      } else if (slider && (mode === 'current' || mode === 'sliding')) {
        showSliding = mode === 'sliding';
        send(true);
      } else if (cue && isCueMode(mode)) {
        cueMode = mode;
        send(false);
      }
    },
    start() {
      if (!editingScript && !selectingScript) return start();
    },
    pause,
    async pauseForHide() {
      // A hide or surface switch must win even if capture is still opening.
      while (micTask) await micTask;
      if (snapshot.runId) await pause();
    },
    toggleMicrophone() {
      if (!voicePace || micTransition || closing || editingScript || selectingScript) return;
      if (snapshot.phase === 'following' || snapshot.phase === 'holding') return pause();
      if (snapshot.phase === 'ready' || snapshot.phase === 'paused' || isMicRetryError(snapshot.error?.code)) return start();
    },
    setMicShortcut(status: 'available' | 'unavailable') {
      micShortcut = status;
      if (voicePace && !closing) send(true);
    },
    controlVoicePace(command: string, value: unknown) {
      if (!showVoicePace || !voicePace || !script || closing || editingScript || selectingScript) return;
      if (command === 'pace-wpm') voicePace.adjust(value, now());
      if (command === 'pace-step') voicePace.step(value, now());
      if (command === 'pace-paragraph') voicePace.navigate(value, now());
      if (command === 'pace-line') voicePace.jump(value, now());
      send(false);
    },
    close() {
      closing ??= (async () => {
        clearInterval(timer);
        unsubscribe();
        unsubscribeActivity?.();
        unsubscribeTail?.();
        try { await session.close(); }
        finally { await speech.close(); }
      })();
      return closing;
    },
  };
}
