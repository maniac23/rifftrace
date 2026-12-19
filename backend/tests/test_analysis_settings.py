from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.api import routes
from tests.conftest import transcribed_note

ANALYSIS_FAILED_ENVELOPE = {
    "error": {"code": "ANALYSIS_FAILED", "message": "Audio analysis failed."}
}


def _upload_project(upload_wav, *, data: dict[str, str] | None = None):
    response = upload_wav(data=data)
    assert response.status_code == 201, response.text
    return response.json()


def _patch_settings(client, project_id: str, payload: object):
    return client.patch(f"/api/projects/{project_id}", json=payload)


def _post_analyze(client, project_id: str, payload: object | None = None):
    if payload is None:
        return client.post(f"/api/projects/{project_id}/analyze")
    return client.post(f"/api/projects/{project_id}/analyze", json=payload)


def _analysis_data(**overrides: object) -> dict[str, str]:
    return {"analysis": json.dumps(overrides)}


def _flag_map(project: dict) -> dict[str, list[str]]:
    return {note["id"]: note["flags"] for note in project["notes"]}


def test_patch_analysis_stores_all_thresholds_without_transcribing_or_replacing_notes(
    client, upload_wav, transcriber
):
    transcriber.events.extend(
        [
            transcribed_note(64, 0.0, 0.5, confidence=0.9),
            transcribed_note(67, 0.6, 1.1, confidence=0.8),
        ]
    )
    project = _upload_project(upload_wav)
    before = client.get(f"/api/projects/{project['id']}").json()
    before_timing = [
        (note["id"], note["startBeat"], note["durationBeats"]) for note in before["notes"]
    ]

    payload = {
        "analysis": {
            "onsetThreshold": 0.42,
            "frameThreshold": 0.24,
            "minimumNoteLengthMs": 90,
            "lowConfidenceThreshold": 0.5,
        }
    }
    response = _patch_settings(client, project["id"], payload)

    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["analysis"]["onsetThreshold"] == pytest.approx(0.42)
    assert updated["analysis"]["frameThreshold"] == pytest.approx(0.24)
    assert updated["analysis"]["minimumNoteLengthMs"] == pytest.approx(90)
    assert updated["analysis"]["lowConfidenceThreshold"] == pytest.approx(0.5)
    assert updated["analysis"]["modelVersion"] == "basic-pitch-0.4.0"
    assert [
        (note["id"], note["startBeat"], note["durationBeats"]) for note in updated["notes"]
    ] == before_timing
    assert updated["measures"] == before["measures"]
    assert updated["updatedAt"] != before["updatedAt"]
    assert len(transcriber.calls) == 1
    assert client.get(f"/api/projects/{project['id']}").json() == updated


def test_patch_analysis_low_confidence_threshold_immediately_reevaluates_flags(
    client, upload_wav, transcriber
):
    transcriber.events.extend(
        [
            transcribed_note(64, 0.0, 0.5, confidence=0.42),
            transcribed_note(62, 0.5, 1.0, confidence=0.52),
            transcribed_note(60, 1.0, 1.5, confidence=0.48),
        ]
    )
    project = _upload_project(upload_wav, data=_analysis_data(lowConfidenceThreshold=0.5))
    assert _flag_map(project) == {
        project["notes"][0]["id"]: ["low-confidence"],
        project["notes"][1]["id"]: [],
        project["notes"][2]["id"]: ["low-confidence"],
    }

    confirmed_note = project["notes"][2]
    confirmed_response = client.patch(
        f"/api/projects/{project['id']}/notes/{confirmed_note['id']}",
        json={"reviewStatus": "confirmed"},
    )
    assert confirmed_response.status_code == 200, confirmed_response.text
    confirmed = confirmed_response.json()
    assert _flag_map(confirmed)[confirmed_note["id"]] == []
    original_ids = [note["id"] for note in confirmed["notes"]]
    calls_before = len(transcriber.calls)

    response = _patch_settings(
        client,
        project["id"],
        {"analysis": {"lowConfidenceThreshold": 0.7}},
    )

    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["analysis"]["lowConfidenceThreshold"] == pytest.approx(0.7)
    assert updated["analysis"]["onsetThreshold"] == pytest.approx(0.5)
    assert [note["id"] for note in updated["notes"]] == original_ids
    assert len(transcriber.calls) == calls_before
    flags = _flag_map(updated)
    assert flags[original_ids[0]] == ["low-confidence"]
    assert flags[original_ids[1]] == ["low-confidence"]
    assert flags[original_ids[2]] == []
    confirmed_after = updated["notes"][2]
    assert confirmed_after["reviewStatus"] == "confirmed"
    assert confirmed_after["editedByUser"] is False
    assert confirmed_after["source"] == "detected"
    assert [note["position"] for note in updated["notes"]] == [
        note["position"] for note in confirmed["notes"]
    ]

    lowered_response = _patch_settings(
        client,
        project["id"],
        {"analysis": {"lowConfidenceThreshold": 0.3}},
    )
    assert lowered_response.status_code == 200, lowered_response.text
    lowered_flags = _flag_map(lowered_response.json())
    assert lowered_flags[original_ids[0]] == []
    assert lowered_flags[original_ids[1]] == []
    assert lowered_flags[original_ids[2]] == []
    assert len(transcriber.calls) == calls_before


@pytest.mark.parametrize(
    ("payload", "detail_fragment"),
    [
        (None, "analysis: must be an object."),
        ("fast", "analysis: must be an object."),
        ({"modelVersion": "basic-pitch-0.4.0"}, "analysis: contains unknown fields."),
        ({"extra": 1}, "analysis: contains unknown fields."),
        ({"onsetThreshold": -0.1}, "analysis.onsetThreshold:"),
        ({"onsetThreshold": 1.1}, "analysis.onsetThreshold:"),
        ({"frameThreshold": 1.5}, "analysis.frameThreshold:"),
        ({"minimumNoteLengthMs": 0}, "analysis.minimumNoteLengthMs:"),
        ({"minimumNoteLengthMs": -25}, "analysis.minimumNoteLengthMs:"),
        ({"lowConfidenceThreshold": True}, "analysis.lowConfidenceThreshold:"),
        ({"lowConfidenceThreshold": "high"}, "analysis.lowConfidenceThreshold:"),
    ],
)
def test_invalid_analysis_patch_returns_validation_errors_without_mutation(
    client, upload_wav, transcriber, payload, detail_fragment
):
    transcriber.events.append(transcribed_note(64, 0.0, 0.5, confidence=0.9))
    project = _upload_project(upload_wav)
    before = client.get(f"/api/projects/{project['id']}").json()
    calls_before = len(transcriber.calls)

    response = _patch_settings(client, project["id"], {"analysis": payload})

    assert response.status_code == 422, response.text
    body = response.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert body["error"]["message"] == "Invalid project settings."
    assert any(detail_fragment in detail for detail in body["error"]["details"])
    assert client.get(f"/api/projects/{project['id']}").json() == before
    assert len(transcriber.calls) == calls_before


def test_rerun_analysis_replaces_notes_with_fresh_derived_content_and_preserves_project(
    client, upload_wav, transcriber, data_dir
):
    transcriber.events.extend(
        [
            transcribed_note(64, 0.0, 0.4, confidence=0.95),
            transcribed_note(67, 0.4, 0.8, confidence=0.9),
        ]
    )
    project = _upload_project(
        upload_wav,
        data={
            "title": "Drop D Riff",
            "tuning": json.dumps({"tuningId": "drop-d"}),
            "tempo": json.dumps({"bpm": 96, "source": "manual"}),
            "timeSignature": json.dumps({"numerator": 3, "denominator": 4}),
            "quantization": json.dumps({"enabled": True, "grid": "1/8"}),
            "analysis": json.dumps(
                {
                    "onsetThreshold": 0.4,
                    "frameThreshold": 0.25,
                    "minimumNoteLengthMs": 80,
                    "lowConfidenceThreshold": 0.8,
                }
            ),
        },
    )
    old_ids = {note["id"] for note in project["notes"]}
    assert old_ids
    source_path = Path(data_dir) / "projects" / project["id"] / "source.wav"
    project_file = Path(data_dir) / "projects" / project["id"] / "project.json"
    source_bytes = source_path.read_bytes()

    edited = client.patch(
        f"/api/projects/{project['id']}/notes/{project['notes'][0]['id']}",
        json={"reviewStatus": "confirmed", "pitch": 62},
    )
    assert edited.status_code == 200, edited.text
    added = client.post(
        f"/api/projects/{project['id']}/notes",
        json={"pitch": 60, "startBeat": 0, "durationBeats": 1},
    )
    assert added.status_code == 200, added.text
    before = client.get(f"/api/projects/{project['id']}").json()
    assert len(before["notes"]) == 3
    assert any(note["editedByUser"] for note in before["notes"])

    transcriber.events[:] = [
        transcribed_note(38, 0.0, 0.6, confidence=0.85),
        transcribed_note(64, 2.6, 3.3, confidence=0.46),
    ]
    calls_before = len(transcriber.calls)

    response = _post_analyze(client, project["id"], {})

    assert response.status_code == 200, response.text
    updated = response.json()
    assert len(transcriber.calls) == calls_before + 1
    call = transcriber.calls[-1]
    assert call.wav_path == source_path
    assert call.existed is True
    assert call.analysis.model_dump() == before["analysis"]

    assert updated["id"] == before["id"]
    assert updated["title"] == "Drop D Riff"
    assert updated["createdAt"] == before["createdAt"]
    assert updated["updatedAt"] != before["updatedAt"]
    assert updated["audio"] == before["audio"]
    assert updated["tuning"] == before["tuning"]
    assert updated["tuning"]["id"] == "drop-d"
    assert updated["timeSignature"] == {"numerator": 3, "denominator": 4}
    assert updated["quantization"] == {"enabled": True, "grid": "1/8"}
    assert updated["analysis"] == before["analysis"]
    assert updated["tempo"] == {"bpm": 96, "source": "manual", "confidence": None}

    new_ids = {note["id"] for note in updated["notes"]}
    assert len(updated["notes"]) == 2
    assert new_ids.isdisjoint(old_ids | {note["id"] for note in before["notes"]})
    for note in updated["notes"]:
        assert note["source"] == "detected"
        assert note["reviewStatus"] == "unreviewed"
        assert note["editedByUser"] is False
        assert note["position"] is not None
    first, second = updated["notes"]
    assert first["pitch"] == 38
    assert first["startBeat"] == pytest.approx(0)
    assert first["durationBeats"] == pytest.approx(0.96)
    assert first["position"] == {"string": 6, "fret": 0, "locked": False}
    assert first["confidence"] == pytest.approx(0.85)
    assert first["flags"] == []
    assert second["pitch"] == 64
    assert second["startBeat"] == pytest.approx(4.16)
    assert second["durationBeats"] == pytest.approx(1.12)
    assert second["confidence"] == pytest.approx(0.46)
    assert second["flags"] == ["low-confidence"]
    assert [measure["index"] for measure in updated["measures"]] == [0, 1]
    assert all(measure["durationBeats"] == pytest.approx(3.0) for measure in updated["measures"])

    fetched = client.get(f"/api/projects/{updated['id']}").json()
    assert fetched == updated
    assert json.loads(project_file.read_text(encoding="utf-8")) == updated
    assert source_path.read_bytes() == source_bytes
    assert not (project_file.parent / ".project.json.tmp").exists()


def test_rerun_analysis_accepts_explicit_threshold_and_tempo_overrides(
    client, upload_wav, transcriber
):
    transcriber.events.append(transcribed_note(64, 0.0, 0.5, confidence=0.9))
    project = _upload_project(
        upload_wav,
        data={
            "tuning": json.dumps({"tuningId": "drop-d"}),
            "tempo": json.dumps({"bpm": 96, "source": "manual"}),
            "timeSignature": json.dumps({"numerator": 3, "denominator": 4}),
            "quantization": json.dumps({"enabled": True, "grid": "1/8"}),
        },
    )
    before = client.get(f"/api/projects/{project['id']}").json()
    transcriber.events[:] = [transcribed_note(62, 1.0, 2.0, confidence=0.5)]
    override_analysis = {
        "onsetThreshold": 0.25,
        "frameThreshold": 0.35,
        "minimumNoteLengthMs": 90,
        "lowConfidenceThreshold": 0.95,
    }

    response = _post_analyze(
        client,
        project["id"],
        {
            "analysis": override_analysis,
            "tempo": {"bpm": 120, "source": "manual"},
        },
    )

    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["analysis"] == {
        **override_analysis,
        "modelVersion": "basic-pitch-0.4.0",
    }
    assert updated["tempo"] == {"bpm": 120.0, "source": "manual", "confidence": None}
    assert updated["tuning"] == before["tuning"]
    assert updated["timeSignature"] == before["timeSignature"]
    assert updated["quantization"] == before["quantization"]
    assert transcriber.calls[-1].analysis.model_dump() == updated["analysis"]
    note = updated["notes"][0]
    assert note["startBeat"] == pytest.approx(2.0)
    assert note["durationBeats"] == pytest.approx(2.0)
    assert note["flags"] == ["low-confidence"]
    assert client.get(f"/api/projects/{project['id']}").json() == updated


@pytest.mark.parametrize(
    ("payload", "detail_fragment"),
    [
        ([], "body: must be a JSON object."),
        ({"extra": True}, "body: contains unknown fields."),
        ({"analysis": None}, "analysis: must be an object."),
        ({"analysis": {"lowConfidenceThreshold": 2}}, "analysis.lowConfidenceThreshold:"),
        ({"tempo": None}, "tempo: must not be null."),
        ({"tempo": {"bpm": 0, "source": "manual"}}, "tempo.bpm:"),
        ({"tempo": {"bpm": 120, "source": "detected"}}, "tempo.source:"),
    ],
)
def test_analyze_rejects_invalid_overrides_without_running_or_mutating(
    client, upload_wav, transcriber, payload, detail_fragment
):
    transcriber.events.append(transcribed_note(64, 0.0, 0.5, confidence=0.9))
    project = _upload_project(upload_wav)
    before = client.get(f"/api/projects/{project['id']}").json()
    calls_before = len(transcriber.calls)

    response = _post_analyze(client, project["id"], payload)

    assert response.status_code == 422, response.text
    body = response.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert body["error"]["message"] == "Invalid project settings."
    assert any(detail_fragment in detail for detail in body["error"]["details"])
    assert client.get(f"/api/projects/{project['id']}").json() == before
    assert len(transcriber.calls) == calls_before


def test_analyze_failure_rolls_back_project_and_audio(
    client, app, upload_wav, transcriber, data_dir
):
    transcriber.events.append(transcribed_note(64, 0.0, 0.5, confidence=0.9))
    project = _upload_project(upload_wav)
    before = client.get(f"/api/projects/{project['id']}").json()
    project_dir = Path(data_dir) / "projects" / project["id"]
    project_file = project_dir / "project.json"
    source_path = project_dir / "source.wav"
    project_bytes = project_file.read_bytes()
    source_bytes = source_path.read_bytes()

    def failing_transcriber(_wav_path: Path, _analysis):
        raise RuntimeError("transcription exploded")

    app.state.transcriber = failing_transcriber
    response = _post_analyze(
        client,
        project["id"],
        {
            "analysis": {
                "onsetThreshold": 0.1,
                "frameThreshold": 0.1,
                "minimumNoteLengthMs": 100,
                "lowConfidenceThreshold": 0.99,
            },
            "tempo": {"bpm": 150, "source": "manual"},
        },
    )

    assert response.status_code == 500, response.text
    assert response.json() == ANALYSIS_FAILED_ENVELOPE
    assert client.get(f"/api/projects/{project['id']}").json() == before
    assert project_file.read_bytes() == project_bytes
    assert source_path.read_bytes() == source_bytes
    assert not (project_dir / ".project.json.tmp").exists()


def test_analyze_solver_failure_rolls_back_project(
    client, upload_wav, transcriber, data_dir, monkeypatch
):
    transcriber.events.append(transcribed_note(64, 0.0, 0.5, confidence=0.9))
    project = _upload_project(upload_wav)
    before = client.get(f"/api/projects/{project['id']}").json()
    project_file = Path(data_dir) / "projects" / project["id"] / "project.json"
    project_bytes = project_file.read_bytes()

    def failing_analysis(*_args, **_kwargs):
        raise RuntimeError("solver exploded")

    monkeypatch.setattr(routes, "analyze_transcription", failing_analysis)
    response = _post_analyze(client, project["id"])

    assert response.status_code == 500, response.text
    assert response.json() == ANALYSIS_FAILED_ENVELOPE
    assert client.get(f"/api/projects/{project['id']}").json() == before
    assert project_file.read_bytes() == project_bytes
    assert not (project_file.parent / ".project.json.tmp").exists()


def test_analyze_missing_project_returns_not_found(client):
    response = _post_analyze(client, "proj_missing", {})
    assert response.status_code == 404
    assert response.json() == {
        "error": {"code": "PROJECT_NOT_FOUND", "message": "Project not found."}
    }
