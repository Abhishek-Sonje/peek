import type {PreparedScript} from '../script/types';
import {fillers, type MatchDecision, type TrackerConfig} from './types';

const MAX_CONTEXT = 12;
const MAX_ANCHORS = 64;
type Anchor = {token: number; paragraph: number};
const indexes = new WeakMap<PreparedScript, Map<string, Anchor[]>>();

function indexFor(script: PreparedScript) {
  const existing = indexes.get(script);
  if (existing) return existing;
  const postings = new Map<string, Anchor[]>();
  script.tokens.forEach(({text, wordIndex}, token) => {
    if (!postings.has(text)) postings.set(text, []);
    postings.get(text)!.push({token, paragraph: script.words[wordIndex].paragraph});
  });
  indexes.set(script, postings);
  return postings;
}

function lowerBound(anchors: Anchor[], paragraph: number): number {
  let lo = 0;
  let hi = anchors.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (anchors[mid].paragraph < paragraph) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

type Cell = {cost: number; matched: number};

function align(heard: string[], expected: string[]): {score: number; matched: number} {
  // A free reference prefix lets the hypothesis begin anywhere inside this anchor's window.
  let row: Cell[] = expected.map(() => ({cost: 0, matched: 0}));
  row.push({cost: 0, matched: 0});
  for (let i = 0; i < heard.length - 1; i++) {
    const next = [{cost: (i + 1) * 0.85, matched: 0}];
    for (let j = 0; j < expected.length - 1; j++) {
      const equal = heard[i] === expected[j];
      const diagonal = row[j];
      const insertion = row[j + 1];
      const deletion = next[j];
      let best = {cost: diagonal.cost + (equal ? 0 : 1), matched: diagonal.matched + Number(equal)};
      for (const gap of [insertion, deletion]) {
        if (gap.cost + 0.85 < best.cost) best = {cost: gap.cost + 0.85, matched: gap.matched};
      }
      next.push(best);
    }
    row = next;
  }
  const {cost, matched} = row[expected.length - 1];
  return {score: 1 - cost / heard.length, matched: matched + 1};
}

export function matchSpeech(script: PreparedScript, cursor: number, tokens: string[], config: TrackerConfig): MatchDecision {
  const hold: MatchDecision = {kind: 'hold', wordIndex: cursor, score: 0, matched: 0, margin: 0};
  const heard = tokens.filter(token => !fillers.has(token)).slice(-MAX_CONTEXT);
  const word = script.words[cursor];
  if (!word || heard.length < 2) return hold;
  const anchors = indexFor(script).get(heard.at(-1)!);
  if (!anchors) return hold;
  const firstParagraph = word.paragraph - config.backParagraphs;
  const start = lowerBound(anchors, firstParagraph);
  const end = lowerBound(anchors, word.paragraph + config.forwardParagraphs + 1);
  // If the anchor is this common, more specific evidence is needed.
  if (end - start > MAX_ANCHORS) return hold;

  const candidates = new Map<number, {wordIndex: number; score: number; matched: number}>();
  for (const {token} of anchors.slice(start, end)) {
    const wordIndex = script.tokens[token].wordIndex;
    const expected = script.tokens.slice(Math.max(0, token - MAX_CONTEXT - 2), token + 1)
      .filter(part => script.words[part.wordIndex].paragraph >= firstParagraph)
      .map(part => part.text);
    const evidence = align(heard, expected);
    if (evidence.matched < 2) continue;
    const existing = candidates.get(wordIndex);
    if (!existing || existing.score < evidence.score) candidates.set(wordIndex, {wordIndex, ...evidence});
  }
  const [best, runnerUp] = [...candidates.values()].sort((a, b) => b.score - a.score);
  if (!best) return hold;
  const margin = best.score - (runnerUp?.score ?? 0);
  const continuation = best.wordIndex >= cursor && best.wordIndex - cursor <= 3;
  const accepted = best.score >= config.minScore && margin > 0 &&
    (continuation || (best.matched >= config.jumpMatches && margin >= config.jumpMargin));
  return accepted ? {kind: 'advance', ...best, margin} : {...hold, score: best.score, matched: best.matched, margin};
}

export function prepareAnchors(script: PreparedScript): void {
  indexFor(script);
}
