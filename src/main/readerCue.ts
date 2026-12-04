export type CueMode = 'current' | 'one' | 'two' | 'pace';

const confirmationAgeMs = 850;
const referenceDelayMs = 520;
const recentIntervals = 4;

export function isCueMode(value: unknown): value is CueMode {
  return value === 'current' || value === 'one' || value === 'two' || value === 'pace';
}

export function createReaderCue() {
  let speechSince: number | undefined;
  let last: {index: number; audioMs: number; at: number} | undefined;
  let aligned = false;
  let gaps: number[] = [];

  function reset() {
    speechSince = undefined;
    last = undefined;
    aligned = false;
    gaps = [];
  }

  return {
    reset,
    activity(speaking: boolean, audioMs: number) {
      if (speaking) speechSince ??= audioMs;
      else reset();
    },
    loseAlignment() {
      aligned = false;
    },
    confirm(index: number, audioMs: number, at: number) {
      if (speechSince === undefined || audioMs < speechSince || last?.index === index) return;
      const gap = last ? audioMs - last.audioMs : 0;
      if (last && index === last.index + 1 && at - last.at < confirmationAgeMs && gap >= 120 && gap < confirmationAgeMs) {
        gaps = [...gaps.slice(-(recentIntervals - 1)), gap];
      } else gaps = [];
      last = {index, audioMs, at};
      aligned = true;
    },
    word(mode: CueMode, wordCount: number, at: number) {
      if (!aligned || !last || mode === 'current' || at - last.at >= confirmationAgeMs) return null;
      let lead = mode === 'two' ? 2 : 1;
      if (mode === 'pace') {
        if (gaps.length < 2) return null;
        const ordered = gaps.toSorted((a, b) => a - b);
        const middle = (ordered.length - 1) / 2;
        const interval = (ordered[Math.floor(middle)] + ordered[Math.ceil(middle)]) / 2;
        lead = Math.min(1, Math.floor((referenceDelayMs + at - last.at) / interval));
      }
      const target = last.index + lead;
      return lead > 0 && target < wordCount ? target : null;
    },
  };
}
