"""Pydantic schemas shared by the model service, Lambdas and storage layer."""
from __future__ import annotations

import types
import typing
from typing import List, Literal, Optional

from pydantic import BaseModel, Field, model_validator


def _allows_none(annotation: object) -> bool:
    if annotation is type(None):
        return True
    if typing.get_origin(annotation) in (typing.Union, getattr(types, "UnionType", None)):
        return any(_allows_none(a) for a in typing.get_args(annotation))
    return False


class ModelOutput(BaseModel):
    """Base for models filled in by an LLM.

    A model often writes null for a list or flag it has nothing to say about. For a field that cannot be null,
    null means "not provided", so the field's default applies instead of failing the whole recipe.
    """

    @model_validator(mode="before")
    @classmethod
    def _drop_unusable_nulls(cls, data: object) -> object:
        if isinstance(data, dict):
            return {
                k: v
                for k, v in data.items()
                if not (v is None and k in cls.model_fields and not _allows_none(cls.model_fields[k].annotation))
            }
        return data

Confidence = Literal["low", "medium", "high"]
# stated: said in the speech (with a verbatim quote). visual_estimate: judged from frames that show it.
# suggested: a typical amount anchored to something stated, not shown or said. missing: unknown.
QuantityStatus = Literal["stated", "visual_estimate", "suggested", "missing"]
Alignment = Literal["confirmed", "speech_only", "visual_only", "conflict"]


class TranscriptWord(BaseModel):
    text: str
    start: float
    end: float


class TranscriptSegment(BaseModel):
    start: float
    end: float
    text: str  # original-language text, never altered
    confidence: Optional[float] = None
    words: List[TranscriptWord] = Field(default_factory=list)


class FrameObservation(ModelOutput):
    frame_index: int
    timestamp_sec: float
    ingredients: List[str] = Field(default_factory=list)
    utensils: List[str] = Field(default_factory=list)
    action: Optional[str] = None
    description: str = ""
    confidence: Confidence = "low"
    uncertain: bool = False
    uncertainty_note: Optional[str] = None


class Ingredient(ModelOutput):
    name: str
    original_text: Optional[str] = None  # regional-language expression, kept as spoken
    quantity: Optional[str] = None
    unit: Optional[str] = None
    quantity_status: QuantityStatus = "missing"
    quantity_evidence: Optional[str] = None  # verbatim transcript quote supporting the quantity
    estimate_basis: Optional[str] = None  # why an estimated/suggested quantity was given
    estimate_frame_refs: List[int] = Field(default_factory=list)  # frames a visual estimate is based on
    needs_review: bool = False


class Step(ModelOutput):
    order: int
    instruction: str  # in the output language
    original_text: Optional[str] = None  # verbatim source-language speech
    original_language: Optional[str] = None
    start_sec: Optional[float] = None
    end_sec: Optional[float] = None
    visual_cue: Optional[str] = None
    frame_refs: List[int] = Field(default_factory=list)
    alignment: Alignment = "speech_only"
    uncertain: bool = False
    uncertainty_note: Optional[str] = None


class Recipe(ModelOutput):
    schema_version: int = 1
    title: str
    source_language: str
    output_language: str
    ingredients: List[Ingredient] = Field(default_factory=list)
    steps: List[Step] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
