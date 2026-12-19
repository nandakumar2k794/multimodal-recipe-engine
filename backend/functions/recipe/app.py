"""Pipeline step 4: align speech with visual observations and generate the structured recipe.

Input {"videoId"} -> Output {"videoId", "steps": <count>}. Marks the video COMPLETED on success.
"""
from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from typing import Any, Dict, Optional

from common.ai_factory import as_app_error, build_recipe_ai
from common.errors import AppError
from common.model_client import ModelInvocationError
from common.recipe_ai import ModelOutputError, RecipeAI
from common.step import run_guarded
from common.store import Status, VideoStore
from schemas.recipe import FrameObservation, TranscriptSegment

logger = logging.getLogger()
logger.setLevel(logging.INFO)

STAGE = Status.GENERATING_RECIPE.value


@dataclass
class Deps:
    store: VideoStore
    ai: RecipeAI
    model_id: str


def build_deps() -> Deps:
    ai = build_recipe_ai()
    return Deps(
        store=VideoStore.from_env(os.environ["TABLE_NAME"], os.environ.get("AWS_REGION")),
        ai=ai,
        model_id=getattr(ai.client, "model_id", os.environ.get("BEDROCK_MODEL_ID", "unknown")),
    )


def generate(event: Dict[str, Any], deps: Deps) -> Dict[str, Any]:
    video_id = event["videoId"]
    meta = deps.store.get_meta(video_id)
    deps.store.update_status(video_id, Status.GENERATING_RECIPE)

    transcript = deps.store.get_transcript(video_id)
    if not transcript or not transcript.get("segments"):
        raise AppError("NO_TRANSCRIPT", "No transcript is available for this video", 422)
    segments = [TranscriptSegment.model_validate(s) for s in transcript["segments"]]
    frames = (deps.store.get_frames(video_id) or {}).get("frames", [])
    observations = [FrameObservation.model_validate(f["observation"]) for f in frames if f.get("observation")]

    try:
        recipe = deps.ai.generate_recipe(segments, observations, meta["sourceLanguage"], meta["outputLanguage"])
    except (ModelOutputError, ModelInvocationError) as exc:
        raise as_app_error(exc) from exc

    deps.store.put_recipe(video_id, recipe.model_dump(mode="json"))
    deps.store.update_status(video_id, Status.COMPLETED, modelId=deps.model_id)
    logger.info("Recipe ready %s steps=%d", video_id, len(recipe.steps))
    return {"videoId": video_id, "steps": len(recipe.steps)}


_deps: Optional[Deps] = None


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    global _deps
    if _deps is None:
        _deps = build_deps()
    return run_guarded(STAGE, generate, event, _deps)
