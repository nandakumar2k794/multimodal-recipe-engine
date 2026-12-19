"""Pipeline step 2: transcription in the user-selected source language.

start_handler   {"videoId", "audioKey"}            -> {"videoId", "jobName"}
collect_handler {"videoId", "jobName"}             -> {"videoId", "jobName", "done": bool}
                  done=False means the job is still running; the state machine waits and calls again.
Failures mark the video FAILED (stage TRANSCRIBING) and raise so the state machine stops.
"""
from __future__ import annotations

import json
import logging
import os
from dataclasses import dataclass
from typing import Any, Dict, Optional

from common import transcribe as tx
from common.errors import AppError
from common.languages import get_language
from common.storage import MediaStorage
from common.store import Status, VideoStore

logger = logging.getLogger()
logger.setLevel(logging.INFO)

STAGE = Status.TRANSCRIBING.value


@dataclass
class Deps:
    store: VideoStore
    storage: MediaStorage
    transcribe: Any
    bucket: str


def build_deps() -> Deps:
    import boto3

    region = os.environ.get("AWS_REGION")
    bucket = os.environ["BUCKET_NAME"]
    return Deps(
        store=VideoStore.from_env(os.environ["TABLE_NAME"], region),
        storage=MediaStorage(bucket, region=region),
        transcribe=boto3.client("transcribe", region_name=region),
        bucket=bucket,
    )


def start(event: Dict[str, Any], deps: Deps) -> Dict[str, Any]:
    video_id, audio_key = event["videoId"], event["audioKey"]
    meta = deps.store.get_meta(video_id)
    language = get_language(meta["sourceLanguage"])
    deps.store.update_status(video_id, Status.TRANSCRIBING, transcribeLanguageCode=language.transcribe_code)
    name = tx.start_job(deps.transcribe, video_id, deps.bucket, audio_key, language.transcribe_code)
    logger.info("Started transcription %s language=%s", name, language.transcribe_code)
    return {"videoId": video_id, "jobName": name}


def collect(event: Dict[str, Any], deps: Deps) -> Dict[str, Any]:
    video_id, name = event["videoId"], event["jobName"]
    state = tx.get_job(deps.transcribe, name)
    if state.status in ("IN_PROGRESS", "QUEUED"):
        return {"videoId": video_id, "jobName": name, "done": False}
    if state.status == "FAILED":
        raise AppError("TRANSCRIBE_FAILED", f"Transcription failed: {state.failure_reason or 'unknown reason'}", 422)

    language_code = deps.store.get_meta(video_id).get("transcribeLanguageCode", "")
    raw = json.loads(deps.storage.get_bytes(tx.output_key(video_id)).decode("utf-8"))
    segments = tx.parse_transcript(raw)
    if not segments:
        raise AppError("NO_SPEECH", "No speech was detected in the video. "
                       "Check the selected language and that the video has audible speech.", 422)
    deps.store.put_transcript(video_id, language_code, segments, name)
    logger.info("Stored transcript %s segments=%d", video_id, len(segments))
    return {"videoId": video_id, "jobName": name, "done": True}


_deps: Optional[Deps] = None


def _run(fn, event: Dict[str, Any]) -> Dict[str, Any]:
    global _deps
    if _deps is None:
        _deps = build_deps()
    try:
        return fn(event, _deps)
    except AppError as err:
        _deps.store.mark_failed(event["videoId"], STAGE, err.code, err.message)
        raise
    except Exception:
        logger.exception("Transcribe step crashed for %s", event.get("videoId"))
        _deps.store.mark_failed(event["videoId"], STAGE, "INTERNAL_ERROR", "Unexpected error during transcription")
        raise


def start_handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    return _run(start, event)


def collect_handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    return _run(collect, event)
