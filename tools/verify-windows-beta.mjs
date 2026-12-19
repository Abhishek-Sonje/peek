import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {closeSync, createReadStream, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, rmSync, statSync} from 'node:fs';
import {createRequire} from 'node:module';
import {basename, dirname, join, normalize, resolve} from 'node:path';

const require = createRequire(import.meta.url);
const {extractFile} = require('@electron/asar');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));

const installer = resolve(process.argv[2]);
const {version} = readJson('package.json');
assert.equal(basename(installer), `Peek-${version}-Windows-x64-Setup.exe`);
const assets = [
  readJson('tools/models.lock.json').vad,
  ...readJson('tools/windows-beta-assets.json').notices,
];

async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

const build = resolve('build');
mkdirSync(build, {recursive: true});
const scratch = mkdtempSync(join(build, 'windows-payload-'));
const extract = (file, destination, ...filters) =>
  execFileSync('7z.exe', ['x', '-y', `-o${destination}`, file, ...filters], {timeout: 180_000, windowsHide: true});

try {
  extract(installer, scratch, '-ir!app-64.7z');
  const payload = join(scratch, 'payload');
  extract(join(scratch, '$PLUGINSDIR', 'app-64.7z'), payload);

  const executable = join(payload, 'Peek.exe');
  const resources = join(payload, 'resources');
  assert.deepEqual(readFileSync(join(resources, 'Peek-LICENSE.txt')), readFileSync('LICENSE'));
  const asar = join(resources, 'app.asar');
  const {version: embeddedVersion, main} = JSON.parse(extractFile(asar, 'package.json'));
  assert.equal(embeddedVersion, version);

  for (const entry of [main, 'src/renderer/peek-main.html', 'src/renderer/peek-reader.html']) {
    assert.ok(extractFile(asar, normalize(entry)).length, `Missing app payload: ${entry}`);
  }

  const header = Buffer.alloc(4096);
  const handle = openSync(executable, 'r');
  try {
    assert.equal(readSync(handle, header), header.length, 'Incomplete executable header');
  } finally {
    closeSync(handle);
  }
  assert.equal(header.subarray(0, 2).toString(), 'MZ');
  const peOffset = header.readUInt32LE(0x3c);
  assert.equal(header.readUInt32LE(peOffset), 0x4550);
  assert.equal(header.readUInt16LE(peOffset + 4), 0x8664, 'Expected an x64 Peek executable');

  const speechAssets = join(resources, 'speech-assets');
  for (const asset of assets) {
    const path = join(speechAssets, asset.name);
    assert.equal(statSync(path).size, asset.bytes, asset.name);
    assert.equal(await sha256(path), asset.sha256, asset.name);
  }
  assert.deepEqual(readJson(join(speechAssets, 'vad.lock.json')), assets[0]);
  assert.ok(!existsSync(join(speechAssets, readJson('tools/windows-beta-assets.json').model.name)),
    'The Parakeet download must not be bundled');

  const runtime = join(resources, 'bin', 'peek-runtime');
  const audio = join(runtime, '_internal', '_sounddevice_data', 'portaudio-binaries');
  assert.deepEqual(
    readdirSync(audio).filter(name => name.startsWith('libportaudio')),
    ['libportaudio64bit.dll'],
    'Expected only the standard x64 PortAudio library',
  );
  const worker = join(runtime, 'peek-runtime.exe');
  const requests = ['devices', 'shutdown'].map(id => JSON.stringify({v: 1, id, method: id, params: {}}));
  const replies = execFileSync(worker, ['--assets-dir', speechAssets], {
    input: requests.join('\n') + '\n', encoding: 'utf8', timeout: 30_000, windowsHide: true,
  }).trim().split(/\r?\n/).map(line => JSON.parse(line));
  for (const id of ['devices', 'shutdown']) {
    assert.ok(replies.some(reply => reply.v === 1 && reply.id === id && reply.ok === true),
      `Packaged worker did not acknowledge ${id}`);
  }

  console.log(JSON.stringify({
    version, artifact: basename(installer), architecture: 'x64', bytes: statSync(installer).size,
    sha256: await sha256(installer), verifiedAssets: assets.map(asset => asset.name),
    workerChecks: ['devices', 'shutdown'],
  }, null, 2));
} finally {
  if (dirname(scratch) === build) rmSync(scratch, {recursive: true, force: true});
}
