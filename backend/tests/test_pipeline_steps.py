import boto3
import pytest
from moto import mock_aws

from common.errors import AppError
from common.model_client import ModelClient, ModelInvocationError, ModelResponse
from common.recipe_ai import RecipeAI
from common.storage import MediaStorage, frame_key, upload_key
from common.store import Status, VideoStore
from functions.failure.app import mark
from functions.recipe import app as recipe_app
from functions.vision import app as vision_app
from common.step import run_guarded

VID = "a" * 32
SEG = {"start": 2.0, "end": 5.0, "text": "अब थोड़ा सा घी डाल दो", "confidence": 0.9}

FRAME_REPLY = '{"frames":[{"frame_index":0,"ingredients":["ghee"],"utensils":["pan"],"action":"pouring","description":"Ghee poured into a pan","confidence":"high"},{"frame_index":1,"confidence":"low","uncertain":true,"uncertainty_note":"blurry"}]}'
RECIPE_REPLY = """{"title":"Ghee step","ingredients":[{"name":"ghee","original_text":"घी","quantity":"2","unit":"tbsp","quantity_status":"stated","quantity_evidence":"दो चम्मच"}],
"steps":[{"order":1,"instruction":"Add a little ghee.","original_text":"अब थोड़ा सा घी डाल दो","start_sec":2,"end_sec":5,"frame_refs":[0],"alignment":"confirmed"}]}"""


class Scripted(ModelClient):
    model_id = "us.test-model"

    def __init__(self, replies):
        self.replies, self.requests = list(replies), []

    def generate(self, request):
        self.requests.append(request)
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return ModelResponse(text=reply)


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
        store = VideoStore(table)
        storage = MediaStorage("test-bucket", region="us-east-1")
        store.create_video("hi", "en", lambda v: upload_key(v, "video/mp4"), "x.mp4", "video/mp4", video_id=VID)
        frames = []
        for i, ts in enumerate([3.0, 9.0]):
            storage.put_bytes(frame_key(VID, i), b"\xff\xd8jpegdata", "image/jpeg")
            frames.append({"index": i, "timestamp": ts, "s3Key": frame_key(VID, i)})
        store.put_frames(VID, frames)
        store.put_transcript(VID, "hi-IN", [SEG], "job")
        yield store, storage


def test_vision_stores_observations(env):
    store, storage = env
    model = Scripted([FRAME_REPLY])
    deps = vision_app.Deps(store, storage, RecipeAI(model))
    out = run_guarded("ANALYZING_FRAMES", vision_app.analyze, {"videoId": VID}, deps)
    assert out == {"videoId": VID, "observed": 2}
    frames = store.get_frames(VID)["frames"]
    assert frames[0]["observation"]["ingredients"] == ["ghee"] and frames[0]["observation"]["timestamp_sec"] == 3.0
    assert frames[1]["observation"]["uncertain"] is True
    assert frames[0]["s3Key"] == frame_key(VID, 0)  # original frame data kept
    assert store.get_meta(VID)["status"] == "ANALYZING_FRAMES"


def test_vision_model_failure_marks_failed(env):
    store, storage = env
    err = ModelInvocationError("denied", code="AccessDeniedException")
    deps = vision_app.Deps(store, storage, RecipeAI(Scripted([err])))
    with pytest.raises(AppError) as exc:
        run_guarded("ANALYZING_FRAMES", vision_app.analyze, {"videoId": VID}, deps)
    assert exc.value.code == "MODEL_UNAVAILABLE"
    meta = store.get_meta(VID)
    assert meta["status"] == "FAILED" and meta["error"]["stage"] == "ANALYZING_FRAMES"
    assert meta["error"]["code"] == "MODEL_UNAVAILABLE"


def test_vision_without_frames(env):
    store, storage = env
    store.put_frames(VID, [])
    deps = vision_app.Deps(store, storage, RecipeAI(Scripted([])))
    with pytest.raises(AppError) as exc:
        run_guarded("ANALYZING_FRAMES", vision_app.analyze, {"videoId": VID}, deps)
    assert exc.value.code == "NO_FRAMES"


def test_vision_then_recipe_completes_and_guards_quantity(env):
    store, storage = env
    vision_app.analyze({"videoId": VID}, vision_app.Deps(store, storage, RecipeAI(Scripted([FRAME_REPLY]))))
    model = Scripted([RECIPE_REPLY])
    deps = recipe_app.Deps(store, RecipeAI(model), model_id="us.test-model")
    out = run_guarded("GENERATING_RECIPE", recipe_app.generate, {"videoId": VID}, deps)
    assert out == {"videoId": VID, "steps": 1}
    meta = store.get_meta(VID)
    assert meta["status"] == "COMPLETED" and meta["modelId"] == "us.test-model"

    recipe = store.get_recipe(VID)
    ghee = recipe["ingredients"][0]
    assert "quantity" not in ghee or ghee["quantity"] is None  # "दो चम्मच" was never spoken, so it is removed
    assert ghee["needs_review"] is True and any("ghee" in w for w in recipe["warnings"])
    assert recipe["steps"][0]["original_text"] == SEG["text"]
    assert recipe["steps"][0]["frame_refs"] == [0] and recipe["steps"][0]["alignment"] == "confirmed"
    # the model saw the observation produced by the vision step
    assert "Ghee poured into a pan" in model.requests[0].parts[0].text


def test_recipe_requires_transcript(env):
    store, _ = env
    store.put_transcript(VID, "hi-IN", [], "job")
    deps = recipe_app.Deps(store, RecipeAI(Scripted([])), model_id="m")
    with pytest.raises(AppError) as exc:
        run_guarded("GENERATING_RECIPE", recipe_app.generate, {"videoId": VID}, deps)
    assert exc.value.code == "NO_TRANSCRIPT"
    assert store.get_meta(VID)["status"] == "FAILED"


def test_recipe_invalid_model_output(env):
    store, _ = env
    deps = recipe_app.Deps(store, RecipeAI(Scripted(["nope", "still nope"])), model_id="m")
    with pytest.raises(AppError) as exc:
        run_guarded("GENERATING_RECIPE", recipe_app.generate, {"videoId": VID}, deps)
    assert exc.value.code == "MODEL_OUTPUT_INVALID"
    assert store.get_recipe(VID) is None


def test_failure_handler_records_unhandled_failure_once(env):
    store, _ = env
    store.update_status(VID, Status.ANALYZING_FRAMES)
    cause = '{"errorMessage": "Task timed out after 300.00 seconds", "errorType": "Sandbox.Timedout"}'
    mark({"videoId": VID, "error": {"Error": "States.TaskFailed", "Cause": cause}}, store)
    meta = store.get_meta(VID)
    assert meta["status"] == "FAILED" and meta["error"]["stage"] == "ANALYZING_FRAMES"
    assert meta["error"]["message"] == "Task timed out after 300.00 seconds"
    # a failure already recorded by a step is not overwritten
    store.mark_failed(VID, "TRANSCRIBING", "NO_SPEECH", "no speech")
    mark({"videoId": VID, "error": {"Error": "States.TaskFailed", "Cause": "x"}}, store)
    assert store.get_meta(VID)["error"]["code"] == "NO_SPEECH"
