import io
import pytest
from peek_speech.protocol import read_requests

def test_split_coalesced_and_unknown_version():
    source=io.BytesIO(b'{"v":1,"id":"a","method":"devices","params":{}}\n{"v":2,"id":"b","method":"devices","params":{}}\nnope\n')
    replies=list(read_requests(source))
    assert replies[0]["method"]=="devices"
    assert replies[1]["error"]["code"]=="worker-exited"
    assert replies[2]["ok"] is False

def test_oversized_line_is_drained_and_next_request_survives():
    replies=list(read_requests(io.BytesIO(b'x'*(1024*1024+1)+b'\n{"v":1,"id":"next","method":"devices","params":{}}\n')))
    assert replies[0]["ok"] is False
    assert replies[1]["id"]=="next"

@pytest.mark.parametrize("raw",[b'[]\n',b'null\n',b'{"v":1,"id":"x","method":"start","params":[]}\n'])
def test_invalid_shape_is_rejected(raw):
    assert list(read_requests(io.BytesIO(raw)))[0]["ok"] is False
