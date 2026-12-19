import pytest

from common.config import ConfigError, ModelSettings
from common.guardrails import apply_guardrails
from common.json_utils import extract_json
from common.model_client import BedrockConverseClient, ImagePart, ModelClient, ModelRequest, ModelResponse, TextPart, resolve_model_id
from common.recipe_ai import FrameInput, ModelOutputError, RecipeAI
from schemas.recipe import FrameObservation, Ingredient, Recipe, Step, TranscriptSegment


class FakeClient(ModelClient):
    def __init__(self, replies):
        self.replies = list(replies)
        self.requests = []

    def generate(self, request):
        self.requests.append(request)
        return ModelResponse(text=self.replies.pop(0))


# ---- config / model id ----------------------------------------------------
def test_resolve_model_id():
    assert resolve_model_id("amazon.nova-2-lite-v1:0", "us") == "us.amazon.nova-2-lite-v1:0"
    assert resolve_model_id("us.amazon.nova-2-lite-v1:0", "eu") == "us.amazon.nova-2-lite-v1:0"
    assert resolve_model_id("amazon.nova-2-lite-v1:0") == "amazon.nova-2-lite-v1:0"
    assert resolve_model_id("x.y", "us", "global.custom") == "global.custom"


def test_settings_from_env_and_missing():
    s = ModelSettings.from_env({"AWS_REGION": "us-east-1", "BEDROCK_MODEL_ID": "m", "BEDROCK_INFERENCE_GEO": "us"})
    assert (s.region, s.model_id, s.inference_geo) == ("us-east-1", "m", "us")
    with pytest.raises(ConfigError):
        ModelSettings.from_env({})


def test_bedrock_client_builds_converse_request():
    captured = {}

    class Boto:
        def converse(self, **kw):
            captured.update(kw)
            return {
                "output": {"message": {"content": [{"reasoningContent": {}}, {"text": "hi"}]}},
                "usage": {"inputTokens": 3, "outputTokens": 1},
                "stopReason": "end_turn",
            }

    settings = ModelSettings(region="us-east-1", model_id="amazon.nova-2-lite-v1:0", inference_geo="us")
    client = BedrockConverseClient(settings, client=Boto())
    out = client.generate(ModelRequest(parts=[TextPart("a"), ImagePart(b"x", "png")], system="sys", max_tokens=10))
    assert out.text == "hi" and out.input_tokens == 3
    assert captured["modelId"] == "us.amazon.nova-2-lite-v1:0"
    assert captured["system"] == [{"text": "sys"}]
    content = captured["messages"][0]["content"]
    assert content[1] == {"image": {"format": "png", "source": {"bytes": b"x"}}}


def test_extract_json_variants():
    assert extract_json('{"a": 1}') == {"a": 1}
    assert extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('Here you go: {"a": [1]} done') == {"a": [1]}
    with pytest.raises(ValueError):
        extract_json("no json")


# ---- frame analysis ---------------------------------------------------------
def test_analyze_frames_batches_and_overrides_timestamps():
    reply1 = '{"frames":[{"frame_index":0,"ingredients":["ghee"],"action":"pouring","confidence":"high","timestamp_sec":999},{"frame_index":42}]}'
    reply2 = '{"frames":[{"frame_index":2,"utensils":["pan"],"confidence":"medium"}]}'
    fake = FakeClient([reply1, reply2])
    ai = RecipeAI(fake, max_frames_per_call=2)
    frames = [FrameInput(0, 1.0, b"a"), FrameInput(1, 5.0, b"b"), FrameInput(2, 9.0, b"c")]
    obs = ai.analyze_frames(frames)
    assert len(fake.requests) == 2
    by = {o.frame_index: o for o in obs}
    assert by[0].timestamp_sec == 1.0  # model-supplied timestamp ignored
    assert by[0].ingredients == ["ghee"]
    assert 42 not in by  # hallucinated index dropped
    assert by[1].uncertain is True  # skipped frame flagged, not lost
    assert by[2].utensils == ["pan"]


def test_invalid_output_is_retried_then_fails():
    fake = FakeClient(["garbage", "still garbage"])
    with pytest.raises(ModelOutputError):
        RecipeAI(fake).analyze_frames([FrameInput(0, 0.0, b"a")])
    assert len(fake.requests) == 2

    fake = FakeClient(["garbage", '{"frames":[{"frame_index":0}]}'])
    assert len(RecipeAI(fake).analyze_frames([FrameInput(0, 0.0, b"a")])) == 1


# ---- recipe + guardrails ----------------------------------------------------
SEGMENTS = [TranscriptSegment(start=10, end=13, text="अब थोड़ा सा घी डाल दो")]
OBS = [FrameObservation(frame_index=3, timestamp_sec=11.0, action="pouring ghee")]


def test_generate_recipe_flags_fabricated_quantity():
    reply = """{"title":"Test","ingredients":[
      {"name":"ghee","original_text":"घी","quantity":"2","unit":"tbsp","quantity_status":"stated","quantity_evidence":"दो चम्मच घी"},
      {"name":"salt","quantity":"1","unit":"tsp","quantity_status":"visual_estimate"}],
      "steps":[{"order":1,"instruction":"Add a little ghee.","original_text":"अब थोड़ा सा घी डाल दो","start_sec":10,"end_sec":13,
                "frame_refs":[3,99],"alignment":"confirmed"},
               {"order":2,"instruction":"Stir.","alignment":"confirmed","frame_refs":[]}]}"""
    recipe = RecipeAI(FakeClient([reply])).generate_recipe(SEGMENTS, OBS, "hi", "en")
    ghee, salt = recipe.ingredients
    assert ghee.quantity is None and ghee.quantity_status == "missing" and ghee.needs_review
    assert salt.quantity == "1" and salt.needs_review  # visual estimate kept but flagged
    assert any("ghee" in w for w in recipe.warnings)
    s1, s2 = recipe.steps
    assert s1.frame_refs == [3] and s1.alignment == "confirmed"
    assert s2.alignment == "speech_only" and s2.uncertain
    assert recipe.source_language == "hi" and recipe.output_language == "en"
    assert "अब थोड़ा सा घी डाल दो" in recipe.steps[0].original_text  # original preserved


def test_stated_quantity_with_real_quote_is_kept():
    segs = [TranscriptSegment(start=0, end=2, text="दो चम्मच घी डालिए")]
    recipe = Recipe(
        title="t", source_language="hi", output_language="en",
        ingredients=[Ingredient(name="ghee", quantity="2", unit="tbsp", quantity_status="stated", quantity_evidence="दो चम्मच घी")],
    )
    out = apply_guardrails(recipe, segs, [])
    assert out.ingredients[0].quantity == "2" and not out.warnings


def test_missing_status_with_quantity_is_removed():
    recipe = Recipe(
        title="t", source_language="en", output_language="en",
        ingredients=[Ingredient(name="oil", quantity="3", quantity_status="missing")],
        steps=[Step(order=1, instruction="x", alignment="conflict")],
    )
    out = apply_guardrails(recipe, [], [])
    assert out.ingredients[0].quantity is None and out.ingredients[0].needs_review
    assert out.steps[0].uncertain
