import os
from pathlib import Path

LANGUAGES = {
    "de": "German",
    "en": "English",
    "es": "Spanish",
    "fi": "Finnish",
    "fr": "French",
    "it": "Italian",
    "nl": "Dutch",
    "pl": "Polish",
    "pt": "Portuguese",
    "sv": "Swedish",
}


def speech_language() -> str:
    language = os.environ.get("TUTOR_LANGUAGE", "").strip().lower() or "en"
    if language not in LANGUAGES:
        raise ValueError(f"TUTOR_LANGUAGE must be one of {', '.join(LANGUAGES)}.")
    return language


def phonon_directory(root: Path, language: str) -> Path:
    directory = root / language
    if language == "pl" and not directory.exists() and (root / "config.json").is_file():
        return root
    return directory
