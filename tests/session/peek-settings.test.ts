import {mkdtemp, rm, writeFile} from 'node:fs/promises';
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

test('existing profiles keep the original opacity and a saved slider value survives restart', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'peek-opacity-'));
  try {
    const file = join(folder, 'settings.json');
    await writeFile(file, JSON.stringify({defaultWpm: 170, transparency: 'reduce'}));
    const settings = await openPeekSettings(file, 'default');
    expect(settings.get().opacity).toBe(96);
    await settings.update({opacity: 84});
    const reopened = await openPeekSettings(file, 'default');
    expect(reopened.get()).toMatchObject({opacity: 84, defaultWpm: 170, transparency: 'reduce'});
    expect((await reopened.update({opacity: 60})).opacity).toBe(96);
  } finally {
    await rm(folder, {recursive: true, force: true});
  }
});
