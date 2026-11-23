import {createInterface} from 'node:readline';

const mode = process.argv[2];
const rows = createInterface({input: process.stdin});
const send = row => process.stdout.write(JSON.stringify({v: 1, ...row}) + '\n');
let runId;
let drainReady = false;
const update = (segmentId, revision, text, isFinal = false) => send({
  event: 'speech', data: {v: 1, runId, segmentId, revision, text, isFinal, audioEndMs: 100 * revision, producedAtMs: 100 * revision},
});

for await (const line of rows) {
  const {id, method, params} = JSON.parse(line);
  if (method === 'start') {
    if (runId) process.exit(3);
    runId = params.runId;
    send({id, ok: true, result: {}});
    update('a', 1, 'today we');
    update('a', 2, 'today we open the blue door');
    update('a', 1, 'broad changes coming soon');
    if (mode === 'abort') continue;
    update('a', 3, 'today we open the red door', true);
    if (mode === 'early' || mode === 'drain-error') {
      setTimeout(() => {
        drainReady = true;
        if (mode === 'early') send({event: 'replay-ended', data: {runId, audioEndMs: 800, peakQueueMs: 40}});
        else send({event: 'error', data: {runId, code: 'overloaded', message: 'Replay tail overloaded'}});
      }, 50);
      continue;
    }
    update('b', 1, 'completely unrelated chatter');
    update('c', 1, 'carry the lantern slowly', true);
    send({event: 'replay-ended', data: {runId, audioEndMs: 800, peakQueueMs: 40}});
    continue;
  }
  if (method === 'stop') {
    if (params.runId !== runId) process.exit(4);
    if ((mode === 'early' || mode === 'drain-error') && !drainReady) process.exit(6);
    update('late', 1, 'silver birds circle above tall willows', true);
    runId = undefined;
  }
  if (method === 'shutdown' && runId) process.exit(5);
  send({id, ok: true, result: {}});
  if (method === 'shutdown') break;
}
