import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {globalHotkeys, type ShortcutOverrides, type ShortcutId} from '../peekShortcuts';

type HotkeyReply = {failed: string[]; unavailable: string[]};

export function createWindowsReaderControls(executable: string, entryArg: string, hwnd: string,
  onKey: (id: ShortcutId, foreground: string) => void,
  onAvailability: (unavailable: string[]) => void, onExit: () => void) {
  const child = spawn(executable, [entryArg, hwnd], {stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true});
  const lines = createInterface({input: child.stdout});
  let stopped = false;
  let sequence = 0;
  const pending = new Map<number, (value: HotkeyReply | undefined) => void>();

  function stop() {
    if (stopped) return;
    stopped = true;
    lines.close();
    for (const done of pending.values()) done(undefined);
    child.stdin.end();
  }

  function failed() {
    if (stopped) return;
    stop();
    onExit();
  }

  lines.on('line', line => {
    try {
      const message = JSON.parse(line);
      if (message.type === 'key') onKey(message.key, message.foreground);
      if (message.type === 'bindings') pending.get(message.request)?.(message);
      if (message.type === 'availability') onAvailability(message.unavailable);
    } catch {
      failed();
    }
  });
  child.stderr.resume();
  child.on('exit', failed);
  child.on('error', failed);
  child.stdin.on('error', failed);

  function send(data: object) {
    if (!stopped) child.stdin.write(JSON.stringify(data) + '\n');
  }

  return {
    configure(overrides: ShortcutOverrides, atomic = true) {
      if (stopped) return Promise.resolve(undefined);
      return new Promise<HotkeyReply | undefined>(resolve => {
        const request = ++sequence;
        const deadline = setTimeout(failed, 3000);
        pending.set(request, reply => {
          clearTimeout(deadline);
          pending.delete(request);
          resolve(reply);
        });
        send({type: 'bindings', request, atomic, bindings: globalHotkeys(overrides)});
      });
    },
    raise: () => send({type: 'raise'}),
    focus: () => send({type: 'focus'}),
    setVisible: (visible: boolean) => send({type: 'visibility', visible}),
    restore: (foreground: string) => send({type: 'restore', foreground}),
    stop,
  };
}
