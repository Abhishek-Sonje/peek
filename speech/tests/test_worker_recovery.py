import io,json,time,threading
import pytest
from peek_speech.worker import run_worker
from peek_speech.audio import AudioFailure

class FaultAudio:
    def __init__(self,callback):
        self.callback=callback;self.closed=False;self.closing=threading.Event();self.close_count=0
    def start(self):self.callback(AudioFailure("overloaded","fixture"),16000)
    def close(self):
        self.close_count+=1
        if self.closing.is_set():raise RuntimeError("duplicate hardware close")
        self.closing.set();time.sleep(.04);self.closed=True

class NoAudioRecognizer:
    def reset(self):pass
    def feed(self,*args):return []
    def finish(self,*args):return []

class FaultCommands:
    def __init__(self,rows,audios):self.rows=iter(rows);self.audios=audios
    def readline(self,size=-1):
        try:row=next(self.rows)
        except StopIteration:return b""
        if row["id"] in ("recovery","stop"):
            assert self.audios[0].closing.wait(2)
        return (json.dumps(row)+"\n").encode()

def command(method,id,params=None):return {"v":1,"id":id,"method":method,"params":params or {}}

@pytest.mark.parametrize("recovery",["load","start"])
def test_async_fault_can_reload_or_restart_without_stopping_dead_run(recovery):
    audios=[]
    def factory(device,callback):
        audio=FaultAudio(callback);audios.append(audio);return audio
    rows=[command("load","l",{"model":{}}),command("start","s",{"runId":"r1","deviceId":"0"}),
          command(recovery,"recovery",{"model":{},"runId":"r2","deviceId":"0"}),command("shutdown","q")]
    output=io.StringIO()
    run_worker(FaultCommands(rows,audios),output,factory,lambda *args:NoAudioRecognizer())
    responses=[json.loads(line) for line in output.getvalue().splitlines()]
    assert next(row for row in responses if row.get("id")=="recovery")["ok"] is True
    assert all(audio.closed and audio.close_count==1 for audio in audios)

def test_stop_during_fault_closes_hardware_exactly_once():
    audios=[]
    def factory(device,callback):
        audio=FaultAudio(callback);audios.append(audio);return audio
    rows=[command("load","l",{"model":{}}),command("start","s",{"runId":"r1","deviceId":"0"}),command("stop","stop",{"runId":"r1"})]
    output=io.StringIO()
    run_worker(FaultCommands(rows,audios),output,factory,lambda *args:NoAudioRecognizer())
    responses=[json.loads(line) for line in output.getvalue().splitlines()]
    assert next(row for row in responses if row.get("id")=="stop")["ok"] is True
    assert audios[0].closed and audios[0].close_count==1
