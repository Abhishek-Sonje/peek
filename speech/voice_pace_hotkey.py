"""Register remappable Windows hotkeys and manage the reader's foreground handoff."""
import ctypes
from ctypes import wintypes
import json
from queue import SimpleQueue
import sys
from threading import Thread


def main():
    user = ctypes.WinDLL("user32", use_last_error=True)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    reader = wintypes.HWND(int(sys.argv[1]))
    user.GetForegroundWindow.restype = wintypes.HWND
    user.GetWindowThreadProcessId.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.DWORD))
    user.GetWindowThreadProcessId.restype = wintypes.DWORD
    user.IsWindow.argtypes = (wintypes.HWND,)
    user.IsWindowVisible.argtypes = (wintypes.HWND,)
    user.IsIconic.argtypes = (wintypes.HWND,)
    user.GetWindow.argtypes = (wintypes.HWND, wintypes.UINT)
    user.GetWindow.restype = wintypes.HWND
    user.GetWindowLongW.argtypes = (wintypes.HWND, ctypes.c_int)
    user.GetWindowLongW.restype = wintypes.LONG
    user.SetForegroundWindow.argtypes = (wintypes.HWND,)
    user.AttachThreadInput.argtypes = (wintypes.DWORD, wintypes.DWORD, wintypes.BOOL)
    user.SetWindowPos.argtypes = (
        wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
        ctypes.c_int, ctypes.c_int, wintypes.UINT,
    )
    user.RegisterHotKey.argtypes = (wintypes.HWND, ctypes.c_int, wintypes.UINT, wintypes.UINT)
    user.UnregisterHotKey.argtypes = (wintypes.HWND, ctypes.c_int)
    user.PeekMessageW.argtypes = (ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT, wintypes.UINT)
    user.GetMessageW.argtypes = (ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT)
    user.PostThreadMessageW.argtypes = (wintypes.DWORD, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)
    event_proc = ctypes.WINFUNCTYPE(
        None, wintypes.HANDLE, wintypes.DWORD, wintypes.HWND, wintypes.LONG,
        wintypes.LONG, wintypes.DWORD, wintypes.DWORD,
    )
    user.SetWinEventHook.argtypes = (
        wintypes.DWORD, wintypes.DWORD, wintypes.HMODULE, event_proc,
        wintypes.DWORD, wintypes.DWORD, wintypes.DWORD,
    )
    user.SetWinEventHook.restype = wintypes.HANDLE
    user.UnhookWinEvent.argtypes = (wintypes.HANDLE,)

    ids = {"mic": 1, "hide": 2, "next": 3, "find-global": 4}
    keys = {value: key for key, value in ids.items()}
    no_repeat = 0x4000
    wm_quit, wm_hotkey, wm_command = 0x0012, 0x0312, 0x8001
    topmost = wintypes.HWND(-1)
    gw_hwndprev, gw_owner, gwl_exstyle, ws_ex_topmost = 3, 4, -20, 0x00000008
    no_move_resize_or_activate = 0x0002 | 0x0001 | 0x0010
    event_system_foreground, out_of_context = 0x0003, 0
    thread_id = kernel.GetCurrentThreadId()
    message = wintypes.MSG()
    commands = SimpleQueue()
    active = {}
    desired = {}
    unavailable = set()
    visible = False
    reader_only = {"mic", "next"}
    user.PeekMessageW(ctypes.byref(message), None, 0, 0, 0)

    def reply(**payload):
        print(json.dumps(payload), flush=True)

    def update(target):
        for key, binding in tuple(active.items()):
            if target.get(key) != binding:
                user.UnregisterHotKey(None, ids[key])
                del active[key]
        missing = []
        for key, binding in target.items():
            if key in active:
                continue
            if user.RegisterHotKey(None, ids[key], binding["mods"] | no_repeat, binding["vk"]):
                active[key] = binding
            else:
                missing.append(key)
        return missing

    def visible_bindings():
        return {key: binding for key, binding in desired.items() if visible or key not in reader_only}

    def configure(command):
        nonlocal desired, unavailable
        target = command["bindings"]
        unavailable = set(update(target))
        rejected = sorted(key for key in unavailable if desired.get(key) != target[key]) if command["atomic"] else []
        if rejected:
            unavailable = set(update(desired))
        else:
            desired = target
        update(visible_bindings())
        reply(type="bindings", request=command["request"], failed=rejected,
              unavailable=sorted(unavailable))

    def set_visible(show):
        nonlocal visible
        visible = show
        target = visible_bindings()
        unavailable.difference_update(target)
        unavailable.update(update(target))
        reply(type="availability", unavailable=sorted(unavailable))

    def raise_reader(foreground=None):
        if not user.IsWindowVisible(reader) or user.IsIconic(reader):
            return
        if foreground and user.GetWindowLongW(reader, gwl_exstyle) & ws_ex_topmost:
            if foreground == reader.value or user.GetWindow(foreground, gw_owner) == reader.value:
                return
            above = user.GetWindow(reader, gw_hwndprev)
            while above and above != foreground:
                above = user.GetWindow(above, gw_hwndprev)
            if not above:
                return
        user.SetWindowPos(reader, topmost, 0, 0, 0, 0, no_move_resize_or_activate)

    def restore_foreground(value):
        window = wintypes.HWND(int(value))
        foreground = user.GetForegroundWindow()
        if not user.IsWindow(window) or foreground == window.value:
            return
        returning_from_reader = window.value != reader.value and foreground == reader.value
        if window.value != reader.value and not returning_from_reader:
            return
        if user.SetForegroundWindow(window):
            return
        if returning_from_reader and user.GetForegroundWindow() == reader.value:
            # Windows can lock foreground changes after the picker gets keyboard input.
            # A complete Alt tap releases that lock while our menu-less popup owns focus.
            if not user.GetAsyncKeyState(0x12) & 0x8000:
                user.keybd_event(0x12, 0, 0, 0)
                user.keybd_event(0x12, 0, 2, 0)
        foreground_thread = user.GetWindowThreadProcessId(foreground, None) if foreground else 0
        if foreground_thread and user.AttachThreadInput(thread_id, foreground_thread, True):
            try:
                user.SetForegroundWindow(window)
            finally:
                user.AttachThreadInput(thread_id, foreground_thread, False)

    def watch_parent():
        for line in sys.stdin:
            commands.put(json.loads(line))
            user.PostThreadMessageW(thread_id, wm_command, 0, 0)
        user.PostThreadMessageW(thread_id, wm_quit, 0, 0)

    @event_proc
    def on_foreground(_hook, _event, foreground, *_):
        raise_reader(foreground)

    hook = user.SetWinEventHook(
        event_system_foreground, event_system_foreground, None, on_foreground, 0, 0, out_of_context,
    )
    try:
        Thread(target=watch_parent, daemon=True).start()
        while user.GetMessageW(ctypes.byref(message), None, 0, 0) > 0:
            if message.message == wm_command:
                command = commands.get()
                if command["type"] == "bindings":
                    configure(command)
                elif command["type"] == "visibility":
                    set_visible(command["visible"])
                elif command["type"] == "raise":
                    raise_reader()
                elif command["type"] == "focus":
                    restore_foreground(reader.value)
                elif command["type"] == "restore":
                    restore_foreground(command["foreground"])
            elif message.message == wm_hotkey:
                key = keys.get(message.wParam)
                if key in active:
                    binding = active[key]
                    if (message.lParam >> 16) & 0xFFFF == binding["vk"] and message.lParam & 0xF == binding["mods"]:
                        reply(type="key", key=key, foreground=str(user.GetForegroundWindow() or 0))
    finally:
        if hook:
            user.UnhookWinEvent(hook)
        for key in active:
            user.UnregisterHotKey(None, ids[key])


if __name__ == "__main__":
    main()
