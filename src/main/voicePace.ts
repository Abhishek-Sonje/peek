import {normalizeSpeech} from '../domain/script/normalize';
import type {MatchToken, PreparedScript} from '../domain/script/types';
import {alignPause} from '../domain/tracking/pauseAligner';
import {fillers} from '../domain/tracking/types';
import type {PauseTail, SpeechActivity} from '../shared/speech';

type Paragraph = {start: number; end: number; tokens: MatchToken[]};
export const minWpm = 80;
export const maxWpm = 300;
const wpmStep = 5;
const fallbackWordRadius = 6;
// Quiet is reported later than speech onset is, so the highlight runs about this long past the last word.
const overrunMs = 480;

function matchTailEnd(tokens: readonly MatchToken[], heard: readonly string[]) {
  for (let length = heard.length; length >= 3; length--) {
    const suffix = heard.slice(-length);
    const matches = new Map<number, number>();
    for (let i = length - 1; i < tokens.length; i++) {
      const candidate = tokens.slice(i - length + 1, i + 1);
      if (new Set(candidate.map(token => token.wordIndex)).size >= 3 &&
          candidate.every((token, offset) => token.text === suffix[offset])) matches.set(tokens[i].wordIndex, i);
    }
    if (matches.size) {
      if (matches.size !== 1) return null;
      const [wordIndex, end] = matches.entries().next().value!;
      const prefixLength = heard.length - length;
      const start = end - length + 1;
      // Two preceding words can contradict a bare three-word match.
      if (length === 3 && prefixLength >= 2 && start >= 2 &&
          tokens[start - 2].wordIndex !== tokens[start - 1].wordIndex &&
          tokens[start - 2].text !== heard[prefixLength - 2] &&
          tokens[start - 1].text !== heard[prefixLength - 1]) return null;
      return wordIndex;
    }
  }
}

function locateTail(tokens: readonly MatchToken[], text: string, anchor: number) {
  const heard = normalizeSpeech(text).filter(token => !fillers.has(token)).slice(-8);
  const exact = matchTailEnd(tokens, heard.slice(-7));
  if (exact !== undefined) return exact ?? undefined;

  const fallback = matchTailEnd(tokens, heard.slice(0, -1));
  if (typeof fallback === 'number' && Math.abs(fallback - anchor) <= fallbackWordRadius) return fallback;
}

export function createVoicePace(alignedPause = false) {
  let script: PreparedScript | undefined;
  let burstStart = 0;
  const paragraphs: Paragraph[] = [];
  const paragraphByWord: number[] = [];
  let position = 0;
  let wpm = 150;
  let speaking = false;
  let eligible = false;
  let pendingQuiet: number | undefined;
  let since = 0;
  let jumpCount = 0;
  let correctionCount = 0;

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
    load(next: PreparedScript, now = 0, initialPosition = 0) {
      script = next;
      if (paragraphByWord.length) jumpCount++;
      paragraphs.length = 0;
      paragraphByWord.length = 0;
      position = 0;
      reset(now);
      position = initialPosition;
      for (const word of next.words) {
        paragraphByWord[word.index] = word.paragraph;
        paragraphs[word.paragraph] ??= {start: word.index, end: word.index, tokens: []};
        paragraphs[word.paragraph].end = word.index;
      }
      for (const token of next.tokens) paragraphs[next.words[token.wordIndex].paragraph].tokens.push(token);
    },
    tick,
    reset,
    activity(event: SpeechActivity, now: number) {
      tick(now);
      let quiet: {frozen: number; burstStart: number; wpm: number} | undefined;
      if (event.speaking) {
        if (!speaking) burstStart = position;
        eligible = true;
        pendingQuiet = undefined;
      } else {
        pendingQuiet = speaking && eligible ? event.audioEndMs : undefined;
        if (pendingQuiet !== undefined) {
          quiet = {frozen: position, burstStart, wpm};
          if (alignedPause) {
            const previous = position;
            const before = wordIndex();
            position = Math.max(burstStart, position - overrunMs * wpm / 60_000);
            if (position !== previous) correctionCount++;
            if (wordIndex() !== before) jumpCount++;
          }
        }
      }
      speaking = event.speaking;
      return quiet;
    },
    tail(event: PauseTail) {
      if (speaking || pendingQuiet !== event.quietAtMs) return;
      pendingQuiet = undefined;
      const anchor = wordIndex();
      if (alignedPause && script) {
        const decision = alignPause(script, position, event.text);
        if (decision.reason === 'match' && decision.target !== anchor) {
          position = decision.target;
          jumpCount++;
          correctionCount++;
        }
        return;
      }
      const paragraph = paragraphByWord[anchor];
      const current = paragraphs[paragraph];
      const previous = paragraphs[paragraph - 1];
      const nearBoundary = previous && anchor - current.start < 2;
      const target = locateTail(nearBoundary ? [...previous.tokens, ...current.tokens] : current.tokens, event.text, anchor);
      if (target !== undefined && target !== anchor &&
          (target >= current.start || (nearBoundary && target === previous.end))) {
        position = target;
        jumpCount++;
        correctionCount++;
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
        speaking, atEnd: index === paragraphByWord.length - 1, position, sampledAt: since, jumpCount, correctionCount};
    },
  };
}
