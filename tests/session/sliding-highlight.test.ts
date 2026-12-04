import {expect, test} from 'vitest';
import {createSlidingHighlight} from '../../src/main/slidingHighlight';

function following() {
  const highlight = createSlidingHighlight();
  highlight.reset(3);
  highlight.activity(true, 0, 0);
  highlight.confirm(4, 200, 600);
  highlight.confirm(5, 400, 800);
  highlight.confirm(6, 600, 1000);
  return highlight;
}

test('the sliding highlight advances with the estimated pace and caps at three words and the script end', () => {
  const highlight = following();
  expect(highlight.word(20, 1000)).toBe(7);
  expect(highlight.word(20, 1199)).toBe(7);
  expect(highlight.word(20, 1200)).toBe(8);
  expect(highlight.word(20, 1400)).toBe(9);
  expect(highlight.word(20, 1849)).toBe(9);
  const shorter = following();
  for (const at of [1000, 1200, 1400]) shorter.word(9, at);
  expect(shorter.word(9, 1600)).toBe(8);
});

test('quiet freezes the marker and permits one nearby tracker correction', () => {
  const highlight = following();
  for (const at of [1000, 1200, 1400]) highlight.word(20, at);
  highlight.activity(false, 920, 1410);
  expect(highlight.word(20, 1500)).toBe(9);
  highlight.confirm(7, 1000, 1520);
  expect(highlight.word(20, 1520)).toBe(7);
  highlight.confirm(8, 1050, 1600);
  highlight.confirm(9, 1100, 1700);
  expect(highlight.word(20, 2300)).toBe(7);
});

test('late confirmations stay frozen through quiet and need new speech and fresh consecutive matches to restart', () => {
  const highlight = following();
  expect(highlight.word(30, 1100)).toBe(7);
  highlight.activity(false, 700, 1130);
  highlight.confirm(7, 800, 1800);
  highlight.confirm(8, 1000, 2000);
  expect(highlight.word(30, 2100)).toBe(7);

  highlight.activity(true, 2200, 2200);
  highlight.confirm(9, 2100, 2250);
  highlight.confirm(10, 2220, 2300);
  expect(highlight.word(30, 2350)).toBe(7);
  highlight.confirm(11, 2400, 2800);
  highlight.confirm(12, 2600, 3000);
  expect(highlight.word(30, 3050)).toBe(12);
  highlight.confirm(13, 2800, 3200);
  expect(highlight.word(30, 3200)).toBe(14);
});

test('a loss of alignment stops prediction and invalidates a pending correction', () => {
  const highlight = following();
  expect(highlight.word(20, 1100)).toBe(7);
  highlight.loseAlignment();
  expect(highlight.word(20, 1300)).toBe(6);
  highlight.confirm(7, 800, 1400);
  expect(highlight.word(20, 1400)).toBe(7);

  const paused = following();
  expect(paused.word(20, 1100)).toBe(7);
  paused.activity(false, 700, 1130);
  paused.loseAlignment();
  paused.confirm(7, 800, 1180);
  paused.confirm(8, 950, 1280);
  expect(paused.word(20, 1400)).toBe(7);
});

test('stale confirmations stop prediction and a correction expires even when it arrives before speech resumes', () => {
  const highlight = following();
  expect(highlight.word(20, 1850)).toBe(6);
  highlight.confirm(7, 1000, 1900);
  expect(highlight.word(20, 2050)).toBe(7);
  highlight.freeze(2100);
  highlight.confirm(8, 1250, 2751);
  expect(highlight.word(20, 2800)).toBe(7);
});

test('a reordered match cannot put the marker beyond the cap or restart pace', () => {
  const highlight = following();
  for (const at of [1000, 1200, 1400]) highlight.word(20, at);
  highlight.confirm(3, 500, 1450);
  expect(highlight.word(20, 1700)).toBe(6);
  expect(highlight.word(20, 2600)).toBe(6);
});
