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


@pytest.mark.parametrize("trigger", ["stop", "shutdown", "eof", "async-fault", "start-failure"])
def test_close_failure_finishes_decoder_and_retires_worker(trigger):
    calls = []
    finished = threading.Event()

    class BrokenCloseAudio(FaultAudio):
        def start(self):
            if trigger == "async-fault":
                super().start()
            if trigger == "start-failure":
                raise RuntimeError("fake device failed to start")

        def close(self):
            self.close_count += 1
            self.closing.set()
            raise RuntimeError("fake device refused close")

    class FinishingRecognizer(NoAudioRecognizer):
        def finish(self, end_ms):
            finished.set()
            return super().finish(end_ms)

    audios = []

    def factory(device, callback):
        audio = BrokenCloseAudio(callback)
        audios.append(audio)
        return audio

    run = {"runId": "r1", "deviceId": "0"}
    rows = [command("load", "l", {"model": {}}), command("start", "s", run)]
    failed_id = None
    if trigger in ("stop", "shutdown"):
        failed_id = "trigger"
        rows += [command(trigger, failed_id, run), command("stop", "retry", run)]
    elif trigger == "async-fault":
        failed_id = "recovery"
        rows += [command("start", failed_id, {"runId": "r2", "deviceId": "0"}),
                 command("stop", "retry", run)]
    elif trigger == "start-failure":
        failed_id = "s"
        rows += [command("stop", "retry", run)]

    class ObservedOutput(io.StringIO):
        def write(self, line):
            row = json.loads(line)
            if row.get("id") == failed_id and failed_id is not None:
                calls.append(finished.is_set())
            return super().write(line)

    output = ObservedOutput()
    rc = run_worker(FaultCommands(rows, audios), output, factory, lambda *_: FinishingRecognizer())
    replies = [json.loads(line) for line in output.getvalue().splitlines()]
    assert finished.is_set()
    assert len(audios) == 1 and audios[0].close_count == 1
    assert not any(row.get("id") == "retry" and row.get("ok") for row in replies)
    if failed_id is not None:
        error = next(row for row in replies if row.get("id") == failed_id)
        assert calls == [True]
        assert error["ok"] is False and error["error"]["code"] == "worker-exited"
        assert "restart" in error["error"]["message"].lower()
        assert "fake device refused close" in error["error"]["message"]
    if trigger == "async-fault":
        assert any(row.get("event") == "error" and row["data"]["code"] == "worker-exited" for row in replies)
    assert rc != 0
