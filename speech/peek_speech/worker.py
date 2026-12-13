"""One capture at a time; acknowledgments form the stop barrier."""
import argparse
from contextlib import ExitStack
import json
import os
from pathlib import Path
import sys
import threading
import time
from .protocol import read_requests,failure,MAX_LINE
from .audio import AudioFailure,BoundedAudioQueue,Microphone,StreamResampler,classify_audio_error,list_devices

def run_worker(stdin,stdout,audio_factory,recognizer_factory,assets_dir=None,replay_path=None,activity_factory=None,
               fast_activity=False,replay_origin=None,replay_tap=None,voice_pace=False):
    born=time.monotonic();write_lock=threading.Lock();recognizer=None;active=None
    restart_error = None
    activity = None
    def send(row):
        encoded=json.dumps(row,ensure_ascii=True,separators=(",",":"))
        if len(encoded.encode())>MAX_LINE:raise AudioFailure("overloaded","Output exceeds 1 MiB")
        with write_lock:stdout.write(encoded+"\n");stdout.flush()

    class Capture:
        def __init__(self,run_id,device_id,paced=False):
            self.run_id=run_id;self.end_ms=0;self.rate=None;self.queue=None;self.resampler=None
            self.done=threading.Event();self.fault=None;self.audio=None;self.thread=None;self.total=0
            self.close_lock = threading.Lock()
            self.close_attempted = False
            self.eof = False
            self.capture_activity = None
            self.pause_tail = None
            self.paced = paced
            self.last_input=time.monotonic()
            if paced:
                recognizer.release_stream()
            else:
                recognizer.reset()
            if activity is not None and (paced or not voice_pace):
                activity.reset()
            try:
                if paced:
                    from .pause_tail import PauseRecorder, PauseTail
                    trace_dir = os.environ.get("PEEK_TRACE_DIR")
                    self.pause_tail = PauseTail(recognizer.recognize_tail, self.report_tail,
                                                PauseRecorder(trace_dir, run_id) if trace_dir else None)
                if activity is not None and (paced or fast_activity):
                    from .cue_activity import CaptureActivity
                    self.capture_activity = CaptureActivity(activity, self.report_activity, self.record_decode_error,
                                                            self.pause_tail.feed if paced else None)
                if replay_path is None:
                    self.audio=audio_factory(device_id,self.callback)
                else:
                    from .replay_audio import WavReplay
                    self.audio=WavReplay(replay_path,self.callback,self.finish_replay,on_origin=replay_origin)
                self.thread=threading.Thread(target=self.decode,name="peek-decode",daemon=True)
                self.thread.start();self.audio.start()
            except Exception:
                self.stop()
                raise
        def finish_replay(self):
            self.eof = True
            self.done.set()
        def callback(self,samples,rate):
            if self.done.is_set():return
            if isinstance(samples,Exception):
                self.fault=classify_audio_error(samples);self.done.set();return
            try:
                if self.queue is None:self.rate=rate;self.queue=BoundedAudioQueue(rate)
                if rate!=self.rate:raise AudioFailure("device-unavailable","Sample rate changed")
                self.total+=len(samples);self.last_input=time.monotonic()
                if replay_path is not None and replay_tap is not None:
                    replay_tap(samples,rate,self.total)
                if self.capture_activity is not None:
                    self.capture_activity.put(samples,rate,self.total)
                self.queue.put(samples,self.total)
            except Exception as exc:self.fault=classify_audio_error(exc);self.done.set()
        def publish(self,updates):
            for update in updates:
                send({"v":1,"event":"speech","data":dict(update,v=1,runId=self.run_id,producedAtMs=(time.monotonic()-born)*1000)})
        def report_activity(self,speaking,end_ms):
            if self.pause_tail is not None:
                self.pause_tail.activity(speaking,end_ms)
            send({"v":1,"event":"speech-activity","data":{
                "runId":self.run_id,"speaking":speaking,"audioEndMs":end_ms,
            }})
        def report_tail(self,quiet_ms,text):
            send({"v":1,"event":"pause-tail","data":{"runId":self.run_id,"quietAtMs":quiet_ms,"text":text}})
        def decode(self):
            try:
                while not self.done.is_set() or (self.queue and not self.queue.empty()):
                    item=self.queue.get() if self.queue else None
                    if item is None:
                        if not self.queue:self.done.wait(.01)
                        if not self.done.is_set() and time.monotonic()-self.last_input>2:
                            raise AudioFailure("device-unavailable","Microphone stopped delivering samples")
                        continue
                    samples,end_sample=item
                    if self.fault:break
                    self.end_ms=end_sample/self.rate*1000
                    if self.paced:continue
                    if self.resampler is None:self.resampler=StreamResampler(self.rate)
                    converted = self.resampler.process(samples)
                    if activity is not None and not fast_activity and not voice_pace:
                        speaking = activity.observe(converted)
                        if speaking is not None:
                            self.report_activity(speaking,self.end_ms)
                    self.publish(recognizer.feed(converted,self.end_ms))
                if not self.fault and not restart_error and self.resampler:
                    tail = self.resampler.finish()
                    if len(tail):
                        self.publish(recognizer.feed(tail, self.end_ms))
            except Exception as exc:
                self.record_decode_error(exc)
            finally:
                if self.capture_activity is not None:
                    self.capture_activity.close()
                try:
                    if self.pause_tail is not None:self.pause_tail.close()
                    final = [] if self.paced else recognizer.finish(self.end_ms)
                    if not self.fault and not restart_error:
                        self.publish(final)
                except Exception as exc:
                    self.record_decode_error(exc)
                if self.eof and not self.fault and not restart_error:
                    peak_ms = self.queue.peak / self.rate * 1000 if self.queue else 0
                    send({"v":1,"event":"replay-ended","data":{"runId":self.run_id,"audioEndMs":self.end_ms,"peakQueueMs":peak_ms}})
                if self.fault:
                    self.close_audio()
                    error = restart_error or self.fault
                    send({"v":1,"event":"error","data":{"code":error.code,"message":str(error),"runId":self.run_id}})
        def record_decode_error(self, exc):
            if self.fault is None:
                self.fault = exc if isinstance(exc, AudioFailure) else AudioFailure("worker-exited", str(exc))
            self.done.set()
        def close_audio(self):
            nonlocal restart_error
            with self.close_lock:
                if self.audio is None or self.close_attempted:
                    return
                self.close_attempted = True
                try:
                    self.audio.close()
                except Exception as exc:
                    # Ownership of the native input is uncertain. Do not reuse this process.
                    restart_error = AudioFailure("worker-exited", f"Microphone close failed: {exc}. Restart the speech worker.")
        def stop(self):
            # Close first so no callback can append after the drain completes.
            try:
                self.close_audio()
            finally:
                self.done.set()
                if self.thread and self.thread.ident is not None:
                    self.thread.join()
                elif self.capture_activity is not None:
                    self.capture_activity.close()
                    if self.pause_tail is not None:self.pause_tail.close()
    try:
        for row in read_requests(stdin):
            if "error" in row:send(row);continue
            request_id=row["id"];method=row["method"];params=row["params"]
            try:
                if active and active.fault:
                    active.stop()
                    active = None
                if restart_error:
                    raise restart_error
                result={}
                if method=="devices":result={"devices":list_devices() if replay_path is None else []}
                elif method=="load":
                    if active:raise AudioFailure("model-invalid","Stop capture before loading")
                    recognizer=None
                    try:
                        activity = activity_factory(assets_dir) if activity_factory is not None else None
                        recognizer=recognizer_factory(params["model"],assets_dir)
                    except AudioFailure:raise
                    except Exception as exc:raise AudioFailure("model-invalid",str(exc)) from exc
                elif method=="start":
                    if active:raise AudioFailure("device-unavailable","Capture already active")
                    if recognizer is None:raise AudioFailure("model-invalid","Load a model first")
                    run_id=params.get("runId");device_id=params.get("deviceId")
                    mode=params.get("mode")
                    if not isinstance(run_id,str) or not run_id or len(run_id)>128 or not isinstance(device_id,str):raise AudioFailure("device-unavailable","Invalid run or device")
                    if mode is not None and (mode!="voice-pace" or not voice_pace or
                                             not callable(getattr(recognizer,"recognize_tail",None))):
                        raise AudioFailure("device-unavailable","Unsupported capture mode")
                    active=Capture(run_id,device_id,paced=mode=="voice-pace")
                elif method=="stop":
                    if active:
                        if params.get("runId")!=active.run_id:raise AudioFailure("device-unavailable","Wrong active run")
                        active.stop();active=None
                elif method=="shutdown":
                    if active:active.stop();active=None
                if restart_error:
                    raise restart_error
                send({"v":1,"id":request_id,"ok":True,"result":result})
                if method=="shutdown":break
            except Exception as exc:
                error = restart_error or (exc if isinstance(exc, AudioFailure) else AudioFailure("worker-exited", str(exc)))
                send(failure(request_id,error.code,str(error),params.get("runId")))
                if restart_error:
                    break
    finally:
        if active:active.stop()
    return 1 if restart_error else 0

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--assets-dir",type=Path,required=True)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--replay", type=Path)
    source.add_argument("--parakeet-live", action="store_true")
    activity_mode = parser.add_mutually_exclusive_group()
    activity_mode.add_argument("--cue-activity", action="store_true")
    activity_mode.add_argument("--fast-cue-activity", action="store_true")
    activity_mode.add_argument("--voice-pace", action="store_true")
    args=parser.parse_args()
    if args.parakeet_live and sys.platform != "win32":
        parser.error("Parakeet live reading is available on the local Windows setup")
    from .models import create_recognizer

    with ExitStack() as resources:
        def load_recognizer(model, assets):
            resources.close()
            runtime = model.get("runtime")
            if runtime not in ("parakeet-vulkan-replay", "parakeet-vulkan-live"):
                return create_recognizer(model, assets)
            from .parakeet_reading import MODEL_ID, ParakeetReadingRecognizer

            allowed_runtime = None
            if args.replay is not None:
                allowed_runtime = "parakeet-vulkan-replay"
            elif args.parakeet_live:
                allowed_runtime = "parakeet-vulkan-live"
            if runtime != allowed_runtime or model.get("id") != MODEL_ID:
                raise ValueError("Parakeet requires an explicit input mode and the verified model")
            with ExitStack() as loading:
                recognizer = ParakeetReadingRecognizer(Path(model["modelFile"]), model.get("deviceName"), loading)
                resources.enter_context(loading.pop_all())
                return recognizer

        activity_factory = None
        if args.cue_activity or args.fast_cue_activity or args.voice_pace:
            from .cue_activity import CueActivity
            # Voice Pace keeps moving through brief gaps within a phrase.
            silence_seconds = .16 if args.fast_cue_activity else .45
            activity_factory = lambda assets: CueActivity(assets, silence_seconds=silence_seconds)
        return run_worker(sys.stdin.buffer, sys.stdout, Microphone, load_recognizer, args.assets_dir, args.replay,
                          activity_factory, fast_activity=args.fast_cue_activity,voice_pace=args.voice_pace)

if __name__=="__main__":raise SystemExit(main())
