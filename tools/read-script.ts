import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {prepareScript} from '../src/domain/script/prepare';
import {createSessionController} from '../src/domain/session/controller';
import type {SessionSnapshot} from '../src/domain/session/types';
import {createSpeechPort, type ReplayEnd} from '../src/main/speech/SpeechPort';
import type {ModelRef, SherpaModelRef} from '../src/shared/speech';

type Options = {
  source: string;
  model: ModelRef;
  device: string;
  worker: Parameters<typeof createSpeechPort>[0];
  print: (row: object) => void;
  signal: AbortSignal;
  now?: () => number;
  drainReplay?: boolean;
};

export async function readScript({source, model, device, worker, print, signal, drainReplay = false, now = () => performance.now()}: Options) {
  const script = prepareScript('cli', source, 1);
  if (!script.tokens.length) throw Error('empty-script');

  let finish!: () => void;
  const finished = new Promise<void>(resolve => {finish = resolve;});
  let replayEnd: ReplayEnd | undefined;
  let failed = false;
  let last: SessionSnapshot | undefined;
  let accepted: {wordIndex: number; receivedAtMs: number; audioEndMs: number} | undefined;

  let settleReplay!: () => void;
  const replaySettled = new Promise<void>(resolve => {settleReplay = resolve;});
  const port = createSpeechPort({...worker, onReplayEnd: event => {
    replayEnd = event;
    settleReplay();
    finish();
  }});
  const unsubscribeError = port.onError(error => {
    settleReplay();
    if (drainReplay && !replayEnd) {
      failed = true;
      print({event: 'replay-error', error: error.code});
      finish();
    }
  });
  const speech = drainReplay ? {...port, async stop(runId: string) {
    // A completed tracker can retire its run while the benchmark drains the WAV.
    await replaySettled;
    await port.stop(runId);
  }} : port;
  const session = createSessionController({
    speech, now, newId: randomUUID,
    onAccepted: ({wordIndex, receivedAtMs, update}) => {
      accepted = {wordIndex, receivedAtMs, audioEndMs: update.audioEndMs};
    },
  });
  const unsubscribe = session.subscribe(snapshot => {
    const {phase, wordIndex, error} = snapshot;
    if (phase === 'idle' || (!accepted && phase === last?.phase && wordIndex === last.wordIndex)) return;
    const word = script.words[wordIndex];
    const speechEvidence = accepted?.wordIndex === wordIndex ? accepted : undefined;
    if (speechEvidence) accepted = undefined;
    last = snapshot;
    print({
      phase, wordIndex, visibleWord: word ? source.slice(word.start, word.end) : '',
      receivedAtMs: speechEvidence?.receivedAtMs ?? now(),
      ...(speechEvidence && {audioEndMs: speechEvidence.audioEndMs}),
      ...(error && {error: error.code}),
    });
    if (phase === 'error') failed = true;
    if (phase === 'completed' || failed) finish();
  });
  const cancel = () => {
    settleReplay();
    finish();
  };
  signal.addEventListener('abort', cancel, {once: true});
  const timer = setInterval(() => session.tick(), 25);
  try {
    if (!signal.aborted) await session.select(script);
    if (!signal.aborted) await session.prepare(model);
    if (!signal.aborted && !failed) await session.play(device);
    if (!signal.aborted) await finished;
    if (replayEnd) print({event: 'replay-ended', audioEndMs: replayEnd.audioEndMs, peakQueueMs: replayEnd.peakQueueMs});
  } finally {
    clearInterval(timer);
    signal.removeEventListener('abort', cancel);
    try { await session.close(); }
    finally {
      unsubscribe();
      unsubscribeError();
      await speech.close();
    }
  }
  return failed ? 1 : 0;
}

type Catalog = {developmentRoot: string; models: Array<{
  id: string; directory: string; runtime: SherpaModelRef['runtime'];
  files: Record<keyof SherpaModelRef['files'], {name: string}>;
}>};
const project = fileURLToPath(new URL('..', import.meta.url));

async function main() {
  const {values} = parseArgs({options: {
    script: {type: 'string'}, model: {type: 'string'}, device: {type: 'string', default: 'default'}, replay: {type: 'string'},
    'drain-replay': {type: 'boolean'},
    'parakeet-model-file': {type: 'string'},
    'parakeet-device': {type: 'string'},
  }});
  const modelFile = values['parakeet-model-file'];
  const deviceName = values['parakeet-device'];
  if (!values.script || !values.model || (values['drain-replay'] && !values.replay)) throw Error('usage');
  let model: ModelRef;
  if (modelFile !== undefined || deviceName !== undefined) {
    if (!modelFile || !deviceName?.trim() || !values.replay) throw Error('parakeet-replay-usage');
    model = {id: values.model, runtime: 'parakeet-vulkan-replay', modelFile: resolve(modelFile), deviceName};
  } else {
    const catalog: Catalog = JSON.parse(await readFile(join(project, 'tools/models.lock.json'), 'utf8'));
    const entry = catalog.models.find(model => model.id === values.model);
    if (!entry) throw Error('unknown-model');
    const root = resolve(process.env.PEEK_MODEL_ROOT ?? catalog.developmentRoot, entry.directory);
    const files = Object.fromEntries(Object.entries(entry.files).map(([key, asset]) => [key, join(root, asset.name)])) as SherpaModelRef['files'];
    model = {id: entry.id, runtime: entry.runtime, root, files};
  }
  const source = await readFile(values.script, 'utf8');
  const executable = process.env.PEEK_PYTHON ?? join(project, 'speech/.venv',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const abort = new AbortController();
  const cancel = () => abort.abort();
  process.on('SIGINT', cancel);
  process.on('SIGTERM', cancel);
  try {
    const args = [join(project, 'speech/entrypoint.py')];
    if (values.replay !== undefined) args.push('--replay', resolve(values.replay));
    process.exitCode = await readScript({source, model, device: values.device, drainReplay: values['drain-replay'],
      worker: {executable, args, assetDirectory: process.env.PEEK_SPEECH_ASSETS ?? join(project, 'tools/speech-assets')},
      print: row => process.stdout.write(JSON.stringify(row) + '\n'), signal: abort.signal,
    });
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(cause => {
    const message = {
      'empty-script': 'The script has no speakable words.',
      'unknown-model': 'The selected model ID is absent from tools/models.lock.json.',
      'parakeet-replay-usage': 'Parakeet requires --replay, --parakeet-model-file, and --parakeet-device.',
      usage: 'Usage: npm run read:script -- --script <file> --model <id> [--device <id>] [--replay <wav> [--drain-replay]]',
    }[cause instanceof Error ? cause.message : ''];
    process.stderr.write((message ?? 'Script following failed. Check the script, local model assets, and speech worker setup.') + '\n');
    process.exitCode = 1;
  });
}
