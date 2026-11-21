import type {SpeechUpdate} from '../../shared/speech';

export type TrackingResult = {wordIndex: number; mode: 'following' | 'holding' | 'completed'; reason: string};
export type TrackerConfig = {backParagraphs: number; forwardParagraphs: number; minScore: number; jumpMargin: number; jumpMatches: number};
export type MatchDecision = {kind: 'advance' | 'hold'; wordIndex: number; score: number; matched: number; margin: number};
export interface Tracker {
  beginRun(runId: string): void;
  push(update: SpeechUpdate, nowMs: number): TrackingResult;
  seekParagraph(delta: -1 | 1): TrackingResult;
  reset(): TrackingResult;
  snapshot(): TrackingResult;
  tick(nowMs: number): TrackingResult;
}
export const defaultConfig: TrackerConfig = {backParagraphs: 1, forwardParagraphs: 2, minScore: 0.8, jumpMargin: 0.15, jumpMatches: 3};
export const fillers = new Set(['um', 'uh', 'erm']);
