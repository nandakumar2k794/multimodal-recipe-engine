"""Deterministic post-checks applied to model output. The model is never trusted to police itself."""
from __future__ import annotations

import re
import unicodedata
from typing import Iterable, List

from schemas.recipe import Ingredient, Recipe, TranscriptSegment

def normalize(text: str) -> str:
    """Casefold, unify Unicode forms, and drop punctuation/symbols/spacing differences only.

    Letters, combining marks (Indic vowel signs such as the Devanagari "ी") and digits are all kept.
    A plain `\\w` filter would turn vowel signs into spaces and make different words compare equal.
    """
    text = unicodedata.normalize("NFC", text).casefold()
    kept = [ch if unicodedata.category(ch)[0] in ("L", "M", "N") else " " for ch in text]
    return " ".join("".join(kept).split())


_CURRENCY = re.compile(r"₹|\brs\b\.?|rupee|rupay|रुपय|रुपए|रूपय|dollar|\$|€|£", re.IGNORECASE)
_BASE_UNITS = {  # grams / millilitres
    "g": 1, "gm": 1, "gram": 1, "grams": 1, "gms": 1, "kg": 1000, "kgs": 1000, "kilo": 1000, "kilos": 1000,
    "kilogram": 1000, "kilograms": 1000, "ml": 1, "l": 1000, "litre": 1000, "litres": 1000, "liter": 1000, "liters": 1000,
}
MAX_PLAUSIBLE_BASE_AMOUNT = 25_000  # 25 kg or 25 l of a single ingredient is not a home-cooking quantity
_NUMBER = re.compile(r"\d+(?:[.,]\d+)?(?:\s*/\s*\d+)?")


def _to_float(text: str) -> float | None:
    match = _NUMBER.search(text)
    if not match:
        return None
    raw = match.group().replace(" ", "")
    try:
        if "/" in raw:
            top, bottom = raw.split("/", 1)
            return float(top.replace(",", ".")) / float(bottom)
        return float(raw.replace(",", "."))
    except (ValueError, ZeroDivisionError):
        return None


def _implausible_reason(ing: Ingredient) -> str | None:
    """Why a stated or estimated quantity cannot be right, or None if it looks usable."""
    blob = " ".join(filter(None, [ing.quantity, ing.unit, ing.quantity_evidence]))
    if _CURRENCY.search(blob):
        return "it looks like a price, not an amount"
    amount = _to_float(ing.quantity or "")
    factor = _BASE_UNITS.get((ing.unit or "").strip().lower().rstrip("."))
    if amount is not None and factor is not None and amount * factor > MAX_PLAUSIBLE_BASE_AMOUNT:
        return "the amount is implausibly large, which usually means a speech recognition error"
    return None


def check_ingredient(ing: Ingredient, transcript_norm: str, valid_frames: set, warnings: List[str]) -> None:
    """Validate one ingredient's quantity in place, appending a warning for anything removed."""
    has_quantity = ing.quantity not in (None, "")
    if not has_quantity:
        ing.quantity, ing.unit = None, None
        ing.quantity_status = "missing"
        ing.needs_review = True
        return

    reason = _implausible_reason(ing)
    if reason:
        said = f" (transcript: “{ing.quantity_evidence}”)" if ing.quantity_evidence else ""
        warnings.append(f"Removed quantity for '{ing.name}': {reason}{said}.")
        ing.quantity, ing.unit, ing.quantity_evidence = None, None, None
        ing.estimate_basis, ing.estimate_frame_refs = None, []
        ing.quantity_status = "missing"
        ing.needs_review = True
        return

    if ing.quantity_status == "stated":
        quote = normalize(ing.quantity_evidence or "")
        if not quote or quote not in transcript_norm:
            warnings.append(
                f"Removed unsupported quantity for '{ing.name}': no matching quote in the transcript."
            )
            ing.quantity, ing.unit, ing.quantity_evidence = None, None, None
            ing.quantity_status = "missing"
            ing.needs_review = True
        elif not re.search(r"\d", ing.quantity or ""):
            # Said in speech but not a number (for example "pav bhar"): keep it, but never present it as clean.
            ing.needs_review = True
            warnings.append(
                f"Check the amount for '{ing.name}': “{' '.join(filter(None, [ing.quantity, ing.unit]))}” is not a number."
            )
    elif ing.quantity_status == "visual_estimate":
        # An estimate from the video must point at frames that exist and explain what was seen.
        ing.estimate_frame_refs = [f for f in ing.estimate_frame_refs if f in valid_frames]
        if not ing.estimate_frame_refs or not (ing.estimate_basis or "").strip():
            warnings.append(
                f"Removed estimated quantity for '{ing.name}': it did not cite frames showing the ingredient."
            )
            ing.quantity, ing.unit, ing.estimate_basis, ing.estimate_frame_refs = None, None, None, []
            ing.quantity_status = "missing"
        ing.needs_review = True
    elif ing.quantity_status == "suggested":
        # A suggestion is only allowed with an explanation of what it is based on.
        if not (ing.estimate_basis or "").strip():
            warnings.append(f"Removed suggested quantity for '{ing.name}': no basis was given.")
            ing.quantity, ing.unit, ing.estimate_basis = None, None, None
            ing.quantity_status = "missing"
        ing.estimate_frame_refs = []
        ing.needs_review = True
    else:  # status "missing" but a value was supplied
        warnings.append(f"Removed quantity for '{ing.name}': it was not marked as stated or estimated.")
        ing.quantity, ing.unit = None, None
        ing.needs_review = True


def apply_guardrails(recipe: Recipe, segments: Iterable[TranscriptSegment], frame_indexes: Iterable[int]) -> Recipe:
    """Remove unsupported quantities and downgrade unsupported alignment claims.

    - A quantity marked "stated" must carry a verbatim quote that appears in the original transcript.
      Otherwise the quantity is removed and the ingredient flagged for review.
    - A quantity marked "visual_estimate" must cite existing frames and a basis, and is always flagged for review.
    - A quantity marked "suggested" must carry a basis and is always flagged for review.
    - A quantity present with status "missing" is removed.
    - A step claiming "confirmed" alignment needs at least one valid frame reference.
    """
    seg_list = list(segments)
    transcript_norm = normalize(" ".join(s.text for s in seg_list))
    valid_frames = set(frame_indexes)
    warnings: List[str] = list(recipe.warnings)

    for ing in recipe.ingredients:
        check_ingredient(ing, transcript_norm, valid_frames, warnings)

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
