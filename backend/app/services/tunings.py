from __future__ import annotations

from app.models.project import Tuning, TuningString

_BUILTIN_DEFINITIONS: dict[str, tuple[str, list[int]]] = {
    "standard": ("Standard E", [40, 45, 50, 55, 59, 64]),
    "drop-d": ("Drop D", [38, 45, 50, 55, 59, 64]),
    "half-step-down": ("Half-step down", [39, 44, 49, 54, 58, 63]),
    "dadgad": ("DADGAD", [38, 45, 50, 55, 57, 62]),
    "open-g": ("Open G", [38, 43, 50, 55, 59, 62]),
}

BUILTIN_TUNING_IDS = tuple(_BUILTIN_DEFINITIONS)


def to_tuning_strings(open_pitches_low_to_high: list[int]) -> list[TuningString]:
    """Convert 6→1-ordered open pitches into canonical string entries."""
    return [
        TuningString(string=6 - index, openPitch=pitch)
        for index, pitch in enumerate(open_pitches_low_to_high)
    ]


def builtin_tuning(tuning_id: str) -> Tuning | None:
    definition = _BUILTIN_DEFINITIONS.get(tuning_id)
    if definition is None:
        return None
    name, open_pitches = definition
    return Tuning(id=tuning_id, name=name, strings=to_tuning_strings(open_pitches))


def default_tuning() -> Tuning:
    tuning = builtin_tuning("standard")
    assert tuning is not None
    return tuning


def all_tunings() -> dict[str, Tuning]:
    return {tuning_id: builtin_tuning(tuning_id) for tuning_id in BUILTIN_TUNING_IDS}  # type: ignore[misc]
