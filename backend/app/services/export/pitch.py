from __future__ import annotations

_SHARP_SPELLINGS: tuple[tuple[str, int], ...] = (
    ("C", 0),
    ("C", 1),
    ("D", 0),
    ("D", 1),
    ("E", 0),
    ("F", 0),
    ("F", 1),
    ("G", 0),
    ("G", 1),
    ("A", 0),
    ("A", 1),
    ("B", 0),
)


def midi_to_note_name(pitch: int) -> str:
    value = round(pitch)
    step, alter = _SHARP_SPELLINGS[((value % 12) + 12) % 12]
    accidental = "#" if alter else ""
    return f"{step}{accidental}{value // 12 - 1}"


def musicxml_pitch_parts(pitch: int) -> tuple[str, int, int]:
    """Return MusicXML (step, alter, octave) using sharp spellings."""
    step, alter = _SHARP_SPELLINGS[pitch % 12]
    return step, alter, pitch // 12 - 1
