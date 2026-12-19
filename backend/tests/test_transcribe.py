import json

import boto3
import pytest
from botocore.exceptions import ClientError
from moto import mock_aws

from common import transcribe as tx
from common.errors import AppError
from common.storage import MediaStorage, upload_key
from common.store import VideoStore
from functions.transcribe.app import Deps, collect, start


def word(text, start, end, conf="0.99"):
    return {"type": "pronunciation", "start_time": str(start), "end_time": str(end),
            "alternatives": [{"content": text, "confidence": conf}]}


def punct(text):
    return {"type": "punctuation", "alternatives": [{"content": text, "confidence": "0.0"}]}


HINDI = {"results": {"items": [
    word("अब", 1.0, 1.3), word("थोड़ा", 1.4, 1.8), word("सा", 1.8, 2.0), word("घी", 2.0, 2.3, "0.80"),
    word("डाल", 2.4, 2.7), word("दो", 2.7, 3.0), punct("।"),
    word("फिर", 3.2, 3.5), word("मिलाओ", 3.6, 4.0), punct("."),
]}}


def test_parse_splits_on_sentence_end_and_keeps_original_text():
    segs = tx.parse_transcript(HINDI)
    assert [s["text"] for s in segs] == ["अब थोड़ा सा घी डाल दो।", "फिर मिलाओ."]
    assert segs[0]["start"] == 1.0 and segs[0]["end"] == 3.0
    assert segs[0]["confidence"] == round((0.99 * 5 + 0.80) / 6, 3)


def test_parse_splits_on_pause_and_max_length():
    data = {"results": {"items": [word("a", 0, 0.5), word("b", 0.6, 1.0), word("c", 5.0, 5.5)]}}
    assert [s["text"] for s in tx.parse_transcript(data)] == ["a b", "c"]
    long_items = [word(f"w{i}", i * 0.9, i * 0.9 + 0.8) for i in range(30)]  # continuous 27s of speech
    segs = tx.parse_transcript({"results": {"items": long_items}})
    assert len(segs) >= 2 and all(s["end"] - s["start"] <= tx.MAX_SEGMENT_SEC for s in segs)


def test_parse_empty_and_leading_punctuation():
    assert tx.parse_transcript({"results": {"items": []}}) == []
    assert tx.parse_transcript({}) == []
    assert tx.parse_transcript({"results": {"items": [punct(","), word("hi", 0, 1)]}})[0]["text"] == "hi"


class FakeTranscribe:
    def __init__(self, status="IN_PROGRESS", reason=None, conflict=False, bad_request=False):
        self.status, self.reason, self.conflict, self.bad_request = status, reason, conflict, bad_request
        self.started = []

    def start_transcription_job(self, **kw):
        if self.conflict:
            raise ClientError({"Error": {"Code": "ConflictException", "Message": "exists"}}, "StartTranscriptionJob")
        if self.bad_request:
            raise ClientError({"Error": {"Code": "BadRequestException", "Message": "bad audio"}}, "StartTranscriptionJob")
        self.started.append(kw)

    def get_transcription_job(self, TranscriptionJobName):
        job = {"TranscriptionJobStatus": self.status}
        if self.reason:
            job["FailureReason"] = self.reason
        return {"TranscriptionJob": job}


@pytest.fixture
def deps(monkeypatch):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "test")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "test")
    with mock_aws():
        table = boto3.resource("dynamodb", region_name="us-east-1").create_table(
            TableName="t", BillingMode="PAY_PER_REQUEST",
            AttributeDefinitions=[{"AttributeName": "PK", "AttributeType": "S"}, {"AttributeName": "SK", "AttributeType": "S"}],
            KeySchema=[{"AttributeName": "PK", "KeyType": "HASH"}, {"AttributeName": "SK", "KeyType": "RANGE"}],
        )
        boto3.client("s3", region_name="us-east-1").create_bucket(Bucket="test-bucket")
        d = Deps(VideoStore(table), MediaStorage("test-bucket", region="us-east-1"), FakeTranscribe(), "test-bucket")
        d.store.create_video("ta", "en", lambda v: upload_key(v, "video/mp4"), "x.mp4", "video/mp4", video_id="a" * 32)
        yield d


VID = "a" * 32


def test_start_uses_selected_language_without_language_id(deps):
    out = start({"videoId": VID, "audioKey": f"audio/{VID}/audio.wav"}, deps)
    assert out == {"videoId": VID, "jobName": f"recipe-{VID}"}
    job = deps.transcribe.started[0]
    assert job["LanguageCode"] == "ta-IN"
    assert not {"IdentifyLanguage", "IdentifyMultipleLanguages", "LanguageOptions"} & set(job)
    assert job["Media"]["MediaFileUri"] == f"s3://test-bucket/audio/{VID}/audio.wav"
    assert job["OutputKey"] == f"transcripts/{VID}/transcript.json"
    meta = deps.store.get_meta(VID)
    assert meta["status"] == "TRANSCRIBING" and meta["transcribeLanguageCode"] == "ta-IN"


def test_start_is_idempotent_and_maps_bad_request(deps):
    deps.transcribe = FakeTranscribe(conflict=True)
    assert start({"videoId": VID, "audioKey": "k"}, deps)["jobName"] == f"recipe-{VID}"
    deps.transcribe = FakeTranscribe(bad_request=True)
    with pytest.raises(AppError) as exc:
        start({"videoId": VID, "audioKey": "k"}, deps)
    assert exc.value.code == "TRANSCRIBE_REJECTED"


def test_collect_waits_while_in_progress(deps):
    start({"videoId": VID, "audioKey": "k"}, deps)
    assert collect({"videoId": VID, "jobName": "j"}, deps)["done"] is False
    assert deps.store.get_transcript(VID) is None


def test_collect_stores_transcript(deps):
    start({"videoId": VID, "audioKey": "k"}, deps)
    deps.transcribe.status = "COMPLETED"
    deps.storage.put_bytes(tx.output_key(VID), json.dumps(HINDI, ensure_ascii=False).encode("utf-8"), "application/json")
    assert collect({"videoId": VID, "jobName": "j"}, deps)["done"] is True
    t = deps.store.get_transcript(VID)
    assert t["languageCode"] == "ta-IN" and t["segments"][0]["text"] == "अब थोड़ा सा घी डाल दो।"
    assert t["transcribeJobName"] == "j"


def test_collect_failure_and_no_speech(deps):
    start({"videoId": VID, "audioKey": "k"}, deps)
    deps.transcribe.status, deps.transcribe.reason = "FAILED", "corrupt audio"
    with pytest.raises(AppError) as exc:
        collect({"videoId": VID, "jobName": "j"}, deps)
    assert exc.value.code == "TRANSCRIBE_FAILED" and "corrupt audio" in exc.value.message

    deps.transcribe.status = "COMPLETED"
    deps.storage.put_bytes(tx.output_key(VID), b'{"results":{"items":[]}}', "application/json")
    with pytest.raises(AppError) as exc:
        collect({"videoId": VID, "jobName": "j"}, deps)
    assert exc.value.code == "NO_SPEECH"
    assert deps.store.get_transcript(VID) is None


def test_parse_keeps_word_level_timing():
    segs = tx.parse_transcript(HINDI)
    words = segs[0]["words"]
    assert [w["text"] for w in words] == ["अब", "थोड़ा", "सा", "घी", "डाल", "दो।"]  # punctuation stays attached
    assert words[0] == {"text": "अब", "start": 1.0, "end": 1.3} and words[3]["start"] == 2.0
    assert segs[0]["text"] == " ".join(w["text"] for w in words)
