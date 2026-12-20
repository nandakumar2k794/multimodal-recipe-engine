"""DynamoDB access for the single-table design (PK=VIDEO#<id>, SK=META|TRANSCRIPT|FRAMES|RECIPE)."""
from __future__ import annotations

import logging
import time
import uuid
from decimal import Decimal
from enum import Enum
from typing import Any, Dict, List, Optional

from botocore.exceptions import ClientError

from common.errors import ConflictError, NotFoundError

logger = logging.getLogger(__name__)

TTL_SECONDS = 30 * 24 * 3600


class Status(str, Enum):
    UPLOADING = "UPLOADING"
    QUEUED = "QUEUED"
    PREPROCESSING = "PREPROCESSING"
    TRANSCRIBING = "TRANSCRIBING"
    ANALYZING_FRAMES = "ANALYZING_FRAMES"
    GENERATING_RECIPE = "GENERATING_RECIPE"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"


def to_dynamo(value: Any) -> Any:
    """Convert floats to Decimal (DynamoDB rejects float) and drop None values from dicts."""
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, dict):
        return {k: to_dynamo(v) for k, v in value.items() if v is not None}
    if isinstance(value, (list, tuple)):
        return [to_dynamo(v) for v in value]
    return value


def from_dynamo(value: Any) -> Any:
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, dict):
        return {k: from_dynamo(v) for k, v in value.items()}
    if isinstance(value, list):
        return [from_dynamo(v) for v in value]
    return value


def _pk(video_id: str) -> str:
    return f"VIDEO#{video_id}"


def _now() -> int:
    return int(time.time())


class VideoStore:
    def __init__(self, table: Any):
        self.table = table

    @classmethod
    def from_env(cls, table_name: str, region: Optional[str] = None) -> "VideoStore":
        import boto3

        return cls(boto3.resource("dynamodb", region_name=region).Table(table_name))

    # ---- META ------------------------------------------------------------
    def create_video(self, source_language: str, output_language: str, s3_key_for: Any, filename: str,
                     content_type: str, video_id: Optional[str] = None) -> Dict[str, Any]:
        video_id = video_id or uuid.uuid4().hex
        now = _now()
        item = {
            "PK": _pk(video_id), "SK": "META", "videoId": video_id,
            "status": Status.UPLOADING.value, "currentStage": Status.UPLOADING.value,
            "sourceLanguage": source_language, "outputLanguage": output_language,
            "filename": filename, "contentType": content_type, "s3Key": s3_key_for(video_id),
            "createdAt": now, "updatedAt": now, "ttl": now + TTL_SECONDS,
        }
        self.table.put_item(Item=to_dynamo(item), ConditionExpression="attribute_not_exists(PK)")
        return from_dynamo(item)

    def get_meta(self, video_id: str) -> Dict[str, Any]:
        resp = self.table.get_item(Key={"PK": _pk(video_id), "SK": "META"})
        if "Item" not in resp:
            raise NotFoundError(f"Video '{video_id}' not found")
        return from_dynamo(resp["Item"])

    def update_status(self, video_id: str, status: Status, **extra: Any) -> None:
        """Set status/currentStage plus extra attributes. Fails if the video does not exist."""
        names = {"#s": "status", "#c": "currentStage", "#u": "updatedAt"}
        values: Dict[str, Any] = {":s": status.value, ":c": status.value, ":u": _now()}
        sets = ["#s = :s", "#c = :c", "#u = :u"]
        for i, (k, v) in enumerate(extra.items()):
            names[f"#e{i}"], values[f":e{i}"] = k, v
            sets.append(f"#e{i} = :e{i}")
        expression = "SET " + ", ".join(sets)
        if status is not Status.FAILED and "error" not in extra:
            # A video that moves on (a retry, a re-run) must not keep the error of an earlier failure.
            names["#err"] = "error"
            expression += " REMOVE #err"
        try:
            self.table.update_item(
                Key={"PK": _pk(video_id), "SK": "META"},
                UpdateExpression=expression,
                ConditionExpression="attribute_exists(PK)",
                ExpressionAttributeNames=names,
                ExpressionAttributeValues=to_dynamo(values),
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                raise NotFoundError(f"Video '{video_id}' not found") from exc
            raise

    def mark_started(self, video_id: str, execution_arn: str) -> None:
        """UPLOADING -> QUEUED exactly once; a second call raises ConflictError."""
        try:
            self.table.update_item(
                Key={"PK": _pk(video_id), "SK": "META"},
                UpdateExpression="SET #s = :q, #c = :q, #u = :u, executionArn = :a",
                ConditionExpression="#s = :up",
                ExpressionAttributeNames={"#s": "status", "#c": "currentStage", "#u": "updatedAt"},
                ExpressionAttributeValues={":q": Status.QUEUED.value, ":up": Status.UPLOADING.value,
                                           ":u": _now(), ":a": execution_arn},
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                raise ConflictError("Processing already started or video does not exist") from exc
            raise

    def mark_failed(self, video_id: str, stage: str, code: str, message: str) -> None:
        logger.error("Video %s failed at %s: %s %s", video_id, stage, code, message)
        self.update_status(video_id, Status.FAILED, error={"stage": stage, "code": code, "message": message[:1000]})

    # ---- detail items ----------------------------------------------------
    def _put(self, video_id: str, sk: str, body: Dict[str, Any]) -> None:
        item = {"PK": _pk(video_id), "SK": sk, "updatedAt": _now(), "ttl": _now() + TTL_SECONDS, **body}
        self.table.put_item(Item=to_dynamo(item))

    def _get(self, video_id: str, sk: str) -> Optional[Dict[str, Any]]:
        resp = self.table.get_item(Key={"PK": _pk(video_id), "SK": sk})
        item = resp.get("Item")
        return from_dynamo(item) if item else None

    def put_transcript(self, video_id: str, language_code: str, segments: List[Dict[str, Any]], job_name: str) -> None:
        self._put(video_id, "TRANSCRIPT", {
            "languageCode": language_code, "segments": segments, "transcribeJobName": job_name,
            "fullText": " ".join(s["text"] for s in segments),
        })

    def get_transcript(self, video_id: str) -> Optional[Dict[str, Any]]:
        return self._get(video_id, "TRANSCRIPT")

    def put_frames(self, video_id: str, frames: List[Dict[str, Any]]) -> None:
        self._put(video_id, "FRAMES", {"frames": frames})

    def get_frames(self, video_id: str) -> Optional[Dict[str, Any]]:
        return self._get(video_id, "FRAMES")

    def put_recipe(self, video_id: str, recipe: Dict[str, Any]) -> None:
        self._put(video_id, "RECIPE", {"recipe": recipe})

    def get_recipe(self, video_id: str) -> Optional[Dict[str, Any]]:
        item = self._get(video_id, "RECIPE")
        return item["recipe"] if item else None
