"""Amazon Transcribe batch helpers: start a language-specific job and normalize its output."""
from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Dict, List, Optional

from botocore.exceptions import ClientError

from common.errors import AppError

logger = logging.getLogger(__name__)

SENTENCE_END = {".", "?", "!", "।", "。", "？", "！"}
MAX_GAP_SEC = 1.0  # a longer pause starts a new segment
MAX_SEGMENT_SEC = 15.0


def job_name(video_id: str) -> str:
    return f"recipe-{video_id}"


def output_key(video_id: str) -> str:
    return f"transcripts/{video_id}/transcript.json"


@dataclass(frozen=True)
class JobState:
    name: str
    status: str  # IN_PROGRESS | COMPLETED | FAILED | QUEUED
    failure_reason: Optional[str] = None


def start_job(client: Any, video_id: str, bucket: str, audio_key: str, language_code: str) -> str:
    """Start a job in exactly the given language (no automatic language identification).

    Idempotent: if the job already exists, its name is returned unchanged.
    """
    name = job_name(video_id)
    try:
        client.start_transcription_job(
            TranscriptionJobName=name,
            LanguageCode=language_code,
            MediaFormat="wav",
            Media={"MediaFileUri": f"s3://{bucket}/{audio_key}"},
            OutputBucketName=bucket,
            OutputKey=output_key(video_id),
        )
    except ClientError as exc:
        code = exc.response["Error"]["Code"]
        if code == "ConflictException":
            logger.info("Transcribe job %s already exists", name)
            return name
        if code == "BadRequestException":
            raise AppError("TRANSCRIBE_REJECTED", f"Transcribe rejected the request: {exc.response['Error']['Message']}", 422) from exc
        raise
    return name


def get_job(client: Any, name: str) -> JobState:
    job = client.get_transcription_job(TranscriptionJobName=name)["TranscriptionJob"]
    return JobState(name=name, status=job["TranscriptionJobStatus"], failure_reason=job.get("FailureReason"))


def parse_transcript(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Group Transcribe word items into timestamped segments.

    Text is kept exactly as Transcribe returned it (no translation, no script conversion).
    A segment ends at sentence punctuation, a pause longer than MAX_GAP_SEC, or MAX_SEGMENT_SEC.
    """
    segments: List[Dict[str, Any]] = []
    cur: Optional[Dict[str, Any]] = None

    def flush() -> None:
        nonlocal cur
        if cur and cur["words"]:
            confs = cur.pop("confs")
            segments.append({
                "start": cur["start"],
                "end": cur["end"],
                "text": " ".join(cur["words"]),
                "confidence": round(sum(confs) / len(confs), 3) if confs else None,
                # word-level timing lets later steps place each recipe step precisely inside a long segment
                "words": [{"text": w, "start": s, "end": e} for w, s, e in zip(cur["words"], cur["starts"], cur["ends"])],
            })
        cur = None

    for item in data.get("results", {}).get("items", []):
        alt = (item.get("alternatives") or [{}])[0]
        content = alt.get("content", "")
        if item.get("type") == "punctuation":
            if cur and cur["words"]:
                cur["words"][-1] += content
                if content in SENTENCE_END:
                    flush()
            continue
        start, end = float(item["start_time"]), float(item["end_time"])
        if cur and (start - cur["end"] > MAX_GAP_SEC or end - cur["start"] > MAX_SEGMENT_SEC):
            flush()
        if cur is None:
            cur = {"start": start, "end": end, "words": [], "starts": [], "ends": [], "confs": []}
        cur["words"].append(content)
        cur["starts"].append(start)
        cur["ends"].append(end)
        cur["end"] = end
        if alt.get("confidence") is not None:
            cur["confs"].append(float(alt["confidence"]))
    flush()
    return segments
