"""Runtime configuration read from environment variables. No defaults for credentials, regions or model IDs."""
from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Mapping, Optional


class ConfigError(RuntimeError):
    pass


@dataclass(frozen=True)
class ModelSettings:
    region: str
    model_id: str
    inference_geo: Optional[str] = None  # e.g. "us" -> "us.<model_id>"
    inference_profile_id: Optional[str] = None  # full override, wins over geo
    max_frames_per_call: int = 6
    frame_max_tokens: int = 2048
    recipe_max_tokens: int = 16384
    estimate_quantities: bool = True  # labelled estimates for quantities nobody stated

    @classmethod
    def from_env(cls, env: Optional[Mapping[str, str]] = None) -> "ModelSettings":
        env = os.environ if env is None else env
        region = env.get("BEDROCK_REGION") or env.get("AWS_REGION")
        model_id = env.get("BEDROCK_MODEL_ID")
        missing = [n for n, v in (("AWS_REGION or BEDROCK_REGION", region), ("BEDROCK_MODEL_ID", model_id)) if not v]
        if missing:
            raise ConfigError(f"Missing required environment variables: {', '.join(missing)}")
        return cls(
            region=region,
            model_id=model_id,
            inference_geo=env.get("BEDROCK_INFERENCE_GEO") or None,
            inference_profile_id=env.get("BEDROCK_INFERENCE_PROFILE_ID") or None,
            max_frames_per_call=int(env.get("BEDROCK_MAX_FRAMES_PER_CALL", "6")),
            frame_max_tokens=int(env.get("BEDROCK_FRAME_MAX_TOKENS", "2048")),
            recipe_max_tokens=int(env.get("BEDROCK_RECIPE_MAX_TOKENS", "16384")),
            estimate_quantities=env.get("ESTIMATE_MISSING_QUANTITIES", "true").strip().lower() not in ("0", "false", "no", "off"),
        )
