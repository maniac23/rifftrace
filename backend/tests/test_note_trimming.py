from __future__ import annotations

import copy
import io
import json
import re
import xml.etree.ElementTree as ET

import mido
import pytest

from app.models.project import (
    AnalysisSettings,
    AudioMetadata,
    BendCurve,
    BendPoint,
    Note,
    Position,
    Project,
    QuantizationSettings,
    Tempo,
    TimeSignature,
)
from app.services.analysis_pipeline import SolverConfig
from app.services.export import export_ascii_tab, export_musicxml
from app.services.fretboard import _conflicting_ranks, _is_trimmed_by, solve_positions
from app.services.projection import build_notation_projection
from app.services.tunings import default_tuning
from tests.conftest import transcribed_note

STANDARD_TUNING = default_tuning()
LOW_E_ONLY_TUNING = {
    "id": "custom",
    "name": "Low E Only",
    "strings": [
        {"string": 1, "openPitch": 100},
        {"string": 2, "openPitch": 100},
        {"string": 3, "openPitch": 100},
        {"string": 4, "openPitch": 100},
        {"string": 5, "openPitch": 100},
        {"string": 6, "openPitch": 40},
    ],
}


def _bend(points: list[tuple[float, float]]) -> BendCurve:
    return BendCurve(
        points=[BendPoint(offsetBeats=offset, semitones=semitones) for offset, semitones in points]
    )


def _solver_note(
    note_id: str,
    pitch: int,
    start_beat: float,
    duration_beats: float,
    *,
    confidence: float | None = 0.9,
    source: str = "detected",
    review: str = "unreviewed",
    edited: bool = False,
    position: Position | None = None,
    bend: BendCurve | None = None,
    flags: list[str] | None = None,
) -> Note:
    return Note(
        id=note_id,
        pitch=pitch,
        startBeat=start_beat,
        durationBeats=duration_beats,
        velocity=100,
        confidence=confidence,
        source=source,
        reviewStatus=review,
        editedByUser=edited,
        position=position,
        bend=bend,
        flags=flags or [],
    )


def _restore_note(
    note_id: str,
    pitch: int,
    start_beat: float,
    duration_beats: float,
    *,
    confidence: float | None = None,
    source: str = "user",
    review: str = "unreviewed",
    edited: bool = True,
    position: dict | None = None,
    bend: dict | None = None,
    flags: list[str] | None = None,
) -> dict:
    return {
        "id": note_id,
        "pitch": pitch,
        "startBeat": start_beat,
        "durationBeats": duration_beats,
        "velocity": 100,
        "confidence": confidence,
        "source": source,
        "reviewStatus": review,
        "editedByUser": edited,
        "position": position,
        "bend": bend,
        "flags": flags or [],
    }


def _notes_by_pitch(project: dict) -> dict[int, dict]:
    return {note["pitch"]: note for note in project["notes"]}


def _note_offsets(midi_bytes: bytes) -> dict[int, list[int]]:
    midi = mido.MidiFile(file=io.BytesIO(midi_bytes))
    offsets: dict[int, list[int]] = {}
    for track in midi.tracks:
        tick = 0
        for message in track:
            tick += message.time
            if message.type == "note_off" and message.velocity == 0:
                offsets.setdefault(message.note, []).append(tick)
    return offsets


def test_positive_overlap_trims_earlier_locked_user_note_and_bend_preserving_metadata() -> None:
    bend = _bend([(0.0, 0.0), (0.5, 2.0), (3.0, 0.0)])
    earlier = _solver_note(
        "earlier",
        41,
        0.0,
        3.0,
        source="user",
        review="confirmed",
        edited=True,
        position=Position(string=6, fret=1, locked=True),
        bend=bend,
        flags=["string-overlap"],
    )
    later = _solver_note(
        "later",
        40,
        1.25,
        1.0,
        confidence=0.2,
        flags=["string-overlap"],
    )
    original = [later, earlier]

    solved = solve_positions(original, STANDARD_TUNING, 0.8)
    assert [note.id for note in solved] == ["later", "earlier"]
    solved_notes = {note.id: note for note in solved}

    trimmed = solved_notes["earlier"]
    assert trimmed.startBeat == 0.0
    assert trimmed.durationBeats == pytest.approx(1.25)
    assert trimmed.position == Position(string=6, fret=1, locked=True)
    assert trimmed.source == "user"
    assert trimmed.reviewStatus == "confirmed"
    assert trimmed.editedByUser is True
    assert trimmed.flags == []
    assert trimmed.bend is not None
    assert [point.offsetBeats for point in trimmed.bend.points] == [0.0, 0.5, 1.25]
    assert [point.semitones for point in trimmed.bend.points] == pytest.approx([0.0, 2.0, 1.4])

    later_note = solved_notes["later"]
    assert later_note.startBeat == 1.25
    assert later_note.durationBeats == 1.0
    assert later_note.position == Position(string=6, fret=0, locked=False)
    assert later_note.source == "detected"
    assert later_note.editedByUser is False
    assert later_note.flags == ["low-confidence"]

    assert earlier.durationBeats == 3.0
    assert bend.points[-1].offsetBeats == 3.0
    assert solve_positions(solved, STANDARD_TUNING, 0.8) == solved
    assert solve_positions([earlier, later], STANDARD_TUNING, 0.8) != solved
    resolved_again = {
        note.id: note for note in solve_positions([earlier, later], STANDARD_TUNING, 0.8)
    }
    assert resolved_again["earlier"] == trimmed
    assert resolved_again["later"] == later_note


def test_untrimmed_fractional_note_keeps_exact_duration_and_bend() -> None:
    bend = _bend([(0.0, 0.0), (0.2, 1.0)])
    fractional = _solver_note("fractional", 64, 0.1, 0.2, bend=bend)

    solved = solve_positions([fractional], STANDARD_TUNING, 0.8)

    assert solved[0].durationBeats == 0.2
    assert solved[0].bend == bend
    assert solved[0].flags == []


def test_touching_fractional_attack_does_not_trim_or_change_duration() -> None:
    bend = _bend([(0.0, 0.0), (0.2, 1.0)])
    earlier = _solver_note(
        "earlier",
        64,
        0.1,
        0.2,
        position=Position(string=1, fret=0, locked=True),
        bend=bend,
    )
    later = _solver_note(
        "later",
        67,
        0.3,
        1.0,
        position=Position(string=1, fret=3, locked=True),
    )

    solved = {note.id: note for note in solve_positions([earlier, later], STANDARD_TUNING, 0.8)}

    assert solved["earlier"].durationBeats == 0.2
    assert solved["earlier"].bend == bend
    assert solved["earlier"].startBeat == 0.1
    assert solved["earlier"].flags == []
    assert solved["later"].durationBeats == 1.0
    assert solved["later"].flags == []


def test_negative_span_cannot_trim_and_remains_string_overlap() -> None:
    earlier = _solver_note(
        "earlier",
        41,
        1.0,
        2.0,
        position=Position(string=6, fret=1, locked=True),
    )
    later = _solver_note(
        "later",
        40,
        0.5,
        1.0,
        position=Position(string=6, fret=0, locked=True),
    )

    assert _is_trimmed_by(earlier, later.startBeat) is False
    assert _conflicting_ranks(
        [earlier, later],
        [0, 1],
        {0: (6, 1), 1: (6, 0)},
        {0, 1},
    ) == {1}

    canonical = {note.id: note for note in solve_positions([earlier, later], STANDARD_TUNING, 0.8)}
    assert canonical["later"].durationBeats == pytest.approx(0.5)
    assert canonical["later"].flags == []
    assert canonical["earlier"].durationBeats == pytest.approx(2.0)
    assert canonical["earlier"].flags == []


def test_active_note_trimmed_later_in_group_still_counts_for_hand_span() -> None:
    sustained = _solver_note(
        "sustained",
        52,
        0.0,
        3.0,
        position=Position(string=6, fret=12, locked=True),
    )
    open_note = _solver_note(
        "open",
        59,
        1.0,
        1.0,
        position=Position(string=2, fret=0, locked=True),
    )
    attack = _solver_note("attack", 52, 1.05, 1.0)
    config = SolverConfig(
        fretWeight=0.0,
        stringWeight=0.0,
        zigzagWeight=0.0,
        spanWeight=12.0,
    )

    solved = {
        note.id: note
        for note in solve_positions(
            [attack, open_note, sustained],
            STANDARD_TUNING,
            0.8,
            solver_config=config,
        )
    }

    assert solved["sustained"].position == Position(string=6, fret=12, locked=True)
    assert solved["sustained"].durationBeats == pytest.approx(1.05)
    assert solved["attack"].position == Position(string=6, fret=12, locked=False)
    assert solved["attack"].flags == []
    assert solved["sustained"].flags == []


def test_same_onset_same_string_conflicts_remain_flagged_and_untrimmed() -> None:
    earlier = _solver_note(
        "earlier",
        41,
        0.0,
        2.0,
        position=Position(string=6, fret=1, locked=True),
    )
    later = _solver_note(
        "later",
        40,
        0.0,
        1.0,
        position=Position(string=6, fret=0, locked=True),
    )

    solved = {note.id: note for note in solve_positions([later, earlier], STANDARD_TUNING, 0.8)}

    assert solved["earlier"].durationBeats == 2.0
    assert solved["earlier"].flags == []
    assert solved["later"].durationBeats == 1.0
    assert solved["later"].flags == ["string-overlap"]
    assert solve_positions(list(solved.values()), STANDARD_TUNING, 0.8) == list(
        solve_positions([later, earlier], STANDARD_TUNING, 0.8)
    )


def test_analysis_applies_trimming_to_detected_notes_and_exports_in_api_json_and_midi(
    client, upload_wav, transcriber
) -> None:
    transcriber.events = [
        transcribed_note(41, 0.0, 2.0, confidence=0.9),
        transcribed_note(52, 1.0, 2.0, confidence=0.9),
    ]

    response = upload_wav(data={"tuning": json.dumps(LOW_E_ONLY_TUNING)})

    assert response.status_code == 201, response.text
    project = response.json()
    notes = _notes_by_pitch(project)
    assert set(notes) == {52, 41}
    earlier = notes[41]
    later = notes[52]
    assert earlier["startBeat"] == pytest.approx(0.0)
    assert earlier["durationBeats"] == pytest.approx(2.0)
    assert later["startBeat"] == pytest.approx(2.0)
    assert later["durationBeats"] == pytest.approx(2.0)
    assert earlier["position"] == {"string": 6, "fret": 1, "locked": False}
    assert later["position"] == {"string": 6, "fret": 12, "locked": False}
    assert earlier["flags"] == []
    assert later["flags"] == []
    assert earlier["editedByUser"] is False
    assert later["editedByUser"] is False
    assert earlier["source"] == later["source"] == "detected"

    fetched = client.get(f"/api/projects/{project['id']}")
    assert fetched.status_code == 200, fetched.text
    assert fetched.json()["notes"] == project["notes"]

    json_export = client.get(f"/api/projects/{project['id']}/export", params={"format": "json"})
    assert json_export.status_code == 200, json_export.text
    exported_notes = _notes_by_pitch(json_export.json())
    assert exported_notes[41]["durationBeats"] == pytest.approx(2.0)
    assert exported_notes[52]["durationBeats"] == pytest.approx(2.0)

    midi_export = client.get(f"/api/projects/{project['id']}/export", params={"format": "mid"})
    assert midi_export.status_code == 200, midi_export.text
    offsets = _note_offsets(midi_export.content)
    assert offsets[41] == [960]
    assert offsets[52] == [1920]

    musicxml_export = client.get(
        f"/api/projects/{project['id']}/export", params={"format": "musicxml"}
    )
    assert musicxml_export.status_code == 200, musicxml_export.text
    root = ET.fromstring(musicxml_export.content.decode("utf-8"))  # noqa: S314
    pitched_notes = [
        note for note in root.findall("part/measure/note") if note.find("pitch") is not None
    ]
    assert len(pitched_notes) == 2


def test_note_edit_rebuilds_trim_and_does_not_restore_trimmed_duration_on_delete(
    client, upload_wav, transcriber
) -> None:
    transcriber.events = []
    project = upload_wav().json()
    project_id = project["id"]

    created_a = client.post(
        f"/api/projects/{project_id}/notes",
        json={
            "pitch": 64,
            "startBeat": 0.0,
            "durationBeats": 4.0,
            "position": {"string": 1, "fret": 0, "locked": True},
        },
    )
    assert created_a.status_code == 200, created_a.text
    earlier_id = created_a.json()["notes"][0]["id"]
    created_b = client.post(
        f"/api/projects/{project_id}/notes",
        json={
            "pitch": 67,
            "startBeat": 5.0,
            "durationBeats": 2.0,
            "position": {"string": 1, "fret": 3, "locked": True},
        },
    )
    assert created_b.status_code == 200, created_b.text
    later_id = next(note["id"] for note in created_b.json()["notes"] if note["id"] != earlier_id)

    trimmed = client.patch(
        f"/api/projects/{project_id}/notes/{later_id}",
        json={"startBeat": 1.0},
    )
    assert trimmed.status_code == 200, trimmed.text
    trimmed_notes = {note["id"]: note for note in trimmed.json()["notes"]}
    assert trimmed_notes[earlier_id]["durationBeats"] == pytest.approx(1.0)
    assert trimmed_notes[earlier_id]["flags"] == []
    assert trimmed_notes[earlier_id]["position"] == {
        "string": 1,
        "fret": 0,
        "locked": True,
    }
    assert trimmed_notes[earlier_id]["editedByUser"] is True
    assert trimmed_notes[later_id]["durationBeats"] == pytest.approx(2.0)
    assert trimmed_notes[later_id]["flags"] == []

    refetched = client.get(f"/api/projects/{project_id}")
    assert refetched.status_code == 200, refetched.text
    assert refetched.json()["notes"] == trimmed.json()["notes"]

    moved = client.patch(
        f"/api/projects/{project_id}/notes/{later_id}",
        json={"startBeat": 3.0},
    )
    assert moved.status_code == 200, moved.text
    moved_notes = {note["id"]: note for note in moved.json()["notes"]}
    assert moved_notes[earlier_id]["durationBeats"] == pytest.approx(1.0)
    assert moved_notes[earlier_id]["flags"] == []
    assert moved_notes[later_id]["startBeat"] == pytest.approx(3.0)

    deleted = client.delete(f"/api/projects/{project_id}/notes/{later_id}")
    assert deleted.status_code == 200, deleted.text
    remaining = deleted.json()["notes"]
    assert [note["id"] for note in remaining] == [earlier_id]
    assert remaining[0]["durationBeats"] == pytest.approx(1.0)
    assert remaining[0]["flags"] == []
    assert remaining[0]["position"] == {"string": 1, "fret": 0, "locked": True}


def test_tuning_change_rebuilds_and_trims_earlier_locked_note(
    client, upload_wav, transcriber
) -> None:
    transcriber.events = []
    project = upload_wav().json()
    project_id = project["id"]
    earlier_response = client.post(
        f"/api/projects/{project_id}/notes",
        json={
            "pitch": 41,
            "startBeat": 0.0,
            "durationBeats": 4.0,
            "position": {"string": 6, "fret": 1, "locked": True},
        },
    )
    assert earlier_response.status_code == 200, earlier_response.text
    earlier_id = earlier_response.json()["notes"][0]["id"]
    later_response = client.post(
        f"/api/projects/{project_id}/notes",
        json={"pitch": 52, "startBeat": 1.0, "durationBeats": 1.0},
    )
    assert later_response.status_code == 200, later_response.text
    later_id = next(
        note["id"] for note in later_response.json()["notes"] if note["id"] != earlier_id
    )
    before = {note["id"]: note for note in later_response.json()["notes"]}
    assert before[earlier_id]["durationBeats"] == pytest.approx(4.0)
    assert before[later_id]["position"]["string"] != 6

    tuned = client.post(
        f"/api/projects/{project_id}/tuning",
        json={"tuning": LOW_E_ONLY_TUNING},
    )
    assert tuned.status_code == 200, tuned.text
    after = {note["id"]: note for note in tuned.json()["notes"]}
    assert after[earlier_id]["durationBeats"] == pytest.approx(1.0)
    assert after[earlier_id]["position"] == {"string": 6, "fret": 1, "locked": True}
    assert after[earlier_id]["flags"] == []
    assert after[earlier_id]["editedByUser"] is True
    assert after[later_id]["durationBeats"] == pytest.approx(1.0)
    assert after[later_id]["position"] == {"string": 6, "fret": 12, "locked": False}
    assert after[later_id]["flags"] == []
    fetched = client.get(f"/api/projects/{project_id}")
    assert fetched.status_code == 200, fetched.text
    assert fetched.json()["notes"] == tuned.json()["notes"]


def test_put_restore_trims_overlapping_locked_notes_without_dropping(
    client, upload_wav, transcriber
) -> None:
    transcriber.events = []
    baseline = upload_wav().json()
    body = copy.deepcopy(baseline)
    body["measures"] = []
    body["notes"] = [
        _restore_note(
            "note_earlier",
            41,
            0.0,
            3.0,
            review="confirmed",
            position={"string": 6, "fret": 1, "locked": True},
            bend={
                "points": [
                    {"offsetBeats": 0.0, "semitones": 0.0},
                    {"offsetBeats": 0.5, "semitones": 2.0},
                    {"offsetBeats": 3.0, "semitones": 0.0},
                ]
            },
            flags=["string-overlap"],
        ),
        _restore_note(
            "note_later",
            40,
            1.25,
            1.0,
            confidence=0.3,
            source="detected",
            review="confirmed",
            edited=False,
            position={"string": 6, "fret": 0, "locked": True},
            flags=["string-overlap"],
        ),
    ]

    response = client.put(f"/api/projects/{baseline['id']}", json=body)

    assert response.status_code == 200, response.text
    restored = response.json()
    assert {note["id"] for note in restored["notes"]} == {"note_earlier", "note_later"}
    notes = {note["id"]: note for note in restored["notes"]}
    earlier = notes["note_earlier"]
    later = notes["note_later"]
    assert earlier["durationBeats"] == pytest.approx(1.25)
    assert earlier["position"] == {"string": 6, "fret": 1, "locked": True}
    assert earlier["source"] == "user"
    assert earlier["reviewStatus"] == "confirmed"
    assert earlier["editedByUser"] is True
    assert earlier["flags"] == []
    assert earlier["bend"]["points"] == [
        {"offsetBeats": 0.0, "semitones": 0.0},
        {"offsetBeats": 0.5, "semitones": 2.0},
        {"offsetBeats": 1.25, "semitones": pytest.approx(1.4)},
    ]
    assert later["durationBeats"] == pytest.approx(1.0)
    assert later["position"] == {"string": 6, "fret": 0, "locked": True}
    assert later["source"] == "detected"
    assert later["reviewStatus"] == "confirmed"
    assert later["editedByUser"] is False
    assert later["flags"] == []

    fetched = client.get(f"/api/projects/{baseline['id']}")
    assert fetched.status_code == 200, fetched.text
    assert fetched.json()["notes"] == restored["notes"]


def test_quantization_rebuild_snaps_and_trims_created_overlap(
    client, upload_wav, transcriber
) -> None:
    transcriber.events = []
    baseline = upload_wav().json()
    project_id = baseline["id"]
    body = copy.deepcopy(baseline)
    body["measures"] = []
    body["notes"] = [
        _restore_note("note_a", 64, 0.14, 0.38),
        _restore_note("note_b", 67, 0.54, 0.5),
    ]
    restored = client.put(f"/api/projects/{project_id}", json=body)
    assert restored.status_code == 200, restored.text
    before = {note["id"]: note for note in restored.json()["notes"]}
    assert before["note_a"]["startBeat"] == pytest.approx(0.14)
    assert before["note_a"]["durationBeats"] == pytest.approx(0.38)
    assert before["note_b"]["startBeat"] == pytest.approx(0.54)
    assert before["note_a"]["flags"] == before["note_b"]["flags"] == []
    assert before["note_a"]["position"]["string"] == 1
    assert before["note_b"]["position"]["string"] == 1

    # Snapping alone would make note_a start=0.25, duration=0.5 (end=0.75)
    # while note_b snaps to start=0.5, so the rebuild must trim note_a to 0.25.
    quantized = client.post(
        f"/api/projects/{project_id}/quantize",
        json={"enabled": True, "grid": "1/16"},
    )

    assert quantized.status_code == 200, quantized.text
    after = {note["id"]: note for note in quantized.json()["notes"]}
    assert after["note_a"]["startBeat"] == pytest.approx(0.25)
    assert after["note_a"]["durationBeats"] == pytest.approx(0.25)
    assert after["note_b"]["startBeat"] == pytest.approx(0.5)
    assert after["note_b"]["durationBeats"] == pytest.approx(0.5)
    assert after["note_a"]["position"]["string"] == 1
    assert after["note_b"]["position"]["string"] == 1
    assert after["note_a"]["flags"] == after["note_b"]["flags"] == []
    assert after["note_a"]["editedByUser"] is True
    assert after["note_b"]["editedByUser"] is True


def test_tempo_change_rebuild_trims_newly_grouped_same_string_notes(
    client, upload_wav, transcriber
) -> None:
    transcriber.events = []
    baseline = upload_wav().json()
    project_id = baseline["id"]
    body = copy.deepcopy(baseline)
    body["measures"] = []
    body["notes"] = [
        _restore_note("note_earlier", 46, 0.0, 1.0),
        _restore_note("note_later", 49, 0.1, 0.5),
    ]
    restored = client.put(f"/api/projects/{project_id}", json=body)
    assert restored.status_code == 200, restored.text
    before = {note["id"]: note for note in restored.json()["notes"]}
    assert before["note_earlier"]["durationBeats"] == pytest.approx(1.0)
    assert before["note_earlier"]["position"] != before["note_later"]["position"]
    assert before["note_earlier"]["flags"] == before["note_later"]["flags"] == []

    changed = client.patch(
        f"/api/projects/{project_id}",
        json={"tempo": {"bpm": 300, "source": "manual"}},
    )

    assert changed.status_code == 200, changed.text
    after = {note["id"]: note for note in changed.json()["notes"]}
    assert after["note_earlier"]["durationBeats"] == pytest.approx(0.1)
    assert after["note_earlier"]["position"] == {"string": 5, "fret": 1, "locked": False}
    assert after["note_later"]["durationBeats"] == pytest.approx(0.5)
    assert after["note_later"]["position"] == {"string": 5, "fret": 4, "locked": False}
    assert after["note_earlier"]["flags"] == after["note_later"]["flags"] == []
    assert after["note_earlier"]["editedByUser"] is True
    assert after["note_later"]["editedByUser"] is True
    fetched = client.get(f"/api/projects/{project_id}")
    assert fetched.status_code == 200, fetched.text
    assert fetched.json()["notes"] == changed.json()["notes"]


def test_trimmed_durations_flow_into_notation_projection_and_exports() -> None:
    earlier = _solver_note("earlier", 41, 0.0, 2.2)
    later = _solver_note("later", 40, 0.65, 0.5)
    solved = solve_positions([later, earlier], STANDARD_TUNING, 0.8)
    solved_notes = {note.id: note for note in solved}
    assert solved_notes["earlier"].durationBeats == pytest.approx(0.65)
    assert solved_notes["earlier"].flags == []
    assert solved_notes["later"].flags == []

    project = Project(
        id="proj_trimmed",
        title="Trimmed",
        createdAt="2026-01-01T00:00:00.000Z",
        updatedAt="2026-01-01T00:00:00.000Z",
        audio=AudioMetadata(
            originalFilename="riff.wav",
            mimeType="audio/wav",
            durationSec=4.0,
        ),
        tempo=Tempo(bpm=108, source="manual", confidence=None),
        timeSignature=TimeSignature(numerator=4, denominator=4),
        tuning=STANDARD_TUNING,
        quantization=QuantizationSettings(enabled=False, grid="1/8"),
        analysis=AnalysisSettings(),
        measures=[],
        notes=[solved_notes["earlier"], solved_notes["later"]],
    )

    projection = build_notation_projection(project)
    spans = {span.note.id: (span.start_units, span.end_units) for span in projection.notes}
    assert spans == {"earlier": (0, 9), "later": (9, 15)}
    assert solved_notes["earlier"].durationBeats == pytest.approx(0.65)

    root = ET.fromstring(export_musicxml(project))  # noqa: S314
    pitched = [note for note in root.findall("part/measure/note") if note.find("rest") is None]
    assert [note.findtext("duration") for note in pitched] == ["9", "6"]
    ascii_tab = export_ascii_tab(project).decode("utf-8")
    assert re.search(r"6\|\s+1\s+0\s+\|", ascii_tab)
