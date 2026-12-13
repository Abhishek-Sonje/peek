import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect, test} from 'vitest';
import {prepareScript} from '../../src/domain/script/prepare';
import {alignPause} from '../../src/domain/tracking/pauseAligner';
import {createVoicePace} from '../../src/main/voicePace';
import {loadPauses, score} from '../../tools/pauses';

const story = 'The morning train arrived as heavy rain began. I found a window seat and watched the lights fade.\n\n' +
  'Across the aisle a woman opened a thick book. She turned each page gently near the door.';
const script = prepareScript('aligned', story, 1);
const words = script.words.map(word => story.slice(word.start, word.end));
const at = (word: string) => words.indexOf(word);

test.each([
  ['an exact ending', 'the morning train arrived as heavy rain', at('rain')],
  ['a misheard last word', 'the morning train arrived as heavy rein', at('rain')],
  ['a wrong second-last word', 'the morning train arrived as metal rain', at('rain')],
  ['a split last word', 'window seat and watched the lights fa de', at('fade.')],
  ['a paragraph behind the highlight', 'and watched the lights fade', at('fade.')],
])('lands on the last script word after %s', (_case, text, truth) => {
  expect(alignPause(script, truth + 4, text)).toMatchObject({target: truth, reason: 'match'});
});

test('cannot tell an aside from a misheard word, so it can run one word past', () => {
  expect(alignPause(script, at('seat') + 4, 'i found a window seat listen').target).toBe(at('and'));
});

test('stays on the estimate when the transcript gives too little to go on', () => {
  expect(alignPause(script, 12, '')).toMatchObject({target: 12, reason: 'no-speech-text'});
  expect(alignPause(script, 12, 'the')).toMatchObject({target: 12, reason: 'weak'});
  expect(alignPause(script, 12, 'completely unrelated remarks about guitars')).toMatchObject({target: 12, reason: 'weak'});
});

test('uses the estimate to choose between repeated phrases and holds when it cannot', () => {
  const twice = prepareScript('twice', 'We open the red door and leave. Then everybody waits outside for a very long time ' +
    'while nothing at all happens to anyone. We open the red door and leave.', 1);
  const first = 6, second = twice.words.length - 1;
  const heard = 'we open the red door and leave';
  expect(alignPause(twice, first + 1, heard).target).toBe(first);
  expect(alignPause(twice, second + 1, heard).target).toBe(second);
  expect(alignPause(twice, (first + second) / 2, heard)).toMatchObject({reason: 'ambiguous'});
});

function reader() {
  const pace = createVoicePace(true);
  pace.load(script);
  const speech = (speaking: boolean, time: number) => pace.activity({speaking, audioEndMs: time, runId: 'one'}, time);
  const tail = (quietAtMs: number, text: string) => pace.tail({runId: 'one', quietAtMs, text});
  return {pace, speech, tail};
}

test('quiet takes back the words the highlight ran on, but never past the start of the burst', () => {
  const {pace, speech} = reader();
  speech(true, 0);
  expect(speech(false, 4000)).toEqual({frozen: 10, burstStart: 0, wpm: 150});
  expect(pace.snapshot()).toMatchObject({position: 8.8, jumpCount: 1});
  speech(true, 5000);
  speech(false, 5200);
  expect(pace.snapshot().position).toBeCloseTo(8.8);
});

test('resumed speech, manual navigation and a new script still discard pause results', () => {
  const {pace, speech, tail} = reader();
  const heard = 'the morning train arrived as heavy rain';
  speech(true, 0);
  speech(false, 4000);
  speech(true, 4500);
  tail(4000, heard);
  expect(pace.snapshot().wordIndex).toBe(8);
  speech(false, 6000);
  tail(4000, heard);
  expect(pace.snapshot().wordIndex).not.toBe(at('rain'));
  pace.jump(20, 6100);
  tail(6000, heard);
  expect(pace.snapshot().wordIndex).toBe(20);
  speech(true, 7000);
  pace.jump(25, 7100);
  speech(false, 8000);
  expect(pace.snapshot().wordIndex).toBe(27);
  pace.load(script, 8100);
  tail(8000, heard);
  expect(pace.snapshot().wordIndex).toBe(0);
});

test('a recorded pause is scored for both designs, and a late result counts for neither', () => {
  const folder = mkdtempSync(join(tmpdir(), 'peek-pauses-'));
  const row = (value: object) => JSON.stringify(value) + '\n';
  const quiet = (quietAtMs: number) => row({type: 'quiet', runId: 'a', quietAtMs, frozen: at('rain') + 3.5,
    burstStart: 0, wpm: 150, source: story, at: 1000});
  writeFileSync(join(folder, 'reader.jsonl'), quiet(100) + quiet(200) +
    row({type: 'tail', runId: 'a', quietAtMs: 100, text: 'the morning train arrived as heavy rein', at: 1300}));
  const labels = [{key: 'a-100', truth: at('rain')}, {key: 'a-200', truth: at('rain')}];
  const [current, aligned] = score(loadPauses(folder), labels);
  expect(current).toMatchObject({pauses: 2, exact: 0, withinOne: 1});
  expect(aligned).toMatchObject({pauses: 2, exact: 1, wrongJumps: 0});
  expect(aligned.misses).toEqual({'no result before speech resumed': ['a-200']});
});
