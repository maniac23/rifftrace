from __future__ import annotations

import json
import math

import pytest

from app.models.project import Note
from app.services.quantization import (
    grid_score,
    onset_group_beats,
    select_rhythmic_grid,
)
from app.services.transcription import TranscribedNote
from tests.conftest import transcribed_note


def _upload_project(upload_wav, *, quantization: dict | None = None):
    data = {}
    if quantization is not None:
        data["quantization"] = json.dumps(quantization)
    response = upload_wav(data=data)
    assert response.status_code == 201, response.text
    return response.json()


def _patch_settings(client, project_id: str, payload: object):
    return client.patch(f"/api/projects/{project_id}", json=payload)


def _post_quantize(client, project_id: str, payload: object):
    return client.post(f"/api/projects/{project_id}/quantize", json=payload)


def _post_analyze(client, project_id: str, payload: object | None = None):
    return client.post(f"/api/projects/{project_id}/analyze", json=payload or {})


def _note(start_beat: float, *, pitch: int = 60, note_id: str | None = None) -> Note:
    return Note(
        id=note_id or f"note_{pitch}_{start_beat}",
        pitch=pitch,
        startBeat=start_beat,
        durationBeats=0.5,
        velocity=100,
        source="detected",
    )


def _events_from_beats_at_120_bpm(beats: list[float]) -> list[TranscribedNote]:
    # The fake tempo detector runs at 120 BPM, so one beat is 0.5 seconds.
    return [
        transcribed_note(52 + index, beat / 2, beat / 2 + 0.1, confidence=0.9)
        for index, beat in enumerate(beats)
    ]


def _timing(project: dict) -> list[tuple[str, float, float]]:
    return [(note["id"], note["startBeat"], note["durationBeats"]) for note in project["notes"]]


def test_patch_quantization_updates_settings_without_moving_fractional_notes(
    client, upload_wav, transcriber
):
    transcriber.events.append(transcribed_note(64, 0.05, 0.06, confidence=0.9))
    project = _upload_project(
        upload_wav,
        quantization={"enabled": False, "grid": "1/16"},
    )
    assert project["notes"][0]["startBeat"] == pytest.approx(0.1)
    assert project["notes"][0]["durationBeats"] == pytest.approx(0.02)

    before_timing = _timing(project)
    before_measures = project["measures"]

    response = _patch_settings(
        client,
        project["id"],
        {"quantization": {"enabled": True, "grid": "1/8"}},
    )

    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["quantization"] == {"enabled": True, "grid": "1/8"}
    assert _timing(updated) == before_timing
    assert updated["measures"] == before_measures
    assert updated["updatedAt"] != project["updatedAt"]
    fetched = client.get(f"/api/projects/{project['id']}").json()
    assert fetched["quantization"] == {"enabled": True, "grid": "1/8"}
    assert _timing(fetched) == before_timing


def test_post_quantize_snaps_starts_and_durations_with_minimum_grid_step(
    client, upload_wav, transcriber
):
    transcriber.events.extend(
        [
            transcribed_note(64, 0.05, 0.06, confidence=0.9),
            transcribed_note(67, 0.2, 0.33, confidence=0.9),
        ]
    )
    project = _upload_project(
        upload_wav,
        quantization={"enabled": False, "grid": "1/16"},
    )
    before = project["notes"]
    assert before[0]["startBeat"] == pytest.approx(0.1)

    response = _post_quantize(
        client,
        project["id"],
        {"enabled": True, "grid": "1/16"},
    )

    assert response.status_code == 200, response.text
    snapped = response.json()
    assert snapped["quantization"] == {"enabled": True, "grid": "1/16"}
    assert snapped["notes"][0]["startBeat"] == pytest.approx(0.0)
    assert snapped["notes"][0]["durationBeats"] == pytest.approx(0.25)
    assert snapped["notes"][1]["startBeat"] == pytest.approx(0.5)
    assert snapped["notes"][1]["durationBeats"] == pytest.approx(0.25)
    assert all(note["position"] is not None for note in snapped["notes"])
    assert snapped["notes"] != before
    assert snapped["updatedAt"] != project["updatedAt"]

    fetched = client.get(f"/api/projects/{project['id']}").json()
    assert fetched["notes"] == snapped["notes"]
    assert fetched["measures"] == snapped["measures"]


def test_post_quantize_disabled_updates_settings_without_moving_notes(
    client, upload_wav, transcriber
):
    transcriber.events.append(transcribed_note(64, 0.05, 0.06, confidence=0.9))
    project = _upload_project(
        upload_wav,
        quantization={"enabled": True, "grid": "1/8"},
    )
    original_notes = project["notes"]
    original_measures = project["measures"]

    response = _post_quantize(
        client,
        project["id"],
        {"enabled": False, "grid": "1/16"},
    )

    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["quantization"] == {"enabled": False, "grid": "1/16"}
    assert updated["notes"] == original_notes
    assert updated["measures"] == original_measures


@pytest.mark.parametrize(
    ("payload", "details"),
    [
        (None, ["quantization: must not be null."]),
        ("off", ["quantization: must be an object."]),
        ({"enabled": True, "grid": "1/16", "extra": 1}, ["quantization: contains unknown fields."]),
        ({"enabled": True}, ["quantization.grid: Field required"]),
        (
            {"enabled": True, "grid": "1/32"},
            ["quantization.grid: Input should be '1/8', '1/16', '1/8T' or '1/16T'"],
        ),
        (
            {"enabled": "yes", "grid": "1/16"},
            ["quantization.enabled: Value error, enabled must be a boolean"],
        ),
    ],
)
def test_invalid_quantization_settings_return_exact_errors_without_mutation(
    client, upload_wav, transcriber, payload, details
):
    transcriber.events.append(transcribed_note(64, 0.05, 0.06, confidence=0.9))
    project = _upload_project(upload_wav)
    before = client.get(f"/api/projects/{project['id']}").json()

    patch_response = _patch_settings(client, project["id"], {"quantization": payload})
    assert patch_response.status_code == 422, patch_response.text
    assert patch_response.json() == {
        "error": {
            "code": "VALIDATION_ERROR",
            "message": "Invalid project settings.",
            "details": details,
        }
    }
    assert client.get(f"/api/projects/{project['id']}").json() == before

    if payload is not None:
        quantize_response = _post_quantize(client, project["id"], payload)
        assert quantize_response.status_code == 422, quantize_response.text
        expected_details = (
            details if isinstance(payload, dict) else ["quantization: must be an object."]
        )
        assert quantize_response.json() == {
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Invalid project settings.",
                "details": expected_details,
            }
        }
        assert client.get(f"/api/projects/{project['id']}").json() == before


def test_quantize_missing_project_returns_not_found(client):
    response = _post_quantize(client, "proj_missing", {"enabled": True, "grid": "1/16"})
    assert response.status_code == 404
    assert response.json() == {
        "error": {"code": "PROJECT_NOT_FOUND", "message": "Project not found."}
    }


@pytest.mark.parametrize(("grid", "step"), [("1/8T", 1 / 3), ("1/16T", 1 / 6)])
def test_post_quantize_bakes_triplet_grid_timing_into_stored_notes(
    client, upload_wav, transcriber, grid, step
):
    transcriber.events.append(transcribed_note(64, 0.69, 0.72, confidence=0.9))
    project = _upload_project(
        upload_wav,
        quantization={"enabled": False, "grid": "1/8"},
    )
    assert project["notes"][0]["startBeat"] == pytest.approx(1.38)
    assert project["notes"][0]["durationBeats"] == pytest.approx(0.06)

    response = _post_quantize(
        client,
        project["id"],
        {"enabled": True, "grid": grid},
    )

    assert response.status_code == 200, response.text
    snapped = response.json()
    assert snapped["quantization"] == {"enabled": True, "grid": grid}
    assert snapped["notes"][0]["startBeat"] == pytest.approx(4 / 3)
    assert snapped["notes"][0]["durationBeats"] == pytest.approx(step)
    assert snapped["measures"] == [{"index": 0, "startBeat": 0.0, "durationBeats": 4.0}]
    fetched = client.get(f"/api/projects/{project['id']}").json()
    assert fetched["notes"] == snapped["notes"]


@pytest.mark.parametrize("grid", ["1/8", "1/16", "1/8T", "1/16T"])
def test_patch_accepts_all_straight_and_triplet_grids(client, upload_wav, grid):
    project = _upload_project(upload_wav)
    response = _patch_settings(
        client,
        project["id"],
        {"quantization": {"enabled": True, "grid": grid}},
    )
    assert response.status_code == 200, response.text
    assert response.json()["quantization"] == {"enabled": True, "grid": grid}


def test_grid_score_uses_mean_residual_density_penalty_and_triplet_bias():
    beats = [0.0, 0.3]

    assert grid_score(beats, "1/8") == pytest.approx((0.0 + 0.2) / 2 + 0.04)
    assert grid_score(beats, "1/16") == pytest.approx((0.0 + 0.05) / 2 + 0.04 * math.log2(4))
    assert grid_score(beats, "1/8T") == pytest.approx(
        (0.0 + abs(0.3 - 1 / 3)) / 2 + 0.04 * math.log2(3) + 0.015
    )
    assert grid_score(beats, "1/16T") == pytest.approx(
        (0.0 + abs(0.3 - 1 / 3)) / 2 + 0.04 * math.log2(6) + 0.015
    )


def test_grid_score_zero_residual_scores_show_density_and_triplet_penalties():
    assert grid_score([0.0], "1/8") == pytest.approx(0.04)
    assert grid_score([0.0], "1/16") == pytest.approx(0.08)
    assert grid_score([0.0], "1/8T") == pytest.approx(0.04 * math.log2(3) + 0.015)
    assert grid_score([0.0], "1/16T") == pytest.approx(0.04 * math.log2(6) + 0.015)


@pytest.mark.parametrize(
    ("beats", "expected"),
    [
        ([0.0, 0.5, 1.0, 1.5], "1/8"),
        ([0.0, 0.25, 0.5, 0.75], "1/16"),
        ([0.0, 1 / 3, 2 / 3, 1.0], "1/8T"),
        ([0.0, 1 / 6, 1 / 3, 1 / 2], "1/16T"),
    ],
)
def test_select_rhythmic_grid_picks_lowest_scoring_grid(beats, expected):
    assert select_rhythmic_grid(beats) == expected


def test_select_rhythmic_grid_returns_none_for_no_surviving_onset_groups():
    assert select_rhythmic_grid([]) is None


def test_select_rhythmic_grid_prefers_coarser_grid_on_straight_tie():
    # The 0.225 onset balances the 1/8-vs-1/16 residual difference at both scoring 0.085.
    beats = [0.0, 0.225, 0.5, 1.0, 1.5]

    assert grid_score(beats, "1/8") == pytest.approx(grid_score(beats, "1/16"))
    assert grid_score(beats, "1/8") < grid_score(beats, "1/8T")
    assert grid_score(beats, "1/8") < grid_score(beats, "1/16T")
    assert select_rhythmic_grid(beats) == "1/8"


def test_select_rhythmic_grid_prefers_straight_grid_over_coarser_triplet_on_tie():
    # This performed onset has equal scores on straight 1/16 and coarser triplet 1/8T.
    beats = [0.29086591668108974]

    assert grid_score(beats, "1/16") == pytest.approx(grid_score(beats, "1/8T"))
    assert grid_score(beats, "1/16") < grid_score(beats, "1/8")
    assert grid_score(beats, "1/16") < grid_score(beats, "1/16T")
    assert select_rhythmic_grid(beats) == "1/16"


def test_onset_group_beats_clusters_strummed_notes_within_project_tempo_window():
    notes = [
        _note(0.0, pitch=64, note_id="a"),
        _note(0.0, pitch=60, note_id="b"),
        _note(0.05, pitch=67, note_id="c"),
        _note(0.12, pitch=69, note_id="d"),
        _note(0.5, pitch=72, note_id="e"),
    ]

    # At 120 BPM the default 30 ms strum window is 0.06 beats.
    assert onset_group_beats(notes, tempo_bpm=120.0) == [0.0, 0.12, 0.5]


def test_onset_group_beats_uses_configured_window():
    notes = [
        _note(0.0, pitch=64, note_id="a"),
        _note(0.05, pitch=67, note_id="b"),
    ]

    assert onset_group_beats(notes, tempo_bpm=120.0) == [0.0]
    assert onset_group_beats(notes, tempo_bpm=120.0, strum_window_seconds=0.01) == [0.0, 0.05]


def test_create_with_quantization_enabled_selects_and_persists_grid(
    client, upload_wav, transcriber
):
    transcriber.events.extend(_events_from_beats_at_120_bpm([0.0, 1 / 3, 2 / 3, 1.0]))

    project = _upload_project(
        upload_wav,
        quantization={"enabled": True, "grid": "1/16"},
    )

    assert project["quantization"] == {"enabled": True, "grid": "1/8T"}
    assert [note["startBeat"] for note in project["notes"]] == [
        pytest.approx(beat) for beat in [0.0, 1 / 3, 2 / 3, 1.0]
    ]
    fetched = client.get(f"/api/projects/{project['id']}").json()
    assert fetched["quantization"] == {"enabled": True, "grid": "1/8T"}


def test_rerun_analysis_selects_and_persists_grid_when_enabled(client, upload_wav, transcriber):
    project = _upload_project(
        upload_wav,
        quantization={"enabled": False, "grid": "1/16T"},
    )
    assert project["quantization"] == {"enabled": False, "grid": "1/16T"}
    patch_response = _patch_settings(
        client,
        project["id"],
        {"quantization": {"enabled": True, "grid": "1/16T"}},
    )
    assert patch_response.status_code == 200, patch_response.text
    assert patch_response.json()["quantization"] == {"enabled": True, "grid": "1/16T"}

    transcriber.events[:] = _events_from_beats_at_120_bpm([0.0, 1 / 3, 2 / 3, 1.0])
    response = _post_analyze(client, project["id"])

    assert response.status_code == 200, response.text
    rerun = response.json()
    assert rerun["quantization"] == {"enabled": True, "grid": "1/8T"}
    assert client.get(f"/api/projects/{project['id']}").json()["quantization"] == {
        "enabled": True,
        "grid": "1/8T",
    }


def test_quantization_disabled_skips_selection_and_preserves_grid(client, upload_wav, transcriber):
    transcriber.events.extend(_events_from_beats_at_120_bpm([0.0, 1 / 3, 2 / 3, 1.0]))
    project = _upload_project(
        upload_wav,
        quantization={"enabled": False, "grid": "1/16T"},
    )
    assert project["quantization"] == {"enabled": False, "grid": "1/16T"}

    response = _post_analyze(client, project["id"])
    assert response.status_code == 200, response.text
    assert response.json()["quantization"] == {"enabled": False, "grid": "1/16T"}


def test_no_surviving_onset_groups_skips_selection_and_preserves_grid(
    client, upload_wav, transcriber
):
    project = _upload_project(
        upload_wav,
        quantization={"enabled": True, "grid": "1/8T"},
    )
    assert project["quantization"] == {"enabled": True, "grid": "1/8T"}

    transcriber.events[:] = _events_from_beats_at_120_bpm([0.0, 0.5, 1.0])
    first_analysis = _post_analyze(client, project["id"])
    assert first_analysis.status_code == 200, first_analysis.text
    assert first_analysis.json()["quantization"] == {"enabled": True, "grid": "1/8"}

    transcriber.events.clear()
    empty_analysis = _post_analyze(client, project["id"])
    assert empty_analysis.status_code == 200, empty_analysis.text
    assert empty_analysis.json()["quantization"] == {"enabled": True, "grid": "1/8"}


def test_user_grid_override_stands_until_next_analysis_selects_again(
    client, upload_wav, transcriber
):
    transcriber.events.extend(_events_from_beats_at_120_bpm([0.0, 0.5, 1.0, 1.5]))
    project = _upload_project(
        upload_wav,
        quantization={"enabled": True, "grid": "1/16"},
    )
    assert project["quantization"] == {"enabled": True, "grid": "1/8"}

    patch_response = _patch_settings(
        client,
        project["id"],
        {"quantization": {"enabled": True, "grid": "1/16T"}},
    )
    assert patch_response.status_code == 200, patch_response.text
    assert patch_response.json()["quantization"] == {"enabled": True, "grid": "1/16T"}

    quantize_response = _post_quantize(
        client,
        project["id"],
        {"enabled": True, "grid": "1/16T"},
    )
    assert quantize_response.status_code == 200, quantize_response.text
    assert quantize_response.json()["quantization"] == {"enabled": True, "grid": "1/16T"}
    assert client.get(f"/api/projects/{project['id']}").json()["quantization"] == {
        "enabled": True,
        "grid": "1/16T",
    }

    transcriber.events[:] = _events_from_beats_at_120_bpm([0.0, 1 / 3, 2 / 3, 1.0])
    analyze_response = _post_analyze(client, project["id"])
    assert analyze_response.status_code == 200, analyze_response.text
    assert analyze_response.json()["quantization"] == {"enabled": True, "grid": "1/8T"}
