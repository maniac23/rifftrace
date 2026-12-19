from __future__ import annotations

import io
import json
import wave
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.main import create_app
from app.models.project import Project, Tempo
from app.services.analysis_pipeline import AnalysisPipelineConfig, SolverConfig
from tests.conftest import fake_tempo_detector, make_wav_bytes, transcribed_note


def test_create_project_persists_metadata_and_normalized_audio(client, data_dir, upload_wav):
    response = upload_wav()

    assert response.status_code == 201
    project = response.json()
    assert project["id"].startswith("proj_")
    assert project["title"] == "riff"
    assert project["createdAt"].endswith("Z")
    assert project["updatedAt"] == project["createdAt"]
    assert project["audio"] == {
        "originalFilename": "riff.wav",
        "mimeType": "audio/wav",
        "durationSec": 1.0,
        "sampleRate": 44100,
        "channels": 1,
        "storedFile": "source.wav",
    }
    assert project["tempo"] == {"bpm": 120.0, "source": "detected", "confidence": 0.9}
    assert project["timeSignature"] == {"numerator": 4, "denominator": 4}
    assert project["tuning"] == {
        "id": "standard",
        "name": "Standard E",
        "strings": [
            {"string": 6, "openPitch": 40},
            {"string": 5, "openPitch": 45},
            {"string": 4, "openPitch": 50},
            {"string": 3, "openPitch": 55},
            {"string": 2, "openPitch": 59},
            {"string": 1, "openPitch": 64},
        ],
    }
    assert project["quantization"] == {"enabled": True, "grid": "1/16"}
    assert project["analysis"] == {
        "onsetThreshold": 0.5,
        "frameThreshold": 0.3,
        "minimumNoteLengthMs": 75.0,
        "lowConfidenceThreshold": 0.5,
        "modelVersion": "basic-pitch-0.4.0",
    }
    assert project["notes"] == []
    assert project["measures"] == [{"index": 0, "startBeat": 0.0, "durationBeats": 4.0}]

    project_dir = data_dir / "projects" / project["id"]
    stored = json.loads((project_dir / "project.json").read_text(encoding="utf-8"))
    assert stored == project
    source_wav = project_dir / "source.wav"
    assert source_wav.exists()
    with wave.open(io.BytesIO(source_wav.read_bytes()), "rb") as wav_file:
        assert wav_file.getnchannels() == 1
        assert wav_file.getsampwidth() == 2
        assert wav_file.getframerate() == 44100
    assert list((data_dir / "projects").glob(".staging-*")) == []


def test_title_defaults_to_filename_stem_truncated_to_80_characters(upload_wav):
    long_stem = "a" * 100
    response = upload_wav(filename=f"{long_stem}.wav")

    assert response.status_code == 201
    assert response.json()["title"] == "a" * 80


def test_optional_create_fields_are_validated_and_honored(upload_wav):
    custom_tuning = {
        "id": "custom",
        "name": "  My Tuning  ",
        "strings": [
            {"string": 1, "openPitch": 62},
            {"string": 2, "openPitch": 57},
            {"string": 3, "openPitch": 52},
            {"string": 4, "openPitch": 47},
            {"string": 5, "openPitch": 42},
            {"string": 6, "openPitch": 37},
        ],
    }
    response = upload_wav(
        data={
            "title": "  E minor riff  ",
            "tuning": json.dumps(custom_tuning),
            "tempo": json.dumps(128),
            "timeSignature": json.dumps({"numerator": 3, "denominator": 4}),
            "quantization": json.dumps({"enabled": False, "grid": "1/8"}),
            "analysis": json.dumps(
                {
                    "onsetThreshold": 0.6,
                    "frameThreshold": 0.4,
                    "minimumNoteLengthMs": 150,
                    "lowConfidenceThreshold": 0.7,
                }
            ),
        }
    )

    assert response.status_code == 201
    project = response.json()
    assert project["title"] == "E minor riff"
    assert project["tuning"]["id"] == "custom"
    assert project["tuning"]["name"] == "My Tuning"
    assert [entry["string"] for entry in project["tuning"]["strings"]] == [6, 5, 4, 3, 2, 1]
    assert project["tuning"]["strings"][0] == {"string": 6, "openPitch": 37}
    assert project["tempo"] == {"bpm": 128.0, "source": "manual", "confidence": None}
    assert project["timeSignature"] == {"numerator": 3, "denominator": 4}
    assert project["measures"] == [{"index": 0, "startBeat": 0.0, "durationBeats": 3.0}]
    assert project["quantization"] == {"enabled": False, "grid": "1/8"}
    assert project["analysis"] == {
        "onsetThreshold": 0.6,
        "frameThreshold": 0.4,
        "minimumNoteLengthMs": 150.0,
        "lowConfidenceThreshold": 0.7,
        "modelVersion": "basic-pitch-0.4.0",
    }


def test_builtin_tuning_id_override_is_honored(upload_wav):
    response = upload_wav(data={"tuning": json.dumps({"tuningId": "drop-d"})})

    assert response.status_code == 201
    tuning = response.json()["tuning"]
    assert tuning["id"] == "drop-d"
    assert tuning["name"] == "Drop D"
    assert tuning["strings"][0] == {"string": 6, "openPitch": 38}


def test_invalid_create_fields_return_canonical_validation_envelope(upload_wav):
    cases = [
        ("title", "   "),
        ("title", "x" * 81),
        ("tuning", "{not json"),
        ("tuning", json.dumps({"tuningId": "nope"})),
        (
            "tuning",
            json.dumps(
                {
                    "id": "custom",
                    "name": "Bad",
                    "strings": [
                        {"string": 1, "openPitch": 64},
                        {"string": 1, "openPitch": 64},
                        {"string": 3, "openPitch": 55},
                        {"string": 4, "openPitch": 50},
                        {"string": 5, "openPitch": 45},
                        {"string": 6, "openPitch": 40},
                    ],
                }
            ),
        ),
        ("tempo", "0"),
        ("tempo", json.dumps({"bpm": -10})),
        ("timeSignature", json.dumps({"numerator": 0, "denominator": 4})),
        ("timeSignature", json.dumps({"numerator": 4, "denominator": 3})),
        ("quantization", json.dumps({"enabled": True, "grid": "1/32"})),
        ("analysis", json.dumps({"onsetThreshold": 1.5})),
        ("analysis", json.dumps({"minimumNoteLengthMs": 0})),
        ("analysis", json.dumps({"modelVersion": "other"})),
    ]
    for field, value in cases:
        response = upload_wav(data={field: value})
        assert response.status_code == 422, (field, value, response.text)
        payload = response.json()
        assert payload["error"]["code"] == "VALIDATION_ERROR"
        assert payload["error"]["message"] == "Invalid project settings."
        assert isinstance(payload["error"]["details"], list)
        assert payload["error"]["details"]
        assert field in " ".join(payload["error"]["details"])


def test_unsupported_corrupt_empty_too_large_and_too_long_are_rejected_with_exact_codes(
    client, data_dir, upload_wav
):
    expected_messages = {
        "INVALID_AUDIO": "The audio file is unsupported, empty, corrupted, or cannot be decoded.",
        "AUDIO_TOO_LARGE": "Audio files must be 25 MB or smaller.",
        "AUDIO_TOO_LONG": "Audio must be 60 seconds or shorter.",
    }

    def assert_error(response, status: int, code: str) -> None:
        assert response.status_code == status, response.text
        payload = response.json()
        assert payload == {"error": {"code": code, "message": expected_messages[code]}}

    assert_error(upload_wav(filename="notes.txt"), 400, "INVALID_AUDIO")
    assert_error(upload_wav(content=b"not real audio", filename="broken.wav"), 400, "INVALID_AUDIO")
    assert_error(upload_wav(content=b"", filename="empty.wav"), 400, "INVALID_AUDIO")
    assert_error(
        upload_wav(content=b"\0" * (25 * 1024 * 1024 + 1), filename="huge.wav"),
        413,
        "AUDIO_TOO_LARGE",
    )
    long_wav = make_wav_bytes(61.0, frequency=0)
    assert_error(upload_wav(content=long_wav, filename="long.wav"), 413, "AUDIO_TOO_LONG")
    sub_millisecond_wav = make_wav_bytes(0.0004, frequency=0)
    assert_error(
        upload_wav(content=sub_millisecond_wav, filename="tiny.wav"),
        400,
        "INVALID_AUDIO",
    )

    assert client.get("/api/projects").json() == []
    project_dirs = [path for path in (data_dir / "projects").iterdir() if path.is_dir()]
    assert project_dirs == []


def test_list_summaries_detail_and_restart_persistence(client, data_dir, app, upload_wav):
    first = upload_wav(filename="first.wav").json()
    second = upload_wav(
        filename="second.mp3",
        content=make_wav_bytes(1.5),
        data={"title": "Second take"},
        content_type="audio/mpeg",
    )
    assert second.status_code == 201
    second_project = second.json()

    summaries = client.get("/api/projects").json()
    assert [item["id"] for item in summaries] == [second_project["id"], first["id"]]
    assert summaries[0] == {
        "id": second_project["id"],
        "title": "Second take",
        "createdAt": second_project["createdAt"],
        "updatedAt": second_project["updatedAt"],
        "originalFilename": "second.mp3",
        "format": "mp3",
        "durationSec": 1.5,
        "tempoBpm": 120.0,
        "tuningName": "Standard E",
        "noteCount": 0,
    }

    detail = client.get(f"/api/projects/{second_project['id']}")
    assert detail.status_code == 200
    assert detail.json() == second_project

    missing = client.get("/api/projects/proj_missing")
    assert missing.status_code == 404
    assert missing.json() == {
        "error": {"code": "PROJECT_NOT_FOUND", "message": "Project not found."}
    }

    restarted_app = create_app(data_dir=data_dir, tempo_detector=fake_tempo_detector)
    with TestClient(restarted_app) as restarted_client:
        assert restarted_client.get("/api/projects").json() == summaries
        detail_after_restart = restarted_client.get(f"/api/projects/{second_project['id']}")
        assert detail_after_restart.json() == second_project


def test_failed_write_never_leaves_partial_project_visible(
    app, client, data_dir, upload_wav, monkeypatch
):
    def fail_finalize(*_args, **_kwargs):
        raise OSError("disk full")

    monkeypatch.setattr(app.state.store, "finalize_project", fail_finalize)

    response = upload_wav()

    assert response.status_code == 500
    assert response.json() == {
        "error": {"code": "INTERNAL_ERROR", "message": "An unexpected server error occurred."}
    }
    assert client.get("/api/projects").json() == []
    visible = [path.name for path in (data_dir / "projects").iterdir()]
    assert visible == []


def test_analysis_failure_returns_analysis_failed_and_leaves_no_project(data_dir, upload_wav):
    def failing_detector(_wav_path: Path) -> Tempo:
        raise RuntimeError("boom")

    failing_app = create_app(data_dir=data_dir, tempo_detector=failing_detector)
    with TestClient(failing_app) as failing_client:
        response = failing_client.post(
            "/api/projects",
            files={"audio": ("riff.wav", make_wav_bytes(1.0), "audio/wav")},
        )
        assert response.status_code == 500
        assert response.json() == {
            "error": {"code": "ANALYSIS_FAILED", "message": "Audio analysis failed."}
        }
        assert failing_client.get("/api/projects").json() == []


def test_patch_project_updates_title_persists_and_reorders(client, data_dir, upload_wav):
    first = upload_wav(filename="first.wav").json()
    second = upload_wav(filename="second.mp3", content_type="audio/mpeg").json()
    assert [item["id"] for item in client.get("/api/projects").json()] == [
        second["id"],
        first["id"],
    ]

    response = client.patch(
        f"/api/projects/{first['id']}",
        json={"title": "  Renamed riff  "},
    )

    assert response.status_code == 200
    updated = response.json()
    assert updated["title"] == "Renamed riff"
    assert updated["id"] == first["id"]
    assert updated["createdAt"] == first["createdAt"]
    assert updated["updatedAt"] > first["updatedAt"]
    assert updated["audio"] == first["audio"]
    assert updated["tuning"] == first["tuning"]
    assert updated["notes"] == first["notes"]

    stored = json.loads(
        (data_dir / "projects" / first["id"] / "project.json").read_text(encoding="utf-8")
    )
    assert stored == updated
    assert (data_dir / "projects" / first["id"] / "source.wav").is_file()

    summaries = client.get("/api/projects").json()
    assert [item["id"] for item in summaries] == [first["id"], second["id"]]
    assert summaries[0]["title"] == "Renamed riff"
    assert summaries[0]["updatedAt"] == updated["updatedAt"]

    restarted_app = create_app(data_dir=data_dir, tempo_detector=fake_tempo_detector)
    with TestClient(restarted_app) as restarted_client:
        assert restarted_client.get(f"/api/projects/{first['id']}").json() == updated


def test_patch_project_tempo_override_sets_manual_preserves_note_beats(
    client, data_dir, transcriber, upload_wav
):
    transcriber.events = [
        transcribed_note(64, 0.0, 0.5),
        transcribed_note(60, 1.0, 1.5),
    ]
    project = upload_wav().json()
    assert project["tempo"] == {"bpm": 120.0, "source": "detected", "confidence": 0.9}
    assert [note["startBeat"] for note in project["notes"]] == [0.0, 2.0]
    assert [note["durationBeats"] for note in project["notes"]] == [1.0, 1.0]

    response = client.patch(
        f"/api/projects/{project['id']}",
        json={"tempo": {"bpm": 96, "source": "manual"}},
    )

    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["tempo"] == {"bpm": 96.0, "source": "manual", "confidence": None}
    assert updated["updatedAt"] > project["updatedAt"]
    assert updated["notes"] == project["notes"]
    assert [note["startBeat"] for note in updated["notes"]] == [0.0, 2.0]
    assert [note["durationBeats"] for note in updated["notes"]] == [1.0, 1.0]
    assert updated["measures"] == project["measures"]

    stored = json.loads(
        (data_dir / "projects" / project["id"] / "project.json").read_text(encoding="utf-8")
    )
    assert stored == updated
    summary = next(
        item for item in client.get("/api/projects").json() if item["id"] == project["id"]
    )
    assert summary["tempoBpm"] == 96.0
    assert summary["updatedAt"] == updated["updatedAt"]

    second = client.patch(
        f"/api/projects/{project['id']}",
        json={"tempo": {"bpm": 110}},
    )
    assert second.status_code == 200, second.text
    assert second.json()["tempo"] == {"bpm": 110.0, "source": "manual", "confidence": None}
    assert second.json()["updatedAt"] > updated["updatedAt"]
    assert second.json()["notes"] == project["notes"]


def test_patch_project_tempo_rebuilds_positions_for_tempo_dependent_onset_window(
    client, transcriber, upload_wav
):
    transcriber.events = [
        transcribed_note(46, 0.0, 0.5),
        transcribed_note(54, 0.025, 0.5),
    ]
    project = upload_wav().json()
    by_pitch = {note["pitch"]: note["position"] for note in project["notes"]}
    assert by_pitch[46] == {"string": 5, "fret": 1, "locked": False}
    assert by_pitch[54] == {"string": 4, "fret": 4, "locked": False}

    response = client.patch(
        f"/api/projects/{project['id']}",
        json={"tempo": {"bpm": 60, "source": "manual"}},
    )

    assert response.status_code == 200, response.text
    updated = response.json()
    by_pitch = {note["pitch"]: note["position"] for note in updated["notes"]}
    assert by_pitch[46] == {"string": 6, "fret": 6, "locked": False}
    assert by_pitch[54] == {"string": 4, "fret": 4, "locked": False}


def test_configured_solver_reaches_every_rebuild_flow(data_dir, transcriber):
    app = create_app(
        data_dir=data_dir,
        tempo_detector=fake_tempo_detector,
        transcriber=transcriber,
        pipeline_config=AnalysisPipelineConfig(solver=SolverConfig(maxFret=4)),
    )
    transcriber.events = [transcribed_note(69, 0.0, 0.5)]
    with TestClient(app) as client:
        uploaded = client.post(
            "/api/projects",
            files={"audio": ("riff.wav", make_wav_bytes(1.0), "audio/wav")},
        )
        assert uploaded.status_code == 201, uploaded.text
        project = uploaded.json()
        assert project["notes"][0]["position"] is None
        assert project["notes"][0]["flags"] == ["out-of-range"]

        created = client.post(
            f"/api/projects/{project['id']}/notes",
            json={"pitch": 70, "startBeat": 1.0, "durationBeats": 0.25, "velocity": 100},
        )
        assert created.status_code == 200, created.text
        edited_id = created.json()["notes"][-1]["id"]
        edited = client.patch(
            f"/api/projects/{project['id']}/notes/{edited_id}",
            json={"durationBeats": 0.5},
        )
        assert edited.status_code == 200, edited.text
        quantized = client.post(
            f"/api/projects/{project['id']}/quantize",
            json={"enabled": True, "grid": "1/16"},
        )
        assert quantized.status_code == 200, quantized.text
        retimed = client.patch(
            f"/api/projects/{project['id']}",
            json={"tempo": {"bpm": 90, "source": "manual"}},
        )
        assert retimed.status_code == 200, retimed.text

        tuned = client.post(
            f"/api/projects/{project['id']}/tuning",
            json={
                "tuning": {
                    "id": "custom",
                    "name": "High E Sharp",
                    "strings": [
                        {"string": 6, "openPitch": 40},
                        {"string": 5, "openPitch": 45},
                        {"string": 4, "openPitch": 50},
                        {"string": 3, "openPitch": 55},
                        {"string": 2, "openPitch": 59},
                        {"string": 1, "openPitch": 65},
                    ],
                }
            },
        )
        assert tuned.status_code == 200, tuned.text
        tuned_notes = {note["pitch"]: note for note in tuned.json()["notes"]}
        assert tuned_notes[69]["position"] == {"string": 1, "fret": 4, "locked": False}
        assert tuned_notes[70]["position"] is None
        assert tuned_notes[70]["flags"] == ["out-of-range"]

        restored = client.put(
            f"/api/projects/{project['id']}",
            json=tuned.json(),
        )
        assert restored.status_code == 200, restored.text
        restored_notes = {note["pitch"]: note for note in restored.json()["notes"]}
        assert restored_notes[69]["position"] == {
            "string": 1,
            "fret": 4,
            "locked": False,
        }
        assert restored_notes[70]["position"] is None
        assert restored_notes[70]["flags"] == ["out-of-range"]

        transcriber.events = [transcribed_note(70, 0.0, 0.5)]
        reanalyzed = client.post(
            f"/api/projects/{project['id']}/analyze",
            json={},
        )
        assert reanalyzed.status_code == 200, reanalyzed.text
        reanalyzed_notes = reanalyzed.json()["notes"]
        assert len(reanalyzed_notes) == 1
        assert reanalyzed_notes[0]["pitch"] == 70
        assert reanalyzed_notes[0]["position"] is None
        assert reanalyzed_notes[0]["flags"] == ["out-of-range"]


def test_configured_onset_window_reaches_grid_selection(data_dir, transcriber):
    app = create_app(
        data_dir=data_dir,
        tempo_detector=fake_tempo_detector,
        transcriber=transcriber,
        pipeline_config=AnalysisPipelineConfig(solver=SolverConfig(onsetWindowMs=10.0)),
    )
    transcriber.events = [
        transcribed_note(46, 0.0, 0.5),
        transcribed_note(54, 0.02, 0.5),
        transcribed_note(66, 1 / 12, 0.5),
    ]
    with TestClient(app) as client:
        uploaded = client.post(
            "/api/projects",
            files={"audio": ("riff.wav", make_wav_bytes(1.0), "audio/wav")},
        )
        assert uploaded.status_code == 201, uploaded.text
        project = uploaded.json()
        assert project["quantization"] == {"enabled": True, "grid": "1/8"}
        assert [note["pitch"] for note in project["notes"]] == [46, 54, 66]


def test_patch_project_time_signature_rebuilds_measures_and_preserves_note_beats(
    client, transcriber, upload_wav
):
    transcriber.events = [
        transcribed_note(64, 0.0, 0.5),
        transcribed_note(60, 2.5, 3.5),
    ]
    project = upload_wav().json()
    assert project["timeSignature"] == {"numerator": 4, "denominator": 4}
    assert project["notes"][1]["startBeat"] == 5.0
    assert project["notes"][1]["durationBeats"] == 2.0

    response = client.patch(
        f"/api/projects/{project['id']}",
        json={"timeSignature": {"numerator": 3, "denominator": 4}},
    )

    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["timeSignature"] == {"numerator": 3, "denominator": 4}
    assert updated["measures"] == [
        {"index": 0, "startBeat": 0.0, "durationBeats": 3.0},
        {"index": 1, "startBeat": 3.0, "durationBeats": 3.0},
        {"index": 2, "startBeat": 6.0, "durationBeats": 3.0},
    ]
    assert updated["notes"] == project["notes"]
    assert updated["updatedAt"] > project["updatedAt"]

    for numerator, denominator, expected_measures in (
        (
            1,
            2,
            [
                {"index": 0, "startBeat": 0.0, "durationBeats": 2.0},
                {"index": 1, "startBeat": 2.0, "durationBeats": 2.0},
                {"index": 2, "startBeat": 4.0, "durationBeats": 2.0},
                {"index": 3, "startBeat": 6.0, "durationBeats": 2.0},
            ],
        ),
        (
            16,
            16,
            [
                {"index": 0, "startBeat": 0.0, "durationBeats": 4.0},
                {"index": 1, "startBeat": 4.0, "durationBeats": 4.0},
            ],
        ),
    ):
        boundary = client.patch(
            f"/api/projects/{project['id']}",
            json={"timeSignature": {"numerator": numerator, "denominator": denominator}},
        )
        assert boundary.status_code == 200, boundary.text
        assert boundary.json()["timeSignature"] == {
            "numerator": numerator,
            "denominator": denominator,
        }
        assert boundary.json()["measures"] == expected_measures
        assert boundary.json()["notes"] == project["notes"]


def test_patch_project_rejects_invalid_tempo_and_meter_without_modifying_project(
    client, upload_wav
):
    project = upload_wav().json()
    original = client.get(f"/api/projects/{project['id']}").json()
    cases = [
        (
            {"tempo": {"bpm": 0, "source": "manual"}},
            ["tempo.bpm: must be a number greater than 0."],
        ),
        ({"tempo": -10}, ["tempo.bpm: must be a number greater than 0."]),
        ({"tempo": True}, ["tempo.bpm: must be a number greater than 0."]),
        ({"tempo": "fast"}, ["tempo.bpm: must be a number greater than 0."]),
        (
            {"tempo": {"bpm": 120, "source": "detected"}},
            ["tempo.source: manual override must use source 'manual'."],
        ),
        ({"tempo": {"source": "manual"}}, ["tempo.bpm: is required."]),
        ({"tempo": {"bpm": 120, "extra": 1}}, ["tempo: contains unknown fields."]),
        ({"tempo": None}, ["tempo: must not be null."]),
        (
            {"timeSignature": {"numerator": 0, "denominator": 4}},
            ["timeSignature.numerator: Input should be greater than or equal to 1"],
        ),
        (
            {"timeSignature": {"numerator": 17, "denominator": 4}},
            ["timeSignature.numerator: Input should be less than or equal to 16"],
        ),
        (
            {"timeSignature": {"numerator": 4, "denominator": 3}},
            ["timeSignature.denominator: Input should be 2, 4, 8 or 16"],
        ),
        (
            {"timeSignature": {"numerator": 4}},
            ["timeSignature.denominator: Field required"],
        ),
        (
            {"timeSignature": {"numerator": True, "denominator": 4}},
            ["timeSignature.numerator: Value error, numerator must be a number, not a boolean"],
        ),
        (
            {"timeSignature": {"numerator": 4, "denominator": 4, "extra": 1}},
            ["timeSignature: contains unknown fields."],
        ),
        ({"timeSignature": None}, ["timeSignature: must not be null."]),
        ({"timeSignature": []}, ["timeSignature: must be an object."]),
    ]
    for body, details in cases:
        response = client.patch(f"/api/projects/{project['id']}", json=body)
        assert response.status_code == 422, (body, response.text)
        assert response.json() == {
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Invalid project settings.",
                "details": details,
            }
        }
        assert client.get(f"/api/projects/{project['id']}").json() == original

    combined = client.patch(
        f"/api/projects/{project['id']}",
        json={"tempo": {"bpm": 96}, "timeSignature": {"numerator": 0, "denominator": 4}},
    )
    assert combined.status_code == 422
    assert client.get(f"/api/projects/{project['id']}").json() == original

    missing = client.patch("/api/projects/proj_missing", json={"tempo": {"bpm": 0}})
    assert missing.status_code == 404
    assert missing.json() == {
        "error": {"code": "PROJECT_NOT_FOUND", "message": "Project not found."}
    }


def test_patch_project_validates_title_and_missing_project(client, upload_wav):
    project = upload_wav().json()
    missing = client.patch("/api/projects/proj_missing", json={"title": "New title"})
    assert missing.status_code == 404
    assert missing.json() == {
        "error": {"code": "PROJECT_NOT_FOUND", "message": "Project not found."}
    }
    missing_invalid = client.patch("/api/projects/proj_missing", json={"title": ""})
    assert missing_invalid.status_code == 404
    assert missing_invalid.json() == missing.json()

    for title in ("", "   ", "x" * 81):
        response = client.patch(f"/api/projects/{project['id']}", json={"title": title})
        assert response.status_code == 422, (title, response.text)
        payload = response.json()
        assert payload["error"]["code"] == "VALIDATION_ERROR"
        assert payload["error"]["message"] == "Invalid project settings."
        assert payload["error"]["details"]
        assert "title" in " ".join(payload["error"]["details"])

    not_string = client.patch(f"/api/projects/{project['id']}", json={"title": 123})
    assert not_string.status_code == 422
    assert not_string.json()["error"]["code"] == "VALIDATION_ERROR"
    assert "title" in " ".join(not_string.json()["error"]["details"])

    assert client.get(f"/api/projects/{project['id']}").json()["title"] == "riff"

    boundary = client.patch(f"/api/projects/{project['id']}", json={"title": "y" * 80})
    assert boundary.status_code == 200
    assert boundary.json()["title"] == "y" * 80


def test_project_model_validates_title_length_after_trimming(upload_wav):
    project = upload_wav().json()

    boundary = Project.model_validate({**project, "title": f"  {'y' * 80}  "})
    assert boundary.title == "y" * 80
    with pytest.raises(ValidationError):
        Project.model_validate({**project, "title": f"  {'y' * 81}  "})


def test_delete_project_removes_directory_and_audio_assets(client, data_dir, upload_wav):
    first = upload_wav(filename="keep.wav").json()
    second = upload_wav(filename="remove.wav").json()
    second_dir = data_dir / "projects" / second["id"]
    assert (second_dir / "project.json").is_file()
    assert (second_dir / "source.wav").is_file()

    response = client.delete(f"/api/projects/{second['id']}")
    assert response.status_code == 204
    assert response.content == b""
    assert not second_dir.exists()
    assert [item["id"] for item in client.get("/api/projects").json()] == [first["id"]]
    assert (data_dir / "projects" / first["id"] / "source.wav").is_file()

    for method in (client.get, client.delete):
        missing = method(f"/api/projects/{second['id']}")
        assert missing.status_code == 404
        assert missing.json() == {
            "error": {"code": "PROJECT_NOT_FOUND", "message": "Project not found."}
        }

    missing_patch = client.patch(f"/api/projects/{second['id']}", json={"title": "Nope"})
    assert missing_patch.status_code == 404
    assert missing_patch.json() == {
        "error": {"code": "PROJECT_NOT_FOUND", "message": "Project not found."}
    }
    missing_delete = client.delete("/api/projects/proj_missing")
    assert missing_delete.status_code == 404
    assert missing_delete.json() == {
        "error": {"code": "PROJECT_NOT_FOUND", "message": "Project not found."}
    }
