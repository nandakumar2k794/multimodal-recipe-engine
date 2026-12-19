"""Pipeline step 1: validate the upload, extract audio and representative frames.

Input event:  {"videoId": "<32 hex>"}
Output:       {"videoId", "audioKey", "frameCount", "durationSec"}
On any failure the video is marked FAILED (stage PREPROCESSING) and the exception is re-raised
so the state machine stops.
"""
from __future__ import annotations

import logging
import os
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Optional

from common import media
from common.errors import AppError
from common.storage import audio_key, frame_key
from common.storage import MediaStorage
from common.store import Status, VideoStore

logger = logging.getLogger()
logger.setLevel(logging.INFO)

STAGE = Status.PREPROCESSING.value


@dataclass
class Deps:
    store: VideoStore
    storage: MediaStorage
    frame_count: int  # minimum number of frames
    max_video_seconds: float
    max_upload_bytes: int
    max_frames: int = 40
    frame_interval_sec: float = 15.0  # aim for about one frame per this many seconds


def build_deps() -> Deps:
    region = os.environ.get("AWS_REGION")
    return Deps(
        store=VideoStore.from_env(os.environ["TABLE_NAME"], region),
        storage=MediaStorage(os.environ["BUCKET_NAME"], region=region),
        frame_count=int(os.environ.get("FRAME_COUNT", "12")),
        max_video_seconds=float(os.environ.get("MAX_VIDEO_SECONDS", "720")),
        max_upload_bytes=int(os.environ.get("MAX_UPLOAD_BYTES", str(500 * 1024 * 1024))),
        max_frames=int(os.environ.get("MAX_FRAMES", "40")),
        frame_interval_sec=float(os.environ.get("FRAME_INTERVAL_SEC", "15")),
    )


def process(event: Dict[str, Any], deps: Deps, workdir: Optional[Path] = None) -> Dict[str, Any]:
    video_id = event["videoId"]
    meta = deps.store.get_meta(video_id)
    deps.store.update_status(video_id, Status.PREPROCESSING)

    head = deps.storage.head(meta["s3Key"])
    if head is None:
        raise AppError("UPLOAD_MISSING", "The uploaded video was not found", 404)
    if head["ContentLength"] > deps.max_upload_bytes:
        raise AppError("FILE_TOO_LARGE", "The uploaded video exceeds the size limit", 400)

    with tempfile.TemporaryDirectory(dir=workdir) as tmp:
        tmpdir = Path(tmp)
        video = tmpdir / "video"
        deps.storage.download_file(meta["s3Key"], video)

        info = media.probe(video)
        if not info.has_video:
            raise AppError("INVALID_VIDEO", "The file has no video track", 400)
        if not info.has_audio:
            raise AppError("NO_AUDIO_TRACK", "The video has no audio track, so there is no speech to transcribe", 422)
        if info.duration_sec > deps.max_video_seconds:
            raise AppError("VIDEO_TOO_LONG",
                           f"Video is {info.duration_sec:.0f}s; the limit is {deps.max_video_seconds:.0f}s", 400)

        wav = tmpdir / "audio.wav"
        media.extract_audio(video, wav)
        count = media.frame_count_for(info.duration_sec, deps.frame_count, deps.max_frames, deps.frame_interval_sec)
        timestamps = media.frame_timestamps(info.duration_sec, count)
        frame_paths = media.extract_frames(video, timestamps, tmpdir / "frames")

        a_key = audio_key(video_id)
        deps.storage.put_bytes(a_key, wav.read_bytes(), "audio/wav")
        frames = []
        for i, (path, ts) in enumerate(zip(frame_paths, timestamps)):
            key = frame_key(video_id, i)
            deps.storage.put_bytes(key, path.read_bytes(), "image/jpeg")
            frames.append({"index": i, "timestamp": ts, "s3Key": key})

    deps.store.put_frames(video_id, frames)
    deps.store.update_status(video_id, Status.PREPROCESSING, durationSec=round(info.duration_sec, 2))
    logger.info("Preprocessed %s duration=%.1fs frames=%d", video_id, info.duration_sec, len(frames))
    return {"videoId": video_id, "audioKey": a_key, "frameCount": len(frames),
            "durationSec": round(info.duration_sec, 2)}


_deps: Optional[Deps] = None


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    global _deps
    if _deps is None:
        _deps = build_deps()
    try:
        return process(event, _deps)
    except AppError as err:
        _deps.store.mark_failed(event["videoId"], STAGE, err.code, err.message)
        raise
    except Exception as exc:
        logger.exception("Preprocess crashed for %s", event.get("videoId"))
        _deps.store.mark_failed(event["videoId"], STAGE, "INTERNAL_ERROR", "Unexpected error while preparing the video")
        raise exc
