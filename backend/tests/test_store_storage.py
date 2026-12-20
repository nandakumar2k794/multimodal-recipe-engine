import boto3
import pytest
from moto import mock_aws

from common.errors import AppError, ConflictError, NotFoundError
from common.storage import MediaStorage, frame_key, safe_filename, upload_key, validate_upload
from common.store import Status, VideoStore, from_dynamo, to_dynamo


@pytest.fixture
def store(monkeypatch):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "test")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "test")
    with mock_aws():
        ddb = boto3.resource("dynamodb", region_name="us-east-1")
        table = ddb.create_table(
            TableName="t",
            BillingMode="PAY_PER_REQUEST",
            AttributeDefinitions=[{"AttributeName": "PK", "AttributeType": "S"}, {"AttributeName": "SK", "AttributeType": "S"}],
            KeySchema=[{"AttributeName": "PK", "KeyType": "HASH"}, {"AttributeName": "SK", "KeyType": "RANGE"}],
        )
        yield VideoStore(table)


def _create(store, vid="v1"):
    return store.create_video("hi", "en", lambda v: upload_key(v, "video/mp4"), "a.mp4", "video/mp4", video_id=vid)


def test_float_roundtrip_and_none_dropped():
    d = to_dynamo({"a": 1.5, "b": None, "c": [{"d": 2.25, "e": None}]})
    assert "b" not in d and "e" not in d["c"][0]
    assert from_dynamo(d) == {"a": 1.5, "c": [{"d": 2.25}]}
    assert from_dynamo(to_dynamo({"n": 3})) == {"n": 3}


def test_create_and_get_meta(store):
    meta = _create(store)
    assert meta["status"] == "UPLOADING" and meta["s3Key"] == "uploads/v1/video.mp4"
    got = store.get_meta("v1")
    assert got["sourceLanguage"] == "hi" and got["outputLanguage"] == "en"
    with pytest.raises(NotFoundError):
        store.get_meta("missing")


def test_duplicate_create_rejected(store):
    _create(store)
    with pytest.raises(Exception):
        _create(store)


def test_mark_started_only_once(store):
    _create(store)
    store.mark_started("v1", "arn:exec")
    meta = store.get_meta("v1")
    assert meta["status"] == "QUEUED" and meta["executionArn"] == "arn:exec"
    with pytest.raises(ConflictError):
        store.mark_started("v1", "arn:exec2")
    with pytest.raises(ConflictError):
        store.mark_started("nope", "arn")


def test_update_status_and_failure(store):
    _create(store)
    store.update_status("v1", Status.TRANSCRIBING, durationSec=95.5)
    assert store.get_meta("v1")["durationSec"] == 95.5
    store.mark_failed("v1", "TRANSCRIBING", "LANG_UNSUPPORTED", "x" * 2000)
    meta = store.get_meta("v1")
    assert meta["status"] == "FAILED" and meta["error"]["stage"] == "TRANSCRIBING"
    assert len(meta["error"]["message"]) == 1000
    with pytest.raises(NotFoundError):
        store.update_status("nope", Status.QUEUED)  # must not create a phantom record


def test_a_later_success_clears_the_earlier_failure(store):
    _create(store)
    store.mark_failed("v1", "GENERATING_RECIPE", "MODEL_OUTPUT_INVALID", "unusable answer")
    assert store.get_meta("v1")["error"]["code"] == "MODEL_OUTPUT_INVALID"

    store.update_status("v1", Status.GENERATING_RECIPE)  # re-run starts
    assert "error" not in store.get_meta("v1")
    store.update_status("v1", Status.COMPLETED, modelId="m")
    meta = store.get_meta("v1")
    assert meta["status"] == "COMPLETED" and "error" not in meta and meta["modelId"] == "m"

    # a failure still records its error, and one update to FAILED keeps what it was given
    store.mark_failed("v1", "TRANSCRIBING", "NO_SPEECH", "no speech")
    assert store.get_meta("v1")["error"] == {"stage": "TRANSCRIBING", "code": "NO_SPEECH", "message": "no speech"}
    store.update_status("v1", Status.FAILED)  # status written again without a new error: the old one stays
    assert store.get_meta("v1")["error"]["code"] == "NO_SPEECH"


def test_detail_items(store):
    _create(store)
    assert store.get_transcript("v1") is None and store.get_recipe("v1") is None
    segs = [{"start": 1.0, "end": 2.5, "text": "घी डालो", "confidence": 0.93}]
    store.put_transcript("v1", "hi-IN", segs, "job1")
    t = store.get_transcript("v1")
    assert t["segments"][0]["text"] == "घी डालो" and t["fullText"] == "घी डालो" and t["languageCode"] == "hi-IN"
    store.put_frames("v1", [{"index": 0, "timestamp": 1.5, "s3Key": "k"}])
    assert store.get_frames("v1")["frames"][0]["timestamp"] == 1.5
    store.put_recipe("v1", {"title": "T", "steps": []})
    assert store.get_recipe("v1")["title"] == "T"


def test_storage_keys_and_validation():
    assert upload_key("v", "video/quicktime") == "uploads/v/video.mov"
    assert frame_key("v", 3) == "frames/v/frame_003.jpg"
    assert safe_filename("../../etc/pa ss?.mp4") == "pa_ss_.mp4"
    validate_upload("video/mp4", 100, 1000)
    with pytest.raises(AppError):
        validate_upload("application/pdf", 100, 1000)
    with pytest.raises(AppError):
        validate_upload("video/mp4", 2000, 1000)
    with pytest.raises(AppError):
        validate_upload("video/mp4", 0, 1000)


def test_media_storage_presign_head_roundtrip(monkeypatch):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "test")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "test")
    with mock_aws():
        boto3.client("s3", region_name="us-east-1").create_bucket(Bucket="test-bucket")
        ms = MediaStorage("test-bucket", region="us-east-1")
        url = ms.presign_upload("uploads/v/video.mp4", "video/mp4")
        assert "uploads/v/video.mp4" in url and "X-Amz-Signature" in url
        assert ms.head("uploads/v/video.mp4") is None
        ms.put_bytes("uploads/v/video.mp4", b"abc", "video/mp4")
        assert ms.head("uploads/v/video.mp4")["ContentLength"] == 3
        assert ms.get_bytes("uploads/v/video.mp4") == b"abc"
        assert "X-Amz-Signature" in ms.presign_download("uploads/v/video.mp4")

