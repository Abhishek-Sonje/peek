import {spawn} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {parseArgs} from 'node:util';
import {prepareScript} from '../src/domain/script/prepare';
import {createSessionController} from '../src/domain/session/controller';
import {createSpeechPort} from '../src/main/speech/SpeechPort';

const {values} = parseArgs({options: {
  output: {type: 'string'}, cache: {type: 'string', default: 'D:/PeekCache'},
  marks: {type: 'string', default: join(process.env.USERPROFILE ?? '.', 'Downloads/peek-150wpm-listening-marks.json')},
}});
if (!values.output || existsSync(values.output)) throw Error('Supply a fresh report path with --output.');
const cache = resolve(values.cache!);
const steady = join(cache, 'recordings/peek-150wpm-replay-20261129');
const detour = join(cache, 'recordings/peek-live-rejoin-0896c5e-20261202084914-5b0a11');
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8').replace(/^\ufeff/, ''));
const steadyManifest = json(join(steady, 'benchmark-manifest.json'));
const detourManifest = json(join(detour, 'rejoin-review-manifest.json'));
const drafts = json(join(steady, 'adjusted-alignments.json'));
const marks: {adjustedWavSha256: string; sampleId: string;
  reviewed: Array<{scriptPosition: number; status: string; wordEndMs: number; word: string}>} = json(values.marks!);
const detourMarks: {detourStart: number; resumeStart: number} = json(join(detour, 'verified-rejoin.json')).markersMs;
const fixtures = [
  {take: 'steady', path: join(steady, 'reading-150wpm.wav'), sha256: steadyManifest.adjustedSha256},
  {take: 'detour', path: join(detour, 'reading.wav'), sha256: detourManifest.recordedWavSha256},
];
const source = readFileSync('docs/benchmarks/reading-150.txt', 'utf8');
const script = prepareScript('prefix-replay', source, 1);
const words = script.words.map(word => source.slice(word.start, word.end));
const lexical = words.map(word => word.toLowerCase().replace(/[^a-z]/g, ''));
for (const fixture of fixtures) {
  if (createHash('sha256').update(readFileSync(fixture.path)).digest('hex') !== fixture.sha256) {
    throw Error('Saved WAV failed checksum: ' + fixture.take);
  }
}
if (marks.sampleId !== '3dee8b2070539a3802e5' || marks.adjustedWavSha256 !== fixtures[0].sha256 ||
    drafts.sha256 !== fixtures[0].sha256 || marks.reviewed.length !== 12 ||
    new Set(marks.reviewed.map(mark => mark.scriptPosition)).size !== 12 || marks.reviewed.some(mark =>
      mark.word !== words[mark.scriptPosition - 1] || mark.status !== 'confirmed' || !Number.isFinite(mark.wordEndMs))) {
  throw Error('The marks do not match the approved steady replay.');
}
const python = resolve('speech/.venv/Scripts/python.exe');
const now = () => process.hrtime.bigint();
const ms = (time: bigint) => Number(time) / 1e6;
const minScore = Math.log(.20);
const nearWords = 3;
const maxAnchorAgeMs = 900;

async function calibrate() {
  const child = spawn(python, ['-u', '-c', 'import sys,time\nfor _ in sys.stdin: print(time.perf_counter_ns(), flush=True)'],
    {stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true});
  const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]();
  let lower = -Infinity;
  let upper = Infinity;
  try {
    for (let i = 0; i < 20; i++) {
      const start = now();
      child.stdin.write('clock\n');
      const response = await lines.next();
      const end = now();
      if (response.done) throw Error('Replay clock check stopped.');
      const pythonAt = BigInt(response.value);
      lower = Math.max(lower, ms(start - pythonAt));
      upper = Math.min(upper, ms(end - pythonAt));
    }
    return {lower, upper};
  } finally {
    child.stdin.end();
  }
}

function deferred<T>() {
  let resolve!: (result: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {resolve = done; reject = fail;});
  void promise.catch(() => {});
  return {promise, resolve, reject};
}

type Fragment = {fragment: string; tokenStartMs: number; audioMs: number; score: number; computeMs: number};
type Anchor = {at: bigint; position: number; audioMs: number};
type Candidate = Fragment & {at: bigint; position: number; anchor: number};
type Outcome = 'no-anchor' | 'holding' | 'stale-anchor' | 'weak' | 'no-unique-prefix' | 'already-cued' | 'cue';

async function trial(wav: string) {
  const before = await calibrate();
  const eof = deferred<{audioEndMs: number; peakQueueMs: number}>();
  const completed = deferred<void>();
  const current: Anchor[] = [];
  const cues: Candidate[] = [];
  const outcomes: Partial<Record<Outcome, number>> = {};
  let origin: bigint | undefined;
  let phase = 'ready';
  let firstStep: {audioMs: number; stepMs: number; at: bigint} | undefined;
  let firstScore: {audioMs: number; at: bigint} | undefined;
  let prefixPeak: number | undefined;
  const cued = new Set<number>();
  function decide(row: Fragment, at: bigint): Outcome {
    const anchor = current.at(-1);
    if (!anchor) return 'no-anchor';
    if (phase !== 'following') return 'holding';
    if (ms(at - anchor.at) >= maxAnchorAgeMs) return 'stale-anchor';
    if (row.score < minScore) return 'weak';
    const near = lexical.slice(anchor.position, anchor.position + nearWords);
    const matches = near.flatMap((word, index) => word.startsWith(row.fragment) ? [index] : []);
    const match = matches[0];
    if (matches.length !== 1 || near[match] === row.fragment) return 'no-unique-prefix';
    const position = anchor.position + match + 1;
    if (cued.has(position)) return 'already-cued';
    cued.add(position);
    cues.push({...row, at: now(), position, anchor: anchor.position});
    return 'cue';
  }
  const port = createSpeechPort({
    executable: python,
    args: [resolve('tools/replay-word-prefix-worker.py'), '--cache', cache, '--replay', wav],
    assetDirectory: resolve('tools/speech-assets'),
    requestTimeoutMs: 75_000,
    onReplayEnd: eof.resolve,
    spawn(file, args, opts) {
      const child = spawn(file, args, {...opts, env: {...process.env, PYTHONDONTWRITEBYTECODE: '1',
        PYTHONPATH: join(cache, 'handy-reference/python')}});
      createInterface({input: child.stderr}).on('line', line => {
        const at = now();
        try {
          if (line.startsWith('PEEK_REPLAY_ORIGIN_NS=')) origin = BigInt(line.split('=')[1]);
          if (line.startsWith('PREFIX_FIRST_STEP=')) firstStep = {...JSON.parse(line.slice(18)), at};
          if (line.startsWith('PREFIX_PEAK_QUEUE=')) prefixPeak = JSON.parse(line.slice(18)).ms;
          if (line.startsWith('PREFIX_FAILURE=')) throw Error(JSON.parse(line.slice(15)).message);
          if (!line.startsWith('PREFIX_SCORE=')) return;
          const row: Fragment = JSON.parse(line.slice(13));
          if (!firstScore) firstScore = {audioMs: row.audioMs, at};
          if (row.tokenStartMs > row.audioMs || !Number.isFinite(row.score)) throw Error('Invalid prefix evidence.');
          const outcome = decide(row, at);
          outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
        } catch (error) {
          eof.reject(error instanceof Error ? error : Error(String(error)));
        }
      });
      return child;
    },
  });
  const offError = port.onError(error => eof.reject(Error(error.message)));
  const session = createSessionController({
    speech: {...port, async stop(id) {await eof.promise; await port.stop(id);}},
    newId: randomUUID, now: () => ms(now()),
    onAccepted({wordIndex, update}) {
      if (!update.isFinal) current.push({at: now(), position: wordIndex + 1, audioMs: update.audioEndMs});
    },
  });
  const offState = session.subscribe(state => {
    phase = state.phase;
    if (phase === 'error') {
      const error = Error(state.error?.message ?? 'Parakeet replay failed.');
      eof.reject(error);
      completed.reject(error);
    }
    if (phase === 'completed') completed.resolve();
  });
  const tick = setInterval(() => session.tick(), 25);
  const deadline = setTimeout(() => eof.reject(Error('Prefix replay timed out.')), 175_000);
  try {
    await session.select(script);
    const prepared = await session.prepare({id: 'parakeet-unified-en-0.6b-Q4_K_M', runtime: 'parakeet-vulkan-replay',
      modelFile: join(cache, 'handy-reference/verified-parakeet-unified-en-0.6b-Q4_K_M.gguf'), deviceName: 'GTX 1650 Ti'});
    if (prepared.phase !== 'ready') throw Error(prepared.error?.message ?? 'Replay did not prepare.');
    await session.play('file-only');
    const end = await eof.promise;
    if (session.snapshot().runId === null) await completed.promise;
    const after = await calibrate();
    const lower = Math.max(before.lower, after.lower);
    const upper = Math.min(before.upper, after.upper);
    if (upper < lower || upper - lower > 2 || origin === undefined || !firstStep || !firstScore || prefixPeak === undefined) {
      throw Error('Missing replay timing or decoder evidence.');
    }
    const ready = <T extends {at: bigint; audioMs: number}>({at, ...rest}: T) => {
      const readyMs = ms(at - origin!) - (lower + upper) / 2;
      if (readyMs < rest.audioMs - (upper - lower) / 2) throw Error('Replay delivered future audio.');
      return {...rest, readyMs};
    };
    return {end, prefixPeak, clockSpanMs: upper - lower, firstStep: ready(firstStep), firstScore: ready(firstScore),
      outcomes, current: current.map(ready), cues: cues.map(ready)};
  } finally {
    clearTimeout(deadline);
    clearInterval(tick);
    offState();
    offError();
    try { await session.close(); } finally { await port.close(); }
  }
}

const runs: Array<Awaited<ReturnType<typeof trial>>> = [];
const retries: {take: string; error: string}[] = [];
for (const fixture of fixtures) {
  console.log('Replaying', fixture.take, 'through both decoders');
  let run: Awaited<ReturnType<typeof trial>>;
  try {
    try { run = await trial(fixture.path); }
    catch (error) {
      if (!(error instanceof Error) || !error.message.includes('overloaded')) throw error;
      retries.push({take: fixture.take, error: error.message});
      console.log('Discarding overloaded replay and retrying', fixture.take);
      run = await trial(fixture.path);
    }
  } catch (error) {
    writeFileSync(values.output, JSON.stringify({status: 'incomplete', fixtures, retries, runs, error: String(error)}, null, 2)
      + '\n', {flag: 'wx'});
    throw error;
  }
  runs.push(run);
  console.log(JSON.stringify({currentPositions: run.current.length, cues: run.cues.length,
    firstStep: run.firstStep, firstScore: run.firstScore, anchorDecisions: run.outcomes}));
}
const [steadyRun, detourRun] = runs;
const sample = marks.reviewed.map(mark => {
  const position = mark.scriptPosition;
  const index = position - 1;
  const current = steadyRun.current.find(row => row.position === position);
  const cue = steadyRun.cues.find(row => row.position === position);
  const draftOnsets = Object.fromEntries(Object.entries(drafts.engines).flatMap(([name, details]) => {
    const engine = details as {matches: Record<number, number>; words: {startMs: number}[]};
    const match = engine.words[engine.matches[index]];
    return match ? [[name, match.startMs]] : [];
  }));
  return {position, word: mark.word, wordEndMs: mark.wordEndMs, draftOnsets,
    currentMsFromEnd: current ? current.readyMs - mark.wordEndMs : null,
    prefixMsFromEnd: cue ? cue.readyMs - mark.wordEndMs : null,
    leadMs: cue && current ? current.readyMs - cue.readyMs : null,
    fallback: !cue || Boolean(current && cue.readyMs >= current.readyMs)};
});
const falseCueChecks = {
  knownOmittedWord: steadyRun.cues.filter(row => row.position === 29),
  knownSubstitutedWord: steadyRun.cues.filter(row => row.position === 96),
  markedDetour: detourRun.cues.filter(row => row.readyMs >= detourMarks.detourStart && row.readyMs < detourMarks.resumeStart),
};
const summary = {early: sample.filter(row => !row.fallback && row.leadMs !== null).length,
  fallback: sample.filter(row => row.fallback).length, sample, falseCueChecks};
writeFileSync(values.output, JSON.stringify({status: 'complete', fixtures, retries, nearWords, minScore, maxAnchorAgeMs,
  detourMarks, runs, ...summary}, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify(summary, null, 2));
