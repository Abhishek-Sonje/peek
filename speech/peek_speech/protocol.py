"""Versioned, bounded NDJSON. stdout is exclusively protocol traffic."""
import json
MAX_LINE=1024*1024
METHODS={"devices","load","start","stop","shutdown"}

def failure(request_id,code,message,run_id=None):
    error={"code":code,"message":message}
    if run_id is not None:error["runId"]=run_id
    return {"v":1,"id":request_id,"ok":False,"error":error}

def read_requests(source):
    while True:
        line=source.readline(MAX_LINE+2)
        if not line:break
        if len(line.rstrip(b"\r\n"))>MAX_LINE:
            while line and not line.endswith(b"\n"):line=source.readline(MAX_LINE+2)
            yield failure("invalid","worker-exited","Protocol line exceeds 1 MiB")
            continue
        request_id="invalid"
        try:
            row=json.loads(line)
            if not isinstance(row,dict):raise ValueError("Request must be an object")
            request_id=row.get("id","invalid")
            if not isinstance(request_id,str) or not request_id or len(request_id)>128:raise ValueError("Invalid request id")
            if row.get("v")!=1 or type(row.get("v")) is not int:raise ValueError("Unknown protocol version")
            if row.get("method") not in METHODS or not isinstance(row.get("params"),dict):raise ValueError("Invalid method or params")
            yield row
        except (ValueError,TypeError,UnicodeError) as exc:
            yield failure(request_id if isinstance(request_id,str) else "invalid","worker-exited",str(exc))
