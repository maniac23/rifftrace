from __future__ import annotations

import json

import pytest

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
