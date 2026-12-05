import {expect, test} from 'vitest';
import {prepareScript} from '../../src/domain/script/prepare';
import {createVoicePace} from '../../src/main/voicePace';

function reader(source = 'Today we open the red door.\n\nSilver birds circle overhead.') {
  const pace = createVoicePace();
  pace.load(prepareScript('pace', source, 1));
  const speech = (speaking: boolean, at: number) => pace.activity({speaking, audioEndMs: at, runId: 'one'}, at);
  const tail = (quietAtMs: number, text: string) => pace.tail({runId: 'one', quietAtMs, text});
  return {pace, speech, tail};
}

test('speech drives the adjustable pace and manual hold and paragraph bounds stop movement', () => {
  const {pace, speech} = reader();
  pace.adjust(120, 0);
  pace.tick(500);
  expect(pace.snapshot().wordIndex).toBe(0);
  speech(true, 500);
  pace.tick(1500);
  expect(pace.snapshot().wordIndex).toBe(2);
  pace.toggleHold(1500);
  pace.tick(3000);
  expect(pace.snapshot().wordIndex).toBe(2);
  pace.toggleHold(3000);
  pace.tick(7500);
  expect(pace.snapshot()).toMatchObject({wordIndex: 5, paragraph: 0, atEnd: true});
  pace.navigate(1, 7500);
  expect(pace.snapshot()).toMatchObject({wordIndex: 6, paragraph: 1, atEnd: false});
  pace.navigate(-1, 7501);
  expect(pace.snapshot()).toMatchObject({wordIndex: 0, paragraph: 0});
});

test('a frozen pause can settle once using a unique multiword suffix', () => {
  const {pace, speech, tail} = reader();
  speech(true, 100);
  speech(false, 500);
  pace.tick(2500);
  expect(pace.snapshot().wordIndex).toBe(1);
  tail(500, 'the red door');
  expect(pace.snapshot().wordIndex).toBe(5);
  tail(500, 'today we open');
  expect(pace.snapshot().wordIndex).toBe(5);
});

test('repeated phrases, an isolated word, resumed speech and paragraph changes cannot pull the marker', () => {
  const {pace, speech, tail} = reader('We open the red door. They open the red door.\n\nSilver birds circle overhead.');
  speech(true, 0);
  speech(false, 300);
  tail(300, 'the red door');
  expect(pace.snapshot().wordIndex).toBe(0);
  speech(true, 700);
  speech(false, 1000);
  tail(1000, 'door');
  expect(pace.snapshot().wordIndex).toBe(1);
  speech(true, 1300);
  speech(false, 1600);
  speech(true, 1700);
  tail(1600, 'they open the red door');
  expect(pace.snapshot().wordIndex).toBe(2);
  speech(false, 1800);
  pace.navigate(1, 1900);
  tail(1800, 'silver birds circle overhead');
  expect(pace.snapshot()).toMatchObject({wordIndex: 10, paragraph: 1});
});
