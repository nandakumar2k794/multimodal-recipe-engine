"""Model-agnostic client interface and a Bedrock Converse implementation.

Application code depends only on `ModelClient`. To substitute another Bedrock model, change
BEDROCK_MODEL_ID (and BEDROCK_INFERENCE_GEO if that model needs an inference profile). To use a
non-Bedrock backend, implement `ModelClient`.
"""
from __future__ import annotations

import logging
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, List, Optional, Union

from common.config import ModelSettings

logger = logging.getLogger(__name__)

# Prefixes that already identify a cross-region inference profile.
_PROFILE_PREFIXES = {"us", "eu", "apac", "jp", "au", "ca", "global", "us-gov"}


@dataclass(frozen=True)
class TextPart:
    text: str


@dataclass(frozen=True)
class ImagePart:
    data: bytes
    format: str = "jpeg"  # jpeg | png | gif | webp


Part = Union[TextPart, ImagePart]


@dataclass(frozen=True)
class ModelRequest:
    parts: List[Part]
    system: Optional[str] = None
    max_tokens: int = 2048
    temperature: float = 0.0


@dataclass(frozen=True)
class ModelResponse:
    text: str
    stop_reason: Optional[str] = None
    input_tokens: int = 0
    output_tokens: int = 0
    raw_model_id: Optional[str] = None


class ModelInvocationError(RuntimeError):
    def __init__(self, message: str, code: str = "ModelError", retryable: bool = False):
        super().__init__(message)
        self.code = code
        self.retryable = retryable


class ModelClient(ABC):
    @abstractmethod
    def generate(self, request: ModelRequest) -> ModelResponse:
        """Run one model call and return its text output."""


def resolve_model_id(model_id: str, geo: Optional[str] = None, profile_id: Optional[str] = None) -> str:
    """Return the identifier to pass to Bedrock.

    Priority: explicit profile id, then an id that already has a profile prefix, then geo + model id.
    """
    if profile_id:
        return profile_id
    if model_id.split(".", 1)[0] in _PROFILE_PREFIXES:
        return model_id
    if geo:
        return f"{geo}.{model_id}"
    return model_id


class BedrockConverseClient(ModelClient):
    def __init__(self, settings: ModelSettings, client: Any = None):
        self.settings = settings
        self.model_id = resolve_model_id(settings.model_id, settings.inference_geo, settings.inference_profile_id)
        if client is None:
            import boto3
            from botocore.config import Config

            client = boto3.client(
                "bedrock-runtime",
                region_name=settings.region,
                config=Config(retries={"max_attempts": 5, "mode": "adaptive"}, read_timeout=120),
            )
        self._client = client

    @staticmethod
    def _content(parts: List[Part]) -> list:
        content: list = []
        for part in parts:
            if isinstance(part, TextPart):
                content.append({"text": part.text})
            elif isinstance(part, ImagePart):
                content.append({"image": {"format": part.format, "source": {"bytes": part.data}}})
            else:
                raise TypeError(f"Unsupported part type: {type(part)!r}")
        return content

    def generate(self, request: ModelRequest) -> ModelResponse:
        kwargs: dict = {
            "modelId": self.model_id,
            "messages": [{"role": "user", "content": self._content(request.parts)}],
            "inferenceConfig": {"maxTokens": request.max_tokens, "temperature": request.temperature},
        }
        if request.system:
            kwargs["system"] = [{"text": request.system}]
        try:
            resp = self._client.converse(**kwargs)
        except Exception as exc:  # botocore ClientError and friends
            code = getattr(exc, "response", {}).get("Error", {}).get("Code", type(exc).__name__)
            retryable = code in {"ThrottlingException", "ModelTimeoutException", "ServiceUnavailableException"}
            logger.error("Bedrock converse failed model=%s code=%s", self.model_id, code)
            raise ModelInvocationError(f"Bedrock call failed ({code}): {exc}", code=code, retryable=retryable) from exc

        blocks = resp.get("output", {}).get("message", {}).get("content", [])
        text = "".join(b["text"] for b in blocks if "text" in b)
        usage = resp.get("usage", {})
        logger.info(
            "Bedrock ok model=%s in=%s out=%s stop=%s",
            self.model_id, usage.get("inputTokens"), usage.get("outputTokens"), resp.get("stopReason"),
        )
        return ModelResponse(
            text=text,
            stop_reason=resp.get("stopReason"),
            input_tokens=usage.get("inputTokens", 0),
            output_tokens=usage.get("outputTokens", 0),
            raw_model_id=self.model_id,
        )
