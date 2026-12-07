import {expect, test} from 'vitest';
import {changeShortcut, globalHotkeys, readShortcutOverrides, shortcutRows} from '../../src/main/peekShortcuts';

test('global defaults map to Windows modifiers and virtual keys', () => {
  expect(globalHotkeys({})).toEqual({
    mic: {vk: 0x76, mods: 0},
    hide: {vk: 0x77, mods: 0},
    next: {vk: 0x78, mods: 0},
    'find-global': {vk: 0x4b, mods: 3},
  });
});

test('a conflict keeps existing bindings and clear permits reuse', () => {
  expect(changeShortcut({}, 'next', 'F7', false)).toMatchObject({error: expect.stringContaining('Start or pause')});
  const cleared = changeShortcut({}, 'mic', null, false);
  expect(cleared).toEqual({overrides: {mic: null}});
  const reassigned = changeShortcut({mic: null}, 'next', 'F7', false);
  expect(reassigned).toEqual({overrides: {mic: null, next: 'F7'}});
  expect(changeShortcut({mic: null, next: 'F7'}, 'mic', null, true)).toHaveProperty('error');
  expect(changeShortcut({next: 'F10'}, 'next', null, true)).toEqual({overrides: {}});
});

test('ordinary typing and standard editing bindings stay available', () => {
  expect(changeShortcut({}, 'next', 'K', false)).toHaveProperty('error');
  expect(changeShortcut({}, 'find', 'Ctrl+C', false)).toHaveProperty('error');
  expect(changeShortcut({}, 'find', 'Ctrl+L', false)).toEqual({overrides: {find: 'Ctrl+L'}});
  expect(readShortcutOverrides({mic: null, hide: 'space', main: 'Ctrl+Shift+M'}))
    .toEqual({mic: null, main: 'Ctrl+Shift+M'});
});

test('Windows registration failure leaves a focused binding with a visible status', () => {
  expect(shortcutRows({}, new Set(['hide'])).find(row => row.id === 'hide'))
    .toMatchObject({key: 'F8', global: true, unavailable: true});
});
