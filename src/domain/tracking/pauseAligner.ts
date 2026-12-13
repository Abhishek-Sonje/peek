import {normalizeSpeech} from '../script/normalize';
import type {PreparedScript} from '../script/types';
import {fillers} from './types';

const maxHeard = 10;
const wordsBehind = 40;
const wordsAhead = 25;
const gap = 0.9;
const extraWordCost = 1.2;
const laterExtraWordCost = 0.35;
const maxExtraWords = 6;
const mismatch = -0.8;
const distanceCost = 0.08;
const maxDistanceCost = 2;
const minEvidence = 2.5;
const farWords = 6;
const farEvidence = 4.5;
const minMargin = 0.6;

const common = new Set('a an the and or but of to in on at is are was were be it i we you he she they this that so for with as my our'.split(' '));

export type Candidate = {wordIndex: number; evidence: number; score: number};
export type PauseDecision = {
  target: number;
  reason: 'match' | 'no-speech-text' | 'weak' | 'weak-far' | 'ambiguous';
  candidates: Candidate[];
};

function soundKey(word: string) {
  const plain = word.replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/c(?=[eiy])/g, 's')
    .replace(/[cq]/g, 'k').replace(/z/g, 's').replace(/v/g, 'w').replace(/(.)\1+/g, '$1');
  return plain.slice(0, 1) + plain.slice(1).replace(/[aeiouyhw]/g, '');
}

function ratio(a: string, b: string) {
  let row = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1])));
    }
    row = next;
  }
  return 1 - row[b.length] / Math.max(a.length, b.length, 1);
}

function similarity(heard: string, expected: string) {
  if (heard === expected) return 1;
  if (heard.length < 3 || expected.length < 3 || /\d/.test(heard + expected)) return 0;
  const spelled = ratio(heard, expected);
  const [a, b] = [soundKey(heard), soundKey(expected)];
  // Two-letter sound keys match far too many unrelated words.
  return Math.min(a.length, b.length) < 3 ? spelled : Math.max(spelled, 0.9 * ratio(a, b));
}

function pair(heard: string, expected: string) {
  const alike = similarity(heard, expected);
  if (alike === 1) return common.has(expected) ? 1 : 2;
  return alike >= 0.6 ? 2 * alike - 0.6 : mismatch;
}

// Local alignment of the end of the transcript against the script near the estimated position.
export function alignPause(script: PreparedScript, estimate: number, text: string): PauseDecision {
  const heard = normalizeSpeech(text).filter(token => !fillers.has(token)).slice(-maxHeard);
  const at = Math.max(0, Math.min(script.words.length - 1, Math.round(estimate)));
  const fallback = (reason: PauseDecision['reason'], candidates: Candidate[] = []): PauseDecision =>
    ({target: at, reason, candidates});
  if (!heard.length) return fallback('no-speech-text');

  const tokens = script.tokens.filter(token => token.wordIndex >= at - wordsBehind && token.wordIndex <= at + wordsAhead);
  const rows = heard.length;
  const columns = tokens.length;
  const best = Array.from({length: rows + 1}, () => new Array<number>(columns + 1).fill(0));
  // Scores whose last step paired a heard word with this script word.
  const paired = Array.from({length: rows + 1}, () => new Array<number>(columns + 1).fill(-Infinity));
  for (let i = 1; i <= rows; i++) {
    for (let j = 1; j <= columns; j++) {
      const expected = tokens[j - 1].text;
      let diagonal = best[i - 1][j - 1] + pair(heard[i - 1], expected);
      // The recognizer may split one script word in two, or join two.
      if (i > 1 && similarity(heard[i - 2] + heard[i - 1], expected) >= 0.8) {
        diagonal = Math.max(diagonal, best[i - 2][j - 1] + 1.6);
      }
      if (j > 1 && similarity(heard[i - 1], tokens[j - 2].text + expected) >= 0.8) {
        diagonal = Math.max(diagonal, best[i - 1][j - 2] + 1.6);
      }
      paired[i][j] = diagonal;
      best[i][j] = Math.max(0, diagonal, best[i - 1][j] - gap, best[i][j - 1] - gap);
    }
  }

  // If the last two words are in the script, they were not an aside and must not be skipped.
  const endingInScript = rows > 1 && tokens.some((token, i) =>
    i > 0 && token.text === heard[rows - 1] && tokens[i - 1].text === heard[rows - 2]);
  const skippable = Math.min(endingInScript ? 1 : maxExtraWords, rows - 1);
  const byWord = new Map<number, Candidate>();
  for (let j = 1; j <= columns; j++) {
    const {wordIndex} = tokens[j - 1];
    // The transcript may end with words that are not in the script.
    let evidence = paired[rows][j];
    for (let extra = 1; extra <= skippable; extra++) {
      evidence = Math.max(evidence, paired[rows - extra][j] - extraWordCost - (extra - 1) * laterExtraWordCost);
    }
    const score = evidence - Math.min(maxDistanceCost, distanceCost * Math.abs(wordIndex - at));
    const existing = byWord.get(wordIndex);
    if (!existing || existing.score < score) byWord.set(wordIndex, {wordIndex, evidence, score});
  }
  const ranked = [...byWord.values()].sort((a, b) => b.score - a.score);
  const candidates = ranked.slice(0, 4);
  const winner = ranked[0];
  if (!winner || winner.evidence < minEvidence) return fallback('weak', candidates);
  if (Math.abs(winner.wordIndex - at) > farWords && winner.evidence < farEvidence) return fallback('weak-far', candidates);
  // Neighbouring words share most of their evidence, so only a separate place makes it ambiguous.
  const rival = ranked.find(row => Math.abs(row.wordIndex - winner.wordIndex) > 2);
  if (rival && winner.score - rival.score < minMargin) return fallback('ambiguous', candidates);
  return {target: winner.wordIndex, reason: 'match', candidates};
}
