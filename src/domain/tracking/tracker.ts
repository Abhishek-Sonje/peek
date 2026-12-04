import type {PreparedScript} from '../script/types';
import {normalizeSpeech} from '../script/normalize';
import {matchSpeech, prepareAnchors} from './matcher';
import {defaultConfig, fillers, type Tracker, type TrackerConfig, type TrackingResult} from './types';

export function createTracker(script: PreparedScript, config: TrackerConfig = defaultConfig): Tracker {
  prepareAnchors(script);
  let result: TrackingResult = {wordIndex: 0, mode: 'holding', reason: 'ready'};
  let runId: string | undefined;
  const segments = new Map<string, {revision: number; final: boolean}>();
  let hypothesis: string[] = [];
  let segmentId: string | undefined;
  let context: string | undefined;
  let pendingEnd: {since: number; segmentId: string} | undefined;
  const lastWord = script.tokens.at(-1)?.wordIndex;
  const firstWords: number[] = [];
  for (const word of script.words) firstWords[word.paragraph] ??= word.index;

  function set(wordIndex: number, mode: TrackingResult['mode'], reason: string): TrackingResult {
    result = {wordIndex, mode, reason};
    return {...result};
  }

  function beginRun(id?: string) {
    runId = id;
    segments.clear();
    hypothesis = [];
    segmentId = undefined;
    context = undefined;
    pendingEnd = undefined;
  }

  return {
    beginRun,
    snapshot: () => ({...result}),
    push(update, nowMs) {
      const previous = segments.get(update.segmentId);
      if (!runId || update.runId !== runId || result.mode === 'completed' ||
          previous?.final || (previous && previous.revision >= update.revision) ||
          (previous && segmentId !== update.segmentId)) return {...result};
      segments.set(update.segmentId, {revision: update.revision, final: update.isFinal});
      const heard = normalizeSpeech(update.text).filter(token => !fillers.has(token));
      const sameSegment = segmentId === update.segmentId;
      const prefix = sameSegment ? hypothesis : [];
      // Changes earlier in a cumulative partial must not reconsume confirmed tail evidence.
      const tail = heard.slice(-3);
      const sameTail = sameSegment && prefix.length === heard.length &&
        prefix.slice(-3).every((token, index) => tail[index] === token);
      const unchanged = sameTail && prefix.every((token, index) => heard[index] === token);
      const shrinking = sameSegment && heard.length < prefix.length;
      hypothesis = heard;
      segmentId = update.segmentId;
      if (unchanged && pendingEnd?.segmentId === segmentId && update.isFinal) {
        pendingEnd = undefined;
        return set(result.wordIndex, 'completed', 'final-phrase');
      }
      if (unchanged && sameSegment) return {...result};
      pendingEnd = undefined;
      // Shrinking partials retract evidence but cannot move the confirmed cursor.
      if (shrinking) {
        context = undefined;
        return set(result.wordIndex, 'holding', 'revised-hypothesis');
      }
      if (!heard.length) return {...result};

      const tokens = !sameSegment && heard.length === 1 && context ? [context, ...heard] : heard;
      let decision = matchSpeech(script, result.wordIndex, tokens, config);
      if (decision.kind === 'hold') {
        const continuing = result.mode === 'following' && sameSegment &&
          heard.length === prefix.length + 1 && heard.length > 3 &&
          heard.at(-3) === prefix.at(-2) && heard.at(-2) === prefix.at(-1);
        const jumpStart = heard.length - config.jumpMatches;
        // Keep the earlier prefix and require each landing word to be appended or replaced.
        const freshJumpEnding = sameSegment && jumpStart > 0 &&
          prefix.every((token, index) => index < jumpStart ? token === heard[index] : token !== heard[index]);
        const canRecover = result.mode === 'holding' || freshJumpEnding;
        const phraseLength = continuing ? 3 : config.jumpMatches;
        if ((continuing || canRecover) && heard.length > phraseLength) {
          // A jump while following needs an entirely new exact ending.
          // A one-token continuation can only extend the cursor by one displayed word.
          const recovery = matchSpeech(script, result.wordIndex, heard.slice(-phraseLength), config);
          if (recovery.kind === 'advance' && recovery.score === 1 && recovery.matched >= phraseLength &&
              (continuing ? recovery.wordIndex === result.wordIndex + 1 : recovery.margin >= config.jumpMargin)) {
            decision = recovery;
          }
        }
      }
      if (decision.kind === 'hold' || (sameTail && decision.wordIndex !== result.wordIndex) ||
          (tokens !== heard && (decision.wordIndex <= result.wordIndex || decision.wordIndex > result.wordIndex + 3))) {
        context = undefined;
        return set(result.wordIndex, 'holding', 'uncertain');
      }
      context = heard.at(-1);
      if (decision.wordIndex === lastWord) {
        if (update.isFinal) return set(decision.wordIndex, 'completed', 'final-phrase');
        pendingEnd = {since: nowMs, segmentId};
      }
      return set(decision.wordIndex, 'following', 'matched');
    },
    tick(nowMs) {
      if (pendingEnd && nowMs - pendingEnd.since >= 300) {
        pendingEnd = undefined;
        return set(result.wordIndex, 'completed', 'stable-final-phrase');
      }
      return {...result};
    },
    seekParagraph(delta) {
      const paragraph = script.words[result.wordIndex]?.paragraph ?? 0;
      beginRun();
      return set(firstWords[paragraph + delta] ?? result.wordIndex, 'holding', 'manual-seek');
    },
    reset() {
      beginRun();
      return set(0, 'holding', 'manual-restart');
    },
  };
}
