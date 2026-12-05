import {spawn} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {delimiter, join, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {parseArgs} from 'node:util';
import {prepareScript} from '../src/domain/script/prepare';
import {createSessionController} from '../src/domain/session/controller';
import {createSpeechPort} from '../src/main/speech/SpeechPort';

const {values} = parseArgs({options: {
  cache: {type: 'string', default: 'D:/PeekCache'},
  marks: {type: 'string', default: join(process.env.USERPROFILE ?? '.', 'Downloads/peek-150wpm-listening-marks.json')},
  output: {type: 'string'},
}});
if (!values.output || existsSync(values.output)) throw Error('Supply a fresh local report path with --output.');
const cache = resolve(values.cache!);
const recordings = join(cache, 'recordings');
const steady = join(recordings, 'peek-150wpm-replay-20261129');
const detour = join(recordings, 'peek-live-rejoin-0896c5e-20261202084914-5b0a11');
const scriptPath = resolve('docs/benchmarks/reading-150.txt');
const source = readFileSync(scriptPath, 'utf8');
const script = prepareScript('script-replay', source, 1);
const scriptWords = script.words.map(word => source.slice(word.start, word.end));
const python = resolve('speech/.venv/Scripts/python.exe');
const qpc = () => process.hrtime.bigint();
const ms = (value: bigint) => Number(value) / 1e6;
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8').replace(/^\ufeff/, ''));
const model = {
  id: 'parakeet-unified-en-0.6b-Q4_K_M',
  runtime: 'parakeet-vulkan-replay',
  modelFile: join(cache, 'handy-reference/verified-parakeet-unified-en-0.6b-Q4_K_M.gguf'),
  deviceName: 'GTX 1650 Ti',
} as const;

const marks: {adjustedWavSha256: string; sampleId: string;
  reviewed: {scriptPosition: number; word: string; status: string; wordEndMs: number}[]} = json(resolve(values.marks!));
const steadyManifest = json(join(steady, 'benchmark-manifest.json'));
const detourManifest = json(join(detour, 'rejoin-review-manifest.json'));
const detourMarks = json(join(detour, 'verified-rejoin.json')).markersMs;
const drafts = json(join(steady, 'adjusted-alignments.json'));
const steadySha = steadyManifest.adjustedSha256;
if (marks.adjustedWavSha256 !== steadySha || drafts.sha256 !== steadySha || marks.sampleId !== '3dee8b2070539a3802e5' ||
    marks.reviewed.length !== 12 || new Set(marks.reviewed.map(row => row.scriptPosition)).size !== 12) {
  throw Error('Saved word marks do not match the approved steady replay.');
}
for (const mark of marks.reviewed) {
  if (mark.status !== 'confirmed' || !Number.isFinite(mark.wordEndMs) || mark.word !== scriptWords[mark.scriptPosition - 1]) {
    throw Error('Saved word mark failed validation.');
  }
}
const fixtures = [
  {name: 'steady', wav: join(steady, 'reading-150wpm.wav'), sha256: steadySha},
  {name: 'detour', wav: join(detour, 'reading.wav'), sha256: detourManifest.recordedWavSha256},
] as const;
for (const fixture of fixtures) {
  if (createHash('sha256').update(readFileSync(fixture.wav)).digest('hex') !== fixture.sha256) {
    throw Error('Saved WAV failed its checksum: ' + fixture.name);
  }
}

// Windows uses QPC for both clocks. Bracket any offset before and after playback.
async function clockBounds() {
  const child = spawn(python, ['-u', '-c', 'import sys,time\nfor _ in sys.stdin: print(time.perf_counter_ns(), flush=True)'],
    {stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true});
  const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]();
  let lower = -Infinity;
  let upper = Infinity;
  try {
    for (let i = 0; i < 20; i++) {
      const start = qpc();
      child.stdin.write('clock\n');
      const reply = await lines.next();
      const end = qpc();
      if (reply.done) throw Error('Clock check stopped.');
      const pythonTime = BigInt(reply.value);
      lower = Math.max(lower, ms(start - pythonTime));
      upper = Math.min(upper, ms(end - pythonTime));
    }
  } finally {
    child.stdin.end();
  }
  return {lower, upper};
}

type Advance = {position: number; readyMs: number; audioEndMs: number; evidenceStartMs?: number; evidenceEndMs?: number;
  confidence?: number; endpoint?: boolean};
type Replay = {advance: Advance[]; peakQueueMs: number; audioEndMs: number; clockSpanMs: number};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return {promise, resolve, reject};
}

async function replay(engine: 'current' | 'matcher', wav: string): Promise<Replay> {
  const before = await clockBounds();
  let origin: bigint | undefined;
  const end = deferred<{audioEndMs: number; peakQueueMs: number}>();
  const stopped = deferred<void>();
  const work: Array<{at: bigint; data: Omit<Advance, 'readyMs'>}> = [];
  const port = createSpeechPort({
    executable: python,
    args: [resolve('tools/replay-script-match-worker.py'), engine, '--replay', wav, '--script', scriptPath,
      '--vosk-model', join(cache, 'word-timing/vosk-model-small-en-us-0.15')],
    assetDirectory: resolve('tools/speech-assets'),
    requestTimeoutMs: 75_000,
    onReplayEnd: end.resolve,
    spawn(file, args, options) {
      const path = [join(cache, 'handy-reference/python'), join(cache, 'word-timing/packages')].join(delimiter);
      const child = spawn(file, args, {...options, env: {...process.env, PYTHONPATH: path, PYTHONDONTWRITEBYTECODE: '1'}});
      createInterface({input: child.stderr}).on('line', line => {
        const match = /^PEEK_REPLAY_ORIGIN_NS=(\d+)$/.exec(line);
        if (match) origin = BigInt(match[1]);
      });
      return child;
    },
  });
  let failure: Error | undefined;
  const offError = port.onError(error => {
    failure = Error(error.code + ' ' + error.message);
    end.reject(failure);
  });
  // Errors can arrive before load/start finish. Attach the rejection handler now.
  void end.promise.catch(() => {});
  const deadline = setTimeout(() => end.reject(Error('Replay timed out.')), 180_000);
  const session = engine === 'current' ? createSessionController({
    speech: {...port, async stop(id) {
      await end.promise;
      await port.stop(id);
    }},
    newId: randomUUID,
    now: () => ms(qpc()),
    onAccepted({wordIndex, update}) {
      if (!update.isFinal) work.push({at: qpc(), data: {position: wordIndex + 1, audioEndMs: update.audioEndMs}});
    },
  }) : undefined;
  const tick = session && setInterval(() => session.tick(), 25);
  const offState = session?.subscribe(state => {
    if (state.phase === 'completed') stopped.resolve();
    if (state.phase === 'error') end.reject(Error(state.error?.message ?? 'Reader failed.'));
  });
  let runId: string | undefined;
  try {
    if (session) {
      await session.select(script);
      const prepared = await session.prepare(model);
      if (prepared.phase !== 'ready') throw failure ?? Error(prepared.error?.message ?? 'Current reader was not ready.');
      if ((await session.play('file-only')).phase === 'error') throw failure ?? Error('Current reader could not replay.');
    } else {
      port.onUpdate(update => {
        const proof = JSON.parse(update.text);
        const {position, evidenceStartMs, evidenceEndMs, confidence, endpoint} = proof;
        if (!Number.isInteger(position) || position < 2 || position > scriptWords.length ||
            !Number.isFinite(evidenceStartMs) || !Number.isFinite(evidenceEndMs) ||
            evidenceStartMs >= evidenceEndMs || evidenceEndMs > update.audioEndMs) {
          end.reject(Error('Matcher published invalid audio evidence.'));
          return;
        }
        work.push({at: qpc(), data: {position, audioEndMs: update.audioEndMs, evidenceStartMs, evidenceEndMs, confidence, endpoint}});
      });
      await port.loadModel(model);
      runId = randomUUID();
      await port.start({runId, deviceId: 'file-only'});
    }
    const result = await end.promise;
    if (failure) throw failure;
    if (runId) await port.stop(runId);
    else if (session!.snapshot().runId === null) await stopped.promise;
    if (failure || origin === undefined) throw failure ?? Error('Missing replay clock.');
    const after = await clockBounds();
    const lower = Math.max(before.lower, after.lower);
    const upper = Math.min(before.upper, after.upper);
    if (upper < lower || upper - lower > 2) throw Error('Replay clock could not be calibrated.');
    const advance = work.map(({at, data}) => ({...data, readyMs: ms(at - origin!) - (lower + upper) / 2}));
    if (advance.some(event => event.readyMs < event.audioEndMs - (upper - lower) / 2)) {
      throw Error('Replay exposed future audio.');
    }
    return {advance, audioEndMs: result.audioEndMs, peakQueueMs: result.peakQueueMs, clockSpanMs: upper - lower};
  } finally {
    clearTimeout(deadline);
    clearInterval(tick);
    offState?.();
    offError();
    try { await session?.close(); } finally { await port.close(); }
  }
}

function first(run: Replay, position: number) {
  return run.advance.find(event => event.position === position);
}

function summarize(steadyCurrent: Replay, steadyMatcher: Replay, detourCurrent: Replay, detourMatcher: Replay) {
  const words = marks.reviewed.map(mark => {
    const index = mark.scriptPosition - 1;
    const baseline = first(steadyCurrent, mark.scriptPosition)?.readyMs;
    const match = first(steadyMatcher, mark.scriptPosition)?.readyMs;
    const draftOnsets = Object.fromEntries(Object.entries(drafts.engines).flatMap(([name, row]) => {
      const engine = row as {matches: Record<number, number>; words: {startMs: number}[]};
      const aligned = engine.words[engine.matches[index]];
      return aligned ? [[name, aligned.startMs]] : [];
    }));
    return {position: mark.scriptPosition, word: mark.word, wordEndMs: mark.wordEndMs, draftOnsets,
      currentMsFromEnd: baseline === undefined ? null : baseline - mark.wordEndMs,
      matcherMsFromEnd: match === undefined ? null : match - mark.wordEndMs,
      pairedMatcherMinusCurrentMs: match === undefined || baseline === undefined ? null : match - baseline};
  });
  const paired = words.flatMap(row => row.pairedMatcherMinusCurrentMs === null ? [] : [row.pairedMatcherMinusCurrentMs]).sort((a, b) => a - b);
  const medianPairedMs = paired.length ? (paired[Math.floor((paired.length - 1) / 2)] + paired[Math.floor(paired.length / 2)]) / 2 : null;
  const steadyResult = (run: Replay) => ({
    markedReached: words.filter(row => first(run, row.position)).length,
    missedPositions: words.filter(row => !first(run, row.position)).map(row => row.position),
    acceptedSpeakerVerifiedUnspokenExactPositions: [29, 96].filter(position => first(run, position)),
    acceptedContractionPositions: [134, 135].filter(position => first(run, position)),
    distinctAcceptedPositions: new Set(run.advance.map(row => row.position)).size,
    furthestPosition: Math.max(0, ...run.advance.map(row => row.position)),
  });
  const detourResult = (run: Replay) => {
    const {detourStart, resumeStart, referenceEnd} = detourMarks;
    const entry = run.advance.findLast(row => row.readyMs < detourStart)?.position ?? 0;
    const during = run.advance.filter(row => row.readyMs >= detourStart && row.readyMs < resumeStart);
    const firstReturn = run.advance.find(row => row.readyMs >= resumeStart && row.position >= 34 && row.position <= 39);
    const reference = run.advance.find(row => row.readyMs >= resumeStart && row.position >= 37 && row.position <= 39);
    return {entry, during, firstReturn, firstReturnMs: firstReturn ? firstReturn.readyMs - resumeStart : null,
      referenceOrLaterMsFromReferenceEnd: reference ? reference.readyMs - referenceEnd : null};
  };
  return {words, medianPairedMs, steady: {current: steadyResult(steadyCurrent), matcher: steadyResult(steadyMatcher)},
    detour: {current: detourResult(detourCurrent), matcher: detourResult(detourMatcher)}};
}

const all: Replay[] = [];
for (const fixture of fixtures) {
  for (const engine of ['current', 'matcher'] as const) {
    console.log('Replaying', fixture.name, 'with', engine);
    const result = await replay(engine, fixture.wav);
    all.push(result);
    console.log(JSON.stringify({positions: result.advance.length, peakQueueMs: result.peakQueueMs, clockSpanMs: result.clockSpanMs}));
  }
}
const comparisons = summarize(all[0], all[1], all[2], all[3]);
writeFileSync(resolve(values.output), JSON.stringify({fixtures, comparisons, trials: all}, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify(comparisons, null, 2));
