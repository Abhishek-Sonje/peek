"""Open the protected, native Windows multi-select text file picker."""
import ctypes
from ctypes import wintypes
import json
import sys
from pathlib import PureWindowsPath


hook_proc = ctypes.WINFUNCTYPE(
    ctypes.c_size_t, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM,
)


class OpenFileName(ctypes.Structure):
    _fields_ = [
        ("lStructSize", wintypes.DWORD),
        ("hwndOwner", wintypes.HWND),
        ("hInstance", wintypes.HINSTANCE),
        ("lpstrFilter", wintypes.LPCWSTR),
        ("lpstrCustomFilter", wintypes.LPWSTR),
        ("nMaxCustFilter", wintypes.DWORD),
        ("nFilterIndex", wintypes.DWORD),
        ("lpstrFile", wintypes.LPWSTR),
        ("nMaxFile", wintypes.DWORD),
        ("lpstrFileTitle", wintypes.LPWSTR),
        ("nMaxFileTitle", wintypes.DWORD),
        ("lpstrInitialDir", wintypes.LPCWSTR),
        ("lpstrTitle", wintypes.LPCWSTR),
        ("Flags", wintypes.DWORD),
        ("nFileOffset", wintypes.WORD),
        ("nFileExtension", wintypes.WORD),
        ("lpstrDefExt", wintypes.LPCWSTR),
        ("lCustData", wintypes.LPARAM),
        ("lpfnHook", hook_proc),
        ("lpTemplateName", wintypes.LPCWSTR),
        ("pvReserved", ctypes.c_void_p),
        ("dwReserved", wintypes.DWORD),
        ("FlagsEx", wintypes.DWORD),
    ]


def choose_files(owner):
    user = ctypes.WinDLL("user32", use_last_error=True)
    dialogs = ctypes.WinDLL("comdlg32", use_last_error=True)
    user.GetParent.argtypes = (wintypes.HWND,)
    user.GetParent.restype = wintypes.HWND
    user.SetWindowDisplayAffinity.argtypes = (wintypes.HWND, wintypes.DWORD)
    user.EndDialog.argtypes = (wintypes.HWND, ctypes.c_ssize_t)
    dialogs.GetOpenFileNameW.argtypes = (ctypes.POINTER(OpenFileName),)
    dialogs.CommDlgExtendedError.restype = wintypes.DWORD
    protected = False

    @hook_proc
    def protect_dialog(child, message, _wparam, _lparam):
        if message == 0x0110:  # WM_INITDIALOG runs before the picker is shown.
            window = user.GetParent(child)
            protected_affinity = 0x11  # WDA_EXCLUDEFROMCAPTURE
            nonlocal protected
            protected = bool(user.SetWindowDisplayAffinity(window, protected_affinity))
            if not protected:
                user.EndDialog(window, 0)
        return 0

    file_buffer = ctypes.create_unicode_buffer(65_536)
    dialog = OpenFileName()
    dialog.lStructSize = ctypes.sizeof(dialog)
    dialog.hwndOwner = owner
    dialog.lpstrFilter = "Text files (*.txt)\0*.txt\0\0"
    dialog.nFilterIndex = 1
    dialog.lpstrFile = ctypes.cast(file_buffer, wintypes.LPWSTR)
    dialog.nMaxFile = len(file_buffer)
    dialog.lpstrTitle = "Import text files into Peek"
    dialog.lpstrDefExt = "txt"
    explorer, enable_hook, multi_select, existing_file = 0x80000, 0x20, 0x200, 0x1000
    no_recent, no_dir_change, hide_read_only = 0x02000000, 0x8, 0x4
    dialog.Flags = explorer | enable_hook | multi_select | existing_file | no_recent | no_dir_change | hide_read_only
    dialog.lpfnHook = protect_dialog
    selected = dialogs.GetOpenFileNameW(ctypes.byref(dialog))
    if not protected:
        raise RuntimeError("Could not protect the Windows file picker")
    if not selected:
        if dialogs.CommDlgExtendedError():
            raise RuntimeError("Could not open the Windows file picker")
        return []
    items = file_buffer[:].split("\0\0", 1)[0].split("\0")
    if len(items) == 1:
        return items
    return [str(PureWindowsPath(items[0], name)) for name in items[1:]]


if __name__ == "__main__":
    print(json.dumps(choose_files(int(sys.argv[1]))))
