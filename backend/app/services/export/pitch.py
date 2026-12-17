from __future__ import annotations

SHARP_NOTE_NAMES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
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
    name = SHARP_NOTE_NAMES[((value % 12) + 12) % 12]
    return f"{name}{value // 12 - 1}"


def musicxml_pitch_parts(pitch: int) -> tuple[str, int, int]:
    """Return MusicXML (step, alter, octave) using sharp spellings."""
    step, alter = _SHARP_SPELLINGS[pitch % 12]
    return step, alter, pitch // 12 - 1
