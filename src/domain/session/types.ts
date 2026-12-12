import type {ModelRef, SpeechError, SpeechUpdate} from '../../shared/speech';
import type {PreparedScript} from '../script/types';
import type {TrackingResult} from '../tracking/types';

export type SessionSnapshot = {
  sessionId: string | null;
  scriptId: string | null;
  phase: 'idle' | 'selecting' | 'preparing' | 'ready' | 'following' | 'holding' | 'paused' | 'hidden' | 'completed' | 'error';
  wordIndex: number;
  runId: string | null;
  captureStopping?: true;
  error: SpeechError | null;
};

export interface SessionController {
  select(script: PreparedScript): Promise<SessionSnapshot>;
  prepare(model: ModelRef): Promise<SessionSnapshot>;
  play(deviceId: string, mode?: 'voice-pace'): Promise<SessionSnapshot>;
  pause(options?: {drain?: boolean}): Promise<SessionSnapshot>;
  seekParagraph(delta: -1 | 1): Promise<SessionSnapshot>;
  restart(): Promise<SessionSnapshot>;
  summon(): Promise<SessionSnapshot>;
  close(): Promise<SessionSnapshot>;
  snapshot(): SessionSnapshot;
  tick(): void;
  subscribe(listener: (snapshot: SessionSnapshot) => void): () => void;
}

export type AcceptedSpeech = {wordIndex: number; receivedAtMs: number; update: SpeechUpdate};

export type SpeechDecision = {
  update: SpeechUpdate;
  receivedAtMs: number;
  previous: TrackingResult;
  result: TrackingResult;
  accepted: boolean;
};
