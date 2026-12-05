"""Windows F7 registration for the local Voice Pace experiment."""
import ctypes
from ctypes import wintypes
import sys
from threading import Thread


def main():
    user = ctypes.WinDLL("user32", use_last_error=True)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    register = user.RegisterHotKey
    register.argtypes = (wintypes.HWND, ctypes.c_int, wintypes.UINT, wintypes.UINT)
    user.UnregisterHotKey.argtypes = (wintypes.HWND, ctypes.c_int)
    user.PeekMessageW.argtypes = (ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT, wintypes.UINT)
    user.GetMessageW.argtypes = (ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT)
    user.PostThreadMessageW.argtypes = (wintypes.DWORD, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)
    hotkey_id, f7, no_repeat = 1, 0x76, 0x4000
    wm_quit, wm_hotkey = 0x0012, 0x0312
    thread_id = kernel.GetCurrentThreadId()
    message = wintypes.MSG()
    user.PeekMessageW(ctypes.byref(message), None, 0, 0, 0)  # Create the queue before the EOF watcher.
    if not register(None, hotkey_id, no_repeat, f7):
        print("unavailable", flush=True)
        return

    def watch_parent():
        sys.stdin.buffer.read(1)
        user.PostThreadMessageW(thread_id, wm_quit, 0, 0)

    try:
        Thread(target=watch_parent, daemon=True).start()
        print("registered", flush=True)
        while user.GetMessageW(ctypes.byref(message), None, 0, 0) > 0:
            if message.message == wm_hotkey and message.wParam == hotkey_id:
                print("toggle", flush=True)
    finally:
        user.UnregisterHotKey(None, hotkey_id)


if __name__ == "__main__":
    main()
