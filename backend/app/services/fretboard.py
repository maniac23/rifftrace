from __future__ import annotations

from collections.abc import Iterable

from app.models.project import FlagType, Note, Position, Tuning


def calculate_hand_span(candidate_fret: int, overlapping_frets: Iterable[int]) -> int:
    fretted = [fret for fret in (candidate_fret, *overlapping_frets) if fret > 0]
    return max(fretted) - min(fretted) if len(fretted) >= 2 else 0


def _overlaps(first: Note, second: Note) -> bool:
    return (
        first.startBeat < second.startBeat + second.durationBeats
        and second.startBeat < first.startBeat + first.durationBeats
    )


def _processing_key(note: Note) -> tuple[float, int, str]:
    return (note.startBeat, -note.pitch, note.id)


def is_low_confidence_note(note: Note, threshold: float) -> bool:
    return (
        note.source == "detected"
        and note.reviewStatus != "confirmed"
        and note.confidence is not None
        and note.confidence < threshold
    )


def solve_positions(
    notes: list[Note],
    tuning: Tuning,
    low_confidence_threshold: float,
) -> list[Note]:
    positions: list[Position | None] = [None] * len(notes)
    assigned: list[tuple[Note, Position]] = []
    overlap_indices: set[int] = set()
    out_of_range_indices: set[int] = set()

    locked_indices: list[int] = []
    unlocked_indices: list[int] = []
    for index, note in enumerate(notes):
        if note.position is not None and note.position.locked:
            locked_indices.append(index)
        else:
            unlocked_indices.append(index)
    locked_indices.sort(key=lambda index: _processing_key(notes[index]))
    unlocked_indices.sort(key=lambda index: _processing_key(notes[index]))

    for index in locked_indices:
        note = notes[index]
        assert note.position is not None
        position = note.position.model_copy(update={"locked": True})
        positions[index] = position
        if any(
            other_position.string == position.string and _overlaps(note, other_note)
            for other_note, other_position in assigned
        ):
            overlap_indices.add(index)
        assigned.append((note, position))

    for index in unlocked_indices:
        note = notes[index]
        candidates: list[tuple[int, int]] = []
        for entry in tuning.strings:
            fret = note.pitch - entry.openPitch
            if 0 <= fret <= 24:
                candidates.append((entry.string, fret))

        if not candidates:
            positions[index] = None
            out_of_range_indices.add(index)
            continue

        best_key: tuple[int, int, int, int] | None = None
        best_position: Position | None = None
        best_overlap_count = 0
        overlapping = [
            other_position for other_note, other_position in assigned if _overlaps(note, other_note)
        ]
        overlapping_frets = [position.fret for position in overlapping]
        for string_number, fret in candidates:
            overlap_count = sum(1 for position in overlapping if position.string == string_number)
            hand_span = calculate_hand_span(fret, overlapping_frets)
            cost = (overlap_count, fret, hand_span, string_number)
            if best_key is None or cost < best_key:
                best_key = cost
                best_position = Position(string=string_number, fret=fret, locked=False)
                best_overlap_count = overlap_count

        assert best_position is not None
        positions[index] = best_position
        if best_overlap_count > 0:
            overlap_indices.add(index)
        assigned.append((note, best_position))

    solved: list[Note] = []
    for index, note in enumerate(notes):
        flags: list[FlagType] = []
        if is_low_confidence_note(note, low_confidence_threshold):
            flags.append("low-confidence")
        if index in out_of_range_indices:
            flags.append("out-of-range")
        if index in overlap_indices:
            flags.append("string-overlap")
        solved.append(note.model_copy(update={"position": positions[index], "flags": flags}))
    return solved
