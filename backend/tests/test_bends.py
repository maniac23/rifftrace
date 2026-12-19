from __future__ import annotations

import copy
import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.models.project import AnalysisSettings, BendCurve, BendPoint, Note
from app.services.analysis_pipeline import AnalysisPipelineConfig
from app.services.bends import (
    ContourPoint,
    adjust_bend_for_duration,
    contour_from_basic_pitch_bins,
    merge_contours,
    simplify_control_points,
    slice_contour,
)
from app.services.transcription import (
    BasicPitchTranscriber,
    ConditionedAudio,
    merge_legato_vibrato,
    notes_from_events,
    refine_onsets,
)
from tests.conftest import transcribed_note


def _contour(*points: tuple[float, float]) -> tuple[ContourPoint, ...]:
    return tuple(ContourPoint(offset_seconds=offset, semitones=value) for offset, value in points)


def _bend(points: list[tuple[float, float]]) -> BendCurve:
    return BendCurve(
        points=[BendPoint(offsetBeats=offset, semitones=value) for offset, value in points]
    )


def _note_payload(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "id": "note_1",
        "pitch": 64,
        "startBeat": 0.0,
        "durationBeats": 2.0,
        "velocity": 100,
        "confidence": 0.9,
        "source": "detected",
    }
    payload.update(overrides)
    return payload


def _upload_bent_project(
    upload_wav: Any,
    transcriber: Any,
    *,
    events: list[Any] | None = None,
) -> dict[str, Any]:
    if events is None:
        events = [
            transcribed_note(
                64,
                0.0,
                1.0,
                bend=_contour((0.0, 0.0), (0.5, 1.0), (1.0, 0.0)),
            )
        ]
    transcriber.events = events
    response = upload_wav()
    assert response.status_code == 201, response.text
    return response.json()


def test_contour_deadband_discards_negligible_bends() -> None:
    assert contour_from_basic_pitch_bins([0, 1, -1, 0], 0.0, 1.0) is None
    assert contour_from_basic_pitch_bins([0, 1, 0], 0.0, 1.0) is None
    assert contour_from_basic_pitch_bins(None, 0.0, 1.0) is None
    assert contour_from_basic_pitch_bins([], 0.0, 1.0) is None


def test_contour_converts_bins_simplifies_and_keeps_endpoints() -> None:
    contour = contour_from_basic_pitch_bins([0, 3, 6, 3, 0], 1.0, 3.0)

    assert contour is not None
    assert len(contour) == 3
    assert [point.offset_seconds for point in contour] == pytest.approx([0.0, 1.0, 2.0])
    assert [point.semitones for point in contour] == pytest.approx([0.0, 2.0, 0.0])

    single = contour_from_basic_pitch_bins([6], 0.0, 0.5)
    assert single is not None
    assert [(point.offset_seconds, point.semitones) for point in single] == [
        (0.0, 2.0),
        (0.5, 2.0),
    ]


def test_contour_tolerance_and_point_cap_bound_output() -> None:
    points = [
        (0.0, 0.0),
        (0.25, 0.1),
        (0.5, 0.0),
        (0.75, 0.1),
        (1.0, 0.0),
    ]
    assert simplify_control_points(points, tolerance_semitones=0.25) == [(0.0, 0.0), (1.0, 0.0)]

    zigzag = [(index / 39.0, 12.0 if index % 2 else 0.0) for index in range(40)]
    simplified = simplify_control_points(zigzag, tolerance_semitones=0.25, max_points=16)
    assert len(simplified) <= 16
    assert simplified[0] == zigzag[0]
    assert simplified[-1] == zigzag[-1]

    bins = [0, 30, 0, 30, 0, 30, 0, 30, 0, 30, 0, 30, 0, 30, 0, 30, 0, 30, 0]
    contour = contour_from_basic_pitch_bins(bins, 0.0, 1.0)
    assert contour is not None
    assert len(contour) <= 16
    assert contour[0].offset_seconds == 0.0
    assert contour[-1].offset_seconds == pytest.approx(1.0)


def test_contour_clamps_semitones() -> None:
    contour = contour_from_basic_pitch_bins([-100, 100], 0.0, 1.0)

    assert contour is not None
    assert [point.semitones for point in contour] == [-12.0, 12.0]


def test_note_bend_validation_and_legacy_missing_field_loads_as_none() -> None:
    assert Note.model_validate(_note_payload()).bend is None
    valid = Note.model_validate(
        _note_payload(
            bend={
                "points": [
                    {"offsetBeats": 0, "semitones": 0},
                    {"offsetBeats": 1, "semitones": 1.5},
                    {"offsetBeats": 2, "semitones": -0.5},
                ]
            }
        )
    )
    assert valid.bend is not None
    assert [point.offsetBeats for point in valid.bend.points] == [0.0, 1.0, 2.0]

    invalid_points = [
        [{"offsetBeats": 0.5, "semitones": 0}, {"offsetBeats": 2, "semitones": 0}],
        [{"offsetBeats": 0, "semitones": 0}, {"offsetBeats": 1.5, "semitones": 0}],
        [
            {"offsetBeats": 0, "semitones": 0},
            {"offsetBeats": 1, "semitones": 0},
            {"offsetBeats": 1, "semitones": 1},
        ],
        [{"offsetBeats": 0, "semitones": 13}, {"offsetBeats": 2, "semitones": 0}],
        [{"offsetBeats": 0, "semitones": -13}, {"offsetBeats": 2, "semitones": 0}],
        [{"offsetBeats": 0, "semitones": 0}],
    ]
    for points in invalid_points:
        with pytest.raises(ValidationError):
            Note.model_validate(_note_payload(bend={"points": points}))


def test_slice_contour_truncates_and_interpolates() -> None:
    contour = _contour((0.0, 0.0), (1.0, 1.0), (2.0, 0.0))

    sliced = slice_contour(contour, 0.5, 1.5)

    assert sliced is not None
    assert [point.offset_seconds for point in sliced] == pytest.approx([0.0, 0.5, 1.0])
    assert [point.semitones for point in sliced] == pytest.approx([0.5, 1.0, 0.5])
    assert slice_contour(contour, 1.0, 1.0) is None


def test_adjust_bend_for_duration_extend_hold_and_truncate_interpolate() -> None:
    bend = _bend([(0.0, 0.0), (1.0, 1.0), (2.0, 0.0)])

    assert adjust_bend_for_duration(bend, 2.0, 2.0) is bend

    extended = adjust_bend_for_duration(bend, 2.0, 4.0)
    assert extended is not None
    assert [point.offsetBeats for point in extended.points] == pytest.approx([0.0, 1.0, 2.0, 4.0])
    assert [point.semitones for point in extended.points] == pytest.approx([0.0, 1.0, 0.0, 0.0])

    shortened = adjust_bend_for_duration(bend, 2.0, 1.5)
    assert shortened is not None
    assert [point.offsetBeats for point in shortened.points] == pytest.approx([0.0, 1.0, 1.5])
    assert [point.semitones for point in shortened.points] == pytest.approx([0.0, 1.0, 0.5])

    exact = adjust_bend_for_duration(bend, 2.0, 1.0)
    assert exact is not None
    assert [point.offsetBeats for point in exact.points] == pytest.approx([0.0, 1.0])
    assert [point.semitones for point in exact.points] == pytest.approx([0.0, 1.0])


def test_merge_contours_rebases_sources_and_preserves_target_metadata() -> None:
    target_bend = _contour((0.0, 0.0), (1.0, 0.5))
    source_bend = _contour((0.0, 0.0), (1.0, 0.0))
    target = transcribed_note(64, 0.0, 1.0, confidence=0.95, bend=target_bend)
    source = transcribed_note(63, 0.5, 1.5, confidence=0.8, bend=source_bend)

    merged = merge_legato_vibrato([target, source])

    assert len(merged) == 1
    note = merged[0]
    assert note.pitch == 64
    assert note.start_seconds == pytest.approx(0.0)
    assert note.end_seconds == pytest.approx(1.5)
    assert note.confidence == pytest.approx(0.95)
    assert note.bend is not None
    assert note.bend[0].offset_seconds == pytest.approx(0.0)
    assert note.bend[-1].offset_seconds == pytest.approx(1.5)
    assert note.bend[-1].semitones == pytest.approx(-1.0)
    assert any(
        math.isclose(point.offset_seconds, 0.5, abs_tol=1e-6)
        and math.isclose(point.semitones, -1.0, abs_tol=1e-6)
        for point in note.bend
    )


def test_merge_contours_returns_none_without_member_bends() -> None:
    assert merge_contours([(64, 0.0, 1.0, None)], 64, 0.0, 1.0) is None


def test_refine_onsets_and_note_conversion_preserve_bends() -> None:
    contour = _contour((0.0, 0.0), (0.5, 1.0), (1.0, 0.0))
    note = transcribed_note(64, 1.0, 2.0, bend=contour)

    refined = refine_onsets([note], [1.01], tolerance_ms=40)
    assert refined[0].start_seconds == pytest.approx(1.01)
    assert refined[0].end_seconds == pytest.approx(2.01)
    assert refined[0].bend == contour

    converted = notes_from_events([note], tempo_bpm=120.0)
    assert len(converted) == 1
    bend = converted[0].bend
    assert bend is not None
    assert [point.offsetBeats for point in bend.points] == pytest.approx([0.0, 1.0, 2.0])
    assert [point.semitones for point in bend.points] == pytest.approx([0.0, 1.0, 0.0])


def test_basic_pitch_transcriber_captures_and_simplifies_pitch_bends(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import basic_pitch.inference

    from app.services import transcription

    monkeypatch.setattr(
        transcription,
        "condition_audio_components",
        lambda _path, _config: ConditionedAudio(
            harmonic=np.zeros(256, dtype=np.float32),
            percussive=np.zeros(256, dtype=np.float32),
        ),
    )
    monkeypatch.setattr(transcription, "detect_percussive_onsets", lambda _audio: [])

    class FakeModel:
        pass

    def fake_predict(audio_path: Any, model: Any, **kwargs: Any) -> tuple[None, None, list[Any]]:
        return (
            None,
            None,
            [
                (0.1, 0.4, 64, 0.8, [0, 0, 3, 6, 3, 0, 0]),
                (0.5, 0.8, 67, 0.7, [0, 1, -1, 0]),
            ],
        )

    transcriber = BasicPitchTranscriber()
    monkeypatch.setattr(transcriber, "_get_model", lambda: FakeModel())
    monkeypatch.setattr(basic_pitch.inference, "predict", fake_predict)

    result = transcriber(
        tmp_path / "source.wav",
        AnalysisSettings(),
        AnalysisPipelineConfig(),
    )

    captured = result.notes[0].bend
    assert captured is not None
    assert len(captured) <= 16
    assert captured[0].offset_seconds == 0.0
    assert captured[-1].offset_seconds == pytest.approx(0.3)
    assert max(point.semitones for point in captured) == pytest.approx(2.0)
    assert result.notes[1].bend is None


def test_create_and_patch_note_requests_reject_bend(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    project = _upload_bent_project(upload_wav, transcriber)
    note = project["notes"][0]

    create_response = client.post(
        f"/api/projects/{project['id']}/notes",
        json={
            "pitch": 60,
            "startBeat": 0,
            "durationBeats": 1,
            "bend": {
                "points": [{"offsetBeats": 0, "semitones": 0}, {"offsetBeats": 1, "semitones": 1}]
            },
        },
    )
    assert create_response.status_code == 422, create_response.text
    create_body = create_response.json()
    assert create_body["error"]["code"] == "VALIDATION_ERROR"
    assert any("bend" in detail for detail in create_body["error"]["details"])

    patch_response = client.patch(
        f"/api/projects/{project['id']}/notes/{note['id']}",
        json={"bend": note["bend"]},
    )
    assert patch_response.status_code == 422, patch_response.text
    patch_body = patch_response.json()
    assert patch_body["error"]["code"] == "VALIDATION_ERROR"
    assert any("bend" in detail for detail in patch_body["error"]["details"])

    stored = client.get(f"/api/projects/{project['id']}").json()
    assert stored["notes"][0]["bend"] == note["bend"]


def test_detected_note_exposes_compact_bend_curve(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    project = _upload_bent_project(upload_wav, transcriber)

    bend = project["notes"][0]["bend"]
    assert [point["offsetBeats"] for point in bend["points"]] == pytest.approx([0.0, 1.0, 2.0])
    assert [point["semitones"] for point in bend["points"]] == pytest.approx([0.0, 1.0, 0.0])


def test_timing_edits_shift_extend_and_truncate_bends(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    project = _upload_bent_project(upload_wav, transcriber)
    note_id = project["notes"][0]["id"]
    initial_bend = project["notes"][0]["bend"]

    shifted_response = client.patch(
        f"/api/projects/{project['id']}/notes/{note_id}",
        json={"startBeat": 1.0},
    )
    assert shifted_response.status_code == 200, shifted_response.text
    shifted = shifted_response.json()["notes"][0]
    assert shifted["startBeat"] == pytest.approx(1.0)
    assert shifted["durationBeats"] == pytest.approx(2.0)
    assert shifted["bend"] == initial_bend

    extended_response = client.patch(
        f"/api/projects/{project['id']}/notes/{note_id}",
        json={"durationBeats": 4.0},
    )
    assert extended_response.status_code == 200, extended_response.text
    extended = extended_response.json()["notes"][0]
    assert extended["durationBeats"] == pytest.approx(4.0)
    assert [point["offsetBeats"] for point in extended["bend"]["points"]] == pytest.approx(
        [0.0, 1.0, 2.0, 4.0]
    )
    assert [point["semitones"] for point in extended["bend"]["points"]] == pytest.approx(
        [0.0, 1.0, 0.0, 0.0]
    )

    shortened_response = client.patch(
        f"/api/projects/{project['id']}/notes/{note_id}",
        json={"durationBeats": 1.5},
    )
    assert shortened_response.status_code == 200, shortened_response.text
    shortened = shortened_response.json()["notes"][0]
    assert shortened["durationBeats"] == pytest.approx(1.5)
    assert [point["offsetBeats"] for point in shortened["bend"]["points"]] == pytest.approx(
        [0.0, 1.0, 1.5]
    )
    assert [point["semitones"] for point in shortened["bend"]["points"]] == pytest.approx(
        [0.0, 1.0, 0.5]
    )


def test_quantize_preserves_bends_when_duration_is_unchanged(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    event = transcribed_note(
        64,
        0.04,
        0.54,
        bend=_contour((0.0, 0.0), (0.25, 1.0), (0.5, 0.0)),
    )
    project = _upload_bent_project(upload_wav, transcriber, events=[event])
    original_bend = project["notes"][0]["bend"]

    response = client.post(
        f"/api/projects/{project['id']}/quantize",
        json={"enabled": True, "grid": "1/8"},
    )

    assert response.status_code == 200, response.text
    snapped = response.json()
    assert snapped["notes"][0]["startBeat"] == pytest.approx(0.0)
    assert snapped["notes"][0]["durationBeats"] == pytest.approx(1.0)
    assert snapped["notes"][0]["bend"] == original_bend


def test_quantize_truncates_and_interpolates_bend_when_timing_shortens(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    event = transcribed_note(
        64,
        0.04,
        0.64,
        bend=_contour((0.0, 0.0), (0.3, 1.0), (0.6, 0.0)),
    )
    project = _upload_bent_project(upload_wav, transcriber, events=[event])

    response = client.post(
        f"/api/projects/{project['id']}/quantize",
        json={"enabled": True, "grid": "1/8"},
    )

    assert response.status_code == 200, response.text
    snapped = response.json()
    note = snapped["notes"][0]
    assert note["startBeat"] == pytest.approx(0.0)
    assert note["durationBeats"] == pytest.approx(1.0)
    assert [point["offsetBeats"] for point in note["bend"]["points"]] == pytest.approx(
        [0.0, 0.6, 1.0]
    )
    assert [point["semitones"] for point in note["bend"]["points"]] == pytest.approx(
        [0.0, 1.0, 1.0 / 3.0]
    )


def test_put_restores_and_round_trips_bends(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
    data_dir: Path,
) -> None:
    project = _upload_bent_project(upload_wav, transcriber)
    original_bend = project["notes"][0]["bend"]

    restore_body = copy.deepcopy(project)
    restore_body["title"] = "Saved with bends"
    restore_body["measures"] = []
    restore_body["notes"][0]["flags"] = ["string-overlap"]

    response = client.put(f"/api/projects/{project['id']}", json=restore_body)

    assert response.status_code == 200, response.text
    restored = response.json()
    assert restored["title"] == "Saved with bends"
    assert restored["notes"][0]["bend"] == original_bend
    assert restored["notes"][0]["flags"] == []
    stored = json.loads(
        (data_dir / "projects" / project["id"] / "project.json").read_text(encoding="utf-8")
    )
    assert stored["notes"][0]["bend"] == original_bend
    fetched = client.get(f"/api/projects/{project['id']}").json()
    assert fetched["notes"][0]["bend"] == original_bend


@pytest.mark.parametrize(
    "points",
    [
        [{"offsetBeats": 0.5, "semitones": 0}, {"offsetBeats": 2, "semitones": 0}],
        [{"offsetBeats": 0, "semitones": 0}, {"offsetBeats": 1.5, "semitones": 0}],
        [
            {"offsetBeats": 0, "semitones": 0},
            {"offsetBeats": 1, "semitones": 0},
            {"offsetBeats": 1, "semitones": 1},
        ],
        [{"offsetBeats": 0, "semitones": 13}, {"offsetBeats": 2, "semitones": 0}],
        [{"offsetBeats": 0, "semitones": 0}],
    ],
)
def test_put_rejects_invalid_bend_curves(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
    points: list[dict[str, Any]],
) -> None:
    project = _upload_bent_project(upload_wav, transcriber)
    before = client.get(f"/api/projects/{project['id']}").json()
    invalid = copy.deepcopy(project)
    invalid["notes"][0]["bend"] = {"points": points}

    response = client.put(f"/api/projects/{project['id']}", json=invalid)

    assert response.status_code == 422, response.text
    body = response.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert any("bend" in detail for detail in body["error"]["details"])
    after = client.get(f"/api/projects/{project['id']}").json()
    assert after == before


def test_legacy_project_without_bend_fields_loads_with_null_bends(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
    data_dir: Path,
) -> None:
    project = _upload_bent_project(upload_wav, transcriber)
    path = data_dir / "projects" / project["id"] / "project.json"
    stored = json.loads(path.read_text(encoding="utf-8"))
    for note in stored["notes"]:
        note.pop("bend", None)
    path.write_text(json.dumps(stored), encoding="utf-8")

    fetched = client.get(f"/api/projects/{project['id']}")

    assert fetched.status_code == 200, fetched.text
    assert all(note["bend"] is None for note in fetched.json()["notes"])
