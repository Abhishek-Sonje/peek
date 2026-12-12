import {expect, test, vi} from 'vitest';
import {prepareScript} from '../../src/domain/script/prepare';
import {createVoicePace} from '../../src/main/voicePace';

function reader(source = 'Today we open the red door.\n\nSilver birds circle overhead.', rewind?: boolean) {
  const pace = createVoicePace(rewind);
  pace.load(prepareScript('pace', source, 1));
  const speech = (speaking: boolean, at: number) => pace.activity({speaking, audioEndMs: at, runId: 'one'}, at);
  const tail = (quietAtMs: number, text: string) => pace.tail({runId: 'one', quietAtMs, text});
  return {pace, speech, tail};
}

test('speed steps apply immediately and preserve fractional progress through the current word', () => {
  const {pace, speech} = reader();
  speech(true, 0);
  pace.step(1, 300);
  expect(pace.snapshot()).toMatchObject({wpm: 155, wordIndex: 0, speaking: true, position: 0.75, sampledAt: 300});
  pace.tick(395);
  expect(pace.snapshot().wordIndex).toBe(0);
  pace.tick(398);
  expect(pace.snapshot().wordIndex).toBe(1);
  pace.step(-1, 398);
  expect(pace.snapshot()).toMatchObject({wpm: 150, wordIndex: 1, speaking: true});
});

test('speed steps during silence preserve the position and apply when speech begins', () => {
  const {pace, speech} = reader();
  pace.jump(2, 0);
  pace.step(1, 400);
  pace.step(1, 500);
  pace.tick(1500);
  expect(pace.snapshot()).toMatchObject({wpm: 160, wordIndex: 2, speaking: false});
  speech(true, 1600);
  pace.tick(1974);
  expect(pace.snapshot().wordIndex).toBe(2);
  pace.tick(1975);
  expect(pace.snapshot().wordIndex).toBe(3);
});

test('rapid speed steps accumulate and clamp at both existing WPM limits', () => {
  const {pace, speech} = reader();
  speech(true, 0);
  pace.step(1, 0);
  pace.step(1, 0);
  expect(pace.snapshot().wpm).toBe(160);
  pace.adjust(298, 0);
  pace.step(1, 0);
  pace.step(1, 0);
  expect(pace.snapshot().wpm).toBe(300);
  pace.adjust(82, 0);
  pace.step(-1, 0);
  pace.step(-1, 0);
  expect(pace.snapshot().wpm).toBe(80);
});

test('speech gives the last word its normal time and crosses paragraphs without wrapping the script', () => {
  const {pace, speech} = reader();
  pace.adjust(120, 0);
  pace.tick(500);
  expect(pace.snapshot().wordIndex).toBe(0);
  speech(true, 500);
  pace.tick(3000);
  expect(pace.snapshot()).toMatchObject({wordIndex: 5, paragraph: 0, atEnd: false});
  pace.tick(3499);
  expect(pace.snapshot()).toMatchObject({wordIndex: 5, paragraph: 0});
  pace.tick(3500);
  expect(pace.snapshot()).toMatchObject({wordIndex: 6, paragraph: 1, atEnd: false});
  pace.tick(7500);
  expect(pace.snapshot()).toMatchObject({wordIndex: 9, paragraph: 1, atEnd: true});
  pace.navigate(-1, 7501);
  expect(pace.snapshot()).toMatchObject({wordIndex: 0, paragraph: 0});
});

test('only a clear boundary match reaches back and a manual line jump cancels the pending result', () => {
  const {pace, speech, tail} = reader();
  pace.adjust(120, 0);
  speech(true, 0);
  speech(false, 3000);
  expect(pace.snapshot()).toMatchObject({wordIndex: 6, paragraph: 1, speaking: false});
  tail(3000, 'we open the red');
  expect(pace.snapshot().wordIndex).toBe(6);
  speech(true, 4000);
  speech(false, 4050);
  tail(4050, 'we open the red door');
  expect(pace.snapshot()).toMatchObject({wordIndex: 5, paragraph: 0, speaking: false});
  speech(true, 5000);
  speech(false, 5500);
  expect(pace.snapshot().wordIndex).toBe(6);
  pace.jump(8, 5550);
  tail(5500, 'we open the red door');
  expect(pace.snapshot()).toMatchObject({wordIndex: 8, paragraph: 1, speaking: false});
  speech(true, 5900);
  pace.jump(2, 6100);
  expect(pace.snapshot()).toMatchObject({wordIndex: 2, speaking: true});
  pace.reset(6250);
  pace.navigate(1, 6500);
  pace.tick(7000);
  expect(pace.snapshot()).toMatchObject({wordIndex: 6, speaking: false});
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

const previous = 'I can pause briefly and continue with the next sentence.';
const current = 'The window beside my presentation should help me find my place.';
const ending = 'and continue with the next sentence';

test.each([[3, true], [8, true], [9, false]])(
  'the rewind trial uses the existing pause at a distance of %i words',
  (distance, corrects) => {
    const {pace, speech, tail} = reader(`${previous}\n\n${current}`, true);
    const anchor = 9 + distance;
    speech(true, 0);
    speech(false, anchor * 400);
    tail(anchor * 400, 'Continue with the next sentence.');
    expect(pace.snapshot()).toMatchObject({wordIndex: corrects ? 9 : anchor, jumpCount: corrects ? 1 : 0});
  },
);

test.each([
  ['disabled trial', previous, current, ending, false],
  ['repeated previous ending', `${previous} ${previous}`, current, ending, true],
  ['equally strong current ending', previous, `Please ${ending}. ${current}`, ending, true],
  ['repeated ending across the boundary', 'We read every sentence. We read every sentence.',
    'We read every sentence before looking up.', 'read every sentence we read every sentence', true],
  ['missing final word', previous, current, 'pause briefly and continue with the next', true],
  ['substituted final word', previous, current, 'and continue with the next phrase', true],
  ['extra final word', previous, current, `${ending} please`, true],
  ['fewer than five script words', "We'll read the sentence.", current, 'we will read the sentence', true],
  ['empty transcript', previous, current, '', true],
])('a pause four words past the boundary holds for %s', (_case, prior, next, text, rewind) => {
  const source = `${prior}\n\n${next}`;
  const script = prepareScript('pace', source, 1);
  const anchor = script.words.findIndex(word => word.paragraph === 1) + 3;
  const {pace, speech, tail} = reader(source, rewind);
  speech(true, 0);
  speech(false, anchor * 400);
  const frozen = pace.snapshot();
  tail(anchor * 400, text);
  expect(pace.snapshot()).toEqual(frozen);
});

test.each([
  ['a stronger exact current match', 'Please read and continue with the next sentence.', 'read and continue with the next sentence', 17],
  ['a weaker exact current match', 'Please wait with the next sentence.', ending, 9],
  ['a current match without a competing ending', current, 'the window beside my presentation', 14],
])('the rewind trial resolves %s', (_case, next, text, target) => {
  const {pace, speech, tail} = reader(`${previous}\n\n${next}`, true);
  speech(true, 0);
  speech(false, 5200);
  tail(5200, text);
  expect(pace.snapshot()).toMatchObject({wordIndex: target, jumpCount: 1});
});

test('a stronger current match keeps scripted fillers when compared against the previous ending', () => {
  const {pace, speech, tail} = reader(
    'We should pause um before the next sentence.\n\nPlease pause um before the next sentence.', true);
  speech(true, 0);
  speech(false, 4400);
  tail(4400, 'Please pause um before the next sentence.');
  expect(pace.snapshot()).toMatchObject({wordIndex: 14, jumpCount: 1});
});

test.each([[undefined, 13], ['1', 9]] as const)('the launch flag %s controls the trial', (flag, target) => {
  vi.stubEnv('PEEK_CROSS_PARAGRAPH_REWIND', flag);
  try {
    const {pace, speech, tail} = reader(`${previous}\n\n${current}`);
    speech(true, 0);
    speech(false, 5200);
    tail(5200, ending);
    expect(pace.snapshot().wordIndex).toBe(target);
  } finally {
    vi.unstubAllEnvs();
  }
});

test('the rewind trial ignores results from an earlier quiet interval or before manual navigation', () => {
  const {pace, speech, tail} = reader(`${previous}\n\n${current}`, true);
  speech(true, 0);
  speech(false, 5200);
  speech(true, 5300);
  tail(5200, ending);
  expect(pace.snapshot()).toMatchObject({wordIndex: 13, jumpCount: 0});
  speech(false, 5400);
  tail(5200, ending);
  expect(pace.snapshot()).toMatchObject({wordIndex: 13, jumpCount: 0});
  pace.jump(14, 5500);
  tail(5400, ending);
  expect(pace.snapshot()).toMatchObject({wordIndex: 14, jumpCount: 1});
});

test.each([
  'we cross the silver bridge',
  'we cross the silver bridge please',
])('a contradictory pause transcript holds the drifted cursor (%s)', text => {
  const {pace, speech, tail} = reader('They paint the silver bridge. Then we wait for the morning train.');
  speech(true, 0);
  speech(false, 2600);
  const frozen = pace.snapshot();
  expect(frozen.position).toBe(6.5);

  tail(2600, text);
  expect(pace.snapshot()).toEqual(frozen);
});

test.each([
  ['the silver bridge', 4],
  ['they paint the silver bridge', 4],
  ['they painted the silver bridge', 4],
])('a valid pause transcript still corrects to another word (%s)', (text, target) => {
  const {pace, speech, tail} = reader('They paint the silver bridge. Then we wait for the morning train.');
  speech(true, 0);
  speech(false, 2600);

  tail(2600, text);
  expect(pace.snapshot()).toMatchObject({position: target, wordIndex: target, jumpCount: 1});
});

test('loading another script clears a pending pause correction', () => {
  const {pace, speech, tail} = reader();
  speech(true, 0);
  speech(false, 200);
  pace.load(prepareScript('next', 'Next we open the red door and walk through.', 1), 250);
  const loaded = pace.snapshot();

  tail(200, 'we open the red door');
  expect(pace.snapshot()).toEqual(loaded);
});


test('a pause match on the current word preserves its remaining reading time', () => {
  const {pace, speech, tail} = reader('Then we light the silver lantern before sunrise.');
  speech(true, 0);
  speech(false, 2330);
  const frozen = pace.snapshot();
  expect(frozen.position).toBeCloseTo(5.825);

  tail(2330, 'then we light the silver lantern');
  expect(pace.snapshot()).toEqual(frozen);
  speech(true, 4000);
  pace.tick(4069);
  expect(pace.snapshot().wordIndex).toBe(5);
  pace.tick(4070);
  expect(pace.snapshot().wordIndex).toBe(6);
});

test('a misheard last word can settle on the end of a unique nearby phrase', () => {
  const {pace, speech, tail} = reader('Then we light the silver lantern before sunrise.');
  speech(true, 0);
  speech(false, 800);
  tail(800, 'then we light the silver lanterns');
  expect(pace.snapshot()).toMatchObject({wordIndex: 4, position: 4, jumpCount: 1});

  speech(true, 1900);
  speech(false, 2000);
  tail(2000, 'then we light the silver lantern');
  expect(pace.snapshot()).toMatchObject({wordIndex: 5, position: 5, jumpCount: 2});
});

test.each([
  ['a repeated phrase', 'We light the silver lantern. We light the silver candle.', 'we light the silver lanterns'],
  ['an ambiguous exact ending', 'We light the silver lantern. We light the silver lantern.', 'we light the silver lantern'],
  ['a distant phrase', 'Take a deep breath and walk down the path. Then we light the silver lantern.', 'we light the silver lanterns'],
  ['fewer than three words', 'Then we light the silver lantern.', 'the silver lanterns'],
])('a pause correction holds the position for %s', (_reason, script, heard) => {
  const {pace, speech, tail} = reader(script);
  speech(true, 0);
  speech(false, 200);
  const frozen = pace.snapshot();
  tail(200, heard);
  expect(pace.snapshot()).toEqual(frozen);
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

test('a jump within the active word resets the renderer clock to its center', () => {
  const {pace, speech} = reader();
  speech(true, 100);
  pace.tick(320);
  expect(pace.snapshot()).toMatchObject({wordIndex: 0, position: 0.55, sampledAt: 320, jumpCount: 0});
  pace.jump(0, 320);
  expect(pace.snapshot()).toMatchObject({wordIndex: 0, position: 0, sampledAt: 320, jumpCount: 1});
});
