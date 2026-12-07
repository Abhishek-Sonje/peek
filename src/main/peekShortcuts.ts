const definitions = [
  {id: 'mic', name: 'Start or pause', key: 'F7', global: true},
  {id: 'readerMic', name: 'Start or pause in reader', key: 'Space', global: false},
  {id: 'hide', name: 'Hide or restore', key: 'F8', global: true},
  {id: 'next', name: 'Next script', key: 'F9', global: true},
  {id: 'find-global', name: 'Find from other apps', key: 'Ctrl+Alt+K', global: true},
  {id: 'find', name: 'Find script', key: 'Ctrl+K', global: false},
  {id: 'restart', name: 'Restart', key: 'Ctrl+Home', global: false},
  {id: 'line-up', name: 'Previous line', key: 'ArrowUp', global: false},
  {id: 'line-down', name: 'Next line', key: 'ArrowDown', global: false},
  {id: 'paragraph-up', name: 'Previous paragraph', key: 'PageUp', global: false},
  {id: 'paragraph-down', name: 'Next paragraph', key: 'PageDown', global: false},
  {id: 'slower', name: 'Decrease WPM', key: 'Minus', global: false},
  {id: 'faster', name: 'Increase WPM', key: 'Plus', global: false},
  {id: 'help', name: 'Shortcut help', key: '?', global: false},
  {id: 'dismiss', name: 'Dismiss panel', key: 'Escape', global: false},
  {id: 'main', name: 'Open main app', key: 'Ctrl+Shift+L', global: false},
] as const;

export type ShortcutId = typeof definitions[number]['id'];
export type ShortcutOverrides = Partial<Record<ShortcutId, string | null>>;

export function shortcutRows(overrides: ShortcutOverrides, unavailable = new Set<string>()) {
  return definitions.map(row => ({...row,
    key: Object.hasOwn(overrides, row.id) ? overrides[row.id] ?? null : row.key,
    unavailable: unavailable.has(row.id),
  }));
}

function validKey(key: unknown, global: boolean): key is string | null {
  if (key === null) return true;
  if (typeof key !== 'string') return false;
  if (global) return /^(?:F(?:[1-9]|1[0-2])|Ctrl\+Alt\+[A-Z])$/.test(key);
  return /^(?:(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:F(?:[1-9]|1[0-2])|Arrow(?:Up|Down|Left|Right)|Page(?:Up|Down)|Home|End)|Ctrl\+(?:Alt\+)?(?:Shift\+)?[A-Z]|Escape|Space|Minus|Plus|\?)$/.test(key) &&
    !/^(?:Alt\+F4|Ctrl\+[ACVXYZ])$/.test(key);
}

export function readShortcutOverrides(input: unknown): ShortcutOverrides {
  const overrides: ShortcutOverrides = {};
  if (!input || typeof input !== 'object') return overrides;
  const stored = input as Record<string, unknown>;
  for (const row of definitions) {
    const key = stored[row.id];
    if (validKey(key, row.global)) overrides[row.id] = key;
  }
  // Resolve malformed duplicates without taking a working default away.
  const rows = shortcutRows(overrides);
  return rows.some((row, index) => row.key && rows.findIndex(other => other.key === row.key) !== index) ? {} : overrides;
}

export function changeShortcut(overrides: ShortcutOverrides, id: unknown, key: unknown, reset: boolean) {
  const action = definitions.find(row => row.id === id);
  if (!action) return {error: 'Unknown shortcut.'};
  if (!reset && !validKey(key, action.global)) {
    return {error: action.global ? 'Use F1–F12 or Ctrl+Alt plus a letter.'
      : 'Use a function key, a navigation key, or Ctrl plus a letter. Editing shortcuts stay available.'};
  }
  const next = {...overrides};
  if (reset) delete next[action.id];
  else next[action.id] = key as string | null;
  const selected = shortcutRows(next).find(row => row.id === id);
  const conflict = shortcutRows(next).find(row => row.id !== id && row.key && row.key === selected?.key);
  if (conflict) return {error: selected?.key + ' is assigned to ' + conflict.name + '. Choose a different shortcut.'};
  return {overrides: next};
}

export function globalHotkeys(overrides: ShortcutOverrides) {
  return Object.fromEntries(shortcutRows(overrides).flatMap(row => {
    if (!row.global || !row.key) return [];
    return [[row.id, row.key.startsWith('F')
      ? {vk: 0x6f + Number(row.key.slice(1)), mods: 0}
      : {vk: row.key.charCodeAt(row.key.length - 1), mods: 0x02 | 0x01}]];
  }));
}
