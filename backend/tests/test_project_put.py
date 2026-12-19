from __future__ import annotations

import copy
import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from tests.conftest import transcribed_note

ERROR_MESSAGE = "Invalid project settings."


def _upload(client: TestClient, upload_wav: Any, transcriber: Any) -> dict[str, Any]:
    transcriber.events = [
        transcribed_note(64, 0.0, 0.5, confidence=0.45),
        transcribed_note(60, 0.5, 1.0, confidence=0.8),
    ]
    response = upload_wav()
    assert response.status_code == 201
    return response.json()


def _put(client: TestClient, project_id: str, payload: Any) -> Any:
    return client.put(f"/api/projects/{project_id}", json=payload)


def _error_details(body: dict[str, Any]) -> list[str]:
    return body["error"]["details"]


def test_put_restores_full_project_ignoring_derived_fields_and_preserving_locks(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
    data_dir: Any,
) -> None:
    baseline = _upload(client, upload_wav, transcriber)
    project_id = baseline["id"]

    low_confidence_id = next(note["id"] for note in baseline["notes"] if note["pitch"] == 64)
    locked_note_response = client.post(
        f"/api/projects/{project_id}/notes",
        json={
            "pitch": 64,
            "startBeat": 2,
            "durationBeats": 1,
            "position": {"string": 1, "fret": 0, "locked": True},
        },
    )
    assert locked_note_response.status_code == 200
    locked_note = next(
        note for note in locked_note_response.json()["notes"] if note["startBeat"] == 2
    )
    confirm_response = client.patch(
        f"/api/projects/{project_id}/notes/{low_confidence_id}",
        json={"reviewStatus": "confirmed"},
    )
    assert confirm_response.status_code == 200

    snapshot = confirm_response.json()
    snapshot_notes = {note["id"]: note for note in snapshot["notes"]}
    locked_note_id = locked_note["id"]
    assert snapshot_notes[locked_note_id]["position"] == {
        "string": 1,
        "fret": 0,
        "locked": True,
    }
    assert snapshot_notes[low_confidence_id]["reviewStatus"] == "confirmed"
    assert snapshot_notes[low_confidence_id]["editedByUser"] is False
    snapshot["updatedAt"] = "2000-01-01T00:00:00.000Z"

    changed = client.patch(
        f"/api/projects/{project_id}",
        json={
            "title": "Changed title",
            "tempo": {"bpm": 90, "source": "manual"},
            "timeSignature": {"numerator": 3, "denominator": 4},
            "quantization": {"enabled": False, "grid": "1/8"},
            "analysis": {
                "onsetThreshold": 0.7,
                "frameThreshold": 0.4,
                "minimumNoteLengthMs": 200,
                "lowConfidenceThreshold": 0.9,
            },
        },
    )
    assert changed.status_code == 200
    assert (
        client.post(
            f"/api/projects/{project_id}/tuning",
            json={"tuningId": "drop-d"},
        ).status_code
        == 200
    )
    previous = client.get(f"/api/projects/{project_id}").json()
    assert previous["title"] == "Changed title"
    assert previous["tuning"]["id"] == "drop-d"

    restore_body = copy.deepcopy(snapshot)
    restore_body["measures"] = []
    for note in restore_body["notes"]:
        note["flags"] = ["string-overlap"]
        if note["id"] == low_confidence_id:
            note["position"] = {"string": 6, "fret": 24, "locked": False}
        if note["id"] == locked_note_id:
            note["position"] = {"string": 1, "fret": 0, "locked": True}

    response = _put(client, project_id, restore_body)

    assert response.status_code == 200
    restored = response.json()
    assert restored["id"] == baseline["id"]
    assert restored["createdAt"] == baseline["createdAt"]
    assert restored["audio"] == baseline["audio"]
    assert restored["title"] == snapshot["title"]
    assert restored["tempo"] == snapshot["tempo"]
    assert restored["timeSignature"] == snapshot["timeSignature"]
    assert restored["tuning"] == snapshot["tuning"]
    assert restored["quantization"] == snapshot["quantization"]
    assert restored["analysis"] == snapshot["analysis"]
    assert restored["updatedAt"] != snapshot["updatedAt"]
    assert restored["updatedAt"] > previous["updatedAt"]

    restored_notes = {note["id"]: note for note in restored["notes"]}
    assert set(restored_notes) == set(snapshot_notes)
    confirmed = restored_notes[low_confidence_id]
    assert confirmed["source"] == "detected"
    assert confirmed["confidence"] == 0.45
    assert confirmed["reviewStatus"] == "confirmed"
    assert confirmed["editedByUser"] is False
    assert confirmed["flags"] == []
    assert confirmed["position"] == {"string": 1, "fret": 0, "locked": False}
    locked = restored_notes[locked_note_id]
    assert locked["position"] == {"string": 1, "fret": 0, "locked": True}
    assert locked["source"] == "user"
    assert locked["editedByUser"] is True
    assert locked["flags"] == []
    assert all("string-overlap" not in note["flags"] for note in restored["notes"])

    assert restored["measures"] == [
        {"index": 0, "startBeat": 0.0, "durationBeats": 4.0},
    ]

    stored = json.loads(
        (data_dir / "projects" / project_id / "project.json").read_text(encoding="utf-8")
    )
    assert stored == restored


def test_put_accepts_custom_tuning_and_reorders_strings(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    project = _upload(client, upload_wav, transcriber)
    body = copy.deepcopy(project)
    body["tuning"] = {
        "id": "custom",
        "name": "  Open D  ",
        "strings": [
            {"string": 1, "openPitch": 62},
            {"string": 2, "openPitch": 57},
            {"string": 3, "openPitch": 54},
            {"string": 4, "openPitch": 50},
            {"string": 5, "openPitch": 45},
            {"string": 6, "openPitch": 38},
        ],
    }

    response = _put(client, project["id"], body)

    assert response.status_code == 200
    restored = response.json()
    assert restored["tuning"]["name"] == "Open D"
    assert [entry["string"] for entry in restored["tuning"]["strings"]] == [6, 5, 4, 3, 2, 1]
    assert [entry["openPitch"] for entry in restored["tuning"]["strings"]] == [
        38,
        45,
        50,
        54,
        57,
        62,
    ]


def test_put_ignores_malformed_derived_measures_and_flags(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    project = _upload(client, upload_wav, transcriber)
    body = copy.deepcopy(project)
    body["measures"] = {"bad": True}
    body["notes"][0]["flags"] = "not-a-list"
    body["notes"][1]["flags"] = [123]

    response = _put(client, project["id"], body)

    assert response.status_code == 200
    restored = response.json()
    assert restored["measures"] == [
        {"index": 0, "startBeat": 0.0, "durationBeats": 4.0},
    ]
    assert all(isinstance(note["flags"], list) for note in restored["notes"])
    assert all(
        flag in {"low-confidence", "out-of-range", "string-overlap"}
        for note in restored["notes"]
        for flag in note["flags"]
    )


def test_put_missing_project_returns_not_found(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    project = _upload(client, upload_wav, transcriber)

    response = _put(client, "proj_missing", project)

    assert response.status_code == 404
    assert response.json() == {
        "error": {"code": "PROJECT_NOT_FOUND", "message": "Project not found."}
    }


@pytest.mark.parametrize(
    ("mutate", "expected_details"),
    [
        (
            lambda body: [],
            ["body: must be a JSON object."],
        ),
        (
            lambda body: {**body, "extra": True},
            ["extra: Extra inputs are not permitted"],
        ),
        (
            lambda body: {**body, "id": "proj_other"},
            ["id: must match the path project id."],
        ),
        (
            lambda body: {**body, "createdAt": "2020-01-01T00:00:00.000Z"},
            ["createdAt: must match the stored project."],
        ),
        (
            lambda body: {
                **body,
                "audio": {**body["audio"], "originalFilename": "other.wav"},
            },
            ["audio: must match the stored project audio."],
        ),
        (
            lambda body: {
                **body,
                "tuning": {**body["tuning"], "name": "Not standard"},
            },
            ["tuning: built-in tuning 'standard' has fixed name and strings."],
        ),
        (
            lambda body: {
                **body,
                "notes": [
                    {**body["notes"][0], "pitch": 200},
                ],
            },
            ["notes.0.pitch: Input should be less than or equal to 127"],
        ),
        (
            lambda body: {
                **body,
                "notes": [
                    body["notes"][0],
                    {**body["notes"][1], "id": body["notes"][0]["id"]},
                ],
            },
            lambda body: [f"notes.1.id: duplicate note id '{body['notes'][0]['id']}'."],
        ),
        (
            lambda body: {
                **body,
                "notes": [
                    {
                        **body["notes"][0],
                        "pitch": 63,
                        "position": {"string": 1, "fret": 0, "locked": True},
                    },
                ],
            },
            ["notes.0.position: locked position sounds MIDI pitch 64 but note pitch is 63."],
        ),
    ],
)
def test_put_rejects_invalid_restores_and_leaves_stored_state_unchanged(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
    data_dir: Any,
    mutate: Any,
    expected_details: Any,
) -> None:
    project = _upload(client, upload_wav, transcriber)
    project_id = project["id"]
    before = client.get(f"/api/projects/{project_id}").json()
    disk_before = (data_dir / "projects" / project_id / "project.json").read_text(encoding="utf-8")
    restore_body = mutate(copy.deepcopy(project))
    resolved_details = (
        expected_details(restore_body) if callable(expected_details) else expected_details
    )

    response = _put(client, project_id, restore_body)

    assert response.status_code == 422
    assert response.json() == {
        "error": {
            "code": "VALIDATION_ERROR",
            "message": ERROR_MESSAGE,
            "details": resolved_details,
        }
    }
    assert client.get(f"/api/projects/{project_id}").json() == before
    assert (data_dir / "projects" / project_id / "project.json").read_text(
        encoding="utf-8"
    ) == disk_before


def test_put_rejects_omitted_body_with_validation_error(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    project = _upload(client, upload_wav, transcriber)

    response = client.put(f"/api/projects/{project['id']}")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert _error_details(response.json()) == ["body: must be a JSON object."]
    assert client.get(f"/api/projects/{project['id']}").json() == project
