"""Re-run recipe generation for a stored video with a prompt variant and report whether the output is valid JSON.
Usage: VARIANT=<current|plain|minify_only> python scripts/debug_recipe_output.py <table> <video_id>
(uses AWS_REGION, BEDROCK_* env vars)
"""
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.stdout.reconfigure(encoding="utf-8")

from common import prompts  # noqa: E402
from common.config import ModelSettings  # noqa: E402
from common.model_client import BedrockConverseClient, ModelRequest, TextPart  # noqa: E402
from common.recipe_ai import _segment_payload  # noqa: E402
from common.store import VideoStore  # noqa: E402
from schemas.recipe import FrameObservation, TranscriptSegment  # noqa: E402

SCHEMA_ONLY = "Return a JSON object:" + prompts.RECIPE_USER_SCHEMA.split("Return a JSON object:", 1)[1]
VARIANTS = {
    "current": prompts.RECIPE_USER_SCHEMA,
    "plain": SCHEMA_ONLY,
    "minify_only": "Write the JSON on a single line with no indentation. " + SCHEMA_ONLY,
}

table, vid = sys.argv[1:3]
variant = os.environ.get("VARIANT", "current")
store = VideoStore.from_env(table, "us-east-1")
segs = [TranscriptSegment.model_validate(s) for s in store.get_transcript(vid)["segments"]]
obs = [FrameObservation.model_validate(f["observation"]) for f in store.get_frames(vid)["frames"] if f.get("observation")]
payload = {"source_language": "English", "output_language": "English",
           "transcript_segments": [_segment_payload(s) for s in segs], "visual_observations": [o.model_dump() for o in obs]}
parts = [TextPart("Input (JSON):\n" + json.dumps(payload, ensure_ascii=False)), TextPart(VARIANTS[variant])]
settings = ModelSettings.from_env()
resp = BedrockConverseClient(settings).generate(
    ModelRequest(parts=parts, system=prompts.RECIPE_SYSTEM, max_tokens=settings.recipe_max_tokens))
print(f"variant={variant} stop={resp.stop_reason} out_tokens={resp.output_tokens} chars={len(resp.text)}")
try:
    data = json.loads(resp.text)
    print("valid JSON; steps:", len(data.get("steps", [])), "ingredients:", len(data.get("ingredients", [])))
except json.JSONDecodeError as e:
    print("INVALID:", e)
    print("context:", resp.text[max(0, e.pos - 150): e.pos + 100])
