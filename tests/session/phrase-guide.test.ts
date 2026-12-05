import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {expect, test} from 'vitest';

type Word = {text: string; startsParagraph: boolean};
type Range = {start: number; end: number};
const planPhrases = runInNewContext(
  readFileSync('src/renderer/phrase-guide.js', 'utf8') + '\nplanPhrases',
) as (words: Word[], fits: (text: string) => boolean) => {phrases: Range[]; phraseByWord: number[]};

test('phrase boundaries prefer clauses, sentences and paragraphs', () => {
  const first = 'When you are ready, read the next line. Then pause';
  const second = 'Continue when ready.';
  const words = [first, second].flatMap(paragraph => paragraph.split(' ')
    .map((text, index) => ({text, startsParagraph: index === 0})));
  const {phrases, phraseByWord} = planPhrases(words, () => true);
  expect(phrases.map(({start, end}) => words.slice(start, end).map(word => word.text).join(' '))).toEqual([
    'When you are ready,', 'read the next line.', 'Then pause', 'Continue when ready.',
  ]);
  expect(phraseByWord).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 3, 3]);
});

test('width breaks retain every word and make progress on an oversized word', () => {
  const words = 'A verylongtoken continues through a short phrase today'.split(' ')
    .map((text, index) => ({text, startsParagraph: index === 0}));
  const {phrases, phraseByWord} = planPhrases(words, text => text.length <= 10);
  expect(phrases.flatMap(({start, end}) => words.slice(start, end))).toEqual(words);
  expect(phraseByWord).toHaveLength(words.length);
  for (const {start, end} of phrases) {
    if (end - start > 1) expect(words.slice(start, end).map(word => word.text).join(' ').length).toBeLessThanOrEqual(10);
  }
});
