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
    transcript_norm = normalize(" ".join(s.text for s in segments))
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

    for step in recipe.steps:
        step.frame_refs = [f for f in step.frame_refs if f in valid_frames]
        if step.alignment == "confirmed" and not step.frame_refs:
            step.alignment = "speech_only"
            step.uncertain = True
            step.uncertainty_note = step.uncertainty_note or "No visual evidence was linked to this step."
        if step.alignment == "conflict":
            step.uncertain = True

    recipe.warnings = warnings
    return recipe
