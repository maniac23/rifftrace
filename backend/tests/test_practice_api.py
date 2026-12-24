from __future__ import annotations

import hashlib
import io
import json
import subprocess
from pathlib import Path
from typing import Any

import mido
import pytest
from fastapi.testclient import TestClient

from app.main import create_app, default_data_dir
from app.services.practice_limits import PracticeLimits
from tests.conftest import make_wav_bytes


def make_midi_bytes(
    *,
    midi_type: int = 1,
    ticks_per_beat: int = 480,
    tracks: list[list[tuple[int, Any]]] | None = None,
) -> bytes:
    if tracks is None:
        tracks = [
            [
                (0, mido.MetaMessage("set_tempo", tempo=500_000, time=0)),
                (0, mido.MetaMessage("time_signature", numerator=4, denominator=4, time=0)),
            ],
            [
                (0, mido.Message("note_on", note=64, velocity=90, channel=0, time=0)),
                (0, mido.Message("note_off", note=64, velocity=0, channel=0, time=480)),
                (0, mido.Message("note_on", note=60, velocity=80, channel=0, time=0)),
                (0, mido.Message("note_off", note=60, velocity=0, channel=0, time=480)),
            ],
        ]
    midi = mido.MidiFile(type=midi_type, ticks_per_beat=ticks_per_beat)
    for entries in tracks:
        track = mido.MidiTrack()
        for _index, message in entries:
            track.append(message)
        midi.tracks.append(track)
    buffer = io.BytesIO()
    midi.save(file=buffer)
    return buffer.getvalue()


def preview(
    client: TestClient,
    midi_bytes: bytes,
    *,
    filename: str = "riff.mid",
    tuning_id: str | None = "standard",
    excluded: list[str] | None = None,
) -> Any:
    data: dict[str, str] = {}
    if tuning_id is not None:
        data["tuningId"] = tuning_id
    if excluded is not None:
        data["excludedNoteIds"] = json.dumps(excluded)
    return client.post(
        "/api/v2/midi/preview",
        files={"tab": (filename, midi_bytes, "audio/midi")},
        data=data,
    )


def create_project(
    client: TestClient,
    midi_bytes: bytes,
    *,
    name: str = "Practice Piece",
    filename: str = "riff.mid",
    tuning_id: str = "standard",
    confirmed: bool = True,
    excluded: list[str] | None = None,
    audio: bytes | None = None,
    audio_filename: str = "riff.wav",
    extra_data: dict[str, str] | None = None,
) -> Any:
    data: dict[str, str] = {
        "name": name,
        "tuningId": tuning_id,
        "confirmed": "true" if confirmed else "false",
        "tabSha256": hashlib.sha256(midi_bytes).hexdigest(),
    }
    if excluded is not None:
        data["excludedNoteIds"] = json.dumps(excluded)
    if extra_data:
        data.update(extra_data)
    return client.post(
        "/api/v2/projects",
        files={
            "audio": (
                audio_filename,
                audio if audio is not None else make_wav_bytes(1.0),
                "audio/wav",
            ),
            "tab": (filename, midi_bytes, "audio/midi"),
        },
        data=data,
    )


def test_midi_preview_requires_tuning_and_maps_deterministically(client: TestClient) -> None:
    midi_bytes = make_midi_bytes()
    response = preview(client, midi_bytes, tuning_id=None)
    assert response.status_code == 200
    body = response.json()
    assert body["requiresTuning"] is True
    assert body["mapping"] is None
    assert body["tracks"]
    assert body["tracks"][0]["name"] == "Note track 1"

    mapped = preview(client, midi_bytes, tuning_id="standard").json()
    assert mapped["requiresTuning"] is False
    notes = mapped["mapping"]["notes"]
    assert notes
    for note in notes:
        assert note["derived"] is True
        assert note["locked"] is False
        assert note["unmapped"] is False

    low_note = make_midi_bytes(
        tracks=[
            [(0, mido.MetaMessage("set_tempo", tempo=500_000, time=0))],
            [
                (0, mido.Message("note_on", note=38, velocity=90, channel=0, time=0)),
                (0, mido.Message("note_off", note=38, velocity=0, channel=0, time=480)),
            ],
        ]
    )
    assert preview(client, low_note, tuning_id="standard").json()["mapping"]["unmappedCount"] == 1
    changed = preview(client, low_note, tuning_id="drop-d").json()
    assert changed["mapping"]["notes"][0]["position"] == {"string": 6, "fret": 0}


def test_unmapped_note_blocks_commit_until_excluded(client: TestClient) -> None:
    midi_bytes = make_midi_bytes(
        tracks=[
            [(0, mido.MetaMessage("set_tempo", tempo=500_000, time=0))],
            [
                (0, mido.Message("note_on", note=100, velocity=90, channel=0, time=0)),
                (0, mido.Message("note_off", note=100, velocity=0, channel=0, time=480)),
            ],
        ]
    )
    body = preview(client, midi_bytes, tuning_id="standard").json()
    unmapped = body["mapping"]["unmappedNoteIds"]
    assert len(unmapped) == 1
    assert body["mapping"]["unmappedCount"] == 1

    blocked = create_project(client, midi_bytes)
    assert blocked.status_code == 409
    assert blocked.json()["error"]["code"] == "CONFIRMATION_REQUIRED"

    created = create_project(client, midi_bytes, excluded=unmapped)
    assert created.status_code == 201
    project = created.json()
    assert project["importReport"]["excludedNotes"][0]["noteId"] == unmapped[0]
    assert project["importReport"]["excludedNotes"][0]["reason"] == "unmapped"


def test_confirmation_required_and_hash_mismatch(client: TestClient) -> None:
    midi_bytes = make_midi_bytes()
    unconfirmed = create_project(client, midi_bytes, confirmed=False)
    assert unconfirmed.status_code == 409
    assert unconfirmed.json()["error"]["code"] == "CONFIRMATION_REQUIRED"

    mismatch = create_project(client, midi_bytes, extra_data={"tabSha256": "0" * 64})
    assert mismatch.status_code == 409
    assert mismatch.json()["error"]["code"] == "HASH_MISMATCH"

    missing = create_project(client, midi_bytes, extra_data={"tabSha256": ""})
    assert missing.status_code == 422
    assert missing.json()["error"]["code"] == "VALIDATION_ERROR"


def test_project_lifecycle_round_trip_and_audio_range(client: TestClient) -> None:
    midi_bytes = make_midi_bytes()
    created = create_project(client, midi_bytes)
    assert created.status_code == 201
    project = created.json()
    project_id = project["id"]
    assert project["schemaVersion"] == 2
    assert project["alignment"] == {
        "anchorRevision": 0,
        "tempoScale": {"numerator": 1, "denominator": 1},
        "anchors": [],
    }
    assert set(project["manifest"]["files"]) == {"source.wav", "tab-source.mid"}
    assert (
        project["importedTab"]["sourceSha256"]
        == project["manifest"]["files"]["tab-source.mid"]["sha256"]
    )
    assert project["importedTab"]["writtenTempoMap"][0]["bpm"] == {
        "numerator": 120,
        "denominator": 1,
    }
    for forbidden in ("notes", "loop", "playbackSpeed", "eq", "annotations", "findings"):
        assert forbidden not in project

    listing = client.get("/api/v2/projects")
    assert listing.status_code == 200
    summaries = listing.json()
    assert [summary["id"] for summary in summaries] == [project_id]
    assert summaries[0]["measureCount"] == 1
    assert summaries[0]["tabFormat"] == "midi"

    loaded = client.get(f"/api/v2/projects/{project_id}")
    assert loaded.status_code == 200
    assert loaded.json() == project

    audio = client.get(f"/api/v2/projects/{project_id}/audio")
    assert audio.status_code == 200
    assert audio.headers["content-type"] == "audio/wav"
    assert audio.content.startswith(b"RIFF")
    assert int(audio.headers["content-length"]) == len(audio.content)

    partial = client.get(f"/api/v2/projects/{project_id}/audio", headers={"Range": "bytes=0-15"})
    assert partial.status_code == 206
    assert partial.content == audio.content[:16]
    assert partial.headers["content-range"] == f"bytes 0-15/{len(audio.content)}"
    invalid_range = client.get(
        f"/api/v2/projects/{project_id}/audio", headers={"Range": "bytes=999999-"}
    )
    assert invalid_range.status_code == 416

    renamed = client.patch(f"/api/v2/projects/{project_id}", json={"name": "New Name"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "New Name"
    assert renamed.json()["updatedAt"] >= project["updatedAt"]

    invalid_rename = client.patch(f"/api/v2/projects/{project_id}", json={"name": "  "})
    assert invalid_rename.status_code == 422

    deleted = client.delete(f"/api/v2/projects/{project_id}")
    assert deleted.status_code == 204
    assert client.get(f"/api/v2/projects/{project_id}").status_code == 404


def test_type_zero_splits_channels_and_skips_percussion(client: TestClient) -> None:
    midi_bytes = make_midi_bytes(
        midi_type=0,
        tracks=[
            [
                (0, mido.MetaMessage("set_tempo", tempo=500_000, time=0)),
                (0, mido.Message("note_on", note=64, velocity=90, channel=0, time=0)),
                (0, mido.Message("note_off", note=64, velocity=0, channel=0, time=480)),
                (0, mido.Message("note_on", note=36, velocity=90, channel=9, time=0)),
                (0, mido.Message("note_off", note=36, velocity=0, channel=9, time=480)),
                (0, mido.Message("note_on", note=55, velocity=90, channel=1, time=0)),
                (0, mido.Message("note_off", note=55, velocity=0, channel=1, time=480)),
            ]
        ],
    )
    body = preview(client, midi_bytes).json()
    track_ids = {track["id"] for track in body["tracks"]}
    assert track_ids == {"midi-channel-1", "midi-channel-2"}
    warning_codes = {warning["code"] for warning in body["importReport"]["warnings"]}
    assert "PERCUSSION_NOTES_SKIPPED" in warning_codes


def test_type_two_smpte_truncated_and_wrong_extension_rejected(client: TestClient) -> None:
    type_two = make_midi_bytes(
        midi_type=2,
        tracks=[
            [(0, mido.Message("note_on", note=60, velocity=90, channel=0, time=0))],
            [(0, mido.Message("note_off", note=60, velocity=0, channel=0, time=480))],
        ],
    )
    assert preview(client, type_two).json()["error"]["code"] == "IMPORT_PARSE_ERROR"

    valid = make_midi_bytes()
    smpte = bytearray(valid)
    smpte[12:14] = b"\xff\xff"
    response = preview(client, bytes(smpte))
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "IMPORT_PARSE_ERROR"

    truncated = preview(client, valid[:20])
    assert truncated.status_code == 422
    assert truncated.json()["error"]["code"] == "IMPORT_PARSE_ERROR"

    wrong = preview(client, valid, filename="riff.gp5")
    assert wrong.status_code == 422
    assert wrong.json()["error"]["code"] == "IMPORT_PARSE_ERROR"


def test_dangling_zero_length_and_lossy_events_reported(client: TestClient) -> None:
    midi_bytes = make_midi_bytes(
        tracks=[
            [(0, mido.MetaMessage("set_tempo", tempo=500_000, time=0))],
            [
                (0, mido.Message("note_on", note=64, velocity=90, channel=0, time=0)),
                (0, mido.Message("note_off", note=64, velocity=0, channel=0, time=0)),
                (0, mido.Message("pitchwheel", pitch=100, channel=0, time=0)),
                (0, mido.Message("control_change", control=64, value=127, channel=0, time=0)),
                (0, mido.Message("control_change", control=1, value=100, channel=0, time=0)),
                (0, mido.Message("note_on", note=60, velocity=90, channel=0, time=0)),
                (0, mido.Message("note_off", note=60, velocity=0, channel=0, time=480)),
                (0, mido.Message("note_on", note=62, velocity=90, channel=0, time=0)),
                (0, mido.MetaMessage("end_of_track", time=480)),
            ],
        ]
    )
    body = preview(client, midi_bytes).json()
    warnings = {warning["code"] for warning in body["importReport"]["warnings"]}
    losses = {loss["code"] for loss in body["importReport"]["losses"]}
    assert "ZERO_LENGTH_NOTE_SKIPPED" in warnings
    assert "DANGLING_NOTE_CLOSED" in warnings
    assert "PITCH_BEND_DROPPED" in losses
    assert "SUSTAIN_DROPPED" in losses
    assert "CONTROLLER_DROPPED" in losses


def test_legacy_v1_preserved_and_newer_schema_rejected(client: TestClient, data_dir: Path) -> None:
    legacy_dir = data_dir / "projects" / "proj_legacy"
    legacy_dir.mkdir(parents=True)
    legacy_project = legacy_dir / "project.json"
    legacy_diagnostics = legacy_dir / "analysis-diagnostics.json"
    legacy_project.write_bytes(b'{"schemaVersion": 1, "title": "Old"}')
    legacy_diagnostics.write_bytes(b'{"diagnostics": []}')

    assert client.get("/api/v2/projects").json() == []
    assert client.get("/api/v2/projects/proj_legacy").status_code == 404
    assert client.delete("/api/v2/projects/proj_legacy").status_code == 404
    assert legacy_project.read_bytes() == b'{"schemaVersion": 1, "title": "Old"}'
    assert legacy_diagnostics.read_bytes() == b'{"diagnostics": []}'

    newer_dir = data_dir / "projects" / "proj_newer"
    newer_dir.mkdir(parents=True)
    (newer_dir / "tab-source.mid").write_bytes(b"midi")
    (newer_dir / "project.json").write_text(json.dumps({"schemaVersion": 3, "id": "proj_newer"}))
    response = client.get("/api/v2/projects/proj_newer")
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "UNSUPPORTED_SCHEMA"
    assert client.get("/api/v2/projects").json() == []


def test_removed_v1_routes_are_not_found_and_preserve_legacy_bundle(
    client: TestClient, data_dir: Path
) -> None:
    legacy_dir = data_dir / "projects" / "proj_legacy_v1"
    legacy_dir.mkdir(parents=True)
    (legacy_dir / "project.json").write_bytes(b'{"schemaVersion": 1, "title": "Old"}')
    (legacy_dir / "analysis-diagnostics.json").write_bytes(b'{"diagnostics": []}')
    legacy_notes = legacy_dir / "notes.bin"
    legacy_notes.write_bytes(b"\x01\x02\x03")
    before = {
        path.relative_to(legacy_dir): path.read_bytes()
        for path in legacy_dir.rglob("*")
        if path.is_file()
    }

    routes = [
        ("GET", "/api/projects"),
        ("POST", "/api/projects"),
        ("GET", "/api/projects/proj_legacy_v1"),
        ("PUT", "/api/projects/proj_legacy_v1"),
        ("DELETE", "/api/projects/proj_legacy_v1"),
        ("GET", "/api/projects/proj_legacy_v1/audio"),
        ("GET", "/api/projects/proj_legacy_v1/analysis-diagnostics"),
        ("PATCH", "/api/projects/proj_legacy_v1/notes"),
        ("POST", "/api/projects/proj_legacy_v1/quantize"),
        ("GET", "/api/projects/proj_legacy_v1/export/musicxml"),
        ("GET", "/api/projects/proj_legacy_v1/export/midi"),
        ("GET", "/api/projects/proj_legacy_v1/export/tab"),
    ]
    for method, path in routes:
        response = client.request(method, path)
        assert response.status_code == 404, (method, path)
        assert response.json()["error"]["code"] == "API_ROUTE_NOT_FOUND", (method, path)

    after = {
        path.relative_to(legacy_dir): path.read_bytes()
        for path in legacy_dir.rglob("*")
        if path.is_file()
    }
    assert after == before
    assert client.get("/api/v2/projects").json() == []


def test_manifest_hash_verification(client: TestClient) -> None:
    created = create_project(client, make_midi_bytes())
    project = created.json()
    project_id = project["id"]
    source = client.get(f"/api/v2/projects/{project_id}/audio").content
    audio_path = None
    for path in Path(client.app.state.practice_store.projects_dir).glob("*/source.wav"):
        if path.parent.name == project_id:
            audio_path = path
    assert audio_path is not None
    assert source
    audio_path.write_bytes(source + b"tampered")
    response = client.get(f"/api/v2/projects/{project_id}")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "HASH_MISMATCH"


def test_limits_and_request_size_cap(tmp_path: Path) -> None:
    limits = PracticeLimits(
        max_measures=1,
        max_notes=1,
        max_audio_upload_bytes=100,
        max_request_bytes=1024,
    )
    app = create_app(data_dir=tmp_path / "data", practice_limits=limits)
    with TestClient(app) as client:
        midi_bytes = make_midi_bytes()
        too_many_notes = preview(client, midi_bytes)
        assert too_many_notes.status_code == 422
        assert too_many_notes.json()["error"]["code"] == "VALIDATION_ERROR"

        single_note = make_midi_bytes(
            tracks=[
                [(0, mido.MetaMessage("set_tempo", tempo=500_000, time=0))],
                [
                    (0, mido.Message("note_on", note=64, velocity=90, channel=0, time=0)),
                    (0, mido.Message("note_off", note=64, velocity=0, channel=0, time=480)),
                ],
            ]
        )
        too_large_audio = create_project(client, single_note, audio=b"x" * 200)
        assert too_large_audio.status_code == 413
        assert too_large_audio.json()["error"]["code"] == "AUDIO_TOO_LARGE"

        huge = client.post(
            "/api/v2/midi/preview",
            files={"tab": ("riff.mid", single_note, "audio/midi")},
            data={"padding": "x" * 2000},
        )
        assert huge.status_code == 413
        assert huge.json()["error"]["code"] == "REQUEST_TOO_LARGE"


def test_additional_practice_limits(tmp_path: Path) -> None:
    long_note = make_midi_bytes(
        tracks=[
            [(0, mido.MetaMessage("set_tempo", tempo=500_000, time=0))],
            [
                (0, mido.Message("note_on", note=64, velocity=90, channel=0, time=0)),
                (0, mido.Message("note_off", note=64, velocity=0, channel=0, time=2400)),
            ],
        ]
    )
    measures_app = create_app(
        data_dir=tmp_path / "measures", practice_limits=PracticeLimits(max_measures=1)
    )
    with TestClient(measures_app) as client:
        response = preview(client, long_note)
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"

    multi_track = make_midi_bytes(
        tracks=[
            [(0, mido.MetaMessage("set_tempo", tempo=500_000, time=0))],
            [
                (0, mido.Message("note_on", note=64, velocity=90, channel=0, time=0)),
                (0, mido.Message("note_off", note=64, velocity=0, channel=0, time=480)),
            ],
            [
                (0, mido.Message("note_on", note=67, velocity=90, channel=1, time=0)),
                (0, mido.Message("note_off", note=67, velocity=0, channel=1, time=480)),
            ],
        ]
    )
    tracks_app = create_app(
        data_dir=tmp_path / "tracks", practice_limits=PracticeLimits(max_tracks=1)
    )
    with TestClient(tracks_app) as client:
        response = preview(client, multi_track)
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"

    short_midi = make_midi_bytes(
        tracks=[
            [(0, mido.MetaMessage("set_tempo", tempo=500_000, time=0))],
            [
                (0, mido.Message("note_on", note=64, velocity=90, channel=0, time=0)),
                (0, mido.Message("note_off", note=64, velocity=0, channel=0, time=480)),
            ],
        ]
    )
    tab_app = create_app(
        data_dir=tmp_path / "tab", practice_limits=PracticeLimits(max_tab_bytes=16)
    )
    with TestClient(tab_app) as client:
        response = preview(client, short_midi)
        assert response.status_code == 413
        assert response.json()["error"]["code"] == "REQUEST_TOO_LARGE"

    audio_app = create_app(
        data_dir=tmp_path / "audio",
        practice_limits=PracticeLimits(
            max_audio_seconds=1.0,
            max_source_audio_bytes=100,
            max_bundle_bytes=100,
        ),
    )
    with TestClient(audio_app) as client:
        response = create_project(client, short_midi, audio=make_wav_bytes(2.0))
        assert response.status_code == 413
        assert response.json()["error"]["code"] == "AUDIO_TOO_LONG"

    bundle_app = create_app(
        data_dir=tmp_path / "bundle",
        practice_limits=PracticeLimits(max_bundle_bytes=200),
    )
    with TestClient(bundle_app) as client:
        response = create_project(client, short_midi)
        assert response.status_code == 413
        assert response.json()["error"]["code"] == "REQUEST_TOO_LARGE"

    source_app = create_app(
        data_dir=tmp_path / "source",
        practice_limits=PracticeLimits(max_source_audio_bytes=100),
    )
    with TestClient(source_app) as client:
        response = create_project(client, short_midi)
        assert response.status_code == 413
        assert response.json()["error"]["code"] == "REQUEST_TOO_LARGE"


def test_storage_failure_is_atomic(
    client: TestClient, data_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    midi_bytes = make_midi_bytes()

    def fail_rename(_source: object, _target: object) -> None:
        raise OSError("disk full")

    monkeypatch.setattr("app.storage.practice.os.rename", fail_rename)
    failed = create_project(client, midi_bytes, name="Failed Create")
    assert failed.status_code == 500
    assert failed.json()["error"]["code"] == "STORAGE_ERROR"
    projects_dir = data_dir / "projects"
    assert list(projects_dir.glob("proj_*")) == []
    assert list(projects_dir.glob(".staging-*")) == []
    assert client.get("/api/v2/projects").json() == []

    monkeypatch.undo()
    created = create_project(client, midi_bytes, name="Original Name")
    assert created.status_code == 201
    project_id = created.json()["id"]

    def fail_replace(_source: object, _target: object) -> None:
        raise OSError("read-only")

    monkeypatch.setattr("app.storage.practice.os.replace", fail_replace)
    renamed = client.patch(f"/api/v2/projects/{project_id}", json={"name": "New Name"})
    assert renamed.status_code == 500
    assert renamed.json()["error"]["code"] == "STORAGE_ERROR"
    loaded = client.get(f"/api/v2/projects/{project_id}").json()
    assert loaded["name"] == "Original Name"


def test_path_safety(client: TestClient) -> None:
    assert client.get("/api/v2/projects/..%2Fevil").status_code == 404
    assert client.get("/api/v2/projects/.hidden").status_code == 404
    assert client.delete("/api/v2/projects/..%2F..%2Fetc").status_code in {404, 405}


@pytest.mark.parametrize("audio", [b"not audio", b"RIFF\x00\x00"])
def test_invalid_audio_rejected(client: TestClient, audio: bytes) -> None:
    response = create_project(client, make_midi_bytes(), audio=audio)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_AUDIO"


def test_truncated_audio_rejected(client: TestClient, tmp_path: Path) -> None:
    full_wav = make_wav_bytes(2.0)
    response = create_project(client, make_midi_bytes(), audio=full_wav[: len(full_wav) // 2])
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_AUDIO"

    wav_path = tmp_path / "full.wav"
    mp3_path = tmp_path / "full.mp3"
    wav_path.write_bytes(full_wav)
    encoded = subprocess.run(
        ["ffmpeg", "-y", "-i", str(wav_path), str(mp3_path)],
        capture_output=True,
        check=False,
    )
    assert encoded.returncode == 0
    mp3_bytes = mp3_path.read_bytes()
    response = create_project(client, make_midi_bytes(), audio=mp3_bytes[: len(mp3_bytes) // 2])
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_AUDIO"


def test_type_one_multi_channel_tracks_and_active_track(client: TestClient) -> None:
    midi_bytes = make_midi_bytes(
        tracks=[
            [(0, mido.MetaMessage("set_tempo", tempo=500_000, time=0))],
            [
                (0, mido.Message("note_on", note=64, velocity=90, channel=0, time=0)),
                (0, mido.Message("note_off", note=64, velocity=0, channel=0, time=480)),
                (0, mido.Message("note_on", note=67, velocity=80, channel=1, time=0)),
                (0, mido.Message("note_off", note=67, velocity=0, channel=1, time=480)),
            ],
        ]
    )
    response = preview(client, midi_bytes)
    assert response.status_code == 200
    body = response.json()
    assert [track["id"] for track in body["tracks"]] == [
        "midi-track-2-channel-1",
        "midi-track-2-channel-2",
    ]
    assert [track["sourceChannel"] for track in body["tracks"]] == [1, 2]
    selected_id = body["tracks"][1]["id"]
    selected = client.post(
        "/api/v2/midi/preview",
        files={"tab": ("riff.mid", midi_bytes, "audio/midi")},
        data={"tuningId": "standard", "activeTrackId": selected_id},
    )
    assert selected.status_code == 200
    assert selected.json()["activeTrackId"] == selected_id
    created = create_project(client, midi_bytes, extra_data={"activeTrackId": selected_id})
    assert created.status_code == 201
    assert created.json()["importedTab"]["activeTrackId"] == selected_id
    assert created.json()["importReport"]["activeTrackId"] == selected_id


def test_lossy_midi_events_reported(client: TestClient) -> None:
    midi_bytes = make_midi_bytes(
        tracks=[
            [
                (0, mido.MetaMessage("set_tempo", tempo=500_000, time=0)),
                (0, mido.Message("program_change", program=24, channel=0, time=0)),
                (0, mido.Message("control_change", control=64, value=127, channel=0, time=0)),
                (0, mido.Message("control_change", control=7, value=100, channel=0, time=0)),
                (0, mido.Message("pitchwheel", pitch=1000, channel=0, time=0)),
                (0, mido.Message("aftertouch", value=40, channel=0, time=0)),
                (0, mido.Message("polytouch", note=64, value=30, channel=0, time=0)),
                (0, mido.Message("sysex", data=[1, 2, 3], time=0)),
                (0, mido.Message("note_on", note=64, velocity=90, channel=0, time=0)),
                (0, mido.Message("note_off", note=64, velocity=0, channel=0, time=480)),
            ],
        ],
        midi_type=0,
    )
    response = preview(client, midi_bytes, tuning_id=None)
    assert response.status_code == 200
    codes = {loss["code"] for loss in response.json()["importReport"]["losses"]}
    assert {
        "PROGRAM_CHANGE_DROPPED",
        "SUSTAIN_DROPPED",
        "CONTROLLER_DROPPED",
        "PITCH_BEND_DROPPED",
        "ARTICULATION_DROPPED",
        "SYSEX_DROPPED",
    } <= codes


def test_alignment_soundness_and_newer_schema_layout(client: TestClient, data_dir: Path) -> None:
    created = create_project(client, make_midi_bytes())
    project = created.json()
    project_id = project["id"]
    project["alignment"]["anchors"] = [
        {"scoreBeat": {"numerator": 0, "denominator": 1}, "sourceSeconds": 999.0}
    ]
    project_path = data_dir / "projects" / project_id / "project.json"
    project_path.write_text(json.dumps(project), encoding="utf-8")
    invalid = client.get(f"/api/v2/projects/{project_id}")
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "VALIDATION_ERROR"

    newer_dir = data_dir / "projects" / "proj_future"
    newer_dir.mkdir(parents=True)
    (newer_dir / "project.json").write_text(json.dumps({"schemaVersion": 3}))
    future = client.get("/api/v2/projects/proj_future")
    assert future.status_code == 422
    assert future.json()["error"]["code"] == "UNSUPPORTED_SCHEMA"
    future_delete = client.delete("/api/v2/projects/proj_future")
    assert future_delete.status_code == 422
    assert future_delete.json()["error"]["code"] == "UNSUPPORTED_SCHEMA"

    project["alignment"]["anchors"] = []
    project["importReport"]["sourceSha256"] = "0" * 64
    project_path.write_text(json.dumps(project), encoding="utf-8")
    mismatch = client.get(f"/api/v2/projects/{project_id}")
    assert mismatch.status_code == 422
    assert mismatch.json()["error"]["code"] == "VALIDATION_ERROR"


def test_alignment_update_round_trip_validation_and_conflicts(
    client: TestClient, data_dir: Path
) -> None:
    created = create_project(client, make_midi_bytes())
    assert created.status_code == 201
    project = created.json()
    project_id = project["id"]
    url = f"/api/v2/projects/{project_id}/alignment"

    pinned = {
        "expectedAnchorRevision": 0,
        "alignment": {
            "anchorRevision": 1,
            "tempoScale": {"numerator": 1001, "denominator": 1000},
            "anchors": [
                {
                    "scoreBeat": {"numerator": 0, "denominator": 1},
                    "sourceSeconds": 0.25,
                    "id": "anchor-1",
                }
            ],
        },
    }
    saved = client.put(url, json=pinned)
    assert saved.status_code == 200
    saved_body = saved.json()
    assert saved_body["updatedAt"] != project["updatedAt"]
    assert saved_body["alignment"] == pinned["alignment"]
    loaded = client.get(f"/api/v2/projects/{project_id}").json()
    assert loaded["alignment"] == pinned["alignment"]
    assert loaded["updatedAt"] == saved_body["updatedAt"]

    conflict = client.put(
        url,
        json={
            "expectedAnchorRevision": 0,
            "alignment": {
                "anchorRevision": 2,
                "tempoScale": {"numerator": 1, "denominator": 1},
                "anchors": [],
            },
        },
    )
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "ALIGNMENT_CONFLICT"
    assert client.get(f"/api/v2/projects/{project_id}").json()["alignment"] == pinned["alignment"]

    invalid_payloads = [
        {
            "anchorRevision": 2,
            "tempoScale": {"numerator": 1, "denominator": 1},
            "anchors": [
                {
                    "scoreBeat": {"numerator": 0, "denominator": 1},
                    "sourceSeconds": 5.0,
                }
            ],
        },
        {
            "anchorRevision": 2,
            "tempoScale": {"numerator": 0, "denominator": 1},
            "anchors": [],
        },
        {
            "anchorRevision": 2,
            "tempoScale": {"numerator": 1, "denominator": 1},
            "anchors": [
                {
                    "scoreBeat": {"numerator": 0, "denominator": 1},
                    "sourceSeconds": 0.1,
                },
                {
                    "scoreBeat": {"numerator": 1, "denominator": 1},
                    "sourceSeconds": 0.2,
                },
            ],
        },
        {
            "anchorRevision": 2,
            "tempoScale": {"numerator": 2, "denominator": 1},
            "anchors": [],
        },
        {
            "anchorRevision": 2,
            "tempoScale": {"numerator": 3, "denominator": 2},
            "anchors": [
                {
                    "scoreBeat": {"numerator": 999, "denominator": 1},
                    "sourceSeconds": 0.5,
                }
            ],
        },
    ]
    for invalid_alignment in invalid_payloads:
        response = client.put(
            url,
            json={"expectedAnchorRevision": 1, "alignment": invalid_alignment},
        )
        assert response.status_code == 422, response.text
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert client.get(f"/api/v2/projects/{project_id}").json()["alignment"] == pinned["alignment"]

    reset = client.put(
        url,
        json={
            "expectedAnchorRevision": 1,
            "alignment": {
                "anchorRevision": 2,
                "tempoScale": {"numerator": 1, "denominator": 1},
                "anchors": [],
            },
        },
    )
    assert reset.status_code == 200
    reset_body = reset.json()
    assert reset_body["alignment"] == {
        "anchorRevision": 2,
        "tempoScale": {"numerator": 1, "denominator": 1},
        "anchors": [],
    }
    assert reset_body["updatedAt"] != saved_body["updatedAt"]

    regressed = client.put(
        url,
        json={
            "expectedAnchorRevision": 2,
            "alignment": {
                "anchorRevision": 1,
                "tempoScale": {"numerator": 1, "denominator": 1},
                "anchors": [],
            },
        },
    )
    assert regressed.status_code == 422
    assert regressed.json()["error"]["code"] == "VALIDATION_ERROR"
    current = client.get(f"/api/v2/projects/{project_id}").json()["alignment"]
    assert current == reset_body["alignment"]

    patched = client.patch(
        url,
        json={
            "expectedAnchorRevision": 2,
            "alignment": {
                "anchorRevision": 3,
                "tempoScale": {"numerator": 1, "denominator": 1},
                "anchors": [
                    {
                        "scoreBeat": {"numerator": 0, "denominator": 1},
                        "sourceSeconds": 0.5,
                    }
                ],
            },
        },
    )
    assert patched.status_code == 200
    assert patched.json()["alignment"]["anchorRevision"] == 3
    assert len(patched.json()["alignment"]["anchors"]) == 1

    advanced = client.put(
        url,
        json={
            "expectedAnchorRevision": 3,
            "alignment": {
                "anchorRevision": 5,
                "tempoScale": {"numerator": 1, "denominator": 1},
                "anchors": [
                    {
                        "scoreBeat": {"numerator": 0, "denominator": 1},
                        "sourceSeconds": 0.75,
                    }
                ],
            },
        },
    )
    assert advanced.status_code == 200
    assert advanced.json()["alignment"]["anchorRevision"] == 5
    assert advanced.json()["alignment"]["anchors"][0]["sourceSeconds"] == 0.75


def test_default_data_dir_uses_os_app_data(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setattr("app.data_dir.sys.platform", "linux")
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path / "xdg"))
    assert default_data_dir() == tmp_path / "xdg" / "rifftrace"

    monkeypatch.setattr("app.data_dir.sys.platform", "win32")
    monkeypatch.setenv("APPDATA", str(tmp_path / "appdata"))
    assert default_data_dir() == tmp_path / "appdata" / "RiffTrace"

    monkeypatch.setattr("app.data_dir.sys.platform", "darwin")
    assert default_data_dir() == Path.home() / "Library" / "Application Support" / "RiffTrace"


def test_json_limits_validation() -> None:
    from app.services.practice_limits import validate_json_limits

    limits = PracticeLimits(
        max_json_depth=2,
        max_json_array_items=2,
        max_json_object_keys=1,
        max_json_string_length=4,
    )
    validate_json_limits({"a": [1, 2]}, limits)
    for payload in ({"a": [[1]]}, {"a": [1, 2, 3]}, {"a": 1, "b": 2}, {"a": "12345"}):
        with pytest.raises(ValueError):
            validate_json_limits(payload, limits)
