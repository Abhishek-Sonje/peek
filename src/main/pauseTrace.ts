import {appendFileSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';

// Opt-in local log of each pause, joined with the decoder's log when scoring.
export function createPauseTrace(directory: string | undefined) {
  if (!directory) return;
  return (row: Record<string, unknown>) => {
    try {
      mkdirSync(directory, {recursive: true});
      appendFileSync(join(directory, 'reader.jsonl'), JSON.stringify({...row, at: Date.now()}) + '\n');
    } catch (error) {
      console.error('Pause trace failed:', error);
    }
  };
}
