"""State machine catch-all: make sure a failed execution always leaves the video FAILED.

Input {"videoId", "error": {"Error": str, "Cause": str}}. If a step already recorded a specific failure,
it is kept. Otherwise (Lambda timeout, out of memory, crash before the step's own handling) the failure is
recorded here against the stage the video was last in.
"""
from __future__ import annotations

import json
import logging
import os
from typing import Any, Dict, Optional

from common.store import Status, VideoStore

logger = logging.getLogger()
logger.setLevel(logging.INFO)


def _message(error: Dict[str, Any]) -> str:
    cause = error.get("Cause", "")
    try:
        parsed = json.loads(cause)
        cause = parsed.get("errorMessage", cause) if isinstance(parsed, dict) else cause
    except (TypeError, ValueError):
        pass
    return str(cause or "The pipeline failed unexpectedly")[:500]


def mark(event: Dict[str, Any], store: VideoStore) -> Dict[str, Any]:
    video_id = event["videoId"]
    meta = store.get_meta(video_id)
    if meta["status"] != Status.FAILED.value:
        error = event.get("error") or {}
        store.mark_failed(video_id, meta.get("currentStage", "UNKNOWN"),
                          str(error.get("Error", "PIPELINE_ERROR"))[:100], _message(error))
    return {"videoId": video_id, "status": Status.FAILED.value}


_store: Optional[VideoStore] = None


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    global _store
    if _store is None:
        _store = VideoStore.from_env(os.environ["TABLE_NAME"], os.environ.get("AWS_REGION"))
    return mark(event, _store)
