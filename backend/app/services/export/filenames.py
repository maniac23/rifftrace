from __future__ import annotations

import re
import unicodedata

FALLBACK_FILENAME_STEM = "project"
MAX_FILENAME_STEM_LENGTH = 80
_UNSAFE_FILENAME_CHARS = re.compile(r'[<>:"/\\|?*\x00-\x1f\x7f]')
_WHITESPACE = re.compile(r"\s+")
_RESERVED_WINDOWS_NAMES = {
    "CON",
    "PRN",
    "AUX",
    "NUL",
    *(f"COM{index}" for index in range(1, 10)),
    *(f"LPT{index}" for index in range(1, 10)),
}


def export_filename(title: str, extension: str) -> str:
    normalized = unicodedata.normalize("NFKD", title)
    ascii_title = normalized.encode("ascii", "ignore").decode("ascii")
    cleaned = _UNSAFE_FILENAME_CHARS.sub(" ", ascii_title)
    cleaned = _WHITESPACE.sub(" ", cleaned)
    cleaned = cleaned.strip(" .")
    cleaned = cleaned[:MAX_FILENAME_STEM_LENGTH].strip(" .")
    if not cleaned:
        cleaned = FALLBACK_FILENAME_STEM
    if cleaned.split(".", 1)[0].upper() in _RESERVED_WINDOWS_NAMES:
        cleaned = f"_{cleaned}"
    return f"{cleaned}.{extension.lstrip('.')}"
