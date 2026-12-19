"""Live Transcribe check using our own code path. Usage: python scripts/live_transcribe_check.py <bucket> <audio.wav> <language_code>

Uploads the audio to the bucket, starts a job through common.transcribe, polls, and prints parsed segments.
The caller creates and deletes the bucket.
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.stdout.reconfigure(encoding="utf-8")

import boto3  # noqa: E402

from common import transcribe as tx  # noqa: E402
from common.storage import MediaStorage, audio_key  # noqa: E402

bucket, wav, lang = sys.argv[1:4]
region = "us-east-1"
vid = "d" * 32
storage = MediaStorage(bucket, region=region)
storage.put_bytes(audio_key(vid), Path(wav).read_bytes(), "audio/wav")
client = boto3.client("transcribe", region_name=region)
name = tx.start_job(client, vid, bucket, audio_key(vid), lang)
print("started", name, lang)
while True:
    state = tx.get_job(client, name)
    print("status:", state.status, state.failure_reason or "")
    if state.status in ("COMPLETED", "FAILED"):
        break
    time.sleep(5)
if state.status == "COMPLETED":
    import json

    data = json.loads(storage.get_bytes(tx.output_key(vid)))
    for seg in tx.parse_transcript(data):
        print(seg)
