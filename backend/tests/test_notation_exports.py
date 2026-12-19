from __future__ import annotations

import xml.etree.ElementTree as ET

import pytest
from fastapi.testclient import TestClient

from app.models.project import (
    AnalysisSettings,
    AudioMetadata,
    BendCurve,
    BendPoint,
    Measure,
    Note,
    Position,
    Project,
    QuantizationSettings,
    Tempo,
    TimeSignature,
    Tuning,
    TuningString,
)
from app.services.export import export_ascii_tab, export_musicxml
from app.services.projection import (
    build_notation_projection,
    decompose_units,
    round_beat_to_notation_grid,
)

STANDARD_TUNING = Tuning(
    id="standard",
    name="Standard",
    strings=[
        TuningString(string=6, openPitch=40),
        TuningString(string=5, openPitch=45),
        TuningString(string=4, openPitch=50),
        TuningString(string=3, openPitch=55),
        TuningString(string=2, openPitch=59),
        TuningString(string=1, openPitch=64),
    ],
)


def _bend(points: list[tuple[float, float]]) -> BendCurve:
    return BendCurve(
        points=[BendPoint(offsetBeats=offset, semitones=semitones) for offset, semitones in points]
    )


def _note(
    note_id: str,
    pitch: int,
    start_beat: float,
    duration_beats: float,
    *,
    string: int | None = None,
    fret: int | None = None,
    flags: list[str] | None = None,
    bend: BendCurve | None = None,
) -> Note:
    position = (
        Position(string=string, fret=fret) if string is not None and fret is not None else None
    )
    return Note(
        id=note_id,
        pitch=pitch,
        startBeat=start_beat,
        durationBeats=duration_beats,
        velocity=100,
        confidence=0.9,
        source="detected",
        reviewStatus="unreviewed",
        editedByUser=False,
        position=position,
        bend=bend,
        flags=flags or [],
    )


def _project(
    notes: list[Note],
    *,
    measures: list[Measure] | None = None,
    time_signature: TimeSignature | None = None,
    bpm: float = 108,
    tuning: Tuning | None = None,
    quantization: QuantizationSettings | None = None,
    title: str = "Projection matrix",
) -> Project:
    return Project(
        id="proj_fixture",
        title=title,
        createdAt="2026-01-01T00:00:00.000Z",
        updatedAt="2026-01-01T00:00:00.000Z",
        audio=AudioMetadata(
            originalFilename="riff.wav",
            mimeType="audio/wav",
            durationSec=4.0,
        ),
        tempo=Tempo(bpm=bpm, source="manual", confidence=None),
        timeSignature=time_signature or TimeSignature(numerator=4, denominator=4),
        tuning=tuning or STANDARD_TUNING,
        quantization=quantization or QuantizationSettings(),
        analysis=AnalysisSettings(),
        measures=measures or [],
        notes=notes,
    )


def _matrix_project() -> Project:
    notes = [
        _note("tiny", 65, 0.0, 0.01, string=5, fret=0),
        _note("fractional", 62, 1 / 3, 1 / 6, string=3, fret=2),
        _note("chord_low", 64, 1.0, 1.0, string=2, fret=3),
        _note("chord_high", 67, 1.0, 1.0, string=1, fret=0),
        _note(
            "unpositioned",
            35,
            2.0,
            0.5,
            flags=["out-of-range"],
        ),
        _note("tie_across_bar", 60, 3.5, 1.5, string=4, fret=5),
    ]
    return _project(notes)


def _note_children(measure: ET.Element) -> list[ET.Element]:
    return measure.findall("note")


def test_projection_uses_active_grid_without_modifying_stored_notes() -> None:
    note = _note("fractional", 64, 0.65, 0.3, string=1, fret=0)

    eighth_project = _project(
        [note],
        quantization=QuantizationSettings(enabled=True, grid="1/8"),
    )
    eighth_projection = build_notation_projection(eighth_project)
    assert [(span.start_units, span.end_units) for span in eighth_projection.notes] == [(6, 12)]
    assert note.startBeat == 0.65
    assert note.durationBeats == 0.3

    for quantization in (
        QuantizationSettings(enabled=True, grid="1/16"),
        QuantizationSettings(enabled=False, grid="1/8"),
    ):
        project = _project([note], quantization=quantization)
        projection = build_notation_projection(project)
        assert [(span.start_units, span.end_units) for span in projection.notes] == [(9, 12)]
        assert project.quantization == quantization
        assert note.startBeat == 0.65
        assert note.durationBeats == 0.3


def test_musicxml_projects_fractional_timing_onto_active_grid() -> None:
    note = _note("fractional", 64, 0.65, 0.3, string=1, fret=0)

    def exported_notes(quantization: QuantizationSettings) -> list[ET.Element]:
        root = ET.fromstring(  # noqa: S314 - parsing our own deterministic export
            export_musicxml(_project([note], quantization=quantization))
        )
        return _note_children(root.find("part/measure"))  # type: ignore[arg-type]

    eighth_notes = exported_notes(QuantizationSettings(enabled=True, grid="1/8"))
    assert [
        (child.findtext("duration"), child.find("rest") is not None) for child in eighth_notes
    ] == [("6", True), ("6", False), ("36", True)]

    fallback_notes = exported_notes(QuantizationSettings(enabled=False, grid="1/8"))
    assert [
        (child.findtext("duration"), child.find("rest") is not None) for child in fallback_notes
    ] == [("9", True), ("3", False), ("36", True)]


def test_projection_rounds_splits_ties_chords_barlines_and_omitted_notes() -> None:
    assert round_beat_to_notation_grid(1 / 3, QuantizationSettings()) == 0.25
    assert decompose_units(7) == (6, 1)
    assert decompose_units(17) == (16, 1)

    projection = build_notation_projection(_matrix_project())

    assert projection.bar_units == 48
    assert projection.total_units == 96
    assert projection.measure_count == 2
    assert [note.id for note in projection.omitted_notes] == ["unpositioned"]

    first_measure, second_measure = projection.measures
    assert [
        (
            slice_.start_units,
            slice_.end_units,
            [span.note.id for span in slice_.active_notes],
        )
        for slice_ in first_measure.slices
    ] == [
        (0, 3, ["tiny"]),
        (3, 6, ["fractional"]),
        (6, 12, []),
        (12, 24, ["chord_high", "chord_low"]),
        (24, 30, ["unpositioned"]),
        (30, 42, []),
        (42, 48, ["tie_across_bar"]),
    ]
    assert [
        (
            slice_.start_units,
            slice_.end_units,
            [span.note.id for span in slice_.active_notes],
        )
        for slice_ in second_measure.slices
    ] == [
        (48, 60, ["tie_across_bar"]),
        (60, 96, []),
    ]


def test_musicxml_emits_well_formed_tab_with_ties_chords_tempo_tuning_and_unpositioned_notes() -> (
    None
):
    xml_bytes = export_musicxml(_matrix_project())
    root = ET.fromstring(xml_bytes)  # noqa: S314 - parsing our own deterministic export

    assert root.tag == "score-partwise"
    assert root.attrib["version"] == "4.0"
    assert root.findtext("work/work-title") == "Projection matrix"
    assert root.find("part-list/score-part").attrib["id"] == "P1"
    part = root.find("part")
    assert part is not None
    assert part.attrib["id"] == "P1"
    measures = part.findall("measure")
    assert [measure.attrib["number"] for measure in measures] == ["1", "2"]

    attributes = measures[0].find("attributes")
    assert attributes is not None
    assert attributes.findtext("divisions") == "12"
    assert attributes.findtext("time/beats") == "4"
    assert attributes.findtext("time/beat-type") == "4"
    assert attributes.findtext("clef/sign") == "TAB"
    assert attributes.findtext("clef/line") == "5"
    assert attributes.findtext("staff-details/staff-lines") == "6"
    tuning_lines = attributes.findall("staff-details/staff-tuning")
    assert [line.attrib["line"] for line in tuning_lines] == ["1", "2", "3", "4", "5", "6"]
    assert [
        (line.findtext("tuning-step"), line.findtext("tuning-octave")) for line in tuning_lines
    ] == [
        ("E", "2"),
        ("A", "2"),
        ("D", "3"),
        ("G", "3"),
        ("B", "3"),
        ("E", "4"),
    ]
    assert measures[0].findtext("direction/direction-type/metronome/per-minute") == "108"
    assert measures[0].find("direction/sound").attrib["tempo"] == "108"

    first_notes = _note_children(measures[0])
    # tiny, fractional, rest, chord high, chord low, unpositioned, rest, tie start
    assert len(first_notes) == 8
    assert first_notes[0].findtext("pitch/step") == "F"
    assert first_notes[0].findtext("pitch/octave") == "4"
    assert first_notes[0].findtext("duration") == "3"
    assert first_notes[0].findtext("type") == "16th"
    assert first_notes[0].findtext("notations/technical/string") == "5"
    assert first_notes[0].findtext("notations/technical/fret") == "0"

    assert first_notes[1].findtext("pitch/step") == "D"
    assert first_notes[1].findtext("notations/technical/string") == "3"
    assert first_notes[1].findtext("notations/technical/fret") == "2"

    assert first_notes[2].find("rest") is not None
    assert first_notes[2].findtext("duration") == "6"
    assert first_notes[2].findtext("type") == "eighth"
    assert first_notes[2].find("notations") is None

    chord_high, chord_low = first_notes[3], first_notes[4]
    assert chord_high.find("chord") is None
    assert chord_low.find("chord") is not None
    assert chord_high.findtext("pitch/step") == "G"
    assert chord_low.findtext("pitch/step") == "E"
    assert chord_high.findtext("notations/technical/string") == "1"
    assert chord_high.findtext("notations/technical/fret") == "0"
    assert chord_low.findtext("notations/technical/string") == "2"
    assert chord_low.findtext("notations/technical/fret") == "3"

    unpositioned = first_notes[5]
    assert unpositioned.findtext("pitch/step") == "B"
    assert unpositioned.findtext("pitch/octave") == "1"
    assert unpositioned.find("notations/technical") is None
    assert unpositioned.find("technical") is None
    assert unpositioned.find("tie") is None

    assert first_notes[6].find("rest") is not None
    tie_start = first_notes[7]
    assert tie_start.findtext("pitch/step") == "C"
    assert tie_start.findtext("duration") == "6"
    assert tie_start.find("tie").attrib["type"] == "start"
    assert tie_start.find("notations/tied").attrib["type"] == "start"
    assert tie_start.findtext("notations/technical/string") == "4"
    assert tie_start.findtext("notations/technical/fret") == "5"

    second_notes = _note_children(measures[1])
    assert len(second_notes) == 2
    tie_stop = second_notes[0]
    assert tie_stop.findtext("pitch/step") == "C"
    assert tie_stop.findtext("duration") == "12"
    assert tie_stop.findtext("type") == "quarter"
    assert tie_stop.find("tie").attrib["type"] == "stop"
    assert tie_stop.find("notations/tied").attrib["type"] == "stop"
    assert tie_stop.findtext("notations/technical/string") == "4"
    rest = second_notes[1]
    assert rest.find("rest") is not None
    assert rest.findtext("duration") == "36"
    assert rest.findtext("type") == "half"
    assert rest.find("dot") is not None

    # MusicXML keeps the unpositioned pitch present rather than dropping the note.
    serialized_notes = [note for measure in measures for note in _note_children(measure)]
    unpositioned_notes = [
        note
        for note in serialized_notes
        if note.findtext("pitch/step") == "B" and note.findtext("pitch/octave") == "1"
    ]
    assert len(unpositioned_notes) == 1


def test_musicxml_decomposes_non_standard_duration_into_tied_notes() -> None:
    project = _project([_note("dotted", 64, 0.0, 1.75, string=1, fret=0)])
    root = ET.fromstring(export_musicxml(project))  # noqa: S314 - parsing our own deterministic export
    notes = _note_children(root.find("part/measure"))  # type: ignore[arg-type]

    assert [note.findtext("duration") for note in notes] == ["18", "3", "24", "3"]
    assert [note.findtext("type") for note in notes] == ["quarter", "16th", "half", "16th"]
    assert notes[0].find("dot") is not None
    assert notes[1].find("dot") is None
    assert [tie.attrib["type"] for tie in notes[0].findall("tie")] == ["start"]
    assert [tie.attrib["type"] for tie in notes[1].findall("tie")] == ["stop"]
    assert [tied.attrib["type"] for tied in notes[0].findall("notations/tied")] == ["start"]
    assert [tied.attrib["type"] for tied in notes[1].findall("notations/tied")] == ["stop"]


def test_ascii_footer_rounds_unpositioned_beat_to_active_notation_grid() -> None:
    note = _note("unpositioned_fractional", 35, 1 / 3, 0.5, flags=["out-of-range"])
    default_text = export_ascii_tab(_project([note])).decode("utf-8")
    assert "Beat: 0.25 | Pitch: 35 (B1) | Flag: out-of-range" in default_text

    eighth_text = export_ascii_tab(
        _project(
            [note],
            quantization=QuantizationSettings(enabled=True, grid="1/8"),
        )
    ).decode("utf-8")
    assert "Beat: 0.5 | Pitch: 35 (B1) | Flag: out-of-range" in eighth_text

    disabled_text = export_ascii_tab(
        _project(
            [note],
            quantization=QuantizationSettings(enabled=False, grid="1/8"),
        )
    ).decode("utf-8")
    assert "Beat: 0.25 | Pitch: 35 (B1) | Flag: out-of-range" in disabled_text


def test_ascii_tab_is_deterministic_six_line_tab_with_unpositioned_footer() -> None:
    project = _matrix_project()
    first_export = export_ascii_tab(project)
    second_export = export_ascii_tab(project)
    assert first_export == second_export

    lines = first_export.decode("utf-8").splitlines()
    assert lines[:5] == [
        "Title: Projection matrix",
        "Tempo: 108 BPM",
        "Meter: 4/4",
        "Tuning: Standard (E2 A2 D3 G3 B3 E4)",
        "",
    ]
    measure_one_start = lines.index("Measure 1")
    measure_one_lines = lines[measure_one_start + 1 : measure_one_start + 7]
    assert [line[0] for line in measure_one_lines] == ["1", "2", "3", "4", "5", "6"]
    assert [line[1] for line in measure_one_lines] == ["|"] * 6
    assert [line[-1] for line in measure_one_lines] == ["|"] * 6
    assert [len(line) for line in measure_one_lines] == [147] * 6
    # Each positional unit is a 3-character lane; string 1 is top, string 6 bottom.
    assert measure_one_lines[0][2 + 12 * 3 : 2 + 13 * 3] == "  0"
    assert measure_one_lines[1][2 + 12 * 3 : 2 + 13 * 3] == "  3"
    assert measure_one_lines[2][2 + 3 * 3 : 2 + 4 * 3] == "  2"
    assert measure_one_lines[3][2 + 42 * 3 : 2 + 43 * 3] == "  5"
    assert measure_one_lines[4][2 + 0 * 3 : 2 + 1 * 3] == "  0"
    assert measure_one_lines[5][2:-1].strip() == ""
    assert "35" not in "".join(measure_one_lines)

    measure_two_start = lines.index("Measure 2")
    measure_two_lines = lines[measure_two_start + 1 : measure_two_start + 7]
    assert [line[0] for line in measure_two_lines] == ["1", "2", "3", "4", "5", "6"]
    assert all(line[2:-1].strip() == "" for line in measure_two_lines)

    assert lines[-2:] == [
        "Unpositioned / out of range notes",
        "Beat: 2 | Pitch: 35 (B1) | Flag: out-of-range",
    ]
    assert first_export.endswith(b"\n")


def test_notation_export_endpoints_return_formats_and_safe_filenames(
    client: TestClient,
    upload_wav,
    transcriber,
) -> None:
    from tests.test_exports import _customize_project

    project = _customize_project(client, upload_wav, transcriber)

    xml_response = client.get(
        f"/api/projects/{project['id']}/export",
        params={"format": "musicxml"},
    )
    assert xml_response.status_code == 200
    assert xml_response.headers["content-type"].startswith("application/vnd.recordare.musicxml+xml")
    assert xml_response.headers["content-disposition"] == (
        'attachment; filename="E minor riff.musicxml"'
    )
    root = ET.fromstring(xml_response.content)  # noqa: S314 - parsing our own deterministic export
    assert root.tag == "score-partwise"
    assert root.attrib["version"] == "4.0"
    assert root.findtext("part/measure/attributes/time/beats") == "3"
    assert root.findtext("part/measure/direction/direction-type/metronome/per-minute") == "108"

    ascii_response = client.get(
        f"/api/projects/{project['id']}/export",
        params={"format": "ascii"},
    )
    assert ascii_response.status_code == 200
    assert ascii_response.headers["content-type"] == "text/plain; charset=utf-8"
    assert ascii_response.headers["content-disposition"] == (
        'attachment; filename="E minor riff.txt"'
    )
    ascii_text = ascii_response.content.decode("utf-8")
    assert "Title: E minor riff" in ascii_text
    assert "Meter: 3/4" in ascii_text
    assert "6|" in ascii_text
    assert "Unpositioned / out of range notes" in ascii_text
    assert "Beat: 1 | Pitch: 0 (C-1)" in ascii_text


@pytest.mark.parametrize(
    ("grid", "step", "duration_units", "note_type"),
    [
        ("1/8T", 1 / 3, 4, "eighth"),
        ("1/16T", 1 / 6, 2, "16th"),
    ],
)
def test_projection_and_musicxml_emit_true_tuplets_for_triplet_grids(
    grid: str, step: float, duration_units: int, note_type: str
) -> None:
    notes = [
        _note(f"triplet_{index}", 64 + index, index * step, step, string=1, fret=index)
        for index in range(3)
    ]
    project = _project(
        notes,
        quantization=QuantizationSettings(enabled=True, grid=grid),  # type: ignore[arg-type]
    )
    projection = build_notation_projection(project)
    assert projection.bar_units == 48
    assert [(span.start_units, span.end_units) for span in projection.notes] == [
        (0, duration_units),
        (duration_units, 2 * duration_units),
        (2 * duration_units, 3 * duration_units),
    ]
    assert notes[0].startBeat == 0
    assert notes[1].startBeat == step
    assert notes[2].durationBeats == step

    root = ET.fromstring(export_musicxml(project))  # noqa: S314 - parsing our own deterministic export
    emitted = _note_children(root.find("part/measure"))  # type: ignore[arg-type]
    triplet_notes = [note for note in emitted if note.find("time-modification") is not None]
    assert len(triplet_notes) == 3
    assert [note.findtext("duration") for note in triplet_notes] == [str(duration_units)] * 3
    assert [note.findtext("type") for note in triplet_notes] == [note_type] * 3
    assert [
        (
            note.findtext("time-modification/actual-notes"),
            note.findtext("time-modification/normal-notes"),
        )
        for note in triplet_notes
    ] == [("3", "2")] * 3
    assert [tuplet.attrib["type"] for tuplet in triplet_notes[0].findall("notations/tuplet")] == [
        "start"
    ]
    assert triplet_notes[1].find("notations/tuplet") is None
    assert [tuplet.attrib["type"] for tuplet in triplet_notes[2].findall("notations/tuplet")] == [
        "stop"
    ]


def test_projection_preserves_single_voice_ties_when_triplet_notes_overlap() -> None:
    notes = [
        _note("long", 64, 0.0, 2 / 3, string=1, fret=0),
        _note("second", 67, 1 / 3, 1 / 3, string=2, fret=0),
    ]
    project = _project(
        notes,
        quantization=QuantizationSettings(enabled=True, grid="1/8T"),
    )
    projection = build_notation_projection(project)
    assert [(span.note.id, span.start_units, span.end_units) for span in projection.notes] == [
        ("long", 0, 8),
        ("second", 4, 8),
    ]

    root = ET.fromstring(export_musicxml(project))  # noqa: S314 - parsing our own deterministic export
    emitted = _note_children(root.find("part/measure"))  # type: ignore[arg-type]
    long_notes = [note for note in emitted if note.findtext("pitch/step") == "E"]
    assert [note.findtext("duration") for note in long_notes] == ["4", "4"]
    assert [tie.attrib["type"] for tie in long_notes[0].findall("tie")] == ["start"]
    assert [tie.attrib["type"] for tie in long_notes[1].findall("tie")] == ["stop"]
    assert all(note.find("time-modification") is not None for note in long_notes)


def test_projection_scales_bend_control_points_to_projected_note_timing() -> None:
    grid_note = _note(
        "grid_bend",
        64,
        0.65,
        0.3,
        string=1,
        fret=0,
        bend=_bend([(0.0, 0.0), (0.15, 1.5), (0.3, 0.0)]),
    )
    projection = build_notation_projection(_project([grid_note]))
    span = projection.notes[0]
    assert (span.start_units, span.end_units) == (9, 12)
    assert [point.offset_units for point in span.bend_points] == pytest.approx([0.0, 1.5, 3.0])
    assert [point.semitones for point in span.bend_points] == pytest.approx([0.0, 1.5, 0.0])

    tuplet_note = _note(
        "tuplet_bend",
        64,
        1 / 3,
        1 / 3,
        string=1,
        fret=0,
        bend=_bend([(0.0, 0.0), (1 / 6, 2.0), (1 / 3, 0.0)]),
    )
    tuplet_project = _project(
        [tuplet_note],
        quantization=QuantizationSettings(enabled=True, grid="1/8T"),
    )
    tuplet_span = build_notation_projection(tuplet_project).notes[0]
    assert (tuplet_span.start_units, tuplet_span.end_units) == (4, 8)
    assert [point.offset_units for point in tuplet_span.bend_points] == pytest.approx(
        [0.0, 2.0, 4.0]
    )
    assert [point.semitones for point in tuplet_span.bend_points] == pytest.approx([0.0, 2.0, 0.0])


def test_musicxml_emits_native_bend_articulations_scaled_to_projected_timing() -> None:
    bend_note = _note(
        "bend",
        64,
        0.0,
        1.0,
        string=1,
        fret=0,
        bend=_bend([(0.0, 0.0), (0.5, 2.0), (1.0, 0.0)]),
    )
    project = _project([bend_note])
    root = ET.fromstring(export_musicxml(project))  # noqa: S314 - parsing our own deterministic export
    emitted = _note_children(root.find("part/measure"))  # type: ignore[arg-type]
    bend_note_xml = emitted[0]
    technical = bend_note_xml.find("notations/technical")
    assert technical is not None
    assert technical.findtext("string") == "1"
    assert technical.findtext("fret") == "0"
    bends = technical.findall("bend")
    assert len(bends) == 2
    assert [(bend.attrib["shape"], bend.findtext("bend-alter")) for bend in bends] == [
        ("curved", "2"),
        ("curved", "-2"),
    ]
    assert bends[0].attrib["first-beat"] == "0"
    assert bends[0].attrib["last-beat"] == "50"
    assert bends[1].attrib["first-beat"] == "50"
    assert bends[1].attrib["last-beat"] == "100"
    assert bends[1].find("release") is not None
    assert bends[1].find("release").attrib["offset"] == "6"  # type: ignore[union-attr]

    tuplet_note = _note(
        "tuplet_bend",
        64,
        1 / 3,
        1 / 3,
        string=1,
        fret=0,
        bend=_bend([(0.0, 0.0), (1 / 6, 2.0), (1 / 3, 0.0)]),
    )
    tuplet_project = _project(
        [tuplet_note],
        quantization=QuantizationSettings(enabled=True, grid="1/8T"),
    )
    tuplet_root = ET.fromstring(export_musicxml(tuplet_project))  # noqa: S314 - parsing our own deterministic export
    tuplet_notes = [
        note
        for note in _note_children(tuplet_root.find("part/measure"))  # type: ignore[arg-type]
        if note.findtext("pitch/step") == "E"
    ]
    assert len(tuplet_notes) == 1
    assert tuplet_notes[0].findtext("notations/technical/bend/bend-alter") == "2"
    assert tuplet_notes[0].find("notations/technical/bend") is not None
    assert tuplet_notes[0].find("notations/technical/bend").attrib["last-beat"] == "50"  # type: ignore[union-attr]

    unpositioned_bend = _note(
        "unpositioned_bend",
        64,
        0.0,
        1.0,
        bend=_bend([(0.0, 0.0), (0.5, 2.0), (1.0, 0.0)]),
    )
    unpositioned_root = ET.fromstring(export_musicxml(_project([unpositioned_bend])))  # noqa: S314 - parsing our own deterministic export
    unpositioned_notes = [
        note
        for note in _note_children(unpositioned_root.find("part/measure"))  # type: ignore[arg-type]
        if note.findtext("pitch/step") == "E"
    ]
    assert len(unpositioned_notes) == 1
    assert unpositioned_notes[0].find("notations/technical") is None


def test_musicxml_projects_tied_bend_segments_onto_segment_timing() -> None:
    tied_note = _note(
        "tied_bend",
        64,
        0.0,
        2.5,
        string=1,
        fret=0,
        bend=_bend([(0.0, 0.0), (1.25, 2.0), (2.5, 0.0)]),
    )
    project = _project(
        [tied_note],
        quantization=QuantizationSettings(enabled=True, grid="1/8"),
    )
    root = ET.fromstring(export_musicxml(project))  # noqa: S314 - parsing our own deterministic export
    notes = [
        note
        for note in _note_children(root.find("part/measure"))  # type: ignore[arg-type]
        if note.findtext("pitch/step") == "E"
    ]
    assert len(notes) == 2
    first_bends = notes[0].findall("notations/technical/bend")
    assert len(first_bends) == 2
    assert first_bends[0].attrib["last-beat"] == "62.5"
    assert first_bends[1].find("release") is not None
    assert first_bends[1].find("release").attrib["offset"] == "15"  # type: ignore[union-attr]
    assert notes[1].find("notations/technical/bend") is not None


def test_ascii_tab_renders_tuplet_group_legend_and_triplet_slots() -> None:
    notes = [
        _note(f"triplet_{index}", 64 + index, index / 3, 1 / 3, string=1, fret=index)
        for index in range(3)
    ]
    project = _project(
        notes,
        quantization=QuantizationSettings(enabled=True, grid="1/8T"),
    )
    text = export_ascii_tab(project).decode("utf-8")
    assert "Tuplet groups" in text
    assert "T1: 3:2 tuplet (3 in the time of 2) · Beat: 0 · 3 events" in text
    lines = text.splitlines()
    string_one = lines[lines.index("Measure 1") + 1]
    assert string_one[2 + 0 * 3 : 2 + 1 * 3] == "  0"
    assert string_one[2 + 4 * 3 : 2 + 5 * 3] == "  1"
    assert string_one[2 + 8 * 3 : 2 + 9 * 3] == "  2"
