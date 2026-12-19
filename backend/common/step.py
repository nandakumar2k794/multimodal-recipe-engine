"""Shared failure handling for pipeline steps: record the failure on the video, then re-raise."""
from __future__ import annotations

import logging
from typing import Any, Callable, Dict

from common.errors import AppError

logger = logging.getLogger(__name__)


def run_guarded(stage: str, fn: Callable[[Dict[str, Any], Any], Dict[str, Any]], event: Dict[str, Any], deps: Any) -> Dict[str, Any]:
    """Run `fn(event, deps)`; on failure mark the video FAILED at `stage` and re-raise for the state machine."""
    try:
        return fn(event, deps)
    except AppError as err:
        deps.store.mark_failed(event["videoId"], stage, err.code, err.message)
        raise
    except Exception:
        logger.exception("Step %s crashed for %s", stage, event.get("videoId"))
        deps.store.mark_failed(event["videoId"], stage, "INTERNAL_ERROR", "Unexpected error while processing the video")
        raise
