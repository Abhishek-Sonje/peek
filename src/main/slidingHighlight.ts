const leadCap = 3;
const confirmationAgeMs = 850;
const recognitionDelayMs = 520;
const resumeLookaheadMs = 160;
const correctionWindowMs = 650;
const correctionAudioTailMs = 400;

type Confirmation = {index: number; audioMs: number; at: number};
type Activity =
  | {kind: 'waiting'}
  | {kind: 'speaking'; resumeAudioMs: number}
  | {kind: 'paused'; at: number; audioMs: number; anchor: number; correctable: boolean};

export function createSlidingHighlight() {
  let activity: Activity = {kind: 'waiting'};
  let confirmed = 0;
  let displayed = 0;
  let last: Confirmation | undefined;
  let previousAudioMs = -1;
  let nextStepAt = 0;
  let intervals: number[] = [];

  function resetPace() {
    last = undefined;
    intervals = [];
    nextStepAt = 0;
  }

  function freeze(at: number, audioMs = Infinity) {
    if (activity.kind === 'paused') return;
    activity = {kind: 'paused', at, audioMs, anchor: confirmed,
      correctable: last !== undefined && at - last.at < confirmationAgeMs};
    resetPace();
  }

  return {
    reset(index: number) {
      activity = {kind: 'waiting'};
      confirmed = displayed = index;
      previousAudioMs = -1;
      resetPace();
    },
    activity(speaking: boolean, audioMs: number, at: number) {
      if (!speaking) freeze(at, audioMs);
      else if (activity.kind !== 'speaking') {
        activity = {kind: 'speaking', resumeAudioMs: audioMs + resumeLookaheadMs};
      }
    },
    freeze,
    loseAlignment() {
      resetPace();
      if (activity.kind === 'paused') activity.correctable = false;
      else displayed = confirmed;
    },
    confirm(index: number, audioMs: number, at: number) {
      const advance = index - confirmed;
      confirmed = index;
      if (audioMs < previousAudioMs) {
        // Reordered evidence can tighten the bound but cannot restart the pace clock.
        displayed = Math.min(displayed, confirmed + leadCap);
        resetPace();
        if (activity.kind === 'paused') activity.correctable = false;
        return;
      }
      previousAudioMs = audioMs;
      if (activity.kind === 'paused') {
        if (advance < 0 || index > activity.anchor + leadCap) activity.correctable = false;
        if (displayed > confirmed + leadCap) {
          displayed = confirmed;
          activity.correctable = false;
        } else if (activity.correctable && advance > 0 && advance <= leadCap && index !== displayed &&
            at - activity.at <= correctionWindowMs && audioMs <= activity.audioMs + correctionAudioTailMs) {
          displayed = index;
          activity.correctable = false;
        }
        return;
      }
      if (activity.kind === 'waiting') {
        displayed = confirmed;
        return;
      }
      if (audioMs < activity.resumeAudioMs) {
        displayed = Math.min(displayed, confirmed + leadCap);
        return;
      }
      if (last?.index === index) return;
      const gap = last ? audioMs - last.audioMs : 0;
      if (last && index === last.index + 1 && at - last.at < confirmationAgeMs && gap >= 120 && gap < confirmationAgeMs) {
        intervals = [...intervals.slice(-3), gap];
      } else resetPace();
      displayed = advance < 0 || advance > leadCap ? confirmed : Math.max(displayed, confirmed);
      last = {index, audioMs, at};
    },
    word(wordCount: number, at: number) {
      if (activity.kind !== 'speaking' || !last) return displayed;
      const age = at - last.at;
      if (age >= confirmationAgeMs) {
        displayed = confirmed;
        resetPace();
      } else if (intervals.length >= 2 && at >= nextStepAt) {
        const ordered = intervals.toSorted((a, b) => a - b);
        const interval = (ordered[Math.floor((ordered.length - 1) / 2)] + ordered[Math.floor(ordered.length / 2)]) / 2;
        const target = Math.min(wordCount - 1, confirmed + Math.min(leadCap, Math.floor((recognitionDelayMs + age) / interval)));
        if (displayed < target) {
          displayed++;
          nextStepAt = at + interval;
        }
      }
      return displayed;
    },
  };
}
