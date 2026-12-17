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
from tests.conftest import fake_tempo_detector, make_wav_bytes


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
        "minimumNoteLengthMs": 125.0,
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
