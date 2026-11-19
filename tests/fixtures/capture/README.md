# Validator media fixture

validator-sample.mkv is an original generated 64x64 solid-color video (10 frames at 10 fps), authored for validator tests with FFmpeg:

ffmpeg -f lavfi -i color=c=0xecf4ff:s=64x64:r=10:d=1 -c:v libx264 -pix_fmt yuv420p validator-sample.mkv

CC0-1.0. It contains no captured desktop, script, person or audio. It is not external capture qualification evidence. Its role is to prove actual-media parsing, checksum and frame-count verification; pass/fail fixture observations are synthetic test inputs.
