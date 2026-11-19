import pytest
from peek_speech.benchmark import word_delays
def test_missing_annotations_do_not_fabricate_following_delay():
    assert word_delays([],[]) is None
def test_annotated_words_use_first_received_matching_prefix():
    assert word_delays([{"text":"hello world","receivedAtMs":900}],[{"word":"hello","endMs":400},{"word":"world","endMs":800}])==[500,100]
