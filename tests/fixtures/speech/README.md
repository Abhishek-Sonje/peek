# Speech fixtures

reading.wav is unmodified test_wavs/0.wav from the official Sherpa Zipformer English 20M 2023-02-17 release archive, a LibriSpeech sample. Archive URL, bytes and SHA-256 are in tools/models.lock.json. Reference transcript copied from that archive's test_wavs/trans.txt.

LibriSpeech by Vassil Panayotov, Guoguo Chen, Daniel Povey and Sanjeev Khudanpur: https://www.openslr.org/12/ ; CC BY 4.0: https://creativecommons.org/licenses/by/4.0/ . No transformations. This small redistributable fixture tests decoder plumbing only. It is not the user's microphone or a 60-second reference-machine reading.

reading.json deliberately has no word timestamps. Do not claim word-following delay from it. Add consented readings and manually checked word-end timestamps for 110/150/190 WPM, pauses, fillers, detours, repeated sentences, and skips before Gate S qualification. Normal worker sessions write no audio.
