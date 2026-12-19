"""Task-level AI service built on any `ModelClient`.

Covers: frame analysis (ingredients, utensils, actions), speech/visual alignment, translation and
structured recipe generation. Amazon Transcribe produces the transcript separately; this service
only sees extracted frames and timestamped text, never raw video.
"""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from typing import Callable, List, Sequence, TypeVar

from pydantic import BaseModel, ValidationError

from common import prompts
from common.guardrails import apply_guardrails
from common.json_utils import extract_json
from common.languages import get_language
from common.model_client import ImagePart, ModelClient, ModelRequest, ModelResponse, Part, TextPart
from schemas.recipe import FrameObservation, Recipe, TranscriptSegment

logger = logging.getLogger(__name__)
T = TypeVar("T")
MAX_RETRY_TOKENS = 32768


class ModelOutputError(RuntimeError):
    """The model did not return usable structured output, even after one repair attempt."""


@dataclass(frozen=True)
class FrameInput:
    index: int
    timestamp_sec: float
    image: bytes
    format: str = "jpeg"


def _segment_payload(segment: TranscriptSegment) -> dict:
    """Segment as shown to the model: verbatim text, plus the same words tagged with start times.

    `text` stays untouched so quotes can be checked against the transcript; `timed_text` lets the model
    place each recipe step on the exact words it covers instead of the whole segment.
    """
    data = {"start": segment.start, "end": segment.end, "text": segment.text, "confidence": segment.confidence}
    if segment.words:
        data["timed_text"] = " ".join(f"{w.text}@{w.start:.2f}-{w.end:.2f}" for w in segment.words)
    return data


class RecipeAI:
    def __init__(
        self,
        client: ModelClient,
        max_frames_per_call: int = 6,
        frame_max_tokens: int = 2048,
        recipe_max_tokens: int = 4096,
    ):
        self.client = client
        self.max_frames_per_call = max(1, max_frames_per_call)
        self.frame_max_tokens = frame_max_tokens
        self.recipe_max_tokens = recipe_max_tokens

    # ---- shared helper -------------------------------------------------
    def _call_json(self, parts: List[Part], system: str, max_tokens: int, parse: Callable[[object], T]) -> T:
        def attempt(response: ModelResponse) -> T:
            if response.stop_reason == "max_tokens":
                raise ValueError("the reply was cut off at the output token limit")
            return parse(extract_json(response.text))

        response = self.client.generate(ModelRequest(parts=parts, system=system, max_tokens=max_tokens, temperature=0.0))
        try:
            return attempt(response)
        except (ValueError, ValidationError, KeyError, TypeError) as first_error:
            truncated = response.stop_reason == "max_tokens"
            logger.warning("Model output invalid (truncated=%s), retrying once: %s", truncated, first_error)
            if truncated:
                repair = TextPart(
                    "Your previous reply was cut off because it was too long. Return the complete JSON again, more "
                    "compactly: on a single line with no indentation, keep every field name, keep each instruction "
                    "to one short sentence, and merge trivial consecutive steps."
                )
                retry_tokens = min(max_tokens * 2, MAX_RETRY_TOKENS)  # more room, within a hard ceiling
            else:
                repair = TextPart(
                    "Your previous reply could not be used: "
                    f"{str(first_error)[:500]}\nReturn corrected JSON only, following the schema exactly."
                )
                retry_tokens = max_tokens
            retry = self.client.generate(
                ModelRequest(parts=parts + [repair], system=system, max_tokens=retry_tokens, temperature=0.0)
            )
            try:
                return attempt(retry)
            except (ValueError, ValidationError, KeyError, TypeError) as second_error:
                raise ModelOutputError(f"Model returned invalid structured output: {second_error}") from second_error

    # ---- frame analysis ------------------------------------------------
    def analyze_frames(self, frames: Sequence[FrameInput]) -> List[FrameObservation]:
        observations: List[FrameObservation] = []
        for start in range(0, len(frames), self.max_frames_per_call):
            batch = list(frames[start : start + self.max_frames_per_call])
            observations.extend(self._analyze_batch(batch))
        observations.sort(key=lambda o: o.frame_index)
        return observations

    def _analyze_batch(self, batch: List[FrameInput]) -> List[FrameObservation]:
        by_index = {f.index: f for f in batch}
        parts: List[Part] = []
        for f in batch:
            parts.append(TextPart(f"Frame index {f.index} at {f.timestamp_sec:.1f}s:"))
            parts.append(ImagePart(data=f.image, format=f.format))
        parts.append(TextPart(prompts.FRAME_USER_SCHEMA))

        def parse(data: object) -> List[FrameObservation]:
            items = data["frames"] if isinstance(data, dict) else data  # type: ignore[index]
            result: List[FrameObservation] = []
            for item in items:
                idx = int(item["frame_index"])
                if idx not in by_index:
                    continue  # ignore hallucinated indexes
                item = {**item, "timestamp_sec": by_index[idx].timestamp_sec}  # timestamps come from us, not the model
                result.append(FrameObservation.model_validate(item))
            return result

        observed = self._call_json(parts, prompts.FRAME_SYSTEM, self.frame_max_tokens, parse)
        seen = {o.frame_index for o in observed}
        for f in batch:  # a frame the model skipped is recorded as unobserved, not silently dropped
            if f.index not in seen:
                observed.append(
                    FrameObservation(
                        frame_index=f.index,
                        timestamp_sec=f.timestamp_sec,
                        description="",
                        uncertain=True,
                        uncertainty_note="Model returned no observation for this frame.",
                    )
                )
        return observed

    # ---- alignment + translation + recipe -------------------------------
    def generate_recipe(
        self,
        segments: Sequence[TranscriptSegment],
        observations: Sequence[FrameObservation],
        source_language: str,
        output_language: str = "en",
    ) -> Recipe:
        src, out = get_language(source_language), get_language(output_language)
        payload = {
            "source_language": src.name,
            "output_language": out.name,
            "transcript_segments": [_segment_payload(s) for s in segments],
            "visual_observations": [o.model_dump() for o in observations],
        }
        parts: List[Part] = [
            TextPart("Input (JSON):\n" + json.dumps(payload, ensure_ascii=False)),
            TextPart(prompts.RECIPE_USER_SCHEMA),
        ]

        def parse(data: object) -> Recipe:
            if not isinstance(data, dict):
                raise ValueError("Recipe output must be a JSON object")
            recipe = Recipe.model_validate(
                {**data, "source_language": src.code, "output_language": out.code}
            )
            for step in recipe.steps:  # set by us, not guessed by the model
                step.original_language = src.code if step.original_text else None
            return recipe

        recipe = self._call_json(parts, prompts.RECIPE_SYSTEM, self.recipe_max_tokens, parse)
        return apply_guardrails(recipe, segments, (o.frame_index for o in observations))
