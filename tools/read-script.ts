import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {prepareScript} from '../src/domain/script/prepare';
import {createSessionController} from '../src/domain/session/controller';
import type {SessionSnapshot} from '../src/domain/session/types';
import {createSpeechPort, type ReplayEnd} from '../src/main/speech/SpeechPort';
import type {ModelRef} from '../src/shared/speech';

type Options = {
  source: string;
  model: ModelRef;
  device: string;
  worker: Parameters<typeof createSpeechPort>[0];
  print: (row: object) => void;
  signal: AbortSignal;
  now?: () => number;
};

export async function readScript({source, model, device, worker, print, signal, now = () => performance.now()}: Options) {
  const script = prepareScript('cli', source, 1);
  if (!script.tokens.length) throw Error('empty-script');

  let finish!: () => void;
  const finished = new Promise<void>(resolve => {finish = resolve;});
  let replayEnd: ReplayEnd | undefined;
  let failed = false;
  let last: SessionSnapshot | undefined;
  let accepted: {wordIndex: number; receivedAtMs: number; audioEndMs: number} | undefined;

  const speech = createSpeechPort({...worker, onReplayEnd: event => {
    replayEnd = event;
    finish();
  }});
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
  signal.addEventListener('abort', finish, {once: true});
  const timer = setInterval(() => session.tick(), 25);
  try {
    if (!signal.aborted) await session.select(script);
    if (!signal.aborted) await session.prepare(model);
    if (!signal.aborted && !failed) await session.play(device);
    if (!signal.aborted) await finished;
    if (replayEnd) print({event: 'replay-ended', audioEndMs: replayEnd.audioEndMs, peakQueueMs: replayEnd.peakQueueMs});
  } finally {
    clearInterval(timer);
    signal.removeEventListener('abort', finish);
    try { await session.close(); }
    finally {
      unsubscribe();
      await speech.close();
    }
  }
  return failed ? 1 : 0;
}

type Catalog = {developmentRoot: string; models: Array<{
  id: string; directory: string; runtime: ModelRef['runtime'];
  files: Record<keyof ModelRef['files'], {name: string}>;
}>};
const project = fileURLToPath(new URL('..', import.meta.url));

async function main() {
  const {values} = parseArgs({options: {
    script: {type: 'string'}, model: {type: 'string'}, device: {type: 'string', default: 'default'}, replay: {type: 'string'},
  }});
  if (!values.script || !values.model) throw Error('usage');
  const catalog: Catalog = JSON.parse(await readFile(join(project, 'tools/models.lock.json'), 'utf8'));
  const entry = catalog.models.find(model => model.id === values.model);
  if (!entry) throw Error('unknown-model');
  const root = resolve(process.env.PEEK_MODEL_ROOT ?? catalog.developmentRoot, entry.directory);
  const files = Object.fromEntries(Object.entries(entry.files).map(([key, asset]) => [key, join(root, asset.name)])) as ModelRef['files'];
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
    process.exitCode = await readScript({source, model: {...entry, root, files}, device: values.device,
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
      usage: 'Usage: npm run read:script -- --script <file> --model <id> [--device <id>] [--replay <wav>]',
    }[cause instanceof Error ? cause.message : ''];
    process.stderr.write((message ?? 'Script following failed. Check the script, local model assets, and speech worker setup.') + '\n');
    process.exitCode = 1;
  });
}
