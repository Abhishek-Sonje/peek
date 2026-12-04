import {randomUUID} from 'node:crypto';
import {prepareScript} from '../domain/script/prepare';
import {createSessionController} from '../domain/session/controller';
import type {SessionSnapshot} from '../domain/session/types';
import type {ModelRef, SpeechPort} from '../shared/speech';
import {createReaderCue, isCueMode, type CueMode} from './readerCue';

type ReaderState = Pick<SessionSnapshot, 'phase' | 'wordIndex'> & {error?: string; cueWordIndex?: number | null};

export function createLiveReading(speech: SpeechPort, model: ModelRef, deviceId: string,
  publish: (state: ReaderState) => void, options: {cueExperiment?: boolean; now?: () => number} = {}) {
  const now = options.now ?? (() => performance.now());
  const cue = options.cueExperiment ? createReaderCue() : undefined;
  let cueMode: CueMode = 'current';
  let wordCount = 0;
  let lastCue: number | null | undefined;
  let pausing = false;
  const session = createSessionController({
    speech, now, newId: randomUUID,
    onDecision: cue && (({result, accepted, update, receivedAtMs}) => {
      if (result.mode !== 'following') cue.loseAlignment();
      else if (accepted && !pausing) cue.confirm(result.wordIndex, update.audioEndMs, receivedAtMs);
    }),
  });
  let snapshot: SessionSnapshot = session.snapshot();
  function send(force: boolean) {
    const {phase, wordIndex, error} = snapshot;
    const cueWordIndex = cue ? (!pausing && phase === 'following' ? cue.word(cueMode, wordCount, now()) : null) : undefined;
    if (force || cueWordIndex !== lastCue) {
      lastCue = cueWordIndex;
      publish({phase, wordIndex, error: error?.code, ...(cue && {cueWordIndex})});
    }
  }
  const unsubscribe = session.subscribe(next => {
    if (next.runId !== snapshot.runId) cue?.reset();
    snapshot = next;
    send(true);
  });
  const unsubscribeActivity = cue && speech.onActivity?.(event => {
    if (event.runId !== snapshot.runId || pausing) return;
    cue.activity(event.speaking, event.audioEndMs);
    send(false);
  });
  const timer = setInterval(() => {
    session.tick();
    if (cue) send(false);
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
      return {words, ...(cue && {cueExperiment: true})};
    },
    setCueMode(mode: unknown) {
      if (!cue || closing || !isCueMode(mode)) return;
      cueMode = mode;
      send(false);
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
      if (cue) send(false);
      await session.pause();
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
