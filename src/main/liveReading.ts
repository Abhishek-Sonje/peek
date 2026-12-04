import {randomUUID} from 'node:crypto';
import {prepareScript} from '../domain/script/prepare';
import {createSessionController} from '../domain/session/controller';
import type {SessionSnapshot} from '../domain/session/types';
import type {ModelRef, SpeechPort} from '../shared/speech';

type ReaderState = Pick<SessionSnapshot, 'phase' | 'wordIndex'> & {error?: string};

export function createLiveReading(speech: SpeechPort, model: ModelRef, deviceId: string,
  publish: (state: ReaderState) => void) {
  const session = createSessionController({speech, now: () => performance.now(), newId: randomUUID});
  const unsubscribe = session.subscribe(({phase, wordIndex, error}) => publish({phase, wordIndex, error: error?.code}));
  const timer = setInterval(() => session.tick(), 25);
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
      const words = script.words.map(({start, end, paragraph}, index) => ({
        text: source.slice(start, end),
        startsParagraph: paragraph !== script.words[index - 1]?.paragraph,
      }));
      await session.select(script);
      if (!closing) await session.prepare(model);
      return {words};
    },
    async start() {
      if (!closing) await session.play(deviceId);
    },
    async pause() {
      if (!closing) await session.pause();
    },
    close() {
      closing ??= (async () => {
        clearInterval(timer);
        unsubscribe();
        try { await session.close(); }
        finally { await speech.close(); }
      })();
      return closing;
    },
  };
}
