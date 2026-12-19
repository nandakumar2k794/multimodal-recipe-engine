"""Live check: Hindi source text must come back byte-identical in Step.original_text."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from common.config import ModelSettings  # noqa: E402
from common.model_client import BedrockConverseClient  # noqa: E402
from common.recipe_ai import RecipeAI  # noqa: E402
from schemas.recipe import TranscriptSegment  # noqa: E402

SRC = "अब थोड़ा सा घी डाल दो"
settings = ModelSettings.from_env()
recipe = RecipeAI(BedrockConverseClient(settings)).generate_recipe(
    [TranscriptSegment(start=2, end=5, text=SRC)], [], "hi", "en"
)
got = recipe.steps[0].original_text
print("instruction:", ascii(recipe.steps[0].instruction))
print("original preserved exactly:", got == SRC)
print("ghee quantity:", recipe.ingredients[0].quantity, recipe.ingredients[0].quantity_status)
sys.exit(0 if got == SRC else 1)
