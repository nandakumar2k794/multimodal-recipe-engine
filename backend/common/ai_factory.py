from __future__ import annotations

from common.config import ModelSettings
from common.errors import AppError
from common.model_client import BedrockConverseClient, ModelInvocationError
from common.recipe_ai import ModelOutputError, RecipeAI


def build_recipe_ai() -> RecipeAI:
    settings = ModelSettings.from_env()
    return RecipeAI(
        BedrockConverseClient(settings),
        max_frames_per_call=settings.max_frames_per_call,
        frame_max_tokens=settings.frame_max_tokens,
        recipe_max_tokens=settings.recipe_max_tokens,
        estimate_quantities=settings.estimate_quantities,
    )


def as_app_error(exc: Exception) -> AppError:
    """Translate model-layer failures into AppErrors with messages safe to show users."""
    if isinstance(exc, ModelOutputError):
        return AppError("MODEL_OUTPUT_INVALID", "The AI model returned an unusable answer. Please try again.", 502)
    if isinstance(exc, ModelInvocationError):
        return AppError("MODEL_UNAVAILABLE", f"The AI model call failed ({exc.code}).", 502)
    raise exc
