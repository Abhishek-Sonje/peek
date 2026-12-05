import {randomUUID} from 'node:crypto';
import {prepareScript} from '../domain/script/prepare';
import {createSessionController} from '../domain/session/controller';
import type {SessionSnapshot} from '../domain/session/types';
import type {ModelRef, SpeechPort} from '../shared/speech';
import {createReaderCue, isCueMode, type CueMode} from './readerCue';
import {createSlidingHighlight} from './slidingHighlight';

type ReaderState = Pick<SessionSnapshot, 'phase' | 'wordIndex'> & {
  error?: string;
  cueWordIndex?: number | null;
  displayWordIndex?: number;
  positionConfirmed?: boolean;
  holdPhrase?: boolean;
};

export function createLiveReading(speech: SpeechPort, model: ModelRef, deviceId: string,
  publish: (state: ReaderState) => void,
  options: {cueExperiment?: boolean; slidingExperiment?: boolean; phraseExperiment?: boolean; now?: () => number} = {}) {
  const now = options.now ?? (() => performance.now());
  const cue = options.cueExperiment ? createReaderCue() : undefined;
  const slider = options.slidingExperiment ? createSlidingHighlight() : undefined;
  const {phraseExperiment} = options;
  let showPhrase = Boolean(phraseExperiment);
  let positionConfirmed = false;
  let showSliding = Boolean(slider);
  let cueMode: CueMode = 'current';
  let wordCount = 0;
  let lastCue: number | null | undefined;
  let lastDisplay: number | undefined;
  let pausing = false;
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
    const displayWordIndex = slider && phase !== 'completed' && phase !== 'error' ? slider.word(wordCount, now()) : wordIndex;
    if (force || cueWordIndex !== lastCue || (showSliding && displayWordIndex !== lastDisplay)) {
      lastCue = cueWordIndex;
      lastDisplay = displayWordIndex;
      publish({phase, wordIndex, error: error?.code, ...(cue && {cueWordIndex}),
        ...(showSliding && {displayWordIndex}), ...(phraseExperiment && {positionConfirmed, holdPhrase: pausing})});
    }
  }
  const unsubscribe = session.subscribe(next => {
    if (next.runId !== snapshot.runId) {
      cue?.reset();
      if (next.runId) slider?.reset(next.wordIndex);
    }
    snapshot = next;
    send(true);
  });
  const unsubscribeActivity = (cue || slider) && speech.onActivity?.(event => {
    if (event.runId !== snapshot.runId || pausing) return;
    cue?.activity(event.speaking, event.audioEndMs);
    slider?.activity(event.speaking, event.audioEndMs, now());
    send(false);
  });
  const timer = setInterval(() => {
    session.tick();
    if (cue || slider) send(false);
  }, 25);
  let selected = false;
  let closing: Promise<void> | undefined;

  return {
    async load(source: unknown) {
      if (closing || selected) return {error: 'A script is already open.'};
      if (typeof source !== 'string' || source.length > 24000) {
        return {error: 'Paste a script of 24,000 characters or fewer.'};
      }
      const script = prepareScript('live-reading', source, 1);
      if (!script.tokens.length) return {error: 'Paste a script with words to read.'};
      selected = true;
      wordCount = script.words.length;
      const words = script.words.map(({start, end, paragraph}, index) => ({
        text: source.slice(start, end),
        startsParagraph: paragraph !== script.words[index - 1]?.paragraph,
      }));
      await session.select(script);
      if (!closing) await session.prepare(model);
      return {words, ...(cue && {cueExperiment: true}), ...(slider && {slidingExperiment: true}),
        ...(phraseExperiment && {phraseExperiment: true})};
    },
    setCueMode(mode: unknown) {
      if (closing) return;
      if (phraseExperiment && (mode === 'current' || mode === 'phrase')) {
        showPhrase = mode === 'phrase';
      } else if (slider && (mode === 'current' || mode === 'sliding')) {
        showSliding = mode === 'sliding';
        send(true);
      } else if (cue && isCueMode(mode)) {
        cueMode = mode;
        send(false);
      }
    },
    async start() {
      if (closing) return;
      pausing = false;
      await session.play(deviceId);
    },
    async pause() {
      if (closing) return;
      pausing = true;
      cue?.reset();
      slider?.freeze(now());
      if (phraseExperiment) send(true);
      else if (cue || slider) send(false);
      await session.pause(showSliding || showPhrase ? {drain: true} : undefined);
    },
    close() {
      closing ??= (async () => {
        clearInterval(timer);
        unsubscribe();
        unsubscribeActivity?.();
        try { await session.close(); }
        finally { await speech.close(); }
      })();
      return closing;
    },
  };
}
