import {canonicalize, lexicalTokens} from './normalize';
import type {DisplayWord, MatchToken, PreparedScript} from './types';

export function prepareScript(id: string, source: string, version: number): PreparedScript {
  const words: DisplayWord[] = [];
  const tokens: MatchToken[] = [];
  let paragraph = 0;
  let sentence = 0;
  let previousEnd = 0;
  let sentenceEnded = false;
  let paragraphTokens: MatchToken[] = [];
  for (const match of source.matchAll(/\S+/gu)) {
    const start = match.index;
    const end = start + match[0].length;
    const boundary = words.length > 0 && /(?:\r\n|\r(?!\n)|\n)[^\S\r\n]*(?:\r\n|\r|\n)/u.test(source.slice(previousEnd, start));
    if (boundary) {
      paragraph++;
      for (const token of canonicalize(paragraphTokens)) tokens.push(token);
      paragraphTokens = [];
    }
    if (boundary || sentenceEnded) sentence++;
    const index = words.length;
    words.push(Object.freeze({index, start, end, paragraph, sentence}));
    for (const text of lexicalTokens(match[0])) paragraphTokens.push({text, wordIndex: index});
    previousEnd = end;
    sentenceEnded = /[.!?]["'”’\])}]*$/u.test(match[0]);
    if (sentenceEnded) {
      for (const token of canonicalize(paragraphTokens)) tokens.push(token);
      paragraphTokens = [];
    }
  }
  for (const token of canonicalize(paragraphTokens)) tokens.push(token);
  return Object.freeze({id, source, version, words: Object.freeze(words), tokens: Object.freeze(tokens.map(token => Object.freeze(token)))});
}
