"""Real paced decoder plumbing evidence; never a substitute for Gate S."""
import argparse,json,os,platform,re,time,wave
from pathlib import Path
import numpy as np
import psutil
from .audio import StreamResampler
from .models import model_ref,StreamingRecognizer

def words(text):return re.findall(r"[a-z']+",text.lower())
def word_delays(updates,annotations):
    if not annotations:return None
    segments={};snapshots=[]
    for index,update in enumerate(updates):
        segment=update.get("segmentId","0");revision=update.get("revision",index+1)
        previous=segments.get(segment)
        if previous and (revision<=previous[0] or previous[2]):continue
        segments[segment]=(revision,words(update["text"]),update.get("isFinal",False))
        snapshots.append({"words":[word for _,text,_ in segments.values() for word in text],"receivedAtMs":update["receivedAtMs"]})
    delays=[];prefix=[]
    for annotation in annotations:
        prefix.append(annotation["word"].lower())
        match=next((snapshot for snapshot in snapshots if snapshot["words"][:len(prefix)]==prefix),None)
        if match is None:return None
        delays.append(match["receivedAtMs"]-annotation["endMs"])
    return delays

def benchmark(model_id:str,wav_path:str,annotation_path:str,threads=2,assets_dir="tools/speech-assets")->dict:
    annotations=json.loads(Path(annotation_path).read_text())
    with wave.open(str(wav_path),"rb") as wav:
        if wav.getsampwidth()!=2 or wav.getnchannels()!=1:raise ValueError("Expected mono PCM16 WAV")
        rate=wav.getframerate();samples=np.frombuffer(wav.readframes(wav.getnframes()),dtype="<i2").astype(np.float32)/32768
    process=psutil.Process();load_start=time.perf_counter()
    model=model_ref(model_id);recognizer=StreamingRecognizer(model,assets_dir,threads)
    load_ms=(time.perf_counter()-load_start)*1000
    resampler=StreamResampler(rate);samples16=np.concatenate((resampler.process(samples),resampler.finish()))
    updates=[];decode_seconds=0;rss=process.memory_info().rss
    started=time.perf_counter();cpu_start=process.cpu_times();chunk=320
    for start in range(0,len(samples16),chunk):
        end=min(start+chunk,len(samples16));deadline=started+end/16000
        remaining=deadline-time.perf_counter()
        if remaining>0:time.sleep(remaining)
        decode_start=time.perf_counter()
        result=recognizer.feed(samples16[start:end],end/16)
        decode_seconds+=time.perf_counter()-decode_start
        for u in result:updates.append(dict(u,receivedAtMs=(time.perf_counter()-started)*1000))
        rss=max(rss,process.memory_info().rss)
    decode_start=time.perf_counter()
    for u in recognizer.finish(len(samples16)/16):updates.append(dict(u,receivedAtMs=(time.perf_counter()-started)*1000))
    decode_seconds+=time.perf_counter()-decode_start
    elapsed=time.perf_counter()-started;cpu_end=process.cpu_times()
    delays=word_delays(updates,annotations.get("words",[]))
    return {"modelId":model_id,"threads":threads,"provider":"cpu","platform":platform.platform(),"sample":Path(wav_path).name,
      "sampleDurationSeconds":len(samples16)/16000,"loadAndWarmMs":load_ms,"decodeSeconds":decode_seconds,"decodeRtf":decode_seconds/(len(samples16)/16000),
      "peakObservedWorkerRssBytes":rss,"normalizedCpuPercent":100*((cpu_end.user+cpu_end.system)-(cpu_start.user+cpu_start.system))/elapsed/(os.cpu_count() or 1),
      "firstPartialMs":next((u["receivedAtMs"] for u in updates if not u["isFinal"]),None),
      "updates":updates,"recognizerWordDelayMs":delays,"acceptedTrackingDelayMs":None,"gateS":"not-tested",
      "limitations":["Paced WAV replay; not simultaneous live microphone capture","No live OBS/call microphone concurrency in this replay","No word-end annotations supplied" if not annotations.get("words") else "Decoder emission timing only; tracker is Block B","RSS is worker only; Electron combined RSS not measured"]}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--model",required=True);parser.add_argument("--wav",required=True);parser.add_argument("--annotations",required=True);parser.add_argument("--output",required=True)
    parser.add_argument("--threads",type=int,choices=[2,4],default=2);parser.add_argument("--assets-dir",default="tools/speech-assets")
    args=parser.parse_args();result=benchmark(args.model,args.wav,args.annotations,args.threads,args.assets_dir)
    path=Path(args.output);path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps({k:v for k,v in result.items() if k!="updates"},indent=2))
if __name__=="__main__":main()
