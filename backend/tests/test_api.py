import json

import boto3
import pytest
from moto import mock_aws

from common.pipeline import PipelineStarter
from common.storage import MediaStorage
from common.store import Status, VideoStore
from functions.api.app import Deps, handle


class FakeStarter(PipelineStarter):
    def __init__(self, fail=False):
        self.calls, self.fail = [], fail

    def start(self, video_id):
        self.calls.append(video_id)
        if self.fail:
            raise RuntimeError("boom")
        return f"arn:exec:{video_id}"


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "test")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "test")
    with mock_aws():
        table = boto3.resource("dynamodb", region_name="us-east-1").create_table(
            TableName="t", BillingMode="PAY_PER_REQUEST",
            AttributeDefinitions=[{"AttributeName": "PK", "AttributeType": "S"}, {"AttributeName": "SK", "AttributeType": "S"}],
            KeySchema=[{"AttributeName": "PK", "KeyType": "HASH"}, {"AttributeName": "SK", "KeyType": "RANGE"}],
        )
        boto3.client("s3", region_name="us-east-1").create_bucket(Bucket="test-bucket")
        starter = FakeStarter()
        deps = Deps(VideoStore(table), MediaStorage("test-bucket", region="us-east-1"), starter, max_upload_bytes=1000)
        yield deps, starter


def call(deps, route, body=None, video_id=None):
    event = {"routeKey": route, "pathParameters": {"videoId": video_id} if video_id else None,
             "body": json.dumps(body) if body is not None else None}
    resp = handle(event, deps)
    return resp["statusCode"], json.loads(resp["body"])


GOOD = {"filename": "dal.mp4", "contentType": "video/mp4", "sizeBytes": 500, "sourceLanguage": "hi"}


def create(deps, **over):
    return call(deps, "POST /videos", {**GOOD, **over})


def test_create_video_returns_presigned_url(env):
    deps, _ = env
    status, body = create(deps)
    assert status == 201 and len(body["videoId"]) == 32
    assert "X-Amz-Signature" in body["uploadUrl"] and body["uploadHeaders"] == {"Content-Type": "video/mp4"}
    assert "content-length" in body["uploadUrl"].lower()  # size is signed
    assert deps.store.get_meta(body["videoId"])["sourceLanguage"] == "hi"


@pytest.mark.parametrize("over,code", [
    ({"contentType": "application/pdf"}, "UNSUPPORTED_TYPE"),
    ({"sizeBytes": 5000}, "FILE_TOO_LARGE"),
    ({"sizeBytes": "big"}, "INVALID_REQUEST"),
    ({"sourceLanguage": "fr"}, "UNSUPPORTED_LANGUAGE"),
    ({"sourceLanguage": None}, "UNSUPPORTED_LANGUAGE"),
    ({"outputLanguage": "ta"}, "UNSUPPORTED_LANGUAGE"),
    ({"filename": " "}, "INVALID_REQUEST"),
])
def test_create_video_validation(env, over, code):
    deps, _ = env
    status, body = create(deps, **over)
    assert status == 400 and body["error"]["code"] == code


def test_bad_bodies(env):
    deps, _ = env
    assert call(deps, "POST /videos")[1]["error"]["code"] == "INVALID_REQUEST"
    resp = handle({"routeKey": "POST /videos", "body": "{not json"}, deps)
    assert resp["statusCode"] == 400


def test_start_requires_upload_then_starts_once(env):
    deps, starter = env
    vid = create(deps)[1]["videoId"]
    status, body = call(deps, "POST /videos/{videoId}/start", video_id=vid)
    assert status == 409 and starter.calls == []  # nothing uploaded yet

    deps.storage.put_bytes(f"uploads/{vid}/video.mp4", b"x" * 100, "video/mp4")
    status, body = call(deps, "POST /videos/{videoId}/start", video_id=vid)
    assert status == 202 and body["status"] == "QUEUED"
    assert deps.store.get_meta(vid)["executionArn"] == f"arn:exec:{vid}"

    status, body = call(deps, "POST /videos/{videoId}/start", video_id=vid)
    assert status == 409 and starter.calls == [vid]  # second start did not run the pipeline again


def test_start_failure_resets_for_retry(env):
    deps, starter = env
    vid = create(deps)[1]["videoId"]
    deps.storage.put_bytes(f"uploads/{vid}/video.mp4", b"x", "video/mp4")
    starter.fail = True
    status, body = call(deps, "POST /videos/{videoId}/start", video_id=vid)
    assert status == 502 and body["error"]["code"] == "START_FAILED"
    assert deps.store.get_meta(vid)["status"] == "UPLOADING"
    starter.fail = False
    assert call(deps, "POST /videos/{videoId}/start", video_id=vid)[0] == 202


def test_start_rejects_oversized_object(env):
    deps, _ = env
    vid = create(deps)[1]["videoId"]
    deps.storage.put_bytes(f"uploads/{vid}/video.mp4", b"x" * 2000, "video/mp4")
    status, body = call(deps, "POST /videos/{videoId}/start", video_id=vid)
    assert status == 400 and body["error"]["code"] == "FILE_TOO_LARGE"
    assert deps.store.get_meta(vid)["status"] == "UPLOADING"


def test_start_without_pipeline_configured(env):
    deps, _ = env
    deps.starter = None
    vid = create(deps)[1]["videoId"]
    status, body = call(deps, "POST /videos/{videoId}/start", video_id=vid)
    assert status == 503 and body["error"]["code"] == "NOT_CONFIGURED"


def test_get_video_hides_internals(env):
    deps, _ = env
    vid = create(deps)[1]["videoId"]
    status, body = call(deps, "GET /videos/{videoId}", video_id=vid)
    assert status == 200 and body["status"] == "UPLOADING"
    assert not {"PK", "SK", "s3Key", "ttl", "executionArn"} & set(body)
    assert call(deps, "GET /videos/{videoId}", video_id="0" * 32)[0] == 404
    assert call(deps, "GET /videos/{videoId}", video_id="../etc")[0] == 404


def test_failed_status_exposes_error(env):
    deps, _ = env
    vid = create(deps)[1]["videoId"]
    deps.store.mark_failed(vid, "TRANSCRIBING", "LANG", "no speech")
    body = call(deps, "GET /videos/{videoId}", video_id=vid)[1]
    assert body["status"] == "FAILED" and body["error"]["stage"] == "TRANSCRIBING"


def test_recipe_not_ready_then_ready(env):
    deps, _ = env
    vid = create(deps)[1]["videoId"]
    status, body = call(deps, "GET /videos/{videoId}/recipe", video_id=vid)
    assert status == 409 and body["error"]["code"] == "NOT_READY"

    deps.store.put_transcript(vid, "hi-IN", [{"start": 1, "end": 2, "text": "घी डालो"}], "job")
    deps.store.put_frames(vid, [{"index": 0, "timestamp": 1.5, "s3Key": f"frames/{vid}/frame_000.jpg"}])
    deps.store.put_recipe(vid, {"title": "Dal", "source_language": "hi", "output_language": "en",
                                "ingredients": [{"name": "ghee", "quantity_status": "missing", "needs_review": True}]})
    deps.store.update_status(vid, Status.COMPLETED)
    status, body = call(deps, "GET /videos/{videoId}/recipe", video_id=vid)
    assert status == 200 and body["recipe"]["title"] == "Dal"
    assert body["recipe"]["ingredients"][0]["quantity"] is None  # null restored for clients
    assert body["recipe"]["steps"] == []
    assert body["transcript"]["segments"][0]["text"] == "घी डालो"
    assert "s3Key" not in body["frames"][0] and "X-Amz-Signature" in body["frames"][0]["url"]


def test_languages_and_unknown_route(env):
    deps, _ = env
    status, body = call(deps, "GET /languages")
    assert status == 200 and {l["code"] for l in body["sourceLanguages"]} == {"en", "hi", "ta", "te", "ml"}
    assert handle({"routeKey": "GET /nope"}, deps)["statusCode"] == 404


def test_unexpected_error_is_hidden(env):
    deps, _ = env
    deps.store = None  # forces an AttributeError
    resp = handle({"routeKey": "GET /videos/{videoId}", "pathParameters": {"videoId": "a" * 32}}, deps)
    assert resp["statusCode"] == 500 and "NoneType" not in resp["body"]
