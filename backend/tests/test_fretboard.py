from __future__ import annotations

from app.models.project import Note, Position, Tuning, TuningString
from app.services.fretboard import calculate_hand_span, solve_positions
from app.services.tunings import default_tuning


def _note(
    note_id: str,
    pitch: int,
    start: float,
    duration: float = 1.0,
    *,
    confidence: float | None = 0.9,
    source: str = "detected",
    review: str = "unreviewed",
    edited: bool = False,
    position: Position | None = None,
    flags: list[str] | None = None,
) -> Note:
    return Note(
        id=note_id,
        pitch=pitch,
        startBeat=start,
        durationBeats=duration,
        velocity=100,
        confidence=confidence,
        source=source,
        reviewStatus=review,
        editedByUser=edited,
        position=position,
        flags=flags or [],
    )


def test_assignment_prefers_open_strings_lower_frets_and_lower_string_numbers():
    unison = Tuning(
        id="custom",
        name="Unison",
        strings=[TuningString(string=number, openPitch=40) for number in range(1, 7)],
    )
    notes = [
        _note("open", 64, 0.0),
        _note("fifth", 69, 1.0),
        _note("top-boundary", 88, 2.0),
        _note("below-range", 39, 3.0),
        _note("above-range", 89, 4.0),
        _note("lowest-open", 40, 5.06),
    ]

    solved = solve_positions(notes, default_tuning(), 0.5)
    by_id = {note.id: note for note in solved}

    assert len(solved) == len(notes)
    assert by_id["open"].position == Position(string=1, fret=0, locked=False)
    assert by_id["fifth"].position == Position(string=1, fret=5, locked=False)
    assert by_id["top-boundary"].position == Position(string=1, fret=24, locked=False)
    assert by_id["below-range"].position is None
    assert by_id["below-range"].flags == ["out-of-range"]
    assert by_id["above-range"].position is None
    assert by_id["above-range"].flags == ["out-of-range"]
    assert by_id["lowest-open"].position == Position(string=6, fret=0, locked=False)

    unison_solved = solve_positions([_note("tie", 42, 0.0)], unison, 0.5)
    assert unison_solved[0].position == Position(string=1, fret=2, locked=False)


def test_overlap_count_precedes_fret_and_marks_only_the_later_conflicting_note():
    notes = [
        _note("first", 64, 0.0),
        _note("second", 64, 0.0),
    ]

    solved = solve_positions(notes, default_tuning(), 0.5)

    assert solved[0].position == Position(string=1, fret=0, locked=False)
    assert solved[0].flags == []
    assert solved[1].position == Position(string=2, fret=5, locked=False)
    assert solved[1].flags == []

    unavoidable = solve_positions(
        [_note("higher", 41, 0.0), _note("lower", 40, 0.0)],
        default_tuning(),
        0.5,
    )
    assert unavoidable[0].position == Position(string=6, fret=1, locked=False)
    assert unavoidable[0].flags == []
    assert unavoidable[1].position == Position(string=6, fret=0, locked=False)
    assert unavoidable[1].flags == ["string-overlap"]

    touching = solve_positions(
        [_note("held", 40, 0.0, 1.0), _note("touching", 41, 1.0, 1.0)],
        default_tuning(),
        0.5,
    )
    assert [note.flags for note in touching] == [[], []]


def test_hand_span_accounts_for_fretted_positions_and_excludes_open_strings():
    assert calculate_hand_span(7, []) == 0
    assert calculate_hand_span(0, [5]) == 0
    assert calculate_hand_span(7, [0]) == 0
    assert calculate_hand_span(0, []) == 0
    assert calculate_hand_span(7, [2]) == 5
    assert calculate_hand_span(5, [2, 12, 0]) == 10


def test_ordering_uses_start_then_pitch_descending_then_id_ascending():
    same_start = solve_positions(
        [_note("z", 40, 0.0), _note("a", 41, 0.0)],
        default_tuning(),
        0.5,
    )
    assert {note.id: note.flags for note in same_start} == {
        "a": [],
        "z": ["string-overlap"],
    }
    assert {note.id: note.position for note in same_start} == {
        "a": Position(string=6, fret=1, locked=False),
        "z": Position(string=6, fret=0, locked=False),
    }

    same_pitch = solve_positions(
        [_note("b", 40, 0.0), _note("a", 40, 0.0)],
        default_tuning(),
        0.5,
    )
    assert {note.id: note.flags for note in same_pitch} == {
        "a": [],
        "b": ["string-overlap"],
    }

    later_start = solve_positions(
        [_note("late", 41, 0.5), _note("early", 40, 0.0)],
        default_tuning(),
        0.5,
    )
    assert {note.id: note.flags for note in later_start} == {
        "early": [],
        "late": ["string-overlap"],
    }


def test_locked_notes_keep_positions_and_later_locked_conflicts_keep_their_locks():
    locked_existing = _note(
        "locked",
        64,
        0.0,
        position=Position(string=2, fret=5, locked=True),
    )
    unlocked_overlap = _note("unlocked", 69, 0.0)

    solved = solve_positions([locked_existing, unlocked_overlap], default_tuning(), 0.5)
    by_id = {note.id: note for note in solved}
    assert by_id["locked"].position == Position(string=2, fret=5, locked=True)
    assert by_id["locked"].flags == []
    assert by_id["unlocked"].position == Position(string=1, fret=5, locked=False)
    assert by_id["unlocked"].flags == []

    locked_first = _note(
        "a",
        64,
        0.0,
        position=Position(string=2, fret=5, locked=True),
    )
    locked_second = _note(
        "b",
        65,
        0.0,
        position=Position(string=2, fret=6, locked=True),
    )
    conflict = solve_positions([locked_first, locked_second], default_tuning(), 0.5)
    conflict_by_id = {note.id: note for note in conflict}
    assert conflict_by_id["a"].position == Position(string=2, fret=5, locked=True)
    assert conflict_by_id["a"].flags == ["string-overlap"]
    assert conflict_by_id["b"].position == Position(string=2, fret=6, locked=True)
    assert conflict_by_id["b"].flags == []

    locked_touching = solve_positions(
        [
            _note(
                "one",
                64,
                0.0,
                position=Position(string=1, fret=0, locked=True),
            ),
            _note(
                "two",
                64,
                1.0,
                position=Position(string=1, fret=0, locked=True),
            ),
        ],
        default_tuning(),
        0.5,
    )
    assert [note.flags for note in locked_touching] == [[], []]

    locked_and_unavoidable = solve_positions(
        [
            _note(
                "locked-low",
                40,
                0.0,
                position=Position(string=6, fret=0, locked=True),
            ),
            _note("unlocked-low", 41, 0.0),
        ],
        default_tuning(),
        0.5,
    )
    by_id = {note.id: note for note in locked_and_unavoidable}
    assert by_id["locked-low"].position == Position(string=6, fret=0, locked=True)
    assert by_id["locked-low"].flags == []
    assert by_id["unlocked-low"].position == Position(string=6, fret=1, locked=False)
    assert by_id["unlocked-low"].flags == ["string-overlap"]


def test_low_confidence_is_derived_only_for_unreviewed_detected_notes_below_threshold():
    notes = [
        _note("below", 64, 0.0, confidence=0.49),
        _note("equal", 64, 1.0, confidence=0.5),
        _note("above", 64, 2.0, confidence=0.51),
        _note("confirmed", 64, 3.0, confidence=0.1, review="confirmed"),
        _note("user", 64, 4.0, confidence=0.1, source="user"),
        _note("no-confidence", 64, 5.0, confidence=None),
        _note("out-of-range-low", 20, 6.851, confidence=20 / 100),
    ]

    solved = solve_positions(notes, default_tuning(), 0.5)
    flags = {note.id: note.flags for note in solved}
    assert flags["below"] == ["low-confidence"]
    assert flags["equal"] == []
    assert flags["above"] == []
    assert flags["confirmed"] == []
    assert flags["user"] == []
    assert flags["no-confidence"] == []
    assert flags["out-of-range-low"] == ["low-confidence", "out-of-range"]

    stricter = solve_positions([_note("edge", 64, 0.0, confidence=0.69)], default_tuning(), 0.7)
    assert stricter[0].flags == ["low-confidence"]


def test_flags_are_rebuilt_for_every_solve_and_input_order_is_preserved():
    notes = [
        _note("a", 69, 0.0, flags=["out-of-range", "string-overlap"]),
        _note("b", 20, 1.0, flags=["low-confidence"]),
        _note("c", 64, 2.0, confidence=0.2),
    ]

    first = solve_positions(notes, default_tuning(), 0.5)
    second = solve_positions(notes, default_tuning(), 0.5)

    assert [note.id for note in first] == ["a", "b", "c"]
    assert [note.flags for note in first] == [[], ["out-of-range"], ["low-confidence"]]
    assert first[0].position == Position(string=1, fret=5, locked=False)
    assert first[1].position is None
    assert [note.model_dump() for note in first] == [note.model_dump() for note in second]
