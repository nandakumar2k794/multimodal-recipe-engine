"""S3 key layout and presigned URL helpers. The bucket stays private; clients only get short-lived URLs."""
from __future__ import annotations

import os
import re
from typing import Any, Optional

from common.errors import AppError

ALLOWED_VIDEO_TYPES = {
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
    "video/webm": ".webm",
}
_SAFE = re.compile(r"[^A-Za-z0-9._-]")


def upload_key(video_id: str, content_type: str) -> str:
    return f"uploads/{video_id}/video{ALLOWED_VIDEO_TYPES[content_type]}"


def audio_key(video_id: str) -> str:
    return f"audio/{video_id}/audio.wav"


def frame_key(video_id: str, index: int) -> str:
    return f"frames/{video_id}/frame_{index:03d}.jpg"


def transcript_prefix(video_id: str) -> str:
    return f"transcripts/{video_id}/"


def safe_filename(name: str) -> str:
    return _SAFE.sub("_", os.path.basename(name))[:120] or "video"


def validate_upload(content_type: str, size_bytes: Optional[int], max_bytes: int) -> None:
    if content_type not in ALLOWED_VIDEO_TYPES:
        raise AppError("UNSUPPORTED_TYPE", f"Content type '{content_type}' is not supported. "
                       f"Use one of: {', '.join(ALLOWED_VIDEO_TYPES)}", 400)
    if size_bytes is not None and (size_bytes <= 0 or size_bytes > max_bytes):
        raise AppError("FILE_TOO_LARGE", f"File size must be between 1 and {max_bytes} bytes", 400)


class MediaStorage:
    def __init__(self, bucket: str, client: Any = None, region: Optional[str] = None):
        self.bucket = bucket
        if client is None:
            import boto3
            from botocore.config import Config

            # SigV4 + regional endpoint so presigned URLs work from browsers immediately after deploy.
            client = boto3.client("s3", region_name=region, config=Config(signature_version="s3v4"))
        self._s3 = client

    def presign_upload(self, key: str, content_type: str, expires: int = 900,
                       content_length: Optional[int] = None) -> str:
        """Presigned PUT. With content_length, the length is part of the signature, so S3 rejects other sizes."""
        params = {"Bucket": self.bucket, "Key": key, "ContentType": content_type}
        if content_length is not None:
            params["ContentLength"] = content_length
        return self._s3.generate_presigned_url("put_object", Params=params, ExpiresIn=expires)

    def presign_download(self, key: str, expires: int = 900) -> str:
        return self._s3.generate_presigned_url(
            "get_object", Params={"Bucket": self.bucket, "Key": key}, ExpiresIn=expires
        )

    def head(self, key: str) -> Optional[dict]:
        """Return object metadata, or None if it does not exist."""
        from botocore.exceptions import ClientError

        try:
            return self._s3.head_object(Bucket=self.bucket, Key=key)
        except ClientError as exc:
            if exc.response["Error"]["Code"] in {"404", "NoSuchKey", "NotFound"}:
                return None
            raise

    def download_file(self, key: str, path: Any) -> None:
        """Stream an object to disk (large videos must not be held in memory)."""
        self._s3.download_file(self.bucket, key, str(path))

    def get_bytes(self, key: str) -> bytes:
        return self._s3.get_object(Bucket=self.bucket, Key=key)["Body"].read()

    def put_bytes(self, key: str, data: bytes, content_type: str) -> None:
        self._s3.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type)
