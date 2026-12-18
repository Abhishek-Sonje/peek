import {randomUUID} from 'node:crypto';
import {lexicalTokens} from '../domain/script/normalize';
import {prepareScript} from '../domain/script/prepare';
import type {PreparedScript} from '../domain/script/types';
import {createSessionController} from '../domain/session/controller';
import type {SessionSnapshot} from '../domain/session/types';
import type {ModelRef, SpeechPort} from '../shared/speech';
import {createPauseTrace} from './pauseTrace';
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
  micRetry?: 'available' | 'stop-failed';
  micShortcut?: 'pending' | 'available' | 'unavailable';
};

function isMicRetryError(code: string | undefined) {
  return code === 'permission-denied' || code === 'device-unavailable' || code === 'overloaded';
}

function micRetryStatus({phase, captureStopping, error}: SessionSnapshot): ReaderState['micRetry'] {
  if (phase !== 'error' || error?.code === 'worker-exited') return;
  if (captureStopping) return 'stop-failed';
  if (isMicRetryError(error?.code)) return 'available';
}

function uniqueWindow(words: readonly string[], phrase: readonly string[]) {
  let match: number | undefined;
  for (let start = 0; start <= words.length - phrase.length; start++) {
    if (!phrase.every((word, offset) => words[start + offset] === word)) continue;
    if (match !== undefined) return;
    match = start;
  }
  return match;
}

function mapEditedWord(before: PreparedScript, after: PreparedScript, held: number) {
  const keys = (script: PreparedScript) => script.words.map(({start, end}) => {
    const word = script.source.slice(start, end);
    return lexicalTokens(word).join(' ') || word;
  });
  const oldWords = keys(before);
  const newWords = keys(after);
  if (oldWords.length === newWords.length && oldWords.every((word, index) => word === newWords[index])) return held;

  // Prefer the longest unchanged local context that occurs once in each version.
  for (let length = 5; length >= 2; length--) {
    let target: number | undefined;
    for (let left = Math.max(0, length - 3); left <= Math.min(2, length - 1); left++) {
      const start = held - left;
      if (start < 0 || start + length > oldWords.length) continue;
      const phrase = oldWords.slice(start, start + length);
      if (uniqueWindow(oldWords, phrase) !== start) continue;
      const match = uniqueWindow(newWords, phrase);
      if (match === undefined) continue;
      if (target !== undefined && target !== match + left) return;
      target = match + left;
    }
    if (target !== undefined) return target;
  }
}

export function createLiveReading(speech: SpeechPort, model: ModelRef, deviceId: string,
  publish: (state: ReaderState) => void,
  options: {cueExperiment?: boolean; slidingExperiment?: boolean; phraseExperiment?: boolean;
    voicePaceExperiment?: boolean; alignedPause?: boolean; currentDevice?: () => string; now?: () => number} = {}) {
  const now = options.now ?? (() => performance.now());
  const cue = options.cueExperiment ? createReaderCue() : undefined;
  const slider = options.slidingExperiment ? createSlidingHighlight() : undefined;
  const {phraseExperiment} = options;
  const voicePace = options.voicePaceExperiment ? createVoicePace(options.alignedPause) : undefined;
  const trace = voicePace ? createPauseTrace(process.env.PEEK_TRACE_DIR) : undefined;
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
      pace.jumpCount !== lastPace.jumpCount || pace.correctionCount !== lastPace.correctionCount);
    if (force || cueWordIndex !== lastCue || (showSliding && displayWordIndex !== lastDisplay) || paceChanged) {
      lastCue = cueWordIndex;
      lastDisplay = displayWordIndex;
      lastPace = pace;
      publish({phase, wordIndex, error: error?.code, ...(cue && {cueWordIndex}),
        ...((showSliding || pace) && {displayWordIndex}),
        ...(pace && {pace: {...pace, sampledAt: performance.timeOrigin + pace.sampledAt}}),
        ...(voicePace && {mic: snapshot.captureStopping && phase !== 'error' ? 'stopping' :
          micTransition ?? (snapshot.runId ? 'on' : 'off'), micRetry: micRetryStatus(snapshot), micShortcut}),
        ...(phraseExperiment && {positionConfirmed, holdPhrase: pausing})});
    }
  }
  const unsubscribe = session.subscribe(next => {
    if (next.error?.code === 'worker-exited') modelReady = false;
    if (next.runId !== snapshot.runId) {
      cue?.reset();
      voicePace?.reset(now(), next.captureStopping || isMicRetryError(next.error?.code) ||
        isMicRetryError(snapshot.error?.code));
      if (next.runId) slider?.reset(next.wordIndex);
    }
    snapshot = next;
    send(true);
  });
  const unsubscribeActivity = (cue || slider || voicePace) && speech.onActivity?.(event => {
    if (event.runId !== snapshot.runId || pausing) return;
    cue?.activity(event.speaking, event.audioEndMs);
    slider?.activity(event.speaking, event.audioEndMs, now());
    const quiet = showVoicePace ? voicePace?.activity(event, now()) : undefined;
    if (quiet && script) {
      trace?.({type: 'quiet', runId: event.runId, quietAtMs: event.audioEndMs, ...quiet, source: script.source});
    }
    send(false);
  });
  const unsubscribeTail = voicePace && speech.onPauseTail?.(event => {
    if (showVoicePace && !pausing && event.runId === snapshot.runId) {
      voicePace.tail(event);
      trace?.({type: 'tail', runId: event.runId, quietAtMs: event.quietAtMs, text: event.text,
        displayed: voicePace.snapshot().wordIndex});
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

  async function selectScript(prepared: PreparedScript, position = 0) {
    selectingScript = true;
    try {
      if (snapshot.runId) {
        await pause();
        if (snapshot.error || closing) return false;
      }
      const next = await session.select(prepared);
      if (next.phase !== 'ready' || closing) return false;
      script = prepared;
      voicePace?.load(prepared, now(), position);
      wordCount = prepared.words.length;
      if (!modelReady) modelReady = (await session.prepare(model)).phase === 'ready';
      else send(true);
      return !closing;
    } finally {
      selectingScript = false;
    }
  }

  return {
    async load(source: unknown, replace: boolean | 'resume-edit' = false) {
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
      const held = replace === 'resume-edit' && voicePace?.snapshot();
      const mappedWord = held && script ? mapEditedWord(script, prepared, held.wordIndex) : undefined;
      const position = held && mappedWord !== undefined
        ? Math.min(prepared.words.length - 1, mappedWord + Math.max(0, held.position - held.wordIndex)) : 0;
      if (!await selectScript(prepared, position)) return {error: 'Could not load the script. Try again.'};
      editingScript = false;
      return {words, ...(held && {restartedAfterEdit: mappedWord === undefined}),
        ...(cue && {cueExperiment: true}), ...(slider && {slidingExperiment: true}),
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
      if (session.snapshot().captureStopping) await session.pause();
      else if (snapshot.runId) await pause();
    },
    toggleMicrophone() {
      if (!voicePace || micTransition || closing || editingScript || selectingScript) return;
      const current = session.snapshot();
      if (current.captureStopping) return;
      if (current.phase === 'following' || current.phase === 'holding') return pause();
      if (current.phase === 'ready' || current.phase === 'paused' || micRetryStatus(current) === 'available') return start();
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
