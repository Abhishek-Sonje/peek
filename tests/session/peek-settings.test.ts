import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect, test} from 'vitest';
import {openPeekSettings} from '../../src/main/peekSettings';

test('reopening settings preserves independently saved preferences and validates WPM', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'peek-settings-'));
  try {
    const file = join(folder, 'settings.json');
    const settings = await openPeekSettings(file, 'first-device');
    expect(settings.get().deviceId).toBe('first-device');
    await Promise.all([settings.update({defaultWpm: 175}), settings.update({motion: 'reduce', pinHelp: true})]);
    const reopened = await openPeekSettings(file, 'default');
    expect(reopened.get()).toMatchObject({defaultWpm: 175, motion: 'reduce', pinHelp: true, deviceId: 'first-device'});
    expect((await reopened.update({defaultWpm: 450})).defaultWpm).toBe(150);
  } finally {
    await rm(folder, {recursive: true, force: true});
  }
});
