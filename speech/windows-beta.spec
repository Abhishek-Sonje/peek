import json
from pathlib import Path
import sys

from PyInstaller.utils.hooks import collect_all, copy_metadata

root = Path(SPECPATH)
sys.path.insert(0, str(root))
from peek_speech.parakeet_reading import MODEL_ASSET, MODEL_ID

manifest = json.loads((root.parent / "tools/windows-beta-assets.json").read_text(encoding="utf-8"))["model"]
if (manifest["id"] != MODEL_ID or manifest["name"] != f"{MODEL_ID}.gguf"
        or {key: manifest[key] for key in MODEL_ASSET} != MODEL_ASSET):
    raise ValueError("The Windows beta asset manifest must match the worker's Parakeet model pin.")

python_license = Path(sys.base_prefix) / "LICENSE.txt"
datas = [(str(python_license), "licenses/python")]
binaries, hiddenimports = [], []
for package in ("sherpa_onnx", "sounddevice", "soxr", "transcribe_cpp", "transcribe_cpp_native"):
    package_data, package_binaries, package_imports = collect_all(package)
    datas += package_data
    binaries += package_binaries
    hiddenimports += package_imports

# The binding discovers the native provider through the wheel's entry point.
datas += copy_metadata("transcribe-cpp-native", recursive=True)
datas += copy_metadata("transcribe-cpp")
analysis = Analysis(
    [str(root / "windows_beta_entry.py")], pathex=[str(root)],
    binaries=binaries, datas=datas, hiddenimports=hiddenimports,
)
# The frozen entry point binds sounddevice to the standard x64 PortAudio DLL.
# PyInstaller otherwise collects every platform and ASIO variant from the wheel.
portaudio_directory = Path("_sounddevice_data/portaudio-binaries")

def keep_windows_x64_audio(entry):
    path = Path(entry[0])
    return (path.parent != portaudio_directory or not path.name.startswith("libportaudio")
            or path.name == "libportaudio64bit.dll")

analysis.binaries = list(filter(keep_windows_x64_audio, analysis.binaries))
analysis.datas = list(filter(keep_windows_x64_audio, analysis.datas))

pyz = PYZ(analysis.pure)
exe = EXE(pyz, analysis.scripts, [], exclude_binaries=True, name="peek-runtime", console=True)
coll = COLLECT(exe, analysis.binaries, analysis.datas, name="peek-runtime")
