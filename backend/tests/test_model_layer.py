import pytest

from common.config import ConfigError, ModelSettings
from common.guardrails import apply_guardrails
from common.json_utils import extract_json
from common.model_client import BedrockConverseClient, ImagePart, ModelClient, ModelInvocationError, ModelRequest, ModelResponse, TextPart, resolve_model_id
from common.recipe_ai import FrameInput, ModelOutputError, RecipeAI
from schemas.recipe import FrameObservation, Ingredient, Recipe, Step, TranscriptSegment


class FakeClient(ModelClient):
    def __init__(self, replies):
        self.replies = list(replies)
        self.requests = []

    def generate(self, request):
        self.requests.append(request)
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return ModelResponse(text=reply)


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
      {"name":"salt","quantity":"1","unit":"tsp","quantity_status":"visual_estimate","estimate_basis":"a small pinch shown over the pan","estimate_frame_refs":[3]}],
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


# ---- word timing, step timestamps, original language ---------------------------
from schemas.recipe import TranscriptWord  # noqa: E402


def _timed_segment():
    words = [("Heat", 0.1, 0.4), ("the", 0.5, 0.6), ("pan", 0.7, 1.0), ("add", 3.0, 3.3), ("ghee", 3.4, 3.8)]
    return TranscriptSegment(start=0.1, end=3.8, text="Heat the pan add ghee",
                             words=[TranscriptWord(text=t, start=s, end=e) for t, s, e in words])


def test_prompt_contains_word_times_and_original_text_untouched():
    reply = '{"title":"t","steps":[{"order":1,"instruction":"Heat the pan.","original_text":"Heat the pan","start_sec":0.1,"end_sec":1.0},' \
            '{"order":2,"instruction":"Add ghee.","original_text":"add ghee","start_sec":3.0,"end_sec":3.8}]}'
    model = FakeClient([reply])
    recipe = RecipeAI(model).generate_recipe([_timed_segment()], [], "hi", "en")
    prompt = model.requests[0].parts[0].text
    assert "Heat@0.10-0.40 the@0.50-0.60 pan@0.70-1.00 add@3.00-3.30 ghee@3.40-3.80" in prompt
    assert '"text": "Heat the pan add ghee"' in prompt
    assert [(s.start_sec, s.end_sec) for s in recipe.steps] == [(0.1, 1.0), (3.0, 3.8)]  # distinct, not the whole segment
    assert [s.original_language for s in recipe.steps] == ["hi", "hi"]  # set from the video's language


def test_original_language_is_not_taken_from_the_model():
    reply = '{"title":"t","steps":[{"order":1,"instruction":"x","original_text":"Heat the pan","original_language":"fr"},' \
            '{"order":2,"instruction":"y","original_language":"fr"}]}'
    recipe = RecipeAI(FakeClient([reply])).generate_recipe([_timed_segment()], [], "ta", "en")
    assert recipe.steps[0].original_language == "ta" and recipe.steps[1].original_language is None


def test_guardrails_fix_timestamps_and_flag_unmatched_original_text():
    seg = [TranscriptSegment(start=2.0, end=8.0, text="Add the salt then stir")]
    recipe = Recipe(
        title="t", source_language="en", output_language="en",
        steps=[
            Step(order=1, instruction="a", original_text="Add the salt", start_sec=0.0, end_sec=4.0),
            Step(order=2, instruction="b", original_text="stir", start_sec=7.0, end_sec=5.0),
            Step(order=3, instruction="c", original_text="fry the onions", start_sec=3.0, end_sec=20.0),
        ],
    )
    out = apply_guardrails(recipe, seg, [])
    s1, s2, s3 = out.steps
    assert s1.start_sec == 2.0 and s1.end_sec == 4.0 and not s1.uncertain
    assert (s2.start_sec, s2.end_sec) == (5.0, 7.0)  # swapped, not invented
    assert s3.end_sec == 8.0 and s3.uncertain and "verbatim" in s3.uncertainty_note
    assert any("Step 3" in w and "original text" in w for w in out.warnings)


# ---- long recipes: truncation and compact output -----------------------------------
class Sequenced(ModelClient):
    def __init__(self, responses):
        self.responses, self.requests = list(responses), []

    def generate(self, request):
        self.requests.append(request)
        return self.responses.pop(0)


def test_truncated_reply_is_retried_compactly_with_more_room():
    cut = ModelResponse(text='{"title":"t","steps":[{"order":1,"instruction":"x"', stop_reason="max_tokens")
    ok = ModelResponse(text='{"title":"t","steps":[{"order":1,"instruction":"Add salt."}]}', stop_reason="end_turn")
    model = Sequenced([cut, ok])
    ai = RecipeAI(model, recipe_max_tokens=1000)
    recipe = ai.generate_recipe([TranscriptSegment(start=0, end=2, text="add salt")], [], "en", "en")
    assert recipe.steps[0].instruction == "Add salt."
    assert [r.max_tokens for r in model.requests] == [1000, 2000]
    retry_text = model.requests[1].parts[-1].text
    assert "cut off" in retry_text and "compactly" in retry_text and "omit" not in retry_text.lower()


def test_truncated_twice_fails_clearly():
    cut = ModelResponse(text='{"title":', stop_reason="max_tokens")
    with pytest.raises(ModelOutputError) as exc:
        RecipeAI(Sequenced([cut, cut])).generate_recipe([], [], "en", "en")
    assert "cut off" in str(exc.value)


def test_compact_reply_with_omitted_fields_stays_safe():
    reply = '{"title":"t","ingredients":[{"name":"ghee"},{"name":"salt","quantity":"2","unit":"tsp","quantity_status":"stated","quantity_evidence":"two tsp"}],"steps":[{"order":1,"instruction":"Add ghee."}]}'
    segs = [TranscriptSegment(start=0, end=2, text="add ghee and salt")]
    recipe = RecipeAI(FakeClient([reply])).generate_recipe(segs, [], "en", "en")
    ghee, salt = recipe.ingredients
    assert ghee.quantity is None and ghee.quantity_status == "missing" and ghee.needs_review
    assert salt.quantity is None and salt.needs_review  # quote "two tsp" is not in the transcript, so it is removed
    assert recipe.steps[0].alignment == "speech_only" and recipe.steps[0].uncertain is False


def test_prompt_asks_for_compact_json():
    from common import prompts
    assert "single line" in prompts.RECIPE_USER_SCHEMA
    # Telling the model to omit fields made it drop key names (e.g. "instruction") on a real 5-minute video.
    assert "omit" not in prompts.RECIPE_USER_SCHEMA.lower()


# ---- estimated and suggested quantities -----------------------------------------------
def _recipe_with(*ingredients):
    return Recipe(title="t", source_language="hi", output_language="en", ingredients=list(ingredients))


def test_visual_estimate_needs_real_frames_and_a_basis():
    good = Ingredient(name="sugar", quantity="200", unit="g", quantity_status="visual_estimate",
                      estimate_basis="about two handfuls poured into the pan", estimate_frame_refs=[3])
    no_frames = Ingredient(name="nuts", quantity="50", unit="g", quantity_status="visual_estimate",
                           estimate_basis="a handful", estimate_frame_refs=[])
    bad_frame = Ingredient(name="raisins", quantity="20", unit="g", quantity_status="visual_estimate",
                           estimate_basis="a few", estimate_frame_refs=[99])
    no_basis = Ingredient(name="milk", quantity="1", unit="cup", quantity_status="visual_estimate", estimate_frame_refs=[3])
    out = apply_guardrails(_recipe_with(good, no_frames, bad_frame, no_basis), [], [3])
    g, n, b, m = out.ingredients
    assert g.quantity == "200" and g.quantity_status == "visual_estimate" and g.needs_review and g.estimate_frame_refs == [3]
    for removed in (n, b, m):
        assert removed.quantity is None and removed.unit is None and removed.quantity_status == "missing" and removed.needs_review
    assert len([w for w in out.warnings if "Removed estimated quantity" in w]) == 3


def test_suggested_quantity_needs_a_basis_and_is_always_flagged():
    ok = Ingredient(name="sugar", quantity="200", unit="g", quantity_status="suggested",
                    estimate_basis="typical for halwa made with the stated 1 kg of carrots", estimate_frame_refs=[3])
    unanchored = Ingredient(name="cardamom", quantity="4", unit="pods", quantity_status="suggested")
    out = apply_guardrails(_recipe_with(ok, unanchored), [], [3])
    a, b = out.ingredients
    assert a.quantity == "200" and a.quantity_status == "suggested" and a.needs_review
    assert a.estimate_frame_refs == []  # a suggestion is not evidence from the frames
    assert b.quantity is None and b.quantity_status == "missing" and b.needs_review
    assert any("Removed suggested quantity for 'cardamom'" in w for w in out.warnings)


def test_estimates_never_become_stated_and_stated_still_needs_a_quote():
    # an estimate cannot sneak through as "stated"
    sneaky = Ingredient(name="ghee", quantity="100", unit="g", quantity_status="stated", quantity_evidence="100 g ghee",
                        estimate_basis="looked like about 100 g")
    out = apply_guardrails(_recipe_with(sneaky), [TranscriptSegment(start=0, end=1, text="add some ghee")], [])
    assert out.ingredients[0].quantity is None and out.ingredients[0].quantity_status == "missing"


def test_prompt_allows_labelled_estimates_only():
    from common import prompts
    text = prompts.RECIPE_SYSTEM
    assert '"visual_estimate"' in text and '"suggested"' in text and "estimate_frame_refs" in text
    assert "must never be presented as if it were said" in text
    assert "estimate_basis" in prompts.RECIPE_USER_SCHEMA


# ---- normalization must not collapse Indic text ------------------------------------------
from common.guardrails import normalize  # noqa: E402


def test_normalize_keeps_vowel_signs_in_indic_scripts():
    # Hindi, Tamil, Telugu, Malayalam: different words must stay different after normalization
    assert normalize("घी") != normalize("घा") != normalize("घि")
    assert normalize("பால்") != normalize("பாலி")
    assert normalize("నెయ్యి") != normalize("నెయ్యా")
    assert normalize("പാൽ") != normalize("പാലി")
    # punctuation and spacing are ignored, nothing else
    assert normalize("  100 ग्राम, घी!  ") == normalize("100 ग्राम घी")
    assert normalize("आधा।") == "आधा"


def test_wrong_vowel_sign_quote_is_not_accepted_as_evidence():
    seg = [TranscriptSegment(start=0, end=2, text="दो चम्मच घी डालो")]
    wrong = Ingredient(name="ghee", quantity="2", unit="tbsp", quantity_status="stated", quantity_evidence="दो चम्मच घा")
    right = Ingredient(name="ghee", quantity="2", unit="tbsp", quantity_status="stated", quantity_evidence="दो चम्मच घी")
    assert apply_guardrails(_recipe_with(wrong), seg, []).ingredients[0].quantity is None
    assert apply_guardrails(_recipe_with(right), seg, []).ingredients[0].quantity == "2"


# ---- sanity checks on quantities --------------------------------------------------------
import pytest as _pytest  # noqa: E402


@_pytest.mark.parametrize("quantity,unit,quote", [
    ("10", "rupees", "₹10 की है"),
    ("10", "Rs", "10 Rs ka"),
    ("5", "dollars", "5 dollars"),
    ("1000000", "g", "1000000 ग्राम है"),
    ("50", "kg", "50 kg"),
    ("30", "l", "30 litre doodh"),
])
def test_nonsense_stated_quantities_are_removed_but_remembered(quantity, unit, quote):
    segs = [TranscriptSegment(start=0, end=2, text=f"x {quote} y")]
    ing = Ingredient(name="almonds", quantity=quantity, unit=unit, quantity_status="stated", quantity_evidence=quote)
    out = apply_guardrails(_recipe_with(ing), segs, [])
    got = out.ingredients[0]
    assert got.quantity is None and got.unit is None and got.quantity_status == "missing" and got.needs_review
    assert any("almonds" in w and quote in w for w in out.warnings)  # what was said is not silently dropped


@_pytest.mark.parametrize("quantity,unit,quote", [
    ("1", "kg", "1 kg हमारी गाजर है"),
    ("100", "g", "100 ग्राम घी"),
    ("1/2", "kg", "आधा 1/2 kg"),
    ("20", "kg", "20 kg"),
])
def test_normal_quantities_survive(quantity, unit, quote):
    segs = [TranscriptSegment(start=0, end=2, text=quote)]
    ing = Ingredient(name="x", quantity=quantity, unit=unit, quantity_status="stated", quantity_evidence=quote)
    assert apply_guardrails(_recipe_with(ing), segs, []).ingredients[0].quantity == quantity


def test_estimates_also_get_sanity_checked():
    ing = Ingredient(name="sugar", quantity="500", unit="kg", quantity_status="suggested", estimate_basis="typical")
    assert apply_guardrails(_recipe_with(ing), [], []).ingredients[0].quantity is None


def test_prompt_guides_units_prices_and_estimates():
    from common import prompts
    t = prompts.RECIPE_SYSTEM
    assert "pav" in t and "Money" in t and "try \"visual_estimate\" first" in t


# ---- estimate pass for missing quantities -----------------------------------------------
RECIPE_FOR_ESTIMATES = (
    '{"title":"Carrot Halwa","ingredients":['
    '{"name":"carrots","quantity":"1","unit":"kg","quantity_status":"stated","quantity_evidence":"1 kg gajar"},'
    '{"name":"almonds","quantity_status":"missing"},{"name":"cashews","quantity_status":"missing"},'
    '{"name":"cardamom","quantity_status":"missing"},{"name":"malai","quantity_status":"missing"}],"steps":[]}'
)
ESTIMATE_REPLY = (
    '{"estimates":['
    '{"name":"almonds","quantity":"30","unit":"g","quantity_status":"suggested","estimate_basis":"typical garnish for halwa made with the stated 1 kg carrots"},'
    '{"name":"cashews","quantity":"20","unit":"g","quantity_status":"visual_estimate","estimate_basis":"a small handful seen going in","estimate_frame_refs":[3]},'
    '{"name":"cardamom","quantity":"4","unit":"pods","quantity_status":"visual_estimate","estimate_basis":"a few pods","estimate_frame_refs":[]},'
    '{"name":"malai","quantity":null,"unit":null,"quantity_status":"missing"},'
    '{"name":"carrots","quantity":"5","unit":"kg","quantity_status":"suggested","estimate_basis":"should be ignored"},'
    '{"name":"unknown thing","quantity":"9","unit":"g","quantity_status":"suggested","estimate_basis":"x"}]}'
)
EST_SEGS = [TranscriptSegment(start=0, end=3, text="1 kg gajar hai")]
EST_OBS = [FrameObservation(frame_index=3, timestamp_sec=1.0, description="a small handful of cashews going into the pan")]


def test_estimate_pass_adds_labelled_estimates_and_leaves_stated_alone():
    model = FakeClient([RECIPE_FOR_ESTIMATES, ESTIMATE_REPLY])
    recipe = RecipeAI(model, estimate_quantities=True).generate_recipe(EST_SEGS, EST_OBS, "hi", "en")
    by = {i.name: i for i in recipe.ingredients}
    assert (by["carrots"].quantity, by["carrots"].quantity_status) == ("1", "stated")  # never overridden
    assert (by["almonds"].quantity, by["almonds"].unit, by["almonds"].quantity_status) == ("30", "g", "suggested")
    assert by["almonds"].needs_review and "1 kg" in by["almonds"].estimate_basis
    assert (by["cashews"].quantity_status, by["cashews"].estimate_frame_refs) == ("visual_estimate", [3])
    assert by["cardamom"].quantity is None and by["cardamom"].quantity_status == "missing"  # no frames cited
    assert any("cardamom" in w and "did not cite frames" in w for w in recipe.warnings)
    assert by["malai"].quantity is None and by["malai"].quantity_status == "missing"
    assert len(model.requests) == 2
    sent = model.requests[1].parts[0].text
    assert '"needs_estimate": ["almonds", "cashews", "cardamom", "malai"]' in sent
    assert '"known_ingredients": [{"name": "carrots", "quantity": "1", "unit": "kg"}]' in sent


def test_estimate_pass_failure_never_fails_the_recipe():
    model = FakeClient([RECIPE_FOR_ESTIMATES, "garbage", "garbage again"])
    recipe = RecipeAI(model, estimate_quantities=True).generate_recipe(EST_SEGS, EST_OBS, "hi", "en")
    assert len(recipe.ingredients) == 5 and recipe.ingredients[1].quantity is None
    assert any("could not be generated" in w for w in recipe.warnings)
    err = ModelInvocationError("down", code="ThrottlingException")
    recipe = RecipeAI(FakeClient([RECIPE_FOR_ESTIMATES, err]), estimate_quantities=True).generate_recipe(EST_SEGS, EST_OBS, "hi", "en")
    assert recipe.title == "Carrot Halwa"


def test_estimate_pass_is_off_by_default_and_skipped_when_nothing_is_missing():
    model = FakeClient([RECIPE_FOR_ESTIMATES])
    RecipeAI(model).generate_recipe(EST_SEGS, EST_OBS, "hi", "en")
    assert len(model.requests) == 1  # off unless enabled

    all_stated = '{"title":"t","ingredients":[{"name":"salt","quantity":"1","unit":"tsp","quantity_status":"stated","quantity_evidence":"1 kg gajar"}],"steps":[]}'
    model = FakeClient([all_stated])
    RecipeAI(model, estimate_quantities=True).generate_recipe(EST_SEGS, EST_OBS, "hi", "en")
    assert len(model.requests) == 1  # nothing to estimate, no extra call


def test_estimates_are_sanity_checked_like_everything_else():
    reply = '{"estimates":[{"name":"almonds","quantity":"500","unit":"kg","quantity_status":"suggested","estimate_basis":"typical"},' \
            '{"name":"cashews","quantity":"10","unit":"rupees","quantity_status":"suggested","estimate_basis":"typical"},' \
            '{"name":"cardamom","quantity":"4","unit":"pods","quantity_status":"suggested"}]}'
    recipe = RecipeAI(FakeClient([RECIPE_FOR_ESTIMATES, reply]), estimate_quantities=True).generate_recipe(EST_SEGS, EST_OBS, "hi", "en")
    by = {i.name: i for i in recipe.ingredients}
    assert all(by[n].quantity is None and by[n].quantity_status == "missing" for n in ("almonds", "cashews", "cardamom"))


def test_settings_flag_for_estimates():
    base = {"AWS_REGION": "us-east-1", "BEDROCK_MODEL_ID": "m"}
    assert ModelSettings.from_env(base).estimate_quantities is True
    assert ModelSettings.from_env({**base, "ESTIMATE_MISSING_QUANTITIES": "false"}).estimate_quantities is False
    assert ModelSettings.from_env({**base, "ESTIMATE_MISSING_QUANTITIES": "TRUE"}).estimate_quantities is True


def test_quantity_warnings_match_the_final_ingredients():
    model = FakeClient([RECIPE_FOR_ESTIMATES, ESTIMATE_REPLY])
    recipe = RecipeAI(model, estimate_quantities=True).generate_recipe(EST_SEGS, EST_OBS, "hi", "en")
    joined = " | ".join(recipe.warnings)
    assert "Approximate amounts, not said in the video: almonds, cashews." in joined
    assert "No amount could be given for: cardamom, malai." in joined

    # with the estimate pass off, everything unsaid is reported as having no amount
    off = RecipeAI(FakeClient([RECIPE_FOR_ESTIMATES])).generate_recipe(EST_SEGS, EST_OBS, "hi", "en")
    assert any("No amount could be given for: almonds, cashews, cardamom, malai." in w for w in off.warnings)
    assert not any("Approximate amounts" in w for w in off.warnings)


def test_prompt_tells_model_not_to_write_quantity_warnings():
    from common import prompts
    assert "Do not write warnings about missing or estimated ingredient quantities" in prompts.RECIPE_SYSTEM


# ---- null handling and step granularity ------------------------------------------------------
def test_null_for_non_nullable_fields_means_not_provided():
    reply = ('{"title":"t","ingredients":[{"name":"almonds","quantity":null,"unit":null,"quantity_status":"missing",'
             '"estimate_frame_refs":null,"estimate_basis":null,"needs_review":null}],'
             '"steps":[{"order":1,"instruction":"Stir.","frame_refs":null,"uncertain":null,"alignment":null}],"warnings":null}')
    recipe = RecipeAI(FakeClient([reply])).generate_recipe(EST_SEGS, [], "hi", "en")
    ing, step = recipe.ingredients[0], recipe.steps[0]
    assert ing.estimate_frame_refs == [] and ing.needs_review is True  # guardrail flags the missing amount
    assert step.frame_refs == [] and step.uncertain is False and step.alignment == "speech_only"
    assert recipe.warnings == ["No amount could be given for: almonds."]


def test_null_for_required_field_still_fails_clearly():
    with pytest.raises(ModelOutputError):
        RecipeAI(FakeClient(['{"title":null,"steps":[]}', '{"title":null,"steps":[]}'])).generate_recipe(EST_SEGS, [], "hi", "en")


def test_nullable_fields_keep_null():
    ing = Ingredient.model_validate({"name": "x", "quantity": None, "unit": None})
    assert ing.quantity is None and ing.unit is None


def test_prompt_asks_for_meaningful_step_groups():
    from common import prompts
    assert "8 to 30 steps" in prompts.RECIPE_SYSTEM and "Do not make a step for every sentence" in prompts.RECIPE_SYSTEM


def test_non_numeric_stated_amount_is_kept_but_flagged():
    segs = [TranscriptSegment(start=0, end=2, text="pav bhar chini hai")]
    ing = Ingredient(name="sugar", quantity="pav bhar", unit="pav", quantity_status="stated", quantity_evidence="pav bhar chini")
    out = apply_guardrails(_recipe_with(ing), segs, [])
    got = out.ingredients[0]
    assert got.quantity == "pav bhar" and got.needs_review  # said in the video, so not discarded
    assert any("Check the amount for 'sugar'" in w and "not a number" in w for w in out.warnings)


def test_model_written_quantity_warnings_are_replaced_by_accurate_ones():
    reply = ('{"title":"t","ingredients":[{"name":"almonds","quantity_status":"missing"}],"steps":[],'
             '"warnings":["Some quantities (almonds) are missing and need review","Speech was unclear near the end"]}')
    recipe = RecipeAI(FakeClient([reply])).generate_recipe(EST_SEGS, [], "hi", "en")
    assert "Speech was unclear near the end" in recipe.warnings           # unrelated warnings survive
    assert not any("Some quantities" in w for w in recipe.warnings)        # stale quantity remark is gone
    assert "No amount could be given for: almonds." in recipe.warnings


def test_visual_estimate_prompt_requires_an_amount_in_the_frame_description():
    from common import prompts
    assert "itself states how much" in prompts.ESTIMATE_SYSTEM
