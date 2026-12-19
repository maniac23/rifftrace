from __future__ import annotations

import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from tests.conftest import transcribed_note


def _project(upload_wav: Any, *, data: dict[str, str] | None = None) -> dict[str, Any]:
    response = upload_wav(data=data)
    assert response.status_code == 201, response.text
    return response.json()


def _post_note(
    client: TestClient, project_id: str, payload: dict[str, Any]
) -> tuple[int, dict[str, Any]]:
    response = client.post(f"/api/projects/{project_id}/notes", json=payload)
    return response.status_code, response.json()


def _patch_note(
    client: TestClient, project_id: str, note_id: str, payload: dict[str, Any]
) -> tuple[int, dict[str, Any]]:
    response = client.patch(f"/api/projects/{project_id}/notes/{note_id}", json=payload)
    return response.status_code, response.json()


def _delete_note(client: TestClient, project_id: str, note_id: str) -> tuple[int, dict[str, Any]]:
    response = client.delete(f"/api/projects/{project_id}/notes/{note_id}")
    return response.status_code, response.json()


def _note_by_id(project: dict[str, Any], note_id: str) -> dict[str, Any]:
    return next(note for note in project["notes"] if note["id"] == note_id)


def _error_details(body: dict[str, Any]) -> list[str]:
    return body["error"].get("details", [])


def test_create_user_note_snaps_timing_sets_metadata_derives_and_persists(
    client, data_dir, upload_wav
):
    project = _project(
        upload_wav,
        data={"quantization": json.dumps({"enabled": True, "grid": "1/8"})},
    )

    status, updated = _post_note(
        client,
        project["id"],
        {"pitch": 64, "startBeat": 1.38, "durationBeats": 0.06},
    )

    assert status == 200, updated
    assert updated["id"] == project["id"]
    assert updated["createdAt"] == project["createdAt"]
    assert updated["updatedAt"] > project["updatedAt"]
    assert len(updated["notes"]) == 1
    note = updated["notes"][0]
    assert note["id"].startswith("note_")
    assert note["pitch"] == 64
    assert note["startBeat"] == 1.5
    assert note["durationBeats"] == 0.5
    assert note["velocity"] == 100
    assert note["confidence"] is None
    assert note["source"] == "user"
    assert note["reviewStatus"] == "unreviewed"
    assert note["editedByUser"] is True
    assert note["position"] == {"string": 1, "fret": 0, "locked": False}
    assert note["flags"] == []
    assert updated["measures"] == [{"index": 0, "startBeat": 0.0, "durationBeats": 4.0}]

    stored = json.loads((data_dir / "projects" / project["id"] / "project.json").read_text())
    assert stored == updated
    assert client.get(f"/api/projects/{project['id']}").json() == updated


def test_create_note_snaps_to_sixteenth_and_minimum_step_when_quantization_disabled(
    client, upload_wav
):
    project = _project(
        upload_wav,
        data={"quantization": json.dumps({"enabled": False, "grid": "1/8"})},
    )

    status, updated = _post_note(
        client,
        project["id"],
        {"pitch": 60, "startBeat": 1.38, "durationBeats": 0.01},
    )

    assert status == 200, updated
    note = updated["notes"][0]
    assert note["startBeat"] == 1.5
    assert note["durationBeats"] == 0.25
    assert note["position"] == {"string": 2, "fret": 1, "locked": False}


def test_create_note_with_explicit_position_applies_position_rules(client, upload_wav):
    project = _project(upload_wav)

    status, locked = _post_note(
        client,
        project["id"],
        {
            "pitch": 60,
            "startBeat": 0,
            "durationBeats": 1,
            "position": {"string": 1, "fret": 0},
        },
    )
    assert status == 200, locked
    note = locked["notes"][0]
    assert note["pitch"] == 64
    assert note["position"] == {"string": 1, "fret": 0, "locked": True}

    status, unlocked = _post_note(
        client,
        project["id"],
        {
            "pitch": 62,
            "startBeat": 2,
            "durationBeats": 1,
            "position": {"string": 3, "fret": 7, "locked": False},
        },
    )
    assert status == 200, unlocked
    second = next(note for note in unlocked["notes"] if note["startBeat"] == 2)
    assert second["pitch"] == 62
    assert second["position"] == {"string": 2, "fret": 3, "locked": False}
    first = _note_by_id(unlocked, note["id"])
    assert first["position"] == {"string": 1, "fret": 0, "locked": True}


def test_position_edits_same_and_different_pitch_pitch_only_and_unlock(client, upload_wav):
    project = _project(upload_wav)
    _, with_note = _post_note(
        client,
        project["id"],
        {"pitch": 64, "startBeat": 0, "durationBeats": 1},
    )
    note_id = with_note["notes"][0]["id"]

    status, locked = _patch_note(
        client,
        project["id"],
        note_id,
        {"position": {"string": 2, "fret": 5}},
    )
    assert status == 200, locked
    note = _note_by_id(locked, note_id)
    assert note["pitch"] == 64
    assert note["position"] == {"string": 2, "fret": 5, "locked": True}
    assert note["editedByUser"] is True

    status, pitch_changed = _patch_note(
        client,
        project["id"],
        note_id,
        {"position": {"string": 3, "fret": 7}},
    )
    assert status == 200, pitch_changed
    note = _note_by_id(pitch_changed, note_id)
    assert note["pitch"] == 62
    assert note["position"] == {"string": 3, "fret": 7, "locked": True}

    status, unlocked = _patch_note(
        client,
        project["id"],
        note_id,
        {"position": {"string": 3, "fret": 7, "locked": False}},
    )
    assert status == 200, unlocked
    note = _note_by_id(unlocked, note_id)
    assert note["pitch"] == 62
    assert note["position"] == {"string": 2, "fret": 3, "locked": False}

    status, pitch_only = _patch_note(
        client,
        project["id"],
        note_id,
        {"pitch": 64},
    )
    assert status == 200, pitch_only
    note = _note_by_id(pitch_only, note_id)
    assert note["pitch"] == 64
    assert note["position"] == {"string": 1, "fret": 0, "locked": False}


def test_pitch_and_position_together_applies_position_rules(client, upload_wav):
    project = _project(upload_wav)
    _, with_note = _post_note(
        client,
        project["id"],
        {"pitch": 64, "startBeat": 0, "durationBeats": 1},
    )
    note_id = with_note["notes"][0]["id"]

    status, updated = _patch_note(
        client,
        project["id"],
        note_id,
        {"pitch": 60, "position": {"string": 2, "fret": 3}},
    )
    assert status == 200, updated
    note = _note_by_id(updated, note_id)
    assert note["pitch"] == 62
    assert note["position"] == {"string": 2, "fret": 3, "locked": True}

    status, unlocked = _patch_note(
        client,
        project["id"],
        note_id,
        {"pitch": 67, "position": {"string": 3, "fret": 7, "locked": False}},
    )
    assert status == 200, unlocked
    note = _note_by_id(unlocked, note_id)
    assert note["pitch"] == 62
    assert note["position"] == {"string": 2, "fret": 3, "locked": False}


def test_timing_and_velocity_edits_snap_preserve_review_and_locked_position(client, upload_wav):
    project = _project(
        upload_wav,
        data={"quantization": json.dumps({"enabled": True, "grid": "1/8"})},
    )
    _, with_note = _post_note(
        client,
        project["id"],
        {"pitch": 64, "startBeat": 0, "durationBeats": 1},
    )
    note_id = with_note["notes"][0]["id"]
    _, locked = _patch_note(
        client,
        project["id"],
        note_id,
        {"position": {"string": 2, "fret": 5}},
    )

    status, updated = _patch_note(
        client,
        project["id"],
        note_id,
        {"startBeat": 1.38, "durationBeats": 0.06, "velocity": 120},
    )
    assert status == 200, updated
    note = _note_by_id(updated, note_id)
    assert note["startBeat"] == 1.5
    assert note["durationBeats"] == 0.5
    assert note["velocity"] == 120
    assert note["reviewStatus"] == "unreviewed"
    assert note["editedByUser"] is True
    assert note["position"] == {"string": 2, "fret": 5, "locked": True}

    status, duration_only = _patch_note(
        client,
        project["id"],
        note_id,
        {"durationBeats": 0.26},
    )
    assert status == 200, duration_only
    note = _note_by_id(duration_only, note_id)
    assert note["startBeat"] == 1.5
    assert note["durationBeats"] == 0.5


def test_patch_timing_snaps_to_sixteenth_and_minimum_step_when_quantization_disabled(
    client, upload_wav
):
    project = _project(
        upload_wav,
        data={"quantization": json.dumps({"enabled": False, "grid": "1/8"})},
    )
    _, with_note = _post_note(
        client,
        project["id"],
        {"pitch": 64, "startBeat": 0, "durationBeats": 1},
    )
    note_id = with_note["notes"][0]["id"]

    status, updated = _patch_note(
        client,
        project["id"],
        note_id,
        {"startBeat": 1.38, "durationBeats": 0.01},
    )

    assert status == 200, updated
    note = _note_by_id(updated, note_id)
    assert note["startBeat"] == 1.5
    assert note["durationBeats"] == 0.25


def test_pitch_only_edit_clears_locked_position_and_resolves_playable(client, upload_wav):
    project = _project(upload_wav)
    _, with_note = _post_note(
        client,
        project["id"],
        {"pitch": 64, "startBeat": 0, "durationBeats": 1},
    )
    note_id = with_note["notes"][0]["id"]
    _, locked = _patch_note(
        client,
        project["id"],
        note_id,
        {"position": {"string": 2, "fret": 5}},
    )
    assert _note_by_id(locked, note_id)["position"] == {
        "string": 2,
        "fret": 5,
        "locked": True,
    }

    status, updated = _patch_note(client, project["id"], note_id, {"pitch": 67})

    assert status == 200, updated
    note = _note_by_id(updated, note_id)
    assert note["pitch"] == 67
    assert note["position"] == {"string": 1, "fret": 3, "locked": False}


def test_review_flow_on_detected_low_confidence_out_of_range_note(client, upload_wav, transcriber):
    transcriber.events.extend(
        [
            transcribed_note(pitch=5, start_seconds=0, end_seconds=0.5, confidence=0.45),
            transcribed_note(pitch=64, start_seconds=0, end_seconds=0.5, confidence=0.8),
        ]
    )
    project = _project(upload_wav)
    low_note = next(note for note in project["notes"] if note["pitch"] == 5)
    assert low_note["source"] == "detected"
    assert low_note["flags"] == ["low-confidence", "out-of-range"]
    assert low_note["editedByUser"] is False
    before = {
        key: low_note[key]
        for key in ("pitch", "startBeat", "durationBeats", "velocity", "position")
    }

    status, confirmed = _patch_note(
        client,
        project["id"],
        low_note["id"],
        {"reviewStatus": "confirmed"},
    )
    assert status == 200, confirmed
    note = _note_by_id(confirmed, low_note["id"])
    assert note["reviewStatus"] == "confirmed"
    assert note["editedByUser"] is False
    assert note["flags"] == ["out-of-range"]
    assert {
        key: note[key] for key in ("pitch", "startBeat", "durationBeats", "velocity", "position")
    } == before

    status, edited = _patch_note(
        client,
        project["id"],
        low_note["id"],
        {"velocity": 80},
    )
    assert status == 200, edited
    note = _note_by_id(edited, low_note["id"])
    assert note["editedByUser"] is True
    assert note["reviewStatus"] == "confirmed"
    assert note["flags"] == ["out-of-range"]

    status, unreviewed = _patch_note(
        client,
        project["id"],
        low_note["id"],
        {"reviewStatus": "unreviewed"},
    )
    assert status == 200, unreviewed
    note = _note_by_id(unreviewed, low_note["id"])
    assert note["reviewStatus"] == "unreviewed"
    assert note["editedByUser"] is True
    assert note["flags"] == ["low-confidence", "out-of-range"]


def test_review_status_preserves_string_overlap_and_reopen_restores_low_confidence(
    client, upload_wav, transcriber
):
    transcriber.events.extend(
        [
            transcribed_note(pitch=40, start_seconds=0.0, end_seconds=0.5, confidence=0.45),
            transcribed_note(pitch=64, start_seconds=2.0, end_seconds=2.5, confidence=0.8),
        ]
    )
    project = _project(upload_wav)
    detected = next(note for note in project["notes"] if note["pitch"] == 40)
    assert detected["position"] == {"string": 6, "fret": 0, "locked": False}
    assert detected["flags"] == ["low-confidence"]

    status, with_conflict = _post_note(
        client,
        project["id"],
        {
            "pitch": 64,
            "startBeat": 0,
            "durationBeats": 1,
            "position": {"string": 6, "fret": 0},
        },
    )
    assert status == 200, with_conflict
    detected = _note_by_id(with_conflict, detected["id"])
    assert detected["flags"] == ["low-confidence", "string-overlap"]

    status, confirmed = _patch_note(
        client,
        project["id"],
        detected["id"],
        {"reviewStatus": "confirmed"},
    )
    assert status == 200, confirmed
    note = _note_by_id(confirmed, detected["id"])
    assert note["reviewStatus"] == "confirmed"
    assert note["editedByUser"] is False
    assert note["flags"] == ["string-overlap"]

    status, reopened = _patch_note(
        client,
        project["id"],
        detected["id"],
        {"reviewStatus": "unreviewed"},
    )
    assert status == 200, reopened
    note = _note_by_id(reopened, detected["id"])
    assert note["reviewStatus"] == "unreviewed"
    assert note["editedByUser"] is False
    assert note["flags"] == ["low-confidence", "string-overlap"]


def test_confirmed_status_survives_content_edits_and_reopen_above_threshold_has_no_flag(
    client, upload_wav, transcriber
):
    transcriber.events.append(
        transcribed_note(pitch=64, start_seconds=0.0, end_seconds=0.5, confidence=0.8)
    )
    project = _project(upload_wav)
    note = project["notes"][0]
    assert note["flags"] == []

    status, confirmed = _patch_note(
        client,
        project["id"],
        note["id"],
        {"reviewStatus": "confirmed"},
    )
    assert status == 200, confirmed
    assert _note_by_id(confirmed, note["id"])["editedByUser"] is False

    status, edited = _patch_note(
        client,
        project["id"],
        note["id"],
        {"pitch": 67, "startBeat": 1, "durationBeats": 2},
    )
    assert status == 200, edited
    edited_note = _note_by_id(edited, note["id"])
    assert edited_note["reviewStatus"] == "confirmed"
    assert edited_note["editedByUser"] is True
    assert edited_note["pitch"] == 67
    assert edited_note["startBeat"] == 1
    assert edited_note["durationBeats"] == 2
    assert edited_note["flags"] == []

    status, reopened = _patch_note(
        client,
        project["id"],
        note["id"],
        {"reviewStatus": "unreviewed"},
    )
    assert status == 200, reopened
    reopened_note = _note_by_id(reopened, note["id"])
    assert reopened_note["reviewStatus"] == "unreviewed"
    assert reopened_note["editedByUser"] is True
    assert reopened_note["flags"] == []


def test_delete_note_recomputes_positions_flags_and_measures_without_dropping_others(
    client, upload_wav
):
    project = _project(upload_wav)
    _, with_first = _post_note(
        client,
        project["id"],
        {"pitch": 60, "startBeat": 0, "durationBeats": 2},
    )
    first_id = with_first["notes"][0]["id"]
    _, first_locked = _patch_note(
        client,
        project["id"],
        first_id,
        {"position": {"string": 2, "fret": 1}},
    )
    assert _note_by_id(first_locked, first_id)["position"] == {
        "string": 2,
        "fret": 1,
        "locked": True,
    }

    _, with_second = _post_note(
        client,
        project["id"],
        {"pitch": 60, "startBeat": 1, "durationBeats": 2},
    )
    second = next(note for note in with_second["notes"] if note["id"] != first_id)
    assert second["flags"] == []

    _, second_locked = _patch_note(
        client,
        project["id"],
        second["id"],
        {"position": {"string": 2, "fret": 1}},
    )
    second = _note_by_id(second_locked, second["id"])
    assert second["durationBeats"] == 2
    assert second["flags"] == []
    first = _note_by_id(second_locked, first_id)
    assert first["durationBeats"] == 1
    assert first["flags"] == []
    assert first["editedByUser"] is True
    assert len(second_locked["measures"]) == 1

    _, extra = _post_note(
        client,
        project["id"],
        {"pitch": 64, "startBeat": 5, "durationBeats": 1},
    )
    extra_note = next(note for note in extra["notes"] if note["id"] not in {first_id, second["id"]})
    assert len(extra["measures"]) == 2
    assert _note_by_id(extra, first_id)["position"] == {
        "string": 2,
        "fret": 1,
        "locked": True,
    }

    status, deleted_extra = _delete_note(client, project["id"], extra_note["id"])
    assert status == 200, deleted_extra
    assert len(deleted_extra["measures"]) == 1
    assert {note["id"] for note in deleted_extra["notes"]} == {first_id, second["id"]}
    first = _note_by_id(deleted_extra, first_id)
    assert first["position"] == {
        "string": 2,
        "fret": 1,
        "locked": True,
    }
    assert first["durationBeats"] == 1
    assert first["flags"] == []
    assert _note_by_id(deleted_extra, second["id"])["flags"] == []
    assert _note_by_id(deleted_extra, second["id"])["durationBeats"] == 2

    status, deleted_second = _delete_note(client, project["id"], second["id"])
    assert status == 200, deleted_second
    assert [note["id"] for note in deleted_second["notes"]] == [first_id]
    assert _note_by_id(deleted_second, first_id)["flags"] == []
    assert _note_by_id(deleted_second, first_id)["durationBeats"] == 1
    assert _note_by_id(deleted_second, first_id)["position"] == {
        "string": 2,
        "fret": 1,
        "locked": True,
    }


def test_note_routes_return_not_found_errors(client, upload_wav):
    project = _project(upload_wav)
    _, with_note = _post_note(
        client,
        project["id"],
        {"pitch": 64, "startBeat": 0, "durationBeats": 1},
    )
    note_id = with_note["notes"][0]["id"]
    another = _project(upload_wav)

    for status, body in [
        _post_note(client, "missing", {"pitch": 64, "startBeat": 0, "durationBeats": 1}),
        _patch_note(client, "missing", note_id, {"pitch": 60}),
        _delete_note(client, "missing", note_id),
    ]:
        assert status == 404
        assert body == {"error": {"code": "PROJECT_NOT_FOUND", "message": "Project not found."}}

    for status, body in [
        _patch_note(client, project["id"], "missing", {"pitch": 60}),
        _delete_note(client, project["id"], "missing"),
        _patch_note(client, another["id"], note_id, {"pitch": 60}),
        _delete_note(client, another["id"], note_id),
    ]:
        assert status == 404
        assert body == {"error": {"code": "NOTE_NOT_FOUND", "message": "Note not found."}}

    assert len(client.get(f"/api/projects/{project['id']}").json()["notes"]) == 1
    assert client.get(f"/api/projects/{another['id']}").json()["notes"] == []


@pytest.mark.parametrize(
    ("payload", "expected_field"),
    [
        ({"pitch": -1, "startBeat": 0, "durationBeats": 1}, "pitch"),
        ({"pitch": 128, "startBeat": 0, "durationBeats": 1}, "pitch"),
        ({"pitch": True, "startBeat": 0, "durationBeats": 1}, "pitch"),
        ({"pitch": 64, "startBeat": -0.25, "durationBeats": 1}, "startBeat"),
        ({"pitch": 64, "startBeat": 0, "durationBeats": 0}, "durationBeats"),
        ({"pitch": 64, "startBeat": 0, "durationBeats": -1}, "durationBeats"),
        ({"pitch": 64, "startBeat": 0, "durationBeats": True}, "durationBeats"),
        ({"pitch": 64, "startBeat": 0, "durationBeats": 1, "velocity": 0}, "velocity"),
        (
            {"pitch": 64, "startBeat": 0, "durationBeats": 1, "velocity": 128},
            "velocity",
        ),
        (
            {"pitch": 64, "startBeat": 0, "durationBeats": 1, "velocity": True},
            "velocity",
        ),
        (
            {"pitch": 64, "startBeat": 0, "durationBeats": 1, "source": "user"},
            "source",
        ),
        (
            {"pitch": 64, "startBeat": 0, "durationBeats": 1, "confidence": 0.5},
            "confidence",
        ),
        (
            {"pitch": 64, "startBeat": 0, "durationBeats": 1, "locked": True},
            "locked",
        ),
        (
            {
                "pitch": 64,
                "startBeat": 0,
                "durationBeats": 1,
                "position": {"string": 0, "fret": 0},
            },
            "position.string",
        ),
        (
            {
                "pitch": 64,
                "startBeat": 0,
                "durationBeats": 1,
                "position": {"string": 7, "fret": 0},
            },
            "position.string",
        ),
        (
            {
                "pitch": 64,
                "startBeat": 0,
                "durationBeats": 1,
                "position": {"string": True, "fret": 0},
            },
            "position.string",
        ),
        (
            {
                "pitch": 64,
                "startBeat": 0,
                "durationBeats": 1,
                "position": {"string": 1, "fret": -1},
            },
            "position.fret",
        ),
        (
            {
                "pitch": 64,
                "startBeat": 0,
                "durationBeats": 1,
                "position": {"string": 1, "fret": 25},
            },
            "position.fret",
        ),
        (
            {
                "pitch": 64,
                "startBeat": 0,
                "durationBeats": 1,
                "position": {"string": 1, "fret": False},
            },
            "position.fret",
        ),
        (
            {
                "pitch": 64,
                "startBeat": 0,
                "durationBeats": 1,
                "position": {"string": 1, "fret": 0, "locked": "yes"},
            },
            "position.locked",
        ),
        (
            {
                "pitch": 64,
                "startBeat": 0,
                "durationBeats": 1,
                "position": {"string": 1, "fret": 0, "extra": 1},
            },
            "position.extra",
        ),
        ({"pitch": 64, "durationBeats": 1}, "startBeat"),
        ({"pitch": 64, "startBeat": 0}, "durationBeats"),
    ],
)
def test_create_note_validation_errors(client, upload_wav, payload, expected_field):
    project = _project(upload_wav)

    status, body = _post_note(client, project["id"], payload)

    assert status == 422
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert body["error"]["message"] == "Invalid project settings."
    assert any(detail.startswith(f"{expected_field}:") for detail in _error_details(body)), body
    assert client.get(f"/api/projects/{project['id']}").json()["notes"] == []


@pytest.mark.parametrize(
    ("payload", "expected_field"),
    [
        ({"pitch": -1}, "pitch"),
        ({"pitch": 128}, "pitch"),
        ({"pitch": True}, "pitch"),
        ({"startBeat": -0.25}, "startBeat"),
        ({"startBeat": True}, "startBeat"),
        ({"durationBeats": 0}, "durationBeats"),
        ({"durationBeats": -1}, "durationBeats"),
        ({"durationBeats": True}, "durationBeats"),
        ({"velocity": 0}, "velocity"),
        ({"velocity": 128}, "velocity"),
        ({"velocity": True}, "velocity"),
        ({"source": "user"}, "source"),
        ({"confidence": 0.4}, "confidence"),
        ({"locked": True}, "locked"),
        ({"reviewStatus": "pending"}, "reviewStatus"),
        ({"position": {"string": 0, "fret": 0}}, "position.string"),
        ({"position": {"string": 7, "fret": 0}}, "position.string"),
        ({"position": {"string": 1, "fret": -1}}, "position.fret"),
        ({"position": {"string": 1, "fret": 25}}, "position.fret"),
        ({"position": {"string": 1, "fret": True}}, "position.fret"),
        ({"position": {"string": 1, "fret": 0, "locked": "no"}}, "position.locked"),
        ({"position": {"string": 1, "fret": 0, "extra": 1}}, "position.extra"),
    ],
)
def test_patch_note_validation_errors(client, upload_wav, payload, expected_field):
    project = _project(upload_wav)
    _, with_note = _post_note(
        client,
        project["id"],
        {"pitch": 64, "startBeat": 0, "durationBeats": 1},
    )
    note_id = with_note["notes"][0]["id"]

    status, body = _patch_note(client, project["id"], note_id, payload)

    assert status == 422
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert body["error"]["message"] == "Invalid project settings."
    assert any(detail.startswith(f"{expected_field}:") for detail in _error_details(body)), body
    assert client.get(f"/api/projects/{project['id']}").json() == with_note


@pytest.mark.parametrize(
    ("payload", "expected_details"),
    [
        (
            {"pitch": -1, "startBeat": 0, "durationBeats": 1},
            ["pitch: Input should be greater than or equal to 0"],
        ),
        (
            {"pitch": 64, "startBeat": 0, "durationBeats": True},
            ["durationBeats: Value error, beat value must be a number, not a boolean"],
        ),
        (
            {"pitch": 64, "startBeat": 0, "durationBeats": 1, "source": "user"},
            ["source: Extra inputs are not permitted"],
        ),
        (
            {
                "pitch": 64,
                "startBeat": 0,
                "durationBeats": 1,
                "position": {"string": 1, "fret": 0, "locked": "yes"},
            },
            ["position.locked: Value error, locked must be a boolean"],
        ),
    ],
)
def test_create_note_validation_details_are_exact(client, upload_wav, payload, expected_details):
    project = _project(upload_wav)

    status, body = _post_note(client, project["id"], payload)

    assert status == 422
    assert body == {
        "error": {
            "code": "VALIDATION_ERROR",
            "message": "Invalid project settings.",
            "details": expected_details,
        }
    }
    assert client.get(f"/api/projects/{project['id']}").json()["notes"] == []


@pytest.mark.parametrize(
    ("payload", "expected_details"),
    [
        (
            {"reviewStatus": "pending"},
            ["reviewStatus: Input should be 'unreviewed' or 'confirmed'"],
        ),
        (
            {"position": {"string": 0, "fret": 0}},
            ["position.string: Input should be greater than or equal to 1"],
        ),
        (
            {"position": {"string": 1, "fret": 25}},
            ["position.fret: Input should be less than or equal to 24"],
        ),
        (
            {"startBeat": True},
            ["startBeat: Value error, beat value must be a number, not a boolean"],
        ),
    ],
)
def test_patch_note_validation_details_are_exact(client, upload_wav, payload, expected_details):
    project = _project(upload_wav)
    _, with_note = _post_note(
        client,
        project["id"],
        {"pitch": 64, "startBeat": 0, "durationBeats": 1},
    )
    note_id = with_note["notes"][0]["id"]

    status, body = _patch_note(client, project["id"], note_id, payload)

    assert status == 422
    assert body == {
        "error": {
            "code": "VALIDATION_ERROR",
            "message": "Invalid project settings.",
            "details": expected_details,
        }
    }
    assert client.get(f"/api/projects/{project['id']}").json() == with_note


def test_patch_note_rejects_empty_or_null_fields(client, upload_wav):
    project = _project(upload_wav)
    _, with_note = _post_note(
        client,
        project["id"],
        {"pitch": 64, "startBeat": 0, "durationBeats": 1},
    )
    note_id = with_note["notes"][0]["id"]

    status, body = _patch_note(client, project["id"], note_id, {})
    assert status == 422
    assert body == {
        "error": {
            "code": "VALIDATION_ERROR",
            "message": "Invalid project settings.",
            "details": ["body: provide at least one note field."],
        }
    }

    status, body = _patch_note(
        client,
        project["id"],
        note_id,
        {"pitch": None, "position": None, "reviewStatus": None},
    )
    assert status == 422
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert _error_details(body) == [
        "pitch: must not be null.",
        "position: must not be null.",
        "reviewStatus: must not be null.",
    ]
    assert client.get(f"/api/projects/{project['id']}").json() == with_note


def test_position_sounding_pitch_out_of_midi_range_is_rejected(client, upload_wav):
    tuning = {
        "id": "custom",
        "name": "High tuning",
        "strings": [
            {"string": 6, "openPitch": 95},
            {"string": 5, "openPitch": 100},
            {"string": 4, "openPitch": 105},
            {"string": 3, "openPitch": 110},
            {"string": 2, "openPitch": 115},
            {"string": 1, "openPitch": 120},
        ],
    }
    project = _project(upload_wav, data={"tuning": json.dumps(tuning)})

    status, body = _post_note(
        client,
        project["id"],
        {
            "pitch": 64,
            "startBeat": 0,
            "durationBeats": 1,
            "position": {"string": 1, "fret": 8},
        },
    )
    assert status == 422
    assert body == {
        "error": {
            "code": "VALIDATION_ERROR",
            "message": "Invalid project settings.",
            "details": ["position: string 1 fret 8 sounds MIDI pitch 128; must be within 0-127."],
        }
    }

    _, with_note = _post_note(
        client,
        project["id"],
        {"pitch": 120, "startBeat": 0, "durationBeats": 1},
    )
    note_id = with_note["notes"][0]["id"]
    status, body = _patch_note(
        client,
        project["id"],
        note_id,
        {"position": {"string": 1, "fret": 8}},
    )
    assert status == 422
    assert body["error"]["details"] == [
        "position: string 1 fret 8 sounds MIDI pitch 128; must be within 0-127."
    ]
    assert client.get(f"/api/projects/{project['id']}").json() == with_note


@pytest.mark.parametrize(("grid", "step"), [("1/8T", 1 / 3), ("1/16T", 1 / 6)])
def test_triplet_edit_grids_snap_create_and_timing_edits_with_minimum_step(
    client, upload_wav, grid, step
):
    project = _project(
        upload_wav,
        data={"quantization": json.dumps({"enabled": True, "grid": grid})},
    )

    status, created = _post_note(
        client,
        project["id"],
        {"pitch": 64, "startBeat": 1.38, "durationBeats": 0.06},
    )
    assert status == 200, created
    note = created["notes"][0]
    assert note["startBeat"] == pytest.approx(4 / 3)
    assert note["durationBeats"] == pytest.approx(step)

    status, edited = _patch_note(
        client,
        project["id"],
        note["id"],
        {"startBeat": 1.7, "durationBeats": 0.01},
    )
    assert status == 200, edited
    note = _note_by_id(edited, note["id"])
    assert note["startBeat"] == pytest.approx(5 / 3)
    assert note["durationBeats"] == pytest.approx(step)
