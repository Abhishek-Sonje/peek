# Build natively on each target OS/architecture. Not a cross-compiler.
from PyInstaller.utils.hooks import collect_all
from pathlib import Path
root=Path(SPECPATH)
datas=[];binaries=[];hiddenimports=[]
for package in ('sherpa_onnx','sounddevice','soxr'):
    d,b,h=collect_all(package);datas+=d;binaries+=b;hiddenimports+=h
a=Analysis([str(root/'entrypoint.py')],pathex=[str(root)],binaries=binaries,datas=datas,hiddenimports=hiddenimports)
pyz=PYZ(a.pure)
exe=EXE(pyz,a.scripts,[],exclude_binaries=True,name='peek-speech',console=True)
coll=COLLECT(exe,a.binaries,a.datas,name='peek-speech')
