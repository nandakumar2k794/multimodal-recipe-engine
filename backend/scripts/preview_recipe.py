"""Regenerate a stored video's recipe with the current prompts and print the ingredients. Writes nothing.
Usage: python scripts/preview_recipe.py <table> <video_id>   (needs AWS_REGION, BEDROCK_MODEL_ID, BEDROCK_INFERENCE_GEO)
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.stdout.reconfigure(encoding="utf-8")

from common.ai_factory import build_recipe_ai  # noqa: E402
from common.store import VideoStore  # noqa: E402
from schemas.recipe import FrameObservation, TranscriptSegment  # noqa: E402

table, vid = sys.argv[1:3]
store = VideoStore.from_env(table, "us-east-1")
meta = store.get_meta(vid)
segs = [TranscriptSegment.model_validate(s) for s in store.get_transcript(vid)["segments"]]
obs = [FrameObservation.model_validate(f["observation"]) for f in store.get_frames(vid)["frames"] if f.get("observation")]
recipe = build_recipe_ai().generate_recipe(segs, obs, meta["sourceLanguage"], meta["outputLanguage"])

print(f"{recipe.title}: {len(recipe.ingredients)} ingredients, {len(recipe.steps)} steps")
for i in recipe.ingredients:
    amount = f"{i.quantity} {i.unit or ''}".strip() if i.quantity else "-"
    print(f"- {i.name:<14} {i.quantity_status:<16} {amount:<10} review={i.needs_review} frames={i.estimate_frame_refs}")
    if i.quantity_evidence:
        print(f"    said: {i.quantity_evidence}")
    if i.estimate_basis:
        print(f"    basis: {i.estimate_basis}")
print("warnings:", *recipe.warnings, sep="\n  ")
