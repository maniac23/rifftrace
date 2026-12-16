from __future__ import annotations

from app.models.project import FlagType, Note, Position, Tuning


def _overlaps(first: Note, second: Note) -> bool:
    return (
        first.startBeat < second.startBeat + second.durationBeats
        and second.startBeat < first.startBeat + first.durationBeats
    )


def _processing_key(note: Note) -> tuple[float, int, str]:
    return (note.startBeat, -note.pitch, note.id)


def solve_positions(
    notes: list[Note],
    tuning: Tuning,
    low_confidence_threshold: float,
) -> list[Note]:
    positions: list[Position | None] = [None] * len(notes)
    assigned: list[tuple[Note, Position]] = []
    overlap_indices: set[int] = set()
    out_of_range_indices: set[int] = set()

    locked_indices = sorted(
        (
            index
            for index, note in enumerate(notes)
            if note.position is not None and note.position.locked
        ),
        key=lambda index: (_processing_key(notes[index]), index),
    )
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

    unlocked_indices = sorted(
        (
            index
            for index, note in enumerate(notes)
            if not (note.position is not None and note.position.locked)
        ),
        key=lambda index: (_processing_key(notes[index]), index),
    )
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
        for string_number, fret in candidates:
            overlap_count = 0
            fretted: list[int] = [fret] if fret > 0 else []
            for other_note, other_position in assigned:
                if not _overlaps(note, other_note):
                    continue
                if other_position.string == string_number:
                    overlap_count += 1
                if other_position.fret > 0:
                    fretted.append(other_position.fret)
            hand_span = max(fretted) - min(fretted) if len(fretted) >= 2 else 0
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
        if (
            note.source == "detected"
            and note.reviewStatus != "confirmed"
            and note.confidence is not None
            and note.confidence < low_confidence_threshold
        ):
            flags.append("low-confidence")
        if index in out_of_range_indices:
            flags.append("out-of-range")
        if index in overlap_indices:
            flags.append("string-overlap")
        solved.append(note.model_copy(update={"position": positions[index], "flags": flags}))
    return solved
