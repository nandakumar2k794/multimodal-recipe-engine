"""Language registry. Adding a language means adding one entry here."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict


@dataclass(frozen=True)
class Language:
    code: str  # app-level code
    name: str
    transcribe_code: str  # Amazon Transcribe language code (verify availability per region)


LANGUAGES: Dict[str, Language] = {
    l.code: l
    for l in (
        Language("en", "English", "en-US"),
        Language("hi", "Hindi", "hi-IN"),
        Language("ta", "Tamil", "ta-IN"),
        Language("te", "Telugu", "te-IN"),
        Language("ml", "Malayalam", "ml-IN"),
    )
}


def get_language(code: str) -> Language:
    try:
        return LANGUAGES[code]
    except KeyError:
        raise ValueError(f"Unsupported language '{code}'. Supported: {', '.join(LANGUAGES)}")
