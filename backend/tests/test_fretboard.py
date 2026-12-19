from __future__ import annotations

from app.models.project import Note, Position, Tuning, TuningString
from app.services.analysis_pipeline import SolverConfig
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


def test_assignment_keeps_open_strings_bounds_and_smooth_hand_movement():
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
    # The global solver places pitch 69 at the top of string 5, close to the
    # next note at fret 24, instead of absorbing a 19-fret hand jump.
    assert by_id["fifth"].position == Position(string=5, fret=24, locked=False)
    assert by_id["top-boundary"].position == Position(string=1, fret=24, locked=False)
    assert by_id["below-range"].position is None
    assert by_id["below-range"].flags == ["out-of-range"]
    assert by_id["above-range"].position is None
    assert by_id["above-range"].flags == ["out-of-range"]
    assert by_id["lowest-open"].position == Position(string=6, fret=0, locked=False)

    isolated = solve_positions([_note("fifth-only", 69, 0.0)], default_tuning(), 0.5)
    assert isolated[0].position == Position(string=1, fret=5, locked=False)

    unison_solved = solve_positions([_note("tie", 42, 0.0)], _unison_tuning(), 0.5)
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
        "late": [],
    }
    assert {note.id: note.durationBeats for note in later_start} == {
        "early": 0.5,
        "late": 1.0,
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


def _unison_tuning() -> Tuning:
    return Tuning(
        id="unison",
        name="Unison",
        strings=[TuningString(string=number, openPitch=40) for number in range(1, 7)],
    )


def _two_zone_tuning() -> Tuning:
    return Tuning(
        id="zones",
        name="Zones",
        strings=[
            TuningString(string=1, openPitch=59),
            TuningString(string=2, openPitch=60),
            *[TuningString(string=number, openPitch=0) for number in range(3, 7)],
        ],
    )


def test_first_fretted_note_has_no_initial_anchor_movement_cost():
    tuning = Tuning(
        id="inverted",
        name="Inverted",
        strings=[
            TuningString(string=1, openPitch=50),
            TuningString(string=2, openPitch=59),
            *[TuningString(string=number, openPitch=0) for number in range(3, 7)],
        ],
    )
    solved = solve_positions(
        [_note("first", 60, 0.0)],
        tuning,
        0.5,
        solver_config=SolverConfig(zoneWeight=0),
    )
    assert solved[0].position == Position(string=1, fret=10, locked=False)


def test_fret_movement_cost_matches_default_weight():
    anchor = _note("anchor", 64, 0.0, position=Position(string=2, fret=5, locked=True))
    following = _note("following", 69, 1.0)

    default = solve_positions([anchor, following], default_tuning(), 0.5)
    assert default[1].position == Position(string=1, fret=5, locked=False)

    cheaper_movement = solve_positions(
        [anchor, following],
        default_tuning(),
        0.5,
        solver_config=SolverConfig(fretWeight=0.049),
    )
    assert cheaper_movement[1].position == Position(string=2, fret=10, locked=False)

    boundary = solve_positions(
        [anchor, following],
        default_tuning(),
        0.5,
        solver_config=SolverConfig(fretWeight=0.05),
    )
    assert boundary[1].position == Position(string=1, fret=5, locked=False)


def test_string_jump_cost_matches_default_weight_and_open_strings_leave_anchor():
    anchor = _note("anchor", 64, 0.0, position=Position(string=2, fret=5, locked=True))
    following = _note("following", 70, 1.0)

    at_tie = solve_positions(
        [anchor, following],
        default_tuning(),
        0.5,
        solver_config=SolverConfig(fretWeight=0),
    )
    assert at_tie[1].position == Position(string=1, fret=6, locked=False)

    more_expensive_jump = solve_positions(
        [anchor, following],
        default_tuning(),
        0.5,
        solver_config=SolverConfig(fretWeight=0, stringWeight=0.51),
    )
    assert more_expensive_jump[1].position == Position(string=2, fret=11, locked=False)

    pedal = solve_positions(
        [
            _note("fretted", 69, 0.0),
            _note("open", 64, 1.0),
            _note("after-open", 61, 2.0),
        ],
        default_tuning(),
        0.5,
    )
    assert pedal[0].position == Position(string=1, fret=5, locked=False)
    assert pedal[1].position == Position(string=1, fret=0, locked=False)
    assert pedal[2].position == Position(string=3, fret=6, locked=False)
    assert [note.flags for note in pedal] == [[], [], []]


def test_preferred_zone_is_free_through_fret_nine_and_charges_above():
    tuning = _two_zone_tuning()
    note = _note("note", 69, 0.0)
    assert solve_positions([note], tuning, 0.5)[0].position == Position(
        string=2,
        fret=9,
        locked=False,
    )
    free_zone = solve_positions(
        [note],
        tuning,
        0.5,
        solver_config=SolverConfig(zoneWeight=0),
    )
    assert free_zone[0].position == Position(string=1, fret=10, locked=False)

    anchor = _note("anchor", 79, 0.0, position=Position(string=2, fret=20, locked=True))
    following = _note("following", 80, 1.0)
    default = solve_positions(
        [anchor, following],
        default_tuning(),
        0.5,
        solver_config=SolverConfig(fretWeight=0),
    )
    assert default[1].position == Position(string=1, fret=16, locked=False)

    cheaper_high_frets = solve_positions(
        [anchor, following],
        default_tuning(),
        0.5,
        solver_config=SolverConfig(fretWeight=0, zoneWeight=0.09),
    )
    assert cheaper_high_frets[1].position == Position(string=2, fret=21, locked=False)

    boundary = solve_positions(
        [anchor, following],
        default_tuning(),
        0.5,
        solver_config=SolverConfig(fretWeight=0, zoneWeight=0.1),
    )
    assert boundary[1].position == Position(string=1, fret=16, locked=False)


def test_hand_span_soft_penalty_reshapes_chords_without_dropping_notes():
    chord = [_note("low", 46, 0.0), _note("high", 70, 0.0)]
    coherent = solve_positions(chord, default_tuning(), 0.5)
    assert coherent[0].position == Position(string=6, fret=6, locked=False)
    assert coherent[1].position == Position(string=1, fret=6, locked=False)
    assert [note.flags for note in coherent] == [[], []]

    no_span_cost = solve_positions(
        chord,
        default_tuning(),
        0.5,
        solver_config=SolverConfig(spanWeight=0),
    )
    assert no_span_cost[0].position == Position(string=5, fret=1, locked=False)
    assert no_span_cost[1].position == Position(string=1, fret=6, locked=False)

    relaxed_limit = solve_positions(
        chord,
        default_tuning(),
        0.5,
        solver_config=SolverConfig(handSpanLimit=5),
    )
    assert relaxed_limit[0].position == Position(string=5, fret=1, locked=False)
    assert relaxed_limit[1].position == Position(string=1, fret=6, locked=False)

    wide = [_note("low-wide", 41, 0.0), _note("high-wide", 50, 0.0)]
    for config in (
        SolverConfig(),
        SolverConfig(spanWeight=1000),
    ):
        solved = solve_positions(wide, _unison_tuning(), 0.5, solver_config=config)
        assert [note.position for note in solved] == [
            Position(string=2, fret=1, locked=False),
            Position(string=1, fret=10, locked=False),
        ]
        assert [note.flags for note in solved] == [[], []]


def test_zigzag_reversal_penalty_threshold_prefers_smooth_direction():
    notes = [
        _note("a", 63, 0.0),
        _note("b", 46, 1.0),
        _note("c", 71, 2.0),
    ]
    default = solve_positions(notes, default_tuning(), 0.5)
    assert [note.position for note in default] == [
        Position(string=2, fret=4, locked=False),
        Position(string=6, fret=6, locked=False),
        Position(string=1, fret=7, locked=False),
    ]

    for penalty in (0.0, 0.49):
        cheaper = solve_positions(
            notes,
            default_tuning(),
            0.5,
            solver_config=SolverConfig(zigzagWeight=penalty),
        )
        assert [note.position for note in cheaper] == [
            Position(string=3, fret=8, locked=False),
            Position(string=6, fret=6, locked=False),
            Position(string=1, fret=7, locked=False),
        ]

    boundary = solve_positions(
        notes,
        default_tuning(),
        0.5,
        solver_config=SolverConfig(zigzagWeight=0.5),
    )
    assert [note.position for note in boundary] == [note.position for note in default]


def test_onset_window_groups_chords_and_converts_milliseconds_with_tempo():
    within_window = [
        _note("low", 46, 0.0),
        _note("high", 54, 0.05),
    ]
    grouped = solve_positions(within_window, default_tuning(), 0.5, tempo_bpm=120.0)
    assert [note.position for note in grouped] == [
        Position(string=5, fret=1, locked=False),
        Position(string=4, fret=4, locked=False),
    ]

    slower_tempo = solve_positions(within_window, default_tuning(), 0.5, tempo_bpm=60.0)
    assert [note.position for note in slower_tempo] == [
        Position(string=6, fret=6, locked=False),
        Position(string=4, fret=4, locked=False),
    ]

    outside_window = [
        _note("low", 46, 0.0),
        _note("high", 54, 0.07),
    ]
    sequential = solve_positions(outside_window, default_tuning(), 0.5, tempo_bpm=120.0)
    assert [note.position for note in sequential] == [
        Position(string=6, fret=6, locked=False),
        Position(string=4, fret=4, locked=False),
    ]

    exact_boundary = [
        _note("low", 46, 0.0),
        _note("high", 54, 0.06),
    ]
    assert solve_positions(exact_boundary, default_tuning(), 0.5, tempo_bpm=120.0)[
        0
    ].position == Position(string=5, fret=1, locked=False)


def test_active_notes_keep_strings_exclusive_across_overlapping_onsets():
    solved = solve_positions(
        [
            _note("sustained", 64, 0.0, duration=2.0),
            _note("next", 64, 1.0),
        ],
        default_tuning(),
        0.5,
    )
    assert solved[0].position == Position(string=1, fret=0, locked=False)
    assert solved[0].durationBeats == 1.0
    assert solved[1].position == Position(string=1, fret=0, locked=False)
    assert solved[1].durationBeats == 1.0
    assert [note.flags for note in solved] == [[], []]


def test_locked_positions_are_authoritative_anchors_for_unlocked_notes():
    future_lock = [
        _note("early", 64, 0.0, duration=2.0),
        _note(
            "later",
            64,
            1.0,
            position=Position(string=1, fret=0, locked=True),
        ),
    ]
    solved = solve_positions(future_lock, default_tuning(), 0.5)
    assert solved[0].position == Position(string=1, fret=0, locked=False)
    assert solved[0].durationBeats == 1.0
    assert solved[0].flags == []
    assert solved[1].position == Position(string=1, fret=0, locked=True)
    assert solved[1].durationBeats == 1.0
    assert solved[1].flags == []

    same_onset = solve_positions(
        [
            _note(
                "locked",
                64,
                0.0,
                position=Position(string=1, fret=0, locked=True),
            ),
            _note("unlocked", 64, 0.0),
        ],
        default_tuning(),
        0.5,
    )
    assert same_onset[0].position == Position(string=1, fret=0, locked=True)
    assert same_onset[0].flags == []
    assert same_onset[1].position == Position(string=2, fret=5, locked=False)
    assert same_onset[1].flags == []

    unavoidable_conflict = solve_positions(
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
    assert unavoidable_conflict[0].position == Position(string=6, fret=0, locked=True)
    assert unavoidable_conflict[0].flags == []
    assert unavoidable_conflict[1].position == Position(string=6, fret=1, locked=False)
    assert unavoidable_conflict[1].flags == ["string-overlap"]


def test_unplayable_notes_remain_unpositioned_and_do_not_disturb_the_anchor():
    notes = [
        _note("before", 69, 0.0),
        _note("unplayable", 20, 1.0, confidence=0.2),
        _note("after", 61, 2.0),
    ]
    solved = solve_positions(notes, default_tuning(), 0.5)
    assert solved[0].position == Position(string=1, fret=5, locked=False)
    assert solved[1].position is None
    assert solved[1].flags == ["low-confidence", "out-of-range"]
    assert solved[2].position == Position(string=3, fret=6, locked=False)

    capped = solve_positions(
        [_note("high", 80, 0.0)],
        default_tuning(),
        0.5,
        solver_config=SolverConfig(maxFret=12),
    )
    assert capped[0].position is None
    assert capped[0].flags == ["out-of-range"]


def test_tie_breaking_uses_canonical_order_and_ascending_position_tuple():
    tuning = _unison_tuning()
    single = solve_positions([_note("single", 45, 0.0)], tuning, 0.5)
    assert single[0].position == Position(string=1, fret=5, locked=False)

    chord = solve_positions(
        [_note("lower", 45, 0.0), _note("higher", 46, 0.0)],
        tuning,
        0.5,
    )
    assert chord[0].position == Position(string=2, fret=5, locked=False)
    assert chord[1].position == Position(string=1, fret=6, locked=False)

    ids = solve_positions(
        [_note("b", 45, 0.0), _note("a", 45, 0.0)],
        tuning,
        0.5,
    )
    by_id = {note.id: note for note in ids}
    assert by_id["a"].position == Position(string=1, fret=5, locked=False)
    assert by_id["b"].position == Position(string=2, fret=5, locked=False)


def test_repeated_solves_are_deterministic_and_input_order_is_preserved():
    notes = [
        _note("sustain", 64, 0.0, duration=2.0),
        _note("locked", 64, 1.0, position=Position(string=2, fret=5, locked=True)),
        _note("voice", 70, 1.02),
        _note("outside", 20, 3.0),
        _note("bend", 63, 4.0),
        _note("tail", 46, 5.0),
    ]
    baseline = solve_positions(notes, default_tuning(), 0.5)
    baseline_dump = {note.id: note.model_dump() for note in baseline}
    for _ in range(3):
        repeated = solve_positions(notes, default_tuning(), 0.5)
        assert [note.id for note in repeated] == [note.id for note in notes]
        assert {note.id: note.model_dump() for note in repeated} == baseline_dump

    reversed_notes = list(reversed(notes))
    reversed_solved = solve_positions(reversed_notes, default_tuning(), 0.5)
    assert [note.id for note in reversed_solved] == [note.id for note in reversed_notes]
    assert {note.id: note.model_dump() for note in reversed_solved} == baseline_dump
