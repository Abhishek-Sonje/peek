"""Development-only, hash-verified asset preparation. Never used in a session."""
import argparse,hashlib,json,shutil,tarfile,urllib.request
from pathlib import Path
parser=argparse.ArgumentParser()
parser.add_argument("--root",type=Path,default=Path("D:/PeekCache/models"))
args=parser.parse_args()
repo=Path(__file__).resolve().parents[1];lock=json.loads((repo/"tools/models.lock.json").read_text())
args.root.mkdir(parents=True,exist_ok=True)
def verified(path,entry):
    if not path.is_file() or path.stat().st_size!=entry["bytes"]:return False
    with path.open("rb") as file:return hashlib.file_digest(file,"sha256").hexdigest()==entry["sha256"]
def download(path,entry):
    if verified(path,entry):return
    temporary=path.with_suffix(path.suffix+".part")
    urllib.request.urlretrieve(entry["url"],temporary)
    if not verified(temporary,entry):raise ValueError(f"Invalid download: {path.name}")
    temporary.replace(path)
for model in lock["models"]:
    archive=args.root/model["archive"]["name"];download(archive,model["archive"])
    directory=args.root/model["directory"]
    if not all(verified(directory/entry["name"],entry) for entry in model["files"].values()):
        with tarfile.open(archive) as bundle:bundle.extractall(args.root,filter="data")
    if not all(verified(directory/entry["name"],entry) for entry in model["files"].values()):raise ValueError("Invalid extracted model")
assets=repo/"tools/speech-assets";assets.mkdir(exist_ok=True)
download(assets/"silero_vad.onnx",lock["vad"])
(assets/"vad.lock.json").write_text(json.dumps(lock["vad"],indent=2)+"\n")
print("Both models and VAD verified. Model root:",args.root)
