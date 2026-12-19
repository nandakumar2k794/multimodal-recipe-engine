"""Pydantic schemas shared by the model service, Lambdas and storage layer."""
from __future__ import annotations

from typing import List, Literal, Optional

from pydantic import BaseModel, Field

Confidence = Literal["low", "medium", "high"]
QuantityStatus = Literal["stated", "visual_estimate", "missing"]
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


class FrameObservation(BaseModel):
    frame_index: int
    timestamp_sec: float
    ingredients: List[str] = Field(default_factory=list)
    utensils: List[str] = Field(default_factory=list)
    action: Optional[str] = None
    description: str = ""
    confidence: Confidence = "low"
    uncertain: bool = False
    uncertainty_note: Optional[str] = None


class Ingredient(BaseModel):
    name: str
    original_text: Optional[str] = None  # regional-language expression, kept as spoken
    quantity: Optional[str] = None
    unit: Optional[str] = None
    quantity_status: QuantityStatus = "missing"
    quantity_evidence: Optional[str] = None  # verbatim transcript quote supporting the quantity
    needs_review: bool = False


class Step(BaseModel):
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


class Recipe(BaseModel):
    schema_version: int = 1
    title: str
    source_language: str
    output_language: str
    ingredients: List[Ingredient] = Field(default_factory=list)
    steps: List[Step] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
