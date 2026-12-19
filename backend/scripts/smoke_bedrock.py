"""Live check of the Bedrock model integration. Usage (from backend/): python scripts/smoke_bedrock.py [frame.jpg ...]

Reads AWS_REGION, BEDROCK_MODEL_ID, BEDROCK_INFERENCE_GEO from the environment. Uses the normal AWS credential chain.
"""
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from common.config import ModelSettings  # noqa: E402
from common.model_client import BedrockConverseClient  # noqa: E402
from common.recipe_ai import FrameInput, RecipeAI  # noqa: E402
from schemas.recipe import TranscriptSegment  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")  # Windows consoles default to cp1252
logging.basicConfig(level=logging.INFO)

settings = ModelSettings.from_env()
client = BedrockConverseClient(settings)
print("Resolved model id:", client.model_id)
ai = RecipeAI(client, settings.max_frames_per_call, settings.frame_max_tokens, settings.recipe_max_tokens)

paths = sys.argv[1:]
frames = [FrameInput(i, i * 10.0, Path(p).read_bytes()) for i, p in enumerate(paths)]
observations = ai.analyze_frames(frames) if frames else []
for o in observations:
    print("OBS", o.model_dump_json())

segments = [
    TranscriptSegment(start=2, end=5, text="अब थोड़ा सा घी डाल दो"),
    TranscriptSegment(start=6, end=9, text="फिर इसे अच्छे से मिला लो"),
]
recipe = ai.generate_recipe(segments, observations, "hi", "en")
print(recipe.model_dump_json(indent=2))
