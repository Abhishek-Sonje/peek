import type {MatchToken} from './types';

const contractions: Record<string, string> = {
  "i'm": "i am", "it's": "it is", "that's": "that is", "what's": "what is",
  "who's": "who is", "there's": "there is", "here's": "here is",
  "can't": "can not", "won't": "will not", "shan't": "shall not",
  "ain't": "ain't", "let's": "let us",
};
const small = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

export function lexicalTokens(source: string): string[] {
  const words = source.normalize('NFKC').toLowerCase().replace(/[’‘]/gu, "'")
    .match(/\d{1,3}(?:,\d{3})+(?!\d)|[\p{L}\p{M}\p{N}]+(?:'[\p{L}\p{M}\p{N}]+)*/gu) ?? [];
  return words.flatMap(word => {
    if (Object.hasOwn(contractions, word)) return contractions[word].split(' ');
    const suffix = /(n't|'re|'ve|'ll|'d)$/u.exec(word);
    if (!suffix) return [word];
    const expansions: Record<string, string> = {"n't": 'not', "'re": 'are', "'ve": 'have', "'ll": 'will', "'d": 'would'};
    return [word.slice(0, suffix.index), expansions[suffix[0]]];
  });
}

function underHundred(words: string[]): number | undefined {
  if (words.length === 1 && small.includes(words[0])) return small.indexOf(words[0]);
  const tensIndex = tens.indexOf(words[0]);
  if (tensIndex < 0) return;
  const value = 20 + 10 * tensIndex;
  if (words.length === 1) return value;
  const units = small.indexOf(words[1]);
  if (words.length === 2 && units > 0 && units < 10) return value + units;
}

function underThousand(words: string[]): number | undefined {
  if (words[1] !== 'hundred') return underHundred(words);
  const hundreds = small.indexOf(words[0]);
  if (hundreds < 1 || hundreds > 9) return;
  if (words.length === 2) return hundreds * 100;
  const rest = underHundred(words.slice(words[2] === 'and' ? 3 : 2));
  if (rest) return hundreds * 100 + rest;
}

function spokenNumber(words: string[]): number | undefined {
  const thousand = words.indexOf('thousand');
  if (thousand < 0) return underThousand(words);
  const high = underThousand(words.slice(0, thousand));
  if (!high) return;
  const tail = words.slice(thousand + 1);
  if (!tail.length) return high * 1000;
  const low = underThousand(tail[0] === 'and' ? tail.slice(1) : tail);
  if (low) return high * 1000 + low;
}

export function canonicalize(tokens: readonly MatchToken[]): MatchToken[] {
  const result: MatchToken[] = [];
  for (let index = 0; index < tokens.length;) {
    const token = tokens[index];
    if (/^\d{1,6}$|^\d{1,3},\d{3}$/u.test(token.text)) {
      result.push({...token, text: String(Number(token.text.replace(',', '')))});
      index++;
      continue;
    }
    const numberWords: string[] = [];
    for (const part of tokens.slice(index, index + 11)) {
      if (![...small, ...tens, 'and', 'hundred', 'thousand'].includes(part.text)) break;
      numberWords.push(part.text);
    }
    let length = numberWords.length;
    let value: number | undefined;
    for (; length > 0; length--) {
      value = spokenNumber(numberWords.slice(0, length));
      if (value !== undefined) break;
    }
    if (value === undefined) {
      result.push(token);
      index++;
    } else {
      result.push({text: String(value), wordIndex: tokens[index + length - 1].wordIndex});
      index += length;
    }
  }
  return result;
}

export function normalizeSpeech(text: string): string[] {
  const phrases = text.split(/[.!?]["'”’\])}]*(?=\s|$)|(?:\r\n|\r(?!\n)|\n)[^\S\r\n]*(?:\r\n|\r|\n)/u);
  return phrases.flatMap(phrase => canonicalize(lexicalTokens(phrase).map((text, wordIndex) => ({text, wordIndex})))
    .map(token => token.text));
}
