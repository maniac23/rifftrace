from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient


def _stored_audio_path(data_dir: Path, project_id: str) -> Path:
    return data_dir / "projects" / project_id / "source.wav"


def test_audio_route_streams_normalized_wav(
    client: TestClient, upload_wav: Callable[..., Any], data_dir: Path
) -> None:
    response = upload_wav()
    assert response.status_code == 201
    project = response.json()
    project_id = project["id"]

    audio_response = client.get(f"/api/projects/{project_id}/audio")
    assert audio_response.status_code == 200
    assert audio_response.headers["content-type"] == "audio/wav"
    assert audio_response.headers["accept-ranges"] == "bytes"
    stored = _stored_audio_path(data_dir, project_id)
    assert stored.is_file()
    raw = stored.read_bytes()
    assert audio_response.content == raw
    assert audio_response.headers["content-length"] == str(len(raw))
    assert raw[:4] == b"RIFF"
    assert raw[8:12] == b"WAVE"


def test_audio_route_supports_byte_ranges(
    client: TestClient, upload_wav: Callable[..., Any], data_dir: Path
) -> None:
    response = upload_wav()
    assert response.status_code == 201
    project_id = response.json()["id"]
    stored = _stored_audio_path(data_dir, project_id)
    raw = stored.read_bytes()
    total = len(raw)

    explicit = client.get(f"/api/projects/{project_id}/audio", headers={"Range": "bytes=0-99"})
    assert explicit.status_code == 206
    assert explicit.headers["content-type"] == "audio/wav"
    assert explicit.headers["accept-ranges"] == "bytes"
    assert explicit.headers["content-range"] == f"bytes 0-99/{total}"
    assert explicit.headers["content-length"] == "100"
    assert explicit.content == raw[:100]

    open_ended = client.get(f"/api/projects/{project_id}/audio", headers={"Range": "bytes=100-"})
    assert open_ended.status_code == 206
    assert open_ended.headers["content-range"] == f"bytes 100-{total - 1}/{total}"
    assert open_ended.content == raw[100:]

    suffix = client.get(f"/api/projects/{project_id}/audio", headers={"Range": "bytes=-50"})
    assert suffix.status_code == 206
    assert suffix.headers["content-range"] == f"bytes {total - 50}-{total - 1}/{total}"
    assert suffix.content == raw[-50:]

    clamped = client.get(
        f"/api/projects/{project_id}/audio", headers={"Range": f"bytes=10-{total + 500}"}
    )
    assert clamped.status_code == 206
    assert clamped.headers["content-range"] == f"bytes 10-{total - 1}/{total}"
    assert clamped.content == raw[10:]

    invalid = client.get(f"/api/projects/{project_id}/audio", headers={"Range": f"bytes={total}-"})
    assert invalid.status_code == 416
    assert invalid.headers["content-range"] == f"bytes */{total}"


def test_audio_route_returns_not_found_for_unknown_or_missing_audio(
    client: TestClient, upload_wav: Callable[..., Any], data_dir: Path
) -> None:
    unknown = client.get("/api/projects/proj_missing/audio")
    assert unknown.status_code == 404
    assert unknown.json()["error"]["code"] == "PROJECT_NOT_FOUND"

    response = upload_wav()
    assert response.status_code == 201
    project_id = response.json()["id"]
    _stored_audio_path(data_dir, project_id).unlink()

    missing = client.get(f"/api/projects/{project_id}/audio")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "PROJECT_NOT_FOUND"
    assert "audio" in missing.json()["error"]["message"].lower()
