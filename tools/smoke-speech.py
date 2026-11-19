"""Opt-in live microphone smoke: no audio/text recording; not an accuracy benchmark."""
import argparse,json,queue,subprocess,sys,threading,time
from pathlib import Path
from peek_speech.models import model_ref
parser=argparse.ArgumentParser();parser.add_argument("--device",required=True);parser.add_argument("--seconds",type=float,default=2)
parser.add_argument("--output",required=True);args=parser.parse_args()
repo=Path(__file__).resolve().parents[1]
worker=subprocess.Popen([sys.executable,"-m","peek_speech.worker","--assets-dir",str(repo/"tools/speech-assets")],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
messages=queue.Queue()
def reader():
    for line in worker.stdout:messages.put(json.loads(line))
threading.Thread(target=reader,daemon=True).start()
updates=0;errors=[];next_id=0
def request(method,params):
    global next_id,updates
    next_id+=1;id=str(next_id);worker.stdin.write(json.dumps(dict(v=1,id=id,method=method,params=params))+"\n");worker.stdin.flush()
    deadline=time.monotonic()+120
    while time.monotonic()<deadline:
        row=messages.get(timeout=120)
        if row.get("event")=="speech":updates+=1
        elif row.get("event")=="error":errors.append(row["data"]["code"])
        elif row.get("id")==id:return row
    raise TimeoutError(method)
try:
    loaded=request("load",{"model":model_ref("zipformer-en-20m-int8")})
    start=request("start",{"runId":"smoke-1","deviceId":args.device})
    time.sleep(args.seconds)
    stop=request("stop",{"runId":"smoke-1"})
    # Worker still running after stop; no delayed speech is allowed.
    time.sleep(.3);after=[]
    while not messages.empty():after.append(messages.get_nowait())
    shutdown=request("shutdown",{});worker.wait(timeout=10)
    result={"kind":"live-microphone-lifecycle-smoke","loadOk":loaded["ok"],"startOk":start["ok"],"stopOk":stop["ok"],"shutdownOk":shutdown["ok"],"workerExitCode":worker.returncode,
     "captureSecondsRequested":args.seconds,"updatesBeforeStopAck":updates,"updatesAfterStopAck":sum(x.get("event")=="speech" for x in after),"errors":errors,"audioSaved":False,"transcriptsSaved":False,"gateS":"not-tested","limitation":"No instructed human reading or word annotations; this proves lifecycle only."}
    Path(args.output).write_text(json.dumps(result,indent=2)+"\n");print(json.dumps(result,indent=2))
finally:
    if worker.poll() is None:worker.kill();worker.wait()
