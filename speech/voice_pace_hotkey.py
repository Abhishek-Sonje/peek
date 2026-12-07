"""Windows hotkeys and foreground notifications for Voice Pace."""
import ctypes
from ctypes import wintypes
import sys
from threading import Thread


def main():
    user = ctypes.WinDLL("user32", use_last_error=True)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    reader = wintypes.HWND(int(sys.argv[1]))
    user.IsWindowVisible.argtypes = (wintypes.HWND,)
    user.IsIconic.argtypes = (wintypes.HWND,)
    user.GetWindow.argtypes = (wintypes.HWND, wintypes.UINT)
    user.GetWindow.restype = wintypes.HWND
    user.GetWindowLongW.argtypes = (wintypes.HWND, ctypes.c_int)
    user.GetWindowLongW.restype = wintypes.LONG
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

    mic_id, visibility_id = 1, 2
    f7, f8, no_repeat = 0x76, 0x77, 0x4000
    wm_quit, wm_hotkey = 0x0012, 0x0312
    wm_enable_mic, wm_raise_reader = 0x8001, 0x8002
    topmost = wintypes.HWND(-1)
    gw_hwndprev, gw_owner, gwl_exstyle, ws_ex_topmost = 3, 4, -20, 0x00000008
    no_move_resize_or_activate = 0x0002 | 0x0001 | 0x0010
    event_system_foreground, out_of_context = 0x0003, 0
    thread_id = kernel.GetCurrentThreadId()
    message = wintypes.MSG()
    user.PeekMessageW(ctypes.byref(message), None, 0, 0, 0)  # Create the queue before the stdin watcher.

    def raise_reader(foreground=None):
        if not user.IsWindowVisible(reader) or user.IsIconic(reader):
            return
        if foreground and user.GetWindowLongW(reader, gwl_exstyle) & ws_ex_topmost:
            # Reorder on focus changes only if the new foreground window is above Peek.
            if foreground == reader.value or user.GetWindow(foreground, gw_owner) == reader.value:
                return
            above = user.GetWindow(reader, gw_hwndprev)
            while above and above != foreground:
                above = user.GetWindow(above, gw_hwndprev)
            if not above:
                return
        user.SetWindowPos(reader, topmost, 0, 0, 0, 0, no_move_resize_or_activate)

    def watch_parent():
        for line in sys.stdin:
            command = {"enable-mic": wm_enable_mic, "raise-reader": wm_raise_reader}.get(line.strip())
            if command:
                user.PostThreadMessageW(thread_id, command, 0, 0)
        user.PostThreadMessageW(thread_id, wm_quit, 0, 0)

    @event_proc
    def on_foreground(_hook, _event, foreground, *_):
        raise_reader(foreground)

    hook = user.SetWinEventHook(
        event_system_foreground, event_system_foreground, None, on_foreground, 0, 0, out_of_context,
    )
    visibility = user.RegisterHotKey(None, visibility_id, no_repeat, f8)
    mic = False
    try:
        print("visibility-ready" if visibility else "visibility-unavailable", flush=True)
        Thread(target=watch_parent, daemon=True).start()
        while user.GetMessageW(ctypes.byref(message), None, 0, 0) > 0:
            if message.message == wm_enable_mic:
                mic = mic or user.RegisterHotKey(None, mic_id, no_repeat, f7)
                print("mic-ready" if mic else "mic-unavailable", flush=True)
            elif message.message == wm_raise_reader:
                raise_reader()
            elif message.message == wm_hotkey:
                if message.wParam == mic_id and mic:
                    print("mic-toggle", flush=True)
                elif message.wParam == visibility_id and visibility:
                    print("visibility-toggle", flush=True)
    finally:
        if hook:
            user.UnhookWinEvent(hook)
        if mic:
            user.UnregisterHotKey(None, mic_id)
        if visibility:
            user.UnregisterHotKey(None, visibility_id)


if __name__ == "__main__":
    main()
