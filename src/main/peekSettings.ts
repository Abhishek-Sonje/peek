import {randomUUID} from 'node:crypto';
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {maxWpm, minWpm} from './voicePace';
import {readShortcutOverrides, type ShortcutOverrides} from './peekShortcuts';

export const defaultSettings = {
  defaultWpm: 150,
  deviceId: 'default',
  textSize: 'standard',
  placement: 'top',
  motion: 'system',
  opacity: 96,
  transparency: 'system',
  pinHelp: false,
  setupComplete: false,
} as const;

export type PeekSettings = {
  defaultWpm: number;
  deviceId: string;
  textSize: 'small' | 'standard' | 'large';
  placement: 'top' | 'bottom';
  motion: 'system' | 'reduce';
  opacity: number;
  transparency: 'system' | 'reduce';
  pinHelp: boolean;
  setupComplete: boolean;
  shortcuts: ShortcutOverrides;
};

function parseSettings(value: unknown): PeekSettings {
  const input = (value ?? {}) as Partial<PeekSettings>;
  return {
    defaultWpm: typeof input.defaultWpm === 'number' && Number.isInteger(input.defaultWpm) &&
      input.defaultWpm >= minWpm && input.defaultWpm <= maxWpm ? input.defaultWpm : defaultSettings.defaultWpm,
    deviceId: typeof input.deviceId === 'string' && input.deviceId.length > 0 && input.deviceId.length <= 512
      ? input.deviceId : defaultSettings.deviceId,
    textSize: input.textSize === 'small' || input.textSize === 'large' ? input.textSize : defaultSettings.textSize,
    placement: input.placement === 'bottom' ? 'bottom' : defaultSettings.placement,
    motion: input.motion === 'reduce' ? 'reduce' : defaultSettings.motion,
    opacity: typeof input.opacity === 'number' && Number.isInteger(input.opacity) &&
      input.opacity >= 80 && input.opacity <= 100 ? input.opacity : defaultSettings.opacity,
    transparency: input.transparency === 'reduce' ? 'reduce' : defaultSettings.transparency,
    pinHelp: input.pinHelp === true,
    setupComplete: input.setupComplete === true,
    shortcuts: readShortcutOverrides(input.shortcuts),
  };
}

export async function openPeekSettings(file: string, defaultDevice: string) {
  let settings: PeekSettings;
  try { settings = parseSettings(JSON.parse(await readFile(file, 'utf8'))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    settings = parseSettings({deviceId: defaultDevice});
  }

  let writes = Promise.resolve();
  return {
    get: () => settings,
    update(changes: Partial<PeekSettings>) {
      const action = writes.then(async () => {
        const next = parseSettings({...settings, ...changes});
        const temp = file + '.' + randomUUID() + '.tmp';
        await mkdir(dirname(file), {recursive: true});
        try {
          await writeFile(temp, JSON.stringify(next), {flag: 'wx', flush: true});
          await rename(temp, file);
          settings = next;
          return next;
        } finally {
          await rm(temp, {force: true}).catch(() => {});
        }
      });
      writes = action.then(() => {}, () => {});
      return action;
    },
  };
}
