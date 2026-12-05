import {normalizeSpeech} from '../domain/script/normalize';
import type {MatchToken, PreparedScript} from '../domain/script/types';
import {fillers} from '../domain/tracking/types';
import type {PauseTail, SpeechActivity} from '../shared/speech';

type Paragraph = {start: number; end: number; tokens: MatchToken[]};

function locateTail(tokens: readonly MatchToken[], text: string) {
  const heard = normalizeSpeech(text).filter(token => !fillers.has(token)).slice(-7);
  for (let length = heard.length; length >= 3; length--) {
    const suffix = heard.slice(-length);
    const matches = new Set<number>();
    for (let i = length - 1; i < tokens.length; i++) {
      const candidate = tokens.slice(i - length + 1, i + 1);
      if (new Set(candidate.map(token => token.wordIndex)).size >= 3 &&
          candidate.every((token, offset) => token.text === suffix[offset])) matches.add(tokens[i].wordIndex);
    }
    if (matches.size) return matches.size === 1 ? [...matches][0] : undefined;
  }
  return undefined;
}

export function createVoicePace() {
  const paragraphs: Paragraph[] = [];
  let paragraph = 0;
  let position = 0;
  let wpm = 150;
  let speaking = false;
  let held = false;
  let eligible = false;
  let pendingQuiet: number | undefined;
  let since = 0;

  function tick(now: number) {
    if (speaking && !held && paragraphs.length) {
      position = Math.min(paragraphs[paragraph].end, position + Math.max(0, now - since) * wpm / 60_000);
    }
    since = now;
  }

  return {
    load(script: PreparedScript) {
      for (const word of script.words) {
        paragraphs[word.paragraph] ??= {start: word.index, end: word.index, tokens: []};
        paragraphs[word.paragraph].end = word.index;
      }
      for (const token of script.tokens) paragraphs[script.words[token.wordIndex].paragraph].tokens.push(token);
    },
    tick,
    reset(now: number) {
      speaking = false;
      pendingQuiet = undefined;
      eligible = false;
      since = now;
    },
    activity(event: SpeechActivity, now: number) {
      tick(now);
      if (event.speaking) {
        eligible = !held;
        pendingQuiet = undefined;
      } else {
        pendingQuiet = speaking && eligible && !held ? event.audioEndMs : undefined;
      }
      speaking = event.speaking;
    },
    tail(event: PauseTail) {
      if (speaking || held || pendingQuiet !== event.quietAtMs) return;
      pendingQuiet = undefined;
      const target = locateTail(paragraphs[paragraph].tokens, event.text);
      if (target !== undefined) position = target;
    },
    adjust(value: unknown, now: number) {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 80 || value > 300) return;
      tick(now);
      wpm = value;
    },
    navigate(delta: unknown, now: number) {
      if (delta !== -1 && delta !== 1) return;
      const next = paragraph + delta;
      if (!paragraphs[next]) return;
      paragraph = next;
      position = paragraphs[next].start;
      since = now;
      pendingQuiet = undefined;
      // A burst that began in the previous paragraph cannot correct the new one.
      eligible = false;
    },
    toggleHold(now: number) {
      tick(now);
      held = !held;
      pendingQuiet = undefined;
      eligible = false;
    },
    snapshot() {
      const range = paragraphs[paragraph];
      return {wordIndex: Math.floor(position + 1e-9), paragraph, paragraphCount: paragraphs.length, wpm,
        held, speaking, atEnd: range !== undefined && position >= range.end};
    },
  };
}
