import type {SpeechUpdate} from '../../../src/shared/speech';

export const passage = [
  'Today we open the red door. Carry the lantern slowly.',
  'Beyond the porch quiet gardens brighten.',
  'Silver birds circle above tall willows.',
  'Today we open the red door.',
].join('\n\n');

export function u(runId: string, segmentId: string, revision: number, text: string, isFinal = false): SpeechUpdate {
  return {v: 1, runId, segmentId, revision, text, isFinal, audioEndMs: revision * 100, producedAtMs: revision * 100};
}
