from __future__ import annotations

from app.models.project import Measure, Note, TimeSignature, Tuning
from app.services.fretboard import solve_positions
from app.services.measures import derive_measures


def derive_arrangement(
    notes: list[Note],
    tuning: Tuning,
    low_confidence_threshold: float,
    time_signature: TimeSignature,
) -> tuple[list[Note], list[Measure]]:
    solved_notes = solve_positions(notes, tuning, low_confidence_threshold)
    return solved_notes, derive_measures(solved_notes, time_signature)
