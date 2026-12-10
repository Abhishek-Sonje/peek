import {normalizeSpeech} from '../domain/script/normalize';
import type {MatchToken, PreparedScript} from '../domain/script/types';
import {fillers} from '../domain/tracking/types';
import type {PauseTail, SpeechActivity} from '../shared/speech';

type Paragraph = {start: number; end: number; tokens: MatchToken[]};
export const minWpm = 80;
export const maxWpm = 300;
const wpmStep = 5;
const fallbackWordRadius = 6;

function matchingTailEnds(tokens: readonly MatchToken[], heard: readonly string[]) {
  for (let length = heard.length; length >= 3; length--) {
    const suffix = heard.slice(-length);
    const matches = new Set<number>();
    for (let i = length - 1; i < tokens.length; i++) {
      const candidate = tokens.slice(i - length + 1, i + 1);
      if (new Set(candidate.map(token => token.wordIndex)).size >= 3 &&
          candidate.every((token, offset) => token.text === suffix[offset])) matches.add(tokens[i].wordIndex);
    }
    if (matches.size) return matches;
  }
}

function locateTail(tokens: readonly MatchToken[], text: string, anchor: number) {
  const heard = normalizeSpeech(text).filter(token => !fillers.has(token)).slice(-8);
  const exact = matchingTailEnds(tokens, heard.slice(-7));
  if (exact) return exact.size === 1 ? [...exact][0] : undefined;

  const fallback = matchingTailEnds(tokens, heard.slice(0, -1));
  if (fallback?.size !== 1) return;
  const [target] = fallback;
  if (Math.abs(target - anchor) <= fallbackWordRadius) return target;
}

export function createVoicePace() {
  const paragraphs: Paragraph[] = [];
  const paragraphByWord: number[] = [];
  let position = 0;
  let wpm = 150;
  let speaking = false;
  let eligible = false;
  let pendingQuiet: number | undefined;
  let since = 0;
  let jumpCount = 0;

  const wordIndex = () => Math.floor(position + 1e-9);

  function tick(now: number) {
    if (speaking && paragraphByWord.length) {
      position = Math.min(paragraphByWord.length - 1, position + Math.max(0, now - since) * wpm / 60_000);
    }
    since = now;
  }

  function jump(target: unknown, now: number) {
    if (typeof target !== 'number' || !Number.isInteger(target) || paragraphByWord[target] === undefined) return;
    position = target;
    jumpCount++;
    since = now;
    pendingQuiet = undefined;
    // A speech burst that began before a manual jump cannot correct its destination.
    eligible = false;
  }

  function adjust(value: unknown, now: number) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < minWpm || value > maxWpm) return;
    tick(now);
    wpm = value;
  }

  function reset(now: number) {
    position = wordIndex();
    speaking = false;
    pendingQuiet = undefined;
    eligible = false;
    since = now;
  }

  return {
    load(script: PreparedScript, now = 0) {
      if (paragraphByWord.length) jumpCount++;
      paragraphs.length = 0;
      paragraphByWord.length = 0;
      position = 0;
      reset(now);
      for (const word of script.words) {
        paragraphByWord[word.index] = word.paragraph;
        paragraphs[word.paragraph] ??= {start: word.index, end: word.index, tokens: []};
        paragraphs[word.paragraph].end = word.index;
      }
      for (const token of script.tokens) paragraphs[script.words[token.wordIndex].paragraph].tokens.push(token);
    },
    tick,
    reset,
    activity(event: SpeechActivity, now: number) {
      tick(now);
      if (event.speaking) {
        eligible = true;
        pendingQuiet = undefined;
      } else {
        pendingQuiet = speaking && eligible ? event.audioEndMs : undefined;
      }
      speaking = event.speaking;
    },
    tail(event: PauseTail) {
      if (speaking || pendingQuiet !== event.quietAtMs) return;
      pendingQuiet = undefined;
      const anchor = wordIndex();
      const paragraph = paragraphByWord[anchor];
      const current = paragraphs[paragraph];
      const previous = paragraphs[paragraph - 1];
      const nearBoundary = previous && anchor - current.start < 2;
      const target = locateTail(nearBoundary ? [...previous.tokens, ...current.tokens] : current.tokens, event.text, anchor);
      if (target !== undefined && target !== anchor &&
          (target >= current.start || (nearBoundary && target === previous.end))) {
        position = target;
        jumpCount++;
      }
    },
    adjust,
    step(direction: unknown, now: number) {
      if (direction !== -1 && direction !== 1) return;
      adjust(Math.max(minWpm, Math.min(maxWpm, wpm + direction * wpmStep)), now);
    },
    navigate(delta: unknown, now: number) {
      if (delta !== -1 && delta !== 1) return;
      jump(paragraphs[paragraphByWord[wordIndex()] + delta]?.start, now);
    },
    jump,
    snapshot() {
      const index = wordIndex();
      return {wordIndex: index, paragraph: paragraphByWord[index] ?? 0, paragraphCount: paragraphs.length, wpm,
        speaking, atEnd: index === paragraphByWord.length - 1, position, sampledAt: since, jumpCount};
    },
  };
}
