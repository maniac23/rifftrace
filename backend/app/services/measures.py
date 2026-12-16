from __future__ import annotations

import math

from app.models.project import Measure, Note, TimeSignature


def measure_duration_beats(time_signature: TimeSignature) -> float:
    return time_signature.numerator * (4 / time_signature.denominator)


def derive_measures(notes: list[Note], time_signature: TimeSignature) -> list[Measure]:
    measure_beats = measure_duration_beats(time_signature)
    last_note_end = max(
        (note.startBeat + note.durationBeats for note in notes),
        default=0.0,
    )
    count = max(1, math.ceil((last_note_end - 1e-9) / measure_beats))
    return [
        Measure(
            index=index,
            startBeat=index * measure_beats,
            durationBeats=measure_beats,
        )
        for index in range(count)
    ]
