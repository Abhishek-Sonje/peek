export type DisplayWord = Readonly<{index: number; start: number; end: number; paragraph: number; sentence: number}>;
export type MatchToken = Readonly<{text: string; wordIndex: number}>;
export type PreparedScript = Readonly<{
  id: string;
  version: number;
  source: string;
  words: readonly DisplayWord[];
  tokens: readonly MatchToken[];
}>;
