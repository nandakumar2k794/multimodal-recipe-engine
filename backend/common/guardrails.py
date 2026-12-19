"""Deterministic post-checks applied to model output. The model is never trusted to police itself."""
from __future__ import annotations

import re
from typing import Iterable, List

from schemas.recipe import Recipe, TranscriptSegment

_NON_WORD = re.compile(r"[^\w]+", re.UNICODE)


def normalize(text: str) -> str:
    return _NON_WORD.sub(" ", text.casefold()).strip()


def apply_guardrails(recipe: Recipe, segments: Iterable[TranscriptSegment], frame_indexes: Iterable[int]) -> Recipe:
    """Remove unsupported quantities and downgrade unsupported alignment claims.

    - A quantity marked "stated" must carry a verbatim quote that appears in the original transcript.
      Otherwise the quantity is removed and the ingredient flagged for review.
    - A quantity marked "visual_estimate" is kept but always flagged for review.
    - A quantity present with status "missing" is removed.
    - A step claiming "confirmed" alignment needs at least one valid frame reference.
    """
    seg_list = list(segments)
    transcript_norm = normalize(" ".join(s.text for s in seg_list))
    valid_frames = set(frame_indexes)
    warnings: List[str] = list(recipe.warnings)

    for ing in recipe.ingredients:
        has_quantity = ing.quantity not in (None, "")
        if not has_quantity:
            ing.quantity, ing.unit = None, None
            ing.quantity_status = "missing"
            ing.needs_review = True
            continue

        if ing.quantity_status == "stated":
            quote = normalize(ing.quantity_evidence or "")
            if not quote or quote not in transcript_norm:
                warnings.append(
                    f"Removed unsupported quantity for '{ing.name}': no matching quote in the transcript."
                )
                ing.quantity, ing.unit, ing.quantity_evidence = None, None, None
                ing.quantity_status = "missing"
                ing.needs_review = True
        elif ing.quantity_status == "visual_estimate":
            ing.needs_review = True
        else:  # status "missing" but a value was supplied
            warnings.append(f"Removed quantity for '{ing.name}': it was not marked as stated or estimated.")
            ing.quantity, ing.unit = None, None
            ing.needs_review = True

    lo = min((s.start for s in seg_list), default=None)
    hi = max((s.end for s in seg_list), default=None)

    for step in recipe.steps:
        # Times must lie inside the speech and be ordered; the model may not invent timestamps.
        if lo is not None and hi is not None:
            for attr in ("start_sec", "end_sec"):
                value = getattr(step, attr)
                if value is not None and not (lo <= value <= hi):
                    setattr(step, attr, min(max(value, lo), hi))
                    warnings.append(f"Step {step.order}: {attr} was outside the speech and was adjusted.")
        if step.start_sec is not None and step.end_sec is not None and step.start_sec > step.end_sec:
            step.start_sec, step.end_sec = step.end_sec, step.start_sec

        # Preserved speech must really be in the transcript.
        if step.original_text and normalize(step.original_text) not in transcript_norm:
            step.uncertain = True
            step.uncertainty_note = (step.uncertainty_note + " " if step.uncertainty_note else "") + \
                "The quoted original speech was not found verbatim in the transcript."
            warnings.append(f"Step {step.order}: original text does not match the transcript exactly.")

        step.frame_refs = [f for f in step.frame_refs if f in valid_frames]
        if step.alignment == "confirmed" and not step.frame_refs:
            step.alignment = "speech_only"
            step.uncertain = True
            step.uncertainty_note = step.uncertainty_note or "No visual evidence was linked to this step."
        if step.alignment == "conflict":
            step.uncertain = True

    recipe.warnings = warnings
    return recipe
