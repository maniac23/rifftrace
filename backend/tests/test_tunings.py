from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.models.project import Tuning
from tests.conftest import FixtureTranscriber, transcribed_note

BUILTIN_CASES = [
    (
        "standard",
        "Standard E",
        [40, 45, 50, 55, 59, 64],
    ),
    (
        "drop-d",
        "Drop D",
        [38, 45, 50, 55, 59, 64],
    ),
    (
        "half-step-down",
        "Half-step down",
        [39, 44, 49, 54, 58, 63],
    ),
    (
        "dadgad",
        "DADGAD",
        [38, 45, 50, 55, 57, 62],
    ),
    (
        "open-g",
        "Open G",
        [38, 43, 50, 55, 59, 62],
    ),
]

PRESERVED_FIELDS = (
    "id",
    "pitch",
    "startBeat",
    "durationBeats",
    "velocity",
    "confidence",
    "source",
    "reviewStatus",
    "editedByUser",
)


def _upload_with_events(
    upload_wav: Any,
    transcriber: FixtureTranscriber,
    events: list[Any],
) -> dict[str, Any]:
    transcriber.events = events
    response = upload_wav()
    assert response.status_code == 201, response.text
    return response.json()


def _switch(client: TestClient, project_id: str, payload: dict[str, Any]) -> Any:
    return client.post(f"/api/projects/{project_id}/tuning", json=payload)


def _patch_note(
    client: TestClient,
    project_id: str,
    note_id: str,
    payload: dict[str, Any],
) -> dict[str, Any]:
    response = client.patch(f"/api/projects/{project_id}/notes/{note_id}", json=payload)
    assert response.status_code == 200, response.text
    return response.json()


def _note_summary(project: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {
        f"{note['pitch']}@{note['startBeat']}": {
            field: note[field] for field in (*PRESERVED_FIELDS, "position", "flags")
        }
        for note in project["notes"]
    }


def _stored_project(data_dir: Path, project_id: str) -> str:
    return (data_dir / "projects" / project_id / "project.json").read_text(encoding="utf-8")


@pytest.mark.parametrize(("tuning_id", "name", "open_pitches"), BUILTIN_CASES)
def test_builtin_tuning_switches_return_canonical_tunings(
    upload_wav: Any,
    client: TestClient,
    tuning_id: str,
    name: str,
    open_pitches: list[int],
) -> None:
    project = upload_wav().json()

    response = _switch(client, project["id"], {"tuningId": tuning_id})

    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["tuning"] == {
        "id": tuning_id,
        "name": name,
        "strings": [
            {"string": 6 - index, "openPitch": pitch} for index, pitch in enumerate(open_pitches)
        ],
    }
    assert client.get(f"/api/projects/{project['id']}").json() == updated


def test_tuning_change_preserves_note_fields_and_re_evaluates_locks_and_positions(
    upload_wav: Any,
    client: TestClient,
    transcriber: FixtureTranscriber,
) -> None:
    events = [
        transcribed_note(64, 0.0, 0.25, confidence=0.45),
        transcribed_note(40, 0.5, 0.75, confidence=0.55),
        transcribed_note(59, 1.0, 1.25, confidence=0.55),
        transcribed_note(55, 1.5, 1.75, confidence=0.45),
    ]
    project = _upload_with_events(upload_wav, transcriber, events)
    project_id = project["id"]
    notes_by_pitch = {note["pitch"]: note for note in project["notes"]}

    # Lock pitch 64 at a standard-tuning-only position and pitch 59 at a position
    # that remains valid in Drop D. Confirm the low-confidence pitch 55 note and
    # mark another note as edited so every preserved field is exercised.
    _patch_note(
        client,
        project_id,
        notes_by_pitch[64]["id"],
        {"position": {"string": 6, "fret": 24, "locked": True}},
    )
    _patch_note(
        client,
        project_id,
        notes_by_pitch[59]["id"],
        {"position": {"string": 2, "fret": 0, "locked": True}},
    )
    _patch_note(
        client,
        project_id,
        notes_by_pitch[55]["id"],
        {"reviewStatus": "confirmed"},
    )
    _patch_note(
        client,
        project_id,
        notes_by_pitch[40]["id"],
        {"velocity": 101},
    )
    added = client.post(
        f"/api/projects/{project_id}/notes",
        json={"pitch": 50, "startBeat": 3.0, "durationBeats": 0.5},
    )
    assert added.status_code == 200, added.text
    before = added.json()
    before_notes = _note_summary(before)

    response = _switch(client, project_id, {"tuningId": "drop-d"})

    assert response.status_code == 200, response.text
    updated = response.json()
    assert [note["id"] for note in updated["notes"]] == [note["id"] for note in before["notes"]]
    assert len(updated["notes"]) == len(before["notes"])
    for note in updated["notes"]:
        original = next(candidate for candidate in before["notes"] if candidate["id"] == note["id"])
        for field in PRESERVED_FIELDS:
            assert note[field] == original[field], field

    after_notes = _note_summary(updated)
    for key, original in before_notes.items():
        after = after_notes[key]
        for field in PRESERVED_FIELDS:
            assert after[field] == original[field]

    low_confidence = updated["notes"][0]
    assert low_confidence["flags"] == ["low-confidence"]
    unlocked_rederived = next(note for note in updated["notes"] if note["pitch"] == 40)
    assert unlocked_rederived["position"] == {"string": 6, "fret": 2, "locked": False}
    invalid_lock_cleared = next(note for note in updated["notes"] if note["pitch"] == 64)
    assert invalid_lock_cleared["position"] == {"string": 1, "fret": 0, "locked": False}
    valid_lock_preserved = next(note for note in updated["notes"] if note["pitch"] == 59)
    assert valid_lock_preserved["position"] == {"string": 2, "fret": 0, "locked": True}
    confirmed = next(note for note in updated["notes"] if note["pitch"] == 55)
    assert confirmed["reviewStatus"] == "confirmed"
    assert confirmed["flags"] == []

    first_drop_d_positions = {
        note["id"]: (note["position"], note["flags"]) for note in updated["notes"]
    }

    # A round trip through other tunings and back to Drop D is deterministic;
    # invalidated locks are not resurrected and the valid lock stays intact.
    for tuning_id in ("open-g", "standard", "drop-d"):
        response = _switch(client, project_id, {"tuningId": tuning_id})
        assert response.status_code == 200, response.text
        updated = response.json()

    repeated_positions = {
        note["id"]: (note["position"], note["flags"]) for note in updated["notes"]
    }
    assert repeated_positions == first_drop_d_positions
    valid_lock_after_round_trip = next(note for note in updated["notes"] if note["pitch"] == 59)
    assert valid_lock_after_round_trip["position"] == {
        "string": 2,
        "fret": 0,
        "locked": True,
    }


def test_custom_tuning_switch_trims_name_and_orders_strings_six_to_one(
    upload_wav: Any,
    client: TestClient,
) -> None:
    project = upload_wav().json()
    custom = {
        "id": "custom",
        "name": "  My Tuning  ",
        "strings": [
            {"string": 1, "openPitch": 64},
            {"string": 2, "openPitch": 59},
            {"string": 3, "openPitch": 55},
            {"string": 4, "openPitch": 50},
            {"string": 5, "openPitch": 45},
            {"string": 6, "openPitch": 37},
        ],
    }

    response = _switch(client, project["id"], {"tuning": custom})

    assert response.status_code == 200, response.text
    updated = response.json()
    assert (
        updated["tuning"]
        == Tuning(
            id="custom",
            name="My Tuning",
            strings=custom["strings"][::-1],
        ).model_dump()
    )
    assert [entry["string"] for entry in updated["tuning"]["strings"]] == [6, 5, 4, 3, 2, 1]
    assert updated["updatedAt"] > project["updatedAt"]


def _standard_tuning_strings() -> list[dict[str, Any]]:
    return [
        {"string": 6, "openPitch": 40},
        {"string": 5, "openPitch": 45},
        {"string": 4, "openPitch": 50},
        {"string": 3, "openPitch": 55},
        {"string": 2, "openPitch": 59},
        {"string": 1, "openPitch": 64},
    ]


@pytest.mark.parametrize(
    ("raw_name", "expected_name"),
    [
        ("  a  ", "a"),
        (f"  {'a' * 80}  ", "a" * 80),
    ],
)
def test_trimmed_custom_tuning_name_accepts_length_boundaries(
    upload_wav: Any,
    client: TestClient,
    raw_name: str,
    expected_name: str,
) -> None:
    project = upload_wav().json()

    response = _switch(
        client,
        project["id"],
        {
            "tuning": {
                "id": "custom",
                "name": raw_name,
                "strings": _standard_tuning_strings(),
            }
        },
    )

    assert response.status_code == 200, response.text
    assert response.json()["tuning"]["name"] == expected_name


@pytest.mark.parametrize("raw_name", ["", "   ", f"  {'b' * 81}  "])
def test_trimmed_custom_tuning_name_rejects_empty_and_overlong_values(
    upload_wav: Any,
    client: TestClient,
    raw_name: str,
) -> None:
    project = upload_wav().json()
    before = client.get(f"/api/projects/{project['id']}").json()

    response = _switch(
        client,
        project["id"],
        {
            "tuning": {
                "id": "custom",
                "name": raw_name,
                "strings": _standard_tuning_strings(),
            }
        },
    )

    assert response.status_code == 422, response.text
    body = response.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert body["error"]["message"] == "Invalid project settings."
    assert body["error"]["details"]
    assert client.get(f"/api/projects/{project['id']}").json() == before


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("string", True),
        ("string", 6.0),
        ("string", "6"),
        ("openPitch", True),
        ("openPitch", 40.0),
        ("openPitch", "40"),
    ],
)
def test_tuning_string_fields_reject_non_integer_values(
    upload_wav: Any,
    client: TestClient,
    field: str,
    value: object,
) -> None:
    project = upload_wav().json()
    before = client.get(f"/api/projects/{project['id']}").json()
    strings = _standard_tuning_strings()
    strings[0][field] = value

    response = _switch(
        client,
        project["id"],
        {
            "tuning": {
                "id": "custom",
                "name": "Strict integers",
                "strings": strings,
            }
        },
    )

    assert response.status_code == 422, response.text
    body = response.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert body["error"]["message"] == "Invalid project settings."
    assert body["error"]["details"]
    assert client.get(f"/api/projects/{project['id']}").json() == before


def test_tuning_switch_with_unplayable_notes_keeps_them_with_out_of_range_flag(
    upload_wav: Any,
    client: TestClient,
    transcriber: FixtureTranscriber,
) -> None:
    events = [
        transcribed_note(64, 0.0, 0.25, confidence=0.9),
        transcribed_note(42, 0.5, 0.75, confidence=0.9),
        transcribed_note(20, 1.0, 1.25, confidence=0.9),
    ]
    project = _upload_with_events(upload_wav, transcriber, events)
    project_id = project["id"]
    before_ids = [note["id"] for note in project["notes"]]
    low_tuning = {
        "id": "custom",
        "name": "Low tuning",
        "strings": [
            {"string": 6, "openPitch": 30},
            {"string": 5, "openPitch": 30},
            {"string": 4, "openPitch": 30},
            {"string": 3, "openPitch": 30},
            {"string": 2, "openPitch": 30},
            {"string": 1, "openPitch": 30},
        ],
    }

    response = _switch(client, project_id, {"tuning": low_tuning})

    assert response.status_code == 200, response.text
    updated = response.json()
    assert [note["id"] for note in updated["notes"]] == before_ids
    assert len(updated["notes"]) == 3
    by_pitch = {note["pitch"]: note for note in updated["notes"]}
    assert by_pitch[64]["position"] is None
    assert by_pitch[64]["flags"] == ["out-of-range"]
    assert by_pitch[20]["position"] is None
    assert by_pitch[20]["flags"] == ["out-of-range"]
    assert by_pitch[42]["position"] == {"string": 1, "fret": 12, "locked": False}
    assert by_pitch[42]["flags"] == []
    assert client.get(f"/api/projects/{project_id}").json() == updated

    response = _switch(client, project_id, {"tuningId": "standard"})
    assert response.status_code == 200, response.text
    restored = response.json()
    assert len(restored["notes"]) == 3
    restored_by_pitch = {note["pitch"]: note for note in restored["notes"]}
    assert restored_by_pitch[64]["position"] == {"string": 1, "fret": 0, "locked": False}
    assert restored_by_pitch[64]["flags"] == []
    assert restored_by_pitch[42]["position"] == {"string": 6, "fret": 2, "locked": False}
    assert restored_by_pitch[42]["flags"] == []
    assert restored_by_pitch[20]["position"] is None
    assert restored_by_pitch[20]["flags"] == ["out-of-range"]


def test_invalid_tuning_requests_return_exact_envelope_and_never_modify_project(
    upload_wav: Any,
    client: TestClient,
    data_dir: Path,
) -> None:
    project = upload_wav().json()
    project_id = project["id"]
    before = client.get(f"/api/projects/{project_id}").json()
    before_stored = _stored_project(data_dir, project_id)
    valid_strings = [
        {"string": 6, "openPitch": 40},
        {"string": 5, "openPitch": 45},
        {"string": 4, "openPitch": 50},
        {"string": 3, "openPitch": 55},
        {"string": 2, "openPitch": 59},
        {"string": 1, "openPitch": 64},
    ]
    invalid_payloads: list[Any] = [
        {},
        {"tuningId": "standard", "tuning": {"id": "custom"}},
        {"tuningId": "nope"},
        {"tuningId": 123},
        {"tuningId": "standard", "extra": True},
        {"tuning": "nope"},
        {"tuning": {"id": "standard"}},
        {"tuning": {"id": "standard", "name": "Standard E", "strings": valid_strings}},
        {"tuning": {"id": "custom", "name": "   ", "strings": valid_strings}},
        {"tuning": {"id": "custom", "name": "x" * 81, "strings": valid_strings}},
        {"tuning": {"id": "custom", "strings": valid_strings}},
        {"tuning": {"id": "custom", "name": "Short", "strings": valid_strings[:5]}},
        {
            "tuning": {
                "id": "custom",
                "name": "Duplicate",
                "strings": [
                    {"string": 6, "openPitch": 40},
                    {"string": 6, "openPitch": 41},
                    {"string": 4, "openPitch": 50},
                    {"string": 3, "openPitch": 55},
                    {"string": 2, "openPitch": 59},
                    {"string": 1, "openPitch": 64},
                ],
            }
        },
        {
            "tuning": {
                "id": "custom",
                "name": "Bad string",
                "strings": [
                    {"string": 0, "openPitch": 40},
                    *valid_strings[1:],
                ],
            }
        },
        {
            "tuning": {
                "id": "custom",
                "name": "Low pitch",
                "strings": [
                    {"string": 6, "openPitch": -1},
                    *valid_strings[1:],
                ],
            }
        },
        {
            "tuning": {
                "id": "custom",
                "name": "High pitch",
                "strings": [
                    {"string": 6, "openPitch": 128},
                    *valid_strings[1:],
                ],
            }
        },
        {
            "tuning": {
                "id": "custom",
                "name": "Fractional pitch",
                "strings": [
                    {"string": 6, "openPitch": 40.5},
                    *valid_strings[1:],
                ],
            }
        },
        {
            "tuning": {
                "id": "custom",
                "name": "String pitch",
                "strings": [
                    {"string": 6, "openPitch": "40"},
                    *valid_strings[1:],
                ],
            }
        },
        {
            "tuning": {
                "id": "custom",
                "name": "Boolean pitch",
                "strings": [
                    {"string": 6, "openPitch": True},
                    *valid_strings[1:],
                ],
            }
        },
        {"tuning": {"id": "weird", "name": "Weird", "strings": valid_strings}},
        {
            "tuning": {
                "id": "custom",
                "name": "Extra field",
                "strings": valid_strings,
                "extra": True,
            }
        },
    ]

    for payload in invalid_payloads:
        response = _switch(client, project_id, payload)
        assert response.status_code == 422, (payload, response.text)
        body = response.json()
        assert set(body) == {"error"}
        assert set(body["error"]) == {"code", "message", "details"}
        assert body["error"]["code"] == "VALIDATION_ERROR"
        assert body["error"]["message"] == "Invalid project settings."
        assert isinstance(body["error"]["details"], list)
        assert body["error"]["details"]
        assert all(isinstance(detail, str) and detail for detail in body["error"]["details"])
        assert client.get(f"/api/projects/{project_id}").json() == before
        assert _stored_project(data_dir, project_id) == before_stored

    missing = _switch(client, "missing-project", {"tuningId": "drop-d"})
    assert missing.status_code == 404
    assert missing.json() == {
        "error": {"code": "PROJECT_NOT_FOUND", "message": "Project not found."}
    }


def test_non_object_tuning_request_uses_canonical_validation_envelope(
    upload_wav: Any,
    client: TestClient,
) -> None:
    project = upload_wav().json()

    response = client.post(
        f"/api/projects/{project['id']}/tuning",
        content=json.dumps(["drop-d"]),
        headers={"Content-Type": "application/json"},
    )

    assert response.status_code == 422, response.text
    body = response.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert body["error"]["message"] == "Invalid project settings."
    assert body["error"]["details"]
