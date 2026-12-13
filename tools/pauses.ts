// Label and score pauses recorded with PEEK_TRACE_DIR.
//   npm run pauses -- label <dir>
//   npm run pauses -- score <dir>
import {spawnSync} from 'node:child_process';
import {appendFileSync, existsSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {pathToFileURL} from 'node:url';
import {normalizeSpeech} from '../src/domain/script/normalize';
import {prepareScript} from '../src/domain/script/prepare';
import {fillers} from '../src/domain/tracking/types';
import {createVoicePace} from '../src/main/voicePace';

type Quiet = {type: 'quiet'; runId: string; quietAtMs: number; frozen: number; burstStart?: number; wpm: number;
  source: string; at: number};
type Tail = {type: 'tail'; runId: string; quietAtMs: number; text: string; displayed?: number; at: number};
export type Label = {key: string; truth: number; clipped?: boolean};
export type Pause = {key: string; quiet: Quiet; tail?: Tail; decoded?: string; silenceMs?: number};

const key = (row: {runId: string; quietAtMs: number}) => `${row.runId}-${Math.round(row.quietAtMs)}`;

function lines<T>(file: string): T[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as T);
}

// Length of the quiet stretch at the end of a 16 kHz PCM16 mono clip.
function trailingSilenceMs(file: string) {
  if (!existsSync(file)) return;
  const data = readFileSync(file).subarray(44);
  const levels: number[] = [];
  for (let start = 0; start + 320 <= data.length; start += 320) {
    let sum = 0;
    for (let i = start; i < start + 320; i += 2) sum += data.readInt16LE(i) ** 2;
    levels.push(Math.sqrt(sum / 160));
  }
  const sorted = [...levels].sort((a, b) => a - b);
  const floor = sorted[Math.floor(levels.length * .05)] ?? 0;
  const loud = sorted[Math.floor(levels.length * .95)] ?? 0;
  const last = levels.findLastIndex(level => level > floor + (loud - floor) * .1);
  return last < 0 ? undefined : (levels.length - 1 - last) * 10;
}

export function loadPauses(directory: string): Pause[] {
  const reader = lines<Quiet | Tail>(join(directory, 'reader.jsonl'));
  const tails = new Map(reader.filter(row => row.type === 'tail').map(row => [key(row), row as Tail]));
  const decoded = new Map(lines<{runId: string; quietAtMs: number; text: string}>(join(directory, 'decoder.jsonl'))
    .map(row => [key(row), row.text]));
  return reader.filter(row => row.type === 'quiet').map(row => {
    const quiet = row as Quiet;
    const id = key(quiet);
    return {key: id, quiet, tail: tails.get(id), decoded: decoded.get(id) ?? tails.get(id)?.text,
      silenceMs: trailingSilenceMs(join(directory, `pause-${id}.wav`))};
  });
}

// Run one design over the recorded input, exactly as the reader would.
function replay({quiet, tail}: Pause, aligned: boolean) {
  const script = prepareScript('pause', quiet.source, 1);
  const pace = createVoicePace(aligned);
  const start = quiet.burstStart ?? 0;
  const spoken = Math.max(0, quiet.frozen - start) * 60_000 / quiet.wpm;
  pace.load(script, 0, start);
  pace.adjust(quiet.wpm, 0);
  pace.activity({runId: 'r', speaking: true, audioEndMs: 0}, 0);
  pace.activity({runId: 'r', speaking: false, audioEndMs: 1}, spoken);
  const before = pace.snapshot().wordIndex;
  // A result the reader never received was too late for any design.
  if (tail) pace.tail({runId: 'r', quietAtMs: 1, text: tail.text});
  const shown = pace.snapshot().wordIndex;
  return {shown, moved: shown !== before};
}

function endsOnWord(source: string, truth: number, text: string) {
  const expected = prepareScript('pause', source, 1).tokens.filter(token => token.wordIndex === truth).map(token => token.text);
  const heard = normalizeSpeech(text).filter(token => !fillers.has(token));
  return expected.length > 0 && expected.every((token, i) => heard[heard.length - expected.length + i] === token);
}

function wilson(hits: number, total: number) {
  if (!total) return [0, 0];
  const z = 1.96, p = hits / total, d = 1 + z * z / total;
  const middle = (p + z * z / (2 * total)) / d;
  const half = z * Math.sqrt(p * (1 - p) / total + z * z / (4 * total * total)) / d;
  return [middle - half, middle + half];
}

const quantile = (values: number[], q: number) =>
  values.length ? [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))] : null;

export function score(pauses: Pause[], labels: Label[]) {
  const truth = new Map(labels.map(label => [label.key, label]));
  const scored = pauses.filter(pause => truth.has(pause.key));
  const designs = [['current', false], ['aligned', true]] as const;
  return designs.map(([design, aligned]) => {
    let exact = 0, withinOne = 0, wrongJumps = 0, holds = 0;
    const latencies: number[] = [];
    const misses: Record<string, string[]> = {};
    for (const pause of scored) {
      const {truth: word, clipped} = truth.get(pause.key)!;
      const {shown, moved} = replay(pause, aligned);
      const error = Math.abs(shown - word);
      if (error === 0) exact++;
      if (error <= 1) withinOne++;
      if (moved && error > 1) wrongJumps++;
      if (!moved) holds++;
      if (error === 0 && pause.silenceMs !== undefined) {
        // Holding on the right word is visible as soon as quiet is reported.
        const decode = moved && pause.tail ? pause.tail.at - pause.quiet.at : 0;
        latencies.push(pause.silenceMs + decode);
      }
      if (error) {
        const cause = clipped ? 'word cut off in audio'
          : !pause.tail ? 'no result before speech resumed'
          : !endsOnWord(pause.quiet.source, word, pause.tail.text) ? 'model missed or misheard the last word'
          : 'word in transcript, matcher missed or rejected it';
        (misses[cause] ??= []).push(pause.key);
      }
    }
    return {design, pauses: scored.length, exact, exactInterval95: wilson(exact, scored.length), withinOne, wrongJumps, holds,
      msFromSpeechEnd: {median: quantile(latencies, .5), p95: quantile(latencies, .95), timed: latencies.length}, misses};
  });
}

function play(file: string) {
  if (process.platform !== 'win32') return console.log('Audio:', file);
  spawnSync('powershell', ['-NoProfile', '-Command', `(New-Object Media.SoundPlayer '${file.replaceAll("'", "''")}').PlaySync()`]);
}

function report(directory: string) {
  const pauses = loadPauses(directory);
  const results = score(pauses, lines<Label>(join(directory, 'labels.jsonl')));
  const total = results[0].pauses;
  const percent = (value: number) => `${total ? Math.round(100 * value / total) : 0}%`;
  console.log(`${total} labeled of ${pauses.length} recorded pauses`);
  console.table(Object.fromEntries(results.map(row => [row.design, {
    exact: `${row.exact} (${percent(row.exact)})`,
    '95% range': row.exactInterval95.map(value => `${Math.round(100 * value)}%`).join(' to '),
    'within 1': percent(row.withinOne),
    'wrong jumps': row.wrongJumps,
    holds: row.holds,
    'ms, median': row.msFromSpeechEnd.median ?? '-',
    'ms, p95': row.msFromSpeechEnd.p95 ?? '-',
  }])));
  console.log('ms counts from the end of speech to the right word showing, without screen paint.');
  for (const {design, misses} of results) {
    console.log(`\n${design} misses`);
    for (const [cause, keys] of Object.entries(misses)) console.log(`  ${keys.length}  ${cause}\n     ${keys.join('\n     ')}`);
  }
}

async function label(directory: string) {
  const file = join(directory, 'labels.jsonl');
  const done = new Set(lines<Label>(file).map(row => row.key));
  const todo = loadPauses(directory).filter(pause => !done.has(pause.key));
  const prompt = createInterface({input: process.stdin, output: process.stdout});
  console.log('Type the number of the last script word you actually said. Add c if that word is cut off in the clip (c42).');
  console.log('Enter replays the clip, s skips, q stops. Matcher output is hidden so it cannot bias you.\n');
  try {
    for (const [index, pause] of todo.entries()) {
      const script = prepareScript('pause', pause.quiet.source, 1);
      const from = Math.max(0, Math.floor(pause.quiet.frozen) - 30);
      const shown = script.words.slice(from, Math.floor(pause.quiet.frozen) + 16)
        .map(word => `${word.index}:${pause.quiet.source.slice(word.start, word.end)}`).join('  ');
      console.log(`\nPause ${index + 1} of ${todo.length}\n${shown}`);
      const audio = join(directory, `pause-${pause.key}.wav`);
      if (existsSync(audio)) play(audio);
      for (;;) {
        const answer = (await prompt.question('> ')).trim();
        if (answer === 'q') return;
        if (answer === 's') break;
        const match = /^(c?)(\d+)$/.exec(answer);
        if (match && script.words[Number(match[2])]) {
          const row: Label = {key: pause.key, truth: Number(match[2]), ...(match[1] && {clipped: true})};
          appendFileSync(file, JSON.stringify(row) + '\n');
          break;
        }
        if (existsSync(audio)) play(audio);
      }
    }
  } finally {
    prompt.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command, folder] = process.argv.slice(2);
  if (!folder || (command !== 'label' && command !== 'score')) throw Error('Usage: pauses <label|score> <trace folder>');
  if (command === 'label') await label(resolve(folder));
  else report(resolve(folder));
}
