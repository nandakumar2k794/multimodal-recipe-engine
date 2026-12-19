"""HTTP API (payload v2.0) Lambda. One function, routed by routeKey.

Routes:
  POST /videos                     create record + presigned upload URL
  POST /videos/{videoId}/start     start asynchronous processing after the upload
  GET  /videos/{videoId}           status
  GET  /videos/{videoId}/recipe    recipe, transcript, frames (only when COMPLETED)
  GET  /languages                  supported languages
"""
from __future__ import annotations

import base64
import json
import logging
import os
import re
from dataclasses import dataclass
from typing import Any, Callable, Dict, Optional

from common.errors import AppError, ConflictError, NotFoundError
from common.languages import LANGUAGES, get_language
from common.pipeline import PipelineStarter, StepFunctionsStarter
from common.storage import MediaStorage, safe_filename, upload_key, validate_upload
from common.store import Status, VideoStore
from schemas.recipe import Recipe

logger = logging.getLogger()
logger.setLevel(logging.INFO)

VIDEO_ID = re.compile(r"^[0-9a-f]{32}$")
SUPPORTED_OUTPUT_LANGUAGES = {"en"}  # source languages are many; recipe output starts with English only
UPLOAD_URL_TTL = 900
PUBLIC_META_FIELDS = (
    "videoId", "status", "currentStage", "sourceLanguage", "outputLanguage", "filename",
    "createdAt", "updatedAt", "error", "durationSec",
)


@dataclass
class Deps:
    store: VideoStore
    storage: MediaStorage
    starter: Optional[PipelineStarter]
    max_upload_bytes: int


def build_deps() -> Deps:
    region = os.environ.get("AWS_REGION")
    arn = os.environ.get("STATE_MACHINE_ARN")
    return Deps(
        store=VideoStore.from_env(os.environ["TABLE_NAME"], region),
        storage=MediaStorage(os.environ["BUCKET_NAME"], region=region),
        starter=StepFunctionsStarter(arn, region=region) if arn else None,
        max_upload_bytes=int(os.environ.get("MAX_UPLOAD_BYTES", str(200 * 1024 * 1024))),
    )


_deps: Optional[Deps] = None


def _response(status: int, body: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body, ensure_ascii=False),
    }


def _error(err: AppError) -> Dict[str, Any]:
    return _response(err.http_status, {"error": {"code": err.code, "message": err.message}})


def _json_body(event: Dict[str, Any]) -> Dict[str, Any]:
    raw = event.get("body")
    if not raw:
        raise AppError("INVALID_REQUEST", "Request body is required", 400)
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise AppError("INVALID_REQUEST", "Request body must be valid JSON", 400) from exc
    if not isinstance(data, dict):
        raise AppError("INVALID_REQUEST", "Request body must be a JSON object", 400)
    return data


def _video_id(event: Dict[str, Any]) -> str:
    vid = (event.get("pathParameters") or {}).get("videoId", "")
    if not VIDEO_ID.match(vid):
        raise NotFoundError("Video not found")
    return vid


# ---- route handlers ---------------------------------------------------------
def create_video(event: Dict[str, Any], deps: Deps) -> Dict[str, Any]:
    body = _json_body(event)
    filename = body.get("filename")
    content_type = body.get("contentType")
    size = body.get("sizeBytes")
    if not isinstance(filename, str) or not filename.strip():
        raise AppError("INVALID_REQUEST", "'filename' is required", 400)
    if not isinstance(content_type, str):
        raise AppError("INVALID_REQUEST", "'contentType' is required", 400)
    if isinstance(size, bool) or not isinstance(size, int):
        raise AppError("INVALID_REQUEST", "'sizeBytes' (integer) is required", 400)

    source = body.get("sourceLanguage")
    output = body.get("outputLanguage", "en")
    try:
        get_language(source if isinstance(source, str) else "")
    except ValueError as exc:
        raise AppError("UNSUPPORTED_LANGUAGE", str(exc), 400) from exc
    if output not in SUPPORTED_OUTPUT_LANGUAGES:
        raise AppError("UNSUPPORTED_LANGUAGE",
                       f"Output language '{output}' is not supported. Supported: {', '.join(sorted(SUPPORTED_OUTPUT_LANGUAGES))}", 400)
    validate_upload(content_type, size, deps.max_upload_bytes)

    meta = deps.store.create_video(source, output, lambda v: upload_key(v, content_type),
                                   safe_filename(filename), content_type)
    url = deps.storage.presign_upload(meta["s3Key"], content_type, UPLOAD_URL_TTL, content_length=size)
    logger.info("Created video %s source=%s", meta["videoId"], source)
    return _response(201, {
        "videoId": meta["videoId"],
        "uploadUrl": url,
        "uploadHeaders": {"Content-Type": content_type},
        "expiresIn": UPLOAD_URL_TTL,
    })


def start_video(event: Dict[str, Any], deps: Deps) -> Dict[str, Any]:
    vid = _video_id(event)
    if deps.starter is None:
        raise AppError("NOT_CONFIGURED", "Processing pipeline is not configured", 503)
    meta = deps.store.get_meta(vid)
    if meta["status"] != Status.UPLOADING.value:
        raise ConflictError(f"Video is already {meta['status']}")
    head = deps.storage.head(meta["s3Key"])
    if head is None:
        raise ConflictError("Upload not found. Upload the file before starting processing.")
    if head["ContentLength"] > deps.max_upload_bytes:
        raise AppError("FILE_TOO_LARGE", "Uploaded file exceeds the size limit", 400)

    deps.store.mark_started(vid, "pending")  # atomic UPLOADING -> QUEUED; blocks double starts
    try:
        arn = deps.starter.start(vid)
    except Exception:
        logger.exception("Failed to start pipeline for %s", vid)
        deps.store.update_status(vid, Status.UPLOADING)  # let the user retry
        raise AppError("START_FAILED", "Could not start processing. Please try again.", 502)
    deps.store.update_status(vid, Status.QUEUED, executionArn=arn)
    return _response(202, {"videoId": vid, "status": Status.QUEUED.value})


def get_video(event: Dict[str, Any], deps: Deps) -> Dict[str, Any]:
    meta = deps.store.get_meta(_video_id(event))
    return _response(200, {k: meta[k] for k in PUBLIC_META_FIELDS if k in meta})


def get_recipe(event: Dict[str, Any], deps: Deps) -> Dict[str, Any]:
    vid = _video_id(event)
    meta = deps.store.get_meta(vid)
    if meta["status"] != Status.COMPLETED.value:
        raise AppError("NOT_READY", f"Recipe is not ready (status: {meta['status']})", 409)
    stored = deps.store.get_recipe(vid)
    if stored is None:
        raise NotFoundError("Recipe not found")
    # Stored items omit null values; re-validating restores them so clients always see the full shape.
    recipe = Recipe.model_validate(stored).model_dump(mode="json")
    transcript = deps.store.get_transcript(vid) or {}
    frames = []
    for f in (deps.store.get_frames(vid) or {}).get("frames", []):
        item = {k: v for k, v in f.items() if k != "s3Key"}
        if f.get("s3Key"):
            item["url"] = deps.storage.presign_download(f["s3Key"])
        frames.append(item)
    return _response(200, {
        "videoId": vid,
        "sourceLanguage": meta["sourceLanguage"],
        "outputLanguage": meta["outputLanguage"],
        "recipe": recipe,
        "transcript": {"languageCode": transcript.get("languageCode"), "segments": transcript.get("segments", [])},
        "frames": frames,
    })


def list_languages(event: Dict[str, Any], deps: Deps) -> Dict[str, Any]:
    return _response(200, {
        "sourceLanguages": [{"code": l.code, "name": l.name} for l in LANGUAGES.values()],
        "outputLanguages": [{"code": c, "name": get_language(c).name} for c in sorted(SUPPORTED_OUTPUT_LANGUAGES)],
    })


ROUTES: Dict[str, Callable[[Dict[str, Any], Deps], Dict[str, Any]]] = {
    "POST /videos": create_video,
    "POST /videos/{videoId}/start": start_video,
    "GET /videos/{videoId}": get_video,
    "GET /videos/{videoId}/recipe": get_recipe,
    "GET /languages": list_languages,
}


def handle(event: Dict[str, Any], deps: Deps) -> Dict[str, Any]:
    route = event.get("routeKey", "")
    fn = ROUTES.get(route)
    if fn is None:
        return _error(NotFoundError("Route not found"))
    try:
        return fn(event, deps)
    except AppError as err:
        logger.info("Request rejected route=%s code=%s", route, err.code)
        return _error(err)
    except Exception:
        logger.exception("Unhandled error route=%s", route)
        return _error(AppError("INTERNAL_ERROR", "Something went wrong", 500))


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    global _deps
    if _deps is None:
        _deps = build_deps()
    return handle(event, _deps)
