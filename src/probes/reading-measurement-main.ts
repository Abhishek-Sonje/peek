import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {writeSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {app, BrowserWindow, screen} from 'electron';
import {prepareScript} from '../domain/script/prepare';
import {createSessionController} from '../domain/session/controller';
import {createProtectedWindow} from '../main/platform/protectedWindow';
import {createSpeechPort, type ReplayEnd} from '../main/speech/SpeechPort';

function emit(event: string, fields: object = {}) {
  writeSync(1, JSON.stringify({event, ...fields}) + '\n');
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {resolve = done;});
  return {promise, resolve};
}

// Identify the interpreter running the real entry point, even when a Windows venv shim launches it.
const identifyWorker = [
  'import os, runpy, sys',
  'sys.argv.pop(0)',
  'sys.path.insert(0, os.path.dirname(sys.argv[0]))',
  'print("PEEK_WORKER_PID=" + str(os.getpid()), file=sys.stderr, flush=True)',
  'runpy.run_path(sys.argv[0], run_name="__main__")',
].join('\n');

async function measure() {
  const [wav, scriptPath, modelFile, python, profile] = process.argv.slice(2);
  if (process.platform !== 'win32' || !wav || !scriptPath || !modelFile || !python || !profile) {
    throw Error('Windows measurement requires a replay WAV, script, model, Python executable and temporary profile');
  }
  app.setPath('userData', profile);
  await app.whenReady();
  const source = await readFile(scriptPath, 'utf8');
  const script = prepareScript('reading-measurement', source, 1);
  if (!script.tokens.length || script.words.length > 240) throw Error('Expected a short benchmark script');
  const words = script.words.map((word, index) => ({
    text: source.slice(word.start, word.end),
    startsParagraph: word.paragraph !== script.words[index - 1]?.paragraph,
  }));
  const area = screen.getPrimaryDisplay().workArea;
  const {window, requestState} = await createProtectedWindow(options => new BrowserWindow({
    ...options,
    title: 'Peek reading measurement',
    x: area.x + Math.max(0, Math.round((area.width - 620) / 2)),
    y: area.y + 8,
    height: 116,
    frame: false,
    resizable: false,
    useContentSize: true,
    webPreferences: {...options.webPreferences, preload: resolve('src/probes/reading-measurement-preload.cjs')},
  }), resolve('src/probes/reading-measurement.html'));
  const contents = (window as BrowserWindow).webContents;
  contents.on('will-navigate', event => event.preventDefault());
  const rendererPid = contents.getOSProcessId();
  const pending = new Map<number, number>();
  const visualMs: number[] = [];
  let wordIndex = 0;
  let sequence = 1;
  let presented = 0;
  let superseded = 0;
  const initialFrame = deferred<void>();
  const replayDone = deferred<ReplayEnd | string>();
  const workerIdentity = deferred<number>();
  let workerLauncherPid: number | undefined;
  let finishingFrame: ReturnType<typeof deferred<void>> | undefined;
  const observer = setTimeout(() => replayDone.resolve('reading-timeout'), 150_000);

  (window as BrowserWindow).on('closed', () => replayDone.resolve('reading-window-closed'));
  contents.on('render-process-gone', () => replayDone.resolve('reading-renderer-exited'));
  contents.beginFrameSubscription(false, image => {
    const at = performance.now();
    const {width, height} = image.getSize();
    if (width < 20 || height < 20) return;
    const pixel = image.crop({x: 5, y: height - 6, width: 1, height: 1}).toBitmap();
    const tag = pixel[0];
    if (tag < 1 || tag > sequence || tag <= presented || pixel[1] !== tag || pixel[2] !== tag) return;
    presented = tag;
    initialFrame.resolve();
    for (const [previous, acceptedAt] of pending) {
      if (previous > tag) break;
      if (previous === tag) visualMs.push(at - acceptedAt);
      else superseded++;
      pending.delete(previous);
    }
    if (!pending.size) finishingFrame?.resolve();
  });
  contents.send('reading-measurement:frame', {sequence, wordIndex, words});
  const port = createSpeechPort({
    executable: python,
    args: ['-u', '-c', identifyWorker, resolve('speech/entrypoint.py'), '--replay', wav],
    assetDirectory: resolve('tools/speech-assets'),
    requestTimeoutMs: 25_000,
    spawn(file, args, options) {
      const child = spawn(file, args, options);
      workerLauncherPid = child.pid;
      createInterface({input: child.stderr}).on('line', line => {
        const match = /^PEEK_WORKER_PID=(\d+)$/.exec(line);
        if (match) workerIdentity.resolve(Number(match[1]));
      });
      return child;
    },
    onReplayEnd(event) {
      emit('replay-end');
      replayDone.resolve(event);
    },
  });
  const unsubscribe = port.onError(error => replayDone.resolve(error.code));
  const session = createSessionController({
    speech: {...port, async stop(id) {
      await replayDone.promise;
      await port.stop(id);
    }},
    newId: randomUUID,
    now: () => performance.now(),
    onAccepted(event) {
      if (event.wordIndex === wordIndex || contents.isDestroyed()) return;
      wordIndex = event.wordIndex;
      pending.set(++sequence, event.receivedAtMs);
      contents.send('reading-measurement:frame', {sequence, wordIndex});
    },
  });
  const tick = setInterval(() => session.tick(), 25);

  try {
    await session.select(script);
    const prepared = await session.prepare({
      id: 'parakeet-unified-en-0.6b-Q4_K_M',
      runtime: 'parakeet-vulkan-replay',
      modelFile,
      deviceName: 'GTX 1650 Ti',
    });
    if (prepared.phase !== 'ready') throw Error(prepared.error?.code ?? 'speech-worker-not-ready');
    const workerPid = await Promise.race([
      Promise.all([initialFrame.promise, workerIdentity.promise]).then(([, pid]) => pid),
      delay(5000).then(() => {throw Error('initial-compositor-frame-or-worker-identity-missing');}),
    ]);
    emit('ready', {hostPid: process.pid, workerPid, workerLauncherPid, rendererPid,
      protection: requestState, electron: process.versions.electron});
    const snapshot = await session.play('file-replay');
    if (snapshot.phase !== 'following') throw Error(snapshot.error?.code ?? 'replay-did-not-start');
    emit('replay-start');
    const end = await replayDone.promise;
    if (typeof end === 'string') throw Error(end);
    if (pending.size) {
      finishingFrame = deferred<void>();
      await Promise.race([finishingFrame.promise, delay(1000)]);
    }
    emit('result', {audioEndMs: end.audioEndMs, peakQueueMs: end.peakQueueMs, lastWordIndex: wordIndex,
      scriptWords: words.length, proposedFrames: sequence - 1, visualMs, superseded, unobserved: pending.size});
  } finally {
    replayDone.resolve('closing');
    unsubscribe();
    clearInterval(tick);
    clearTimeout(observer);
    if (!contents.isDestroyed()) contents.endFrameSubscription();
    try { await session.close(); }
    finally { await port.close(); }
  }
}

app.on('window-all-closed', () => { /* Let the observer report the failed session. */ });
void measure().then(() => app.exit(0), cause => {
  emit('failure', {reason: cause instanceof Error ? cause.message : 'reading-measurement-failed'});
  app.exit(1);
});
