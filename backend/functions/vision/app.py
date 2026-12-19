"""Pipeline step 3: analyze the extracted frames with the multimodal model.

Input {"videoId"} -> Output {"videoId", "observed": <count>}. Observations are stored on the FRAMES item.
"""
from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from typing import Any, Dict, Optional

from common.ai_factory import as_app_error, build_recipe_ai
from common.errors import AppError
from common.model_client import ModelInvocationError
from common.recipe_ai import FrameInput, ModelOutputError, RecipeAI
from common.step import run_guarded
from common.storage import MediaStorage
from common.store import Status, VideoStore

logger = logging.getLogger()
logger.setLevel(logging.INFO)

STAGE = Status.ANALYZING_FRAMES.value


@dataclass
class Deps:
    store: VideoStore
    storage: MediaStorage
    ai: RecipeAI


def build_deps() -> Deps:
    region = os.environ.get("AWS_REGION")
    return Deps(
        store=VideoStore.from_env(os.environ["TABLE_NAME"], region),
        storage=MediaStorage(os.environ["BUCKET_NAME"], region=region),
        ai=build_recipe_ai(),
    )


def analyze(event: Dict[str, Any], deps: Deps) -> Dict[str, Any]:
    video_id = event["videoId"]
    deps.store.update_status(video_id, Status.ANALYZING_FRAMES)
    item = deps.store.get_frames(video_id)
    if not item or not item.get("frames"):
        raise AppError("NO_FRAMES", "No extracted frames were found for this video", 422)

    frames = item["frames"]
    inputs = [FrameInput(f["index"], float(f["timestamp"]), deps.storage.get_bytes(f["s3Key"])) for f in frames]
    try:
        observations = deps.ai.analyze_frames(inputs)
    except (ModelOutputError, ModelInvocationError) as exc:
        raise as_app_error(exc) from exc

    by_index = {o.frame_index: o.model_dump() for o in observations}
    deps.store.put_frames(video_id, [{**f, "observation": by_index.get(f["index"])} for f in frames])
    logger.info("Analyzed %d frames for %s", len(by_index), video_id)
    return {"videoId": video_id, "observed": len(by_index)}


_deps: Optional[Deps] = None


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    global _deps
    if _deps is None:
        _deps = build_deps()
    return run_guarded(STAGE, analyze, event, _deps)
