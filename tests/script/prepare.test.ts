import {expect, test} from 'vitest';
import {prepareScript} from '../../src/domain/script/prepare';
import {normalizeSpeech} from '../../src/domain/script/normalize';

test('preserves CRLF, punctuation and UTF-16 display offsets', () => {
  const source = 'Today,\r\n\r\nwe begin.';
  const prepared = prepareScript('s', source, 1);
  expect(prepared.words.map(word => word.paragraph)).toEqual([0, 1, 1]);
  expect(prepared.words.map(word => word.sentence)).toEqual([0, 1, 1]);
  expect(prepared.source.slice(prepared.words[0].start, prepared.words[0].end)).toBe('Today,');
  expect(prepareScript('s', '   ', 1).words).toEqual([]);
  expect(prepareScript('s', 'one\r\ntwo', 1).words.map(word => word.paragraph)).toEqual([0, 0]);
});

test('normalizes separately and maps contractions and numbers to display words', () => {
  const source = '🌱 Ｗｅ’re twenty four. Next: 999,999.';
  const prepared = prepareScript('s', source, 2);
  expect(prepared.source).toBe(source);
  expect(prepared.tokens.map(token => [token.text, token.wordIndex])).toEqual([
    ['we', 1], ['are', 1], ['24', 3], ['next', 4], ['999999', 5],
  ]);
  expect(source.slice(prepared.words[1].start, prepared.words[1].end)).toBe('Ｗｅ’re');
  expect(normalizeSpeech('We’re twenty four')).toEqual(['we', 'are', '24']);
  expect(normalizeSpeech('nine hundred ninety nine thousand nine hundred and ninety nine')).toEqual(['999999']);
  expect(normalizeSpeech('X Æ A-12')).toEqual(['x', 'æ', 'a', '12']);
});

test('does not join spoken numbers across sentence or paragraph boundaries', () => {
  expect(normalizeSpeech('The total is twenty. Four attendees left.')).toEqual(['the', 'total', 'is', '20', '4', 'attendees', 'left']);
  expect(normalizeSpeech('twenty\r\n\r\nfour')).toEqual(['20', '4']);
});
