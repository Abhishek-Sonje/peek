import pytest
from peek_speech.benchmark import word_delays
def test_missing_annotations_do_not_fabricate_following_delay():
    assert word_delays([],[]) is None
def test_annotated_words_use_first_received_matching_prefix():
    assert word_delays([{"text":"hello world","receivedAtMs":900}],[{"word":"hello","endMs":400},{"word":"world","endMs":800}])==[500,100]

def test_word_delays_accumulate_final_segments_and_replace_revisions():
    updates=[
        {"segmentId":"0","revision":1,"isFinal":False,"text":"help","receivedAtMs":450},
        {"segmentId":"0","revision":2,"isFinal":True,"text":"hello","receivedAtMs":600},
        {"segmentId":"1","revision":1,"isFinal":True,"text":"world","receivedAtMs":1000}]
    assert word_delays(updates,[{"word":"hello","endMs":400},{"word":"world","endMs":800}])==[200,200]
