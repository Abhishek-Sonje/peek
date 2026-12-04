import {expect, test} from 'vitest';
import {prepareScript} from '../../src/domain/script/prepare';
import {createTracker} from '../../src/domain/tracking/tracker';
import {passage, u} from '../fixtures/tracking/cases';

function setup(source = passage) {
  const script = prepareScript('s', source, 1);
  const tracker = createTracker(script);
  tracker.beginRun('r');
  return {script, tracker};
}

test('follows partial replacements with fillers and a substitution, and never advances on silence', () => {
  const {script, tracker} = setup();
  expect(tracker.push(u('r', 'a', 1, 'today we'), 0).wordIndex).toBe(1);
  expect(tracker.push(u('r', 'a', 2, 'today we um open the blue door'), 20).wordIndex).toBe(5);
  expect(tracker.tick(20_000).wordIndex).toBe(5);
  expect(script.source).toBe(passage);
});

test('holds through a detour, rejoins, repeats a sentence and skips a paragraph', () => {
  const {tracker} = setup();
  expect(tracker.push(u('r', 'a', 1, 'today we open the red door', true), 0).wordIndex).toBe(5);
  expect(tracker.push(u('r', 'b', 1, 'an entirely unrelated explanation', true), 20_000)).toMatchObject({wordIndex: 5, mode: 'holding'});
  expect(tracker.push(u('r', 'c', 1, 'carry the lantern slowly', true), 21_000)).toMatchObject({wordIndex: 9, mode: 'following'});
  expect(tracker.push(u('r', 'd', 1, 'today we open the red door', true), 22_000).wordIndex).toBe(5);
  expect(tracker.push(u('r', 'e', 1, 'silver birds circle', true), 23_000).wordIndex).toBe(18);
});

test('ignores duplicates, old revisions and stale runs, and never rewinds on shrinking partials', () => {
  const {tracker} = setup();
  expect(tracker.push(u('r', 'a', 2, 'today we open the red door'), 0).wordIndex).toBe(5);
  expect(tracker.push(u('r', 'a', 2, 'carry the lantern slowly'), 1).wordIndex).toBe(5);
  expect(tracker.push(u('r', 'a', 1, 'carry the lantern slowly'), 2).wordIndex).toBe(5);
  expect(tracker.push(u('r', 'a', 3, 'today we open'), 3).wordIndex).toBe(5);
  tracker.beginRun('new');
  expect(tracker.push(u('r', 'b', 1, 'carry the lantern slowly'), 4).wordIndex).toBe(5);
});

test('holds on a common ending in a 20,000-word paragraph and finds a unique anchor', () => {
  const {tracker} = setup(`${'common '.repeat(19_997)}find rare amber`);
  expect(tracker.push(u('r', 'a', 1, 'common common'), 0).wordIndex).toBe(0);
  expect(tracker.push(u('r', 'a', 2, 'find rare amber'), 1).wordIndex).toBe(19_999);
});

test('needs an actual final phrase and discards withdrawn completion evidence', () => {
  const {tracker} = setup('open the red door');
  expect(tracker.push(u('r', 'a', 1, 'open the red door'), 0).mode).toBe('following');
  expect(tracker.push(u('r', 'a', 2, 'open the red'), 100).wordIndex).toBe(3);
  expect(tracker.tick(400).mode).toBe('holding');
  expect(tracker.push(u('r', 'a', 3, 'open the red door'), 500).mode).toBe('following');
  expect(tracker.tick(800).mode).toBe('completed');
});

test('holds on identical evidence when both paragraphs are inside the search window', () => {
  const {tracker} = setup();
  tracker.seekParagraph(1);
  tracker.beginRun('r');
  expect(tracker.push(u('r', 'a', 1, 'today we open the red door', true), 0).wordIndex).toBe(10);
});

test('ignores an exact phrase beyond the backward search window', () => {
  const {tracker} = setup();
  expect(tracker.push(u('r', 'a', 1, 'today we open the red door', true), 0).wordIndex).toBe(5);
  expect(tracker.push(u('r', 'b', 1, 'silver birds circle', true), 1).wordIndex).toBe(18);
  expect(tracker.push(u('r', 'c', 1, 'carry the lantern slowly', true), 2).wordIndex).toBe(18);
});

test('rejoins within the same segment after an off-script explanation', () => {
  const {tracker} = setup();
  expect(tracker.push(u('r', 'a', 1, 'today we open the red door'), 0).wordIndex).toBe(5);
  expect(tracker.push(u('r', 'a', 2, 'today we open the red door and before i forget to mention this'), 500).mode).toBe('holding');
  expect(tracker.push(u('r', 'a', 3, 'today we open the red door and before i forget to mention this carry the lantern'), 1000))
    .toMatchObject({wordIndex: 8, mode: 'following'});
});

const jumpOpening = 'today we open the red door';
const jumpLanding = jumpOpening + ' silver birds circle';

test('accepts the first nearby landing phrase appended while following', () => {
  const {script, tracker} = setup();
  expect(tracker.push(u('r', 'a', 1, jumpOpening), 0)).toMatchObject({wordIndex: 5, mode: 'following'});

  const result = tracker.push(u('r', 'a', 2, jumpLanding), 500);
  expect(result).toEqual({wordIndex: 18, mode: 'following', reason: 'matched'});
  const {start, end} = script.words[result.wordIndex];
  expect(script.source.slice(start, end)).toBe('circle');
});

test('lands a nearby jump when a partial revises its last three words', () => {
  const {tracker} = setup();
  tracker.push(u('r', 'a', 1, jumpOpening), 0);
  expect(tracker.push(u('r', 'a', 2, jumpOpening + ' carry the lantern'), 300))
    .toMatchObject({wordIndex: 8, mode: 'following'});
  expect(tracker.push(u('r', 'a', 3, jumpLanding), 600))
    .toEqual({wordIndex: 18, mode: 'following', reason: 'matched'});
});

test.each([
  {case: 'repeated landing', source: passage.replace('gardens brighten.', 'gardens brighten. Silver birds circle here.'), text: jumpLanding},
  {case: 'landing outside the search window', source: passage.replace('Silver birds', 'Distant clouds gather.\n\nSilver birds'), text: jumpLanding},
  {case: 'off-script ending with a matching anchor', source: passage, text: jumpOpening + ' unfamiliar shapes circle'},
  {case: 'two new words of the landing', source: passage, text: jumpOpening + ' birds circle'},
])('keeps the confirmed word on $case', ({source, text}) => {
  const {tracker} = setup(source);
  tracker.push(u('r', 'a', 1, jumpOpening), 0);
  expect(tracker.push(u('r', 'a', 2, text), 500)).toMatchObject({wordIndex: 5, mode: 'holding'});
  expect(tracker.push(u('r', 'a', 3, text), 600)).toMatchObject({wordIndex: 5, mode: 'holding'});
});

test('a stale revision or run cannot land the jump', () => {
  const {tracker} = setup();
  tracker.push(u('r', 'a', 2, jumpOpening), 0);
  expect(tracker.push(u('r', 'a', 1, jumpLanding), 100).wordIndex).toBe(5);
  expect(tracker.push(u('r', 'a', 2, jumpLanding), 200).wordIndex).toBe(5);
  expect(tracker.push(u('stale-run', 'a', 3, jumpLanding), 300).wordIndex).toBe(5);
  expect(tracker.push(u('r', 'a', 3, jumpLanding), 400).wordIndex).toBe(18);
});

test('a rewrite retaining an unsupported tail cannot confirm completion', () => {
  const {tracker} = setup('apple banana cherry date fig grape kiwi lemon mango orange peach pear');
  const near = 'apple banana cherry date fig grape kiwi lemon mango pumpkin tomato pear';
  const rewritten = 'an entirely different phrase with many unmatched words here pumpkin tomato pear';
  expect(tracker.push(u('r', 'a', 1, near), 0)).toMatchObject({wordIndex: 11, mode: 'following'});
  expect(tracker.push(u('r', 'a', 2, rewritten, true), 200).mode).toBe('holding');
  expect(tracker.tick(900).mode).toBe('holding');
});
const slowerPassage = 'We finish the passage in about one minute. Later tests can explore slower speech and pauses.';
const explore = 'finish the passage in about one minute later tests can explore';
const noisy = 'finish the passage somewhere elsewhere near sunrise later tests can explore';

test('uses a fresh exact three-token ending for the one-step explore to slower continuation', () => {
  const {tracker} = setup(slowerPassage);
  expect(tracker.push(u('r', 'a', 1, explore), 0)).toMatchObject({wordIndex: 11, mode: 'following'});
  expect(tracker.push(u('r', 'a', 2, noisy + ' slower'), 640)).toMatchObject({wordIndex: 12, mode: 'following'});
});

test('the one-step fallback holds when the exact ending occurs twice nearby', () => {
  const {tracker} = setup(slowerPassage + ' New readers can explore slower trails outdoors.');
  expect(tracker.push(u('r', 'a', 1, explore), 0)).toMatchObject({wordIndex: 11, mode: 'following'});
  expect(tracker.push(u('r', 'a', 2, noisy + ' slower'), 640)).toMatchObject({wordIndex: 11, mode: 'holding'});
});

test('the one-step fallback does not advance on off-script speech or a two-word skip', () => {
  const offScript = setup(slowerPassage).tracker;
  offScript.push(u('r', 'a', 1, explore), 0);
  expect(offScript.push(u('r', 'a', 2, noisy + ' outdoors'), 640)).toMatchObject({wordIndex: 11, mode: 'holding'});

  const skip = setup(slowerPassage).tracker;
  skip.push(u('r', 'a', 1, explore), 0);
  expect(skip.push(u('r', 'a', 2, noisy + ' slower speech'), 640)).toMatchObject({wordIndex: 11, mode: 'holding'});
});
