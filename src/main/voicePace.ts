import {normalizeSpeech} from '../domain/script/normalize';
import type {MatchToken, PreparedScript} from '../domain/script/types';
import {fillers} from '../domain/tracking/types';
import type {PauseTail, SpeechActivity} from '../shared/speech';

type Paragraph = {start: number; end: number; tokens: MatchToken[]};
export const minWpm = 80;
export const maxWpm = 300;
const wpmStep = 5;
const fallbackWordRadius = 6;
const maxTailWords = 7;

function matchesSuffix(candidate: readonly MatchToken[], suffix: readonly string[], minWords: number) {
  return candidate.every((token, offset) => token.text === suffix[offset]) &&
    new Set(candidate.map(token => token.wordIndex)).size >= minWords;
}

function matchTailEnd(tokens: readonly MatchToken[], heard: readonly string[], firstEnd = 0) {
  for (let length = heard.length; length >= 3; length--) {
    const suffix = heard.slice(-length);
    const matches = new Map<number, number>();
    for (let i = Math.max(length - 1, firstEnd); i < tokens.length; i++) {
      const candidate = tokens.slice(i - length + 1, i + 1);
      if (matchesSuffix(candidate, suffix, 3)) matches.set(tokens[i].wordIndex, i);
    }
    if (matches.size) {
      if (matches.size !== 1) return {wordIndex: undefined, length};
      const [wordIndex, end] = matches.entries().next().value!;
      const prefixLength = heard.length - length;
      const start = end - length + 1;
      // Two preceding words can contradict a bare three-word match.
      if (length === 3 && prefixLength >= 2 && start >= 2 &&
          tokens[start - 2].wordIndex !== tokens[start - 1].wordIndex &&
          tokens[start - 2].text !== heard[prefixLength - 2] &&
          tokens[start - 1].text !== heard[prefixLength - 1]) return {wordIndex: undefined, length};
      return {wordIndex, length};
    }
  }
}

function matchParagraphEnding({tokens, end}: Paragraph, heard: readonly string[]) {
  if (tokens.at(-1)?.wordIndex !== end) return;
  for (let length = Math.min(heard.length, tokens.length); length >= 5; length--) {
    const suffix = heard.slice(-length);
    if (matchesSuffix(tokens.slice(-length), suffix, 5)) return suffix;
  }
}

function locateTail(tokens: readonly MatchToken[], text: string, anchor: number, previous?: Paragraph) {
  const normalized = normalizeSpeech(text);
  if (previous) {
    const suffix = normalized.slice(-maxTailWords);
    const ending = matchParagraphEnding(previous, suffix);
    if (ending) {
      // Matches can start before the boundary, but must end in the current paragraph.
      const prefix = previous.tokens.slice(-(maxTailWords - 1));
      const current = matchTailEnd([...prefix, ...tokens], suffix, prefix.length);
      if (current && current.length > ending.length) return current.wordIndex;
      if (current?.length === ending.length) return;
      // The whole suffix must identify a single landing in the previous paragraph.
      if (matchTailEnd(previous.tokens, ending)?.wordIndex === previous.end) return previous.end;
      return;
    }
  }
  const heard = normalized.filter(token => !fillers.has(token)).slice(-(maxTailWords + 1));
  const exact = matchTailEnd(tokens, heard.slice(-maxTailWords));
  if (exact) return exact.wordIndex;

  const fallback = matchTailEnd(tokens, heard.slice(0, -1))?.wordIndex;
  if (typeof fallback === 'number' && Math.abs(fallback - anchor) <= fallbackWordRadius) return fallback;
}

export function createVoicePace(crossParagraphRewind = process.env.PEEK_CROSS_PARAGRAPH_REWIND === '1') {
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

  function reset(now: number, preservePosition = false) {
    if (preservePosition) tick(now);
    else position = wordIndex();
    speaking = false;
    pendingQuiet = undefined;
    eligible = false;
    since = now;
  }

  return {
    load(script: PreparedScript, now = 0, initialPosition = 0) {
      if (paragraphByWord.length) jumpCount++;
      paragraphs.length = 0;
      paragraphByWord.length = 0;
      position = 0;
      reset(now);
      position = initialPosition;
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
      const rewindDistance = previous ? anchor - previous.end : 0;
      const rewind = crossParagraphRewind && rewindDistance >= 3 && rewindDistance <= 8;
      const tokens = nearBoundary ? [...previous.tokens, ...current.tokens] : current.tokens;
      const target = locateTail(tokens, event.text, anchor, rewind ? previous : undefined);
      if (target !== undefined && target !== anchor &&
          (target >= current.start || ((nearBoundary || rewind) && target === previous.end))) {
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
