import {expect, test} from 'vitest';
import {createReaderCue} from '../../src/main/readerCue';

function steady(interval = 200) {
  const cue = createReaderCue();
  cue.activity(true, 0);
  for (let word = 0; word < 3; word++) {
    cue.confirm(word, 100 + word * interval, 600 + word * interval);
  }
  return cue;
}

test('fixed modes show the chosen word ahead and preserve the script boundary', () => {
  const cue = steady();
  expect(cue.word('current', 20, 1000)).toBeNull();
  expect(cue.word('one', 20, 1000)).toBe(3);
  expect(cue.word('two', 20, 1000)).toBe(4);
  expect(cue.word('two', 4, 1000)).toBeNull();
  expect(cue.word('one', 3, 1000)).toBeNull();
});

test('the pace cue uses consecutive timing and stays capped at one word', () => {
  const fast = steady();
  expect(fast.word('pace', 20, 1000)).toBe(3);
  expect(fast.word('pace', 20, 1780)).toBe(3);
  const slow = steady(700);
  expect(slow.word('pace', 20, 2000)).toBeNull();
  expect(slow.word('pace', 20, 2180)).toBe(3);
});

test('a jump or rewind resets the pace estimate until three consecutive confirmations', () => {
  const cue = steady();
  cue.confirm(8, 700, 1200);
  expect(cue.word('one', 20, 1200)).toBe(9);
  expect(cue.word('pace', 20, 1200)).toBeNull();
  cue.confirm(9, 900, 1400);
  expect(cue.word('pace', 20, 1400)).toBeNull();
  cue.confirm(10, 1100, 1600);
  expect(cue.word('pace', 20, 1600)).toBe(11);
  cue.confirm(3, 1300, 1800);
  expect(cue.word('pace', 20, 1800)).toBeNull();
});

test('quiet clears all cues and rejects late confirmations from before the new onset', () => {
  const cue = steady();
  cue.activity(false, 700);
  cue.confirm(3, 720, 1240);
  expect(cue.word('one', 20, 1240)).toBeNull();
  cue.activity(true, 1600);
  cue.confirm(4, 1500, 2050);
  expect(cue.word('two', 20, 2050)).toBeNull();
  cue.confirm(4, 1700, 2200);
  expect(cue.word('two', 20, 2200)).toBe(6);
  expect(cue.word('pace', 20, 2200)).toBeNull();
});

test('loss of alignment and staleness suppress cues until a fresh matching word', () => {
  const cue = steady();
  cue.loseAlignment();
  cue.confirm(2, 525, 1025);
  expect(cue.word('two', 20, 1025)).toBeNull();
  cue.confirm(3, 600, 1100);
  expect(cue.word('one', 20, 1100)).toBe(4);
  expect(cue.word('one', 20, 1950)).toBeNull();
  cue.confirm(4, 1000, 2050);
  expect(cue.word('pace', 20, 2050)).toBeNull();
  expect(cue.word('one', 20, 2050)).toBe(5);
});
