"""Dispatch bundled speech and Windows helpers from a single frozen runtime."""
import ctypes.util
import json
from pathlib import Path
import sys


def load_bundled_audio():
    # sounddevice 0.5.6 asks find_library("portaudio") before using its wheel.
    # Bind that import to the exact DLL we packaged, independent of PATH.
    portaudio = Path(sys._MEIPASS) / "_sounddevice_data/portaudio-binaries/libportaudio64bit.dll"
    if not portaudio.is_file():
        raise FileNotFoundError(portaudio)
    find_library = ctypes.util.find_library

    def find_bundled_portaudio(name):
        return str(portaudio) if name == "portaudio" else find_library(name)

    ctypes.util.find_library = find_bundled_portaudio
    try:
        import sounddevice  # Load once so later microphone imports reuse this binding.
    finally:
        ctypes.util.find_library = find_library


def main():
    if sys.argv[1:2] == ["--hotkeys"]:
        from voice_pace_hotkey import main as hotkeys
        del sys.argv[1]
        return hotkeys()
    if sys.argv[1:2] == ["--picker"]:
        from voice_pace_picker import choose_files
        print(json.dumps(choose_files(int(sys.argv[2]))))
        return 0

    load_bundled_audio()
    from peek_speech.worker import main as worker
    return worker()


if __name__ == "__main__":
    raise SystemExit(main())
