from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import mido
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.services.practice_limits import PracticeLimits
from tests.conftest import make_wav_bytes
from tests.test_guitar_pro_import import complex_draft, gp_preview, single_track_draft
from tests.test_practice_api import make_midi_bytes


def make_grid_midi(
    note_count: int = 8,
    *,
    meter: tuple[int, int] = (4, 4),
    tempo_bpm: float = 120.0,
    pitches: list[int] | None = None,
) -> bytes:
    notes = pitches or [60 + (index % 12) for index in range(note_count)]
    tempo_us = int(round(60_000_000 / tempo_bpm))
    conductor = [
        (0, mido.MetaMessage("set_tempo", tempo=tempo_us, time=0)),
        (
            0,
            mido.MetaMessage(
                "time_signature",
                numerator=meter[0],
                denominator=meter[1],
                time=0,
            ),
        ),
    ]
    note_events: list[tuple[int, Any]] = []
    for pitch in notes:
        note_events.append((0, mido.Message("note_on", note=pitch, velocity=90, channel=0, time=0)))
        note_events.append(
            (0, mido.Message("note_off", note=pitch, velocity=0, channel=0, time=480))
        )
    return make_midi_bytes(tracks=[conductor, note_events])


def create_midi_project(
    client: TestClient,
    midi_bytes: bytes | None = None,
    *,
    name: str = "Practice Piece",
    audio_seconds: float = 6.0,
    audio_frequency: float = 220.0,
    audio_filename: str = "original.wav",
    tuning_id: str = "standard",
    extra_data: dict[str, str] | None = None,
) -> dict[str, Any]:
    tab = midi_bytes if midi_bytes is not None else make_grid_midi(8)
    audio = make_wav_bytes(duration_seconds=audio_seconds, frequency=audio_frequency)
    data: dict[str, str] = {
        "name": name,
        "tuningId": tuning_id,
        "confirmed": "true",
        "tabSha256": hashlib.sha256(tab).hexdigest(),
    }
    if extra_data:
        data.update(extra_data)
    response = client.post(
        "/api/v2/projects",
        files={
            "audio": (audio_filename, audio, "audio/wav"),
            "tab": ("riff.mid", tab, "audio/midi"),
        },
        data=data,
    )
    assert response.status_code == 201, response.text
    return response.json()


def pin_alignment(
    client: TestClient,
    project_id: str,
    expected_revision: int = 0,
    *,
    score_beat: float = 4.0,
    source_seconds: float = 0.5,
) -> dict[str, Any]:
    response = client.put(
        f"/api/v2/projects/{project_id}/alignment",
        json={
            "expectedAnchorRevision": expected_revision,
            "alignment": {
                "anchorRevision": expected_revision,
                "tempoScale": {"numerator": 101, "denominator": 100},
                "anchors": [
                    {
                        "scoreBeat": {"numerator": int(score_beat), "denominator": 1},
                        "sourceSeconds": source_seconds,
                    }
                ],
            },
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def project_dir(data_dir: Path, project_id: str) -> Path:
    return data_dir / "projects" / project_id


def bundle_files(directory: Path) -> dict[str, bytes]:
    return {path.name: path.read_bytes() for path in sorted(directory.iterdir()) if path.is_file()}


def assert_no_staging_or_backup(data_dir: Path) -> None:
    leftovers = [
        entry.name
        for entry in (data_dir / "projects").iterdir()
        if entry.name.startswith(".staging-") or entry.name.startswith(".backup-")
    ]
    assert leftovers == []


def reopen_client(data_dir: Path, limits: PracticeLimits | None = None) -> TestClient:
    app = create_app(data_dir=data_dir, practice_limits=limits)
    return TestClient(app)


def test_replace_source_audio_requires_confirmation_and_keeps_bundle_intact(
    client: TestClient,
    data_dir: Path,
) -> None:
    created = create_midi_project(client)
    pinned = pin_alignment(client, created["id"])
    directory = project_dir(data_dir, created["id"])
    before_files = bundle_files(directory)
    new_audio = make_wav_bytes(duration_seconds=3.0, frequency=440.0)

    for extra_data in (
        {"expectedAnchorRevision": "1"},
        {"confirmed": "false", "expectedAnchorRevision": "1"},
    ):
        data = dict(extra_data)
        response = client.put(
            f"/api/v2/projects/{created['id']}/source-audio",
            files={"audio": ("take-2.wav", new_audio, "audio/wav")},
            data=data,
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "CONFIRMATION_REQUIRED"

    assert bundle_files(directory) == before_files
    reopened = client.get(f"/api/v2/projects/{created['id']}")
    assert reopened.status_code == 200
    assert reopened.json() == pinned
    assert_no_staging_or_backup(data_dir)


def test_replace_source_audio_resets_alignment_and_preserves_tab_metadata_and_snapshot(
    client: TestClient,
    data_dir: Path,
) -> None:
    created = create_midi_project(client, name="Keep My Name")
    pinned = pin_alignment(client, created["id"], score_beat=4.0, source_seconds=1.25)
    assert pinned["alignment"]["anchorRevision"] == 1
    assert pinned["alignment"]["anchors"]

    directory = project_dir(data_dir, created["id"])
    old_tab_snapshot = (directory / "tab-source.mid").read_bytes()
    old_audio_wav = (directory / "source.wav").read_bytes()
    new_audio = make_wav_bytes(duration_seconds=3.5, frequency=440.0)

    response = client.put(
        f"/api/v2/projects/{created['id']}/source-audio",
        files={"audio": ("take-2.wav", new_audio, "audio/wav")},
        data={"confirmed": "true", "expectedAnchorRevision": "1"},
    )
    assert response.status_code == 200, response.text
    replaced = response.json()

    assert replaced["id"] == created["id"]
    assert replaced["name"] == "Keep My Name"
    assert replaced["createdAt"] == created["createdAt"]
    assert replaced["updatedAt"] > pinned["updatedAt"]
    assert replaced["sourceAudio"]["originalFilename"] == "take-2.wav"
    assert replaced["sourceAudio"]["durationSec"] == pytest.approx(3.5, abs=0.05)
    assert replaced["sourceAudio"]["durationSec"] != pytest.approx(
        created["sourceAudio"]["durationSec"], abs=0.05
    )
    assert replaced["alignment"]["anchors"] == []
    assert replaced["alignment"]["tempoScale"] == {"numerator": 1, "denominator": 1}
    assert replaced["alignment"]["anchorRevision"] == 2
    assert replaced["importedTab"] == pinned["importedTab"]
    assert replaced["importReport"] == pinned["importReport"]

    new_source_wav = (directory / "source.wav").read_bytes()
    assert new_source_wav != old_audio_wav
    assert (
        hashlib.sha256(new_source_wav).hexdigest()
        == replaced["manifest"]["files"]["source.wav"]["sha256"]
    )
    assert (directory / "tab-source.mid").read_bytes() == old_tab_snapshot
    assert (
        replaced["manifest"]["files"]["tab-source.mid"]
        == pinned["manifest"]["files"]["tab-source.mid"]
    )
    assert set(replaced["manifest"]["files"]) == {"source.wav", "tab-source.mid"}
    assert set(bundle_files(directory)) == {"project.json", "source.wav", "tab-source.mid"}

    audio_response = client.get(f"/api/v2/projects/{created['id']}/audio")
    assert audio_response.status_code == 200
    assert audio_response.content == new_source_wav

    with reopen_client(data_dir) as reopened_client:
        reopened = reopened_client.get(f"/api/v2/projects/{created['id']}")
        assert reopened.status_code == 200
        assert reopened.json() == replaced
        reopened_audio = reopened_client.get(f"/api/v2/projects/{created['id']}/audio")
        assert reopened_audio.content == new_source_wav
        summaries = reopened_client.get("/api/v2/projects").json()
    summary = next(item for item in summaries if item["id"] == created["id"])
    assert summary["name"] == "Keep My Name"
    assert summary["audioOriginalFilename"] == "take-2.wav"
    assert summary["measureCount"] == len(created["importedTab"]["measures"])
    assert summary["tabTitle"] == created["importedTab"]["title"]
    assert summary["audioDurationSec"] == pytest.approx(3.5, abs=0.05)
    assert_no_staging_or_backup(data_dir)


def test_replace_source_audio_rejects_stale_revision_and_missing_or_special_projects(
    client: TestClient,
    data_dir: Path,
) -> None:
    created = create_midi_project(client)
    pinned = pin_alignment(client, created["id"])
    directory = project_dir(data_dir, created["id"])
    before_files = bundle_files(directory)
    new_audio = make_wav_bytes(duration_seconds=2.0, frequency=330.0)

    stale = client.put(
        f"/api/v2/projects/{created['id']}/source-audio",
        files={"audio": ("take-2.wav", new_audio, "audio/wav")},
        data={"confirmed": "true", "expectedAnchorRevision": "0"},
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "ALIGNMENT_CONFLICT"

    missing = client.put(
        "/api/v2/projects/proj_missing/source-audio",
        files={"audio": ("take-2.wav", new_audio, "audio/wav")},
        data={"confirmed": "true", "expectedAnchorRevision": "1"},
    )
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "PROJECT_NOT_FOUND"

    legacy_dir = data_dir / "projects" / "proj_legacy_v1"
    legacy_dir.mkdir(parents=True)
    (legacy_dir / "project.json").write_text(
        json.dumps({"schemaVersion": 1, "id": "proj_legacy_v1"})
    )
    legacy = client.put(
        "/api/v2/projects/proj_legacy_v1/source-audio",
        files={"audio": ("take-2.wav", new_audio, "audio/wav")},
        data={"confirmed": "true", "expectedAnchorRevision": "1"},
    )
    assert legacy.status_code == 404
    assert (legacy_dir / "project.json").is_file()

    newer_dir = data_dir / "projects" / "proj_newer_v3"
    newer_dir.mkdir(parents=True)
    newer_bytes = json.dumps({"schemaVersion": 3, "id": "proj_newer_v3"}).encode("utf-8")
    (newer_dir / "project.json").write_bytes(newer_bytes)
    (newer_dir / "tab-source.mid").write_bytes(b"snapshot")
    newer = client.put(
        "/api/v2/projects/proj_newer_v3/source-audio",
        files={"audio": ("take-2.wav", new_audio, "audio/wav")},
        data={"confirmed": "true", "expectedAnchorRevision": "1"},
    )
    assert newer.status_code == 422
    assert newer.json()["error"]["code"] == "UNSUPPORTED_SCHEMA"
    assert (newer_dir / "project.json").read_bytes() == newer_bytes
    assert bundle_files(directory) == before_files
    assert client.get(f"/api/v2/projects/{created['id']}").json() == pinned


def test_replace_source_audio_validates_audio_and_atomic_storage_failures_preserve_bundle(
    client: TestClient,
    data_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    created = create_midi_project(client)
    pinned = pin_alignment(client, created["id"])
    project_id = created["id"]
    directory = project_dir(data_dir, project_id)
    before_files = bundle_files(directory)
    url = f"/api/v2/projects/{project_id}/source-audio"

    corrupt = client.put(
        url,
        files={"audio": ("broken.wav", b"not really wav", "audio/wav")},
        data={"confirmed": "true", "expectedAnchorRevision": "1"},
    )
    assert corrupt.status_code == 400
    assert corrupt.json()["error"]["code"] == "INVALID_AUDIO"

    bad_ext = client.put(
        url,
        files={"audio": ("notes.txt", make_wav_bytes(2.0), "text/plain")},
        data={"confirmed": "true", "expectedAnchorRevision": "1"},
    )
    assert bad_ext.status_code == 400
    assert bad_ext.json()["error"]["code"] == "INVALID_AUDIO"
    assert bundle_files(directory) == before_files

    limit_app = create_app(
        data_dir=data_dir,
        practice_limits=PracticeLimits(max_audio_seconds=1.0),
    )
    with TestClient(limit_app) as limit_client:
        too_long = limit_client.put(
            url,
            files={"audio": ("long.wav", make_wav_bytes(3.0), "audio/wav")},
            data={"confirmed": "true", "expectedAnchorRevision": "1"},
        )
        assert too_long.status_code == 413
        assert too_long.json()["error"]["code"] == "AUDIO_TOO_LONG"

    bundle_app = create_app(
        data_dir=data_dir,
        practice_limits=PracticeLimits(max_bundle_bytes=10_000),
    )
    with TestClient(bundle_app) as bundle_client:
        too_big = bundle_client.put(
            url,
            files={"audio": ("bigger.wav", make_wav_bytes(6.0, frequency=300.0), "audio/wav")},
            data={"confirmed": "true", "expectedAnchorRevision": "1"},
        )
        assert too_big.status_code == 413
        assert too_big.json()["error"]["code"] == "REQUEST_TOO_LARGE"
    assert bundle_files(directory) == before_files

    import app.storage.practice as storage_module

    real_rename = storage_module.os.rename

    def fail_initial_move(src: Any, dst: Any) -> Any:
        if Path(dst).name.startswith(".backup-"):
            raise OSError("simulated disk failure")
        return real_rename(src, dst)

    monkeypatch.setattr(storage_module.os, "rename", fail_initial_move)
    failed_start = client.put(
        url,
        files={"audio": ("new.wav", make_wav_bytes(2.0, frequency=500.0), "audio/wav")},
        data={"confirmed": "true", "expectedAnchorRevision": "1"},
    )
    assert failed_start.status_code == 500
    assert failed_start.json()["error"]["code"] == "STORAGE_ERROR"
    monkeypatch.undo()

    def fail_promotion_only(src: Any, dst: Any) -> Any:
        if Path(src).name.startswith(".staging-") and Path(dst).name == project_id:
            raise OSError("simulated promotion failure")
        return real_rename(src, dst)

    monkeypatch.setattr(storage_module.os, "rename", fail_promotion_only)
    failed_promote = client.put(
        url,
        files={"audio": ("new.wav", make_wav_bytes(2.0, frequency=500.0), "audio/wav")},
        data={"confirmed": "true", "expectedAnchorRevision": "1"},
    )
    assert failed_promote.status_code == 500
    assert failed_promote.json()["error"]["code"] == "STORAGE_ERROR"
    monkeypatch.undo()

    assert bundle_files(directory) == before_files
    assert client.get(f"/api/v2/projects/{project_id}").json() == pinned
    assert_no_staging_or_backup(data_dir)


def replace_tab_request(
    client: TestClient,
    project_id: str,
    tab_bytes: bytes,
    *,
    filename: str = "replacement.mid",
    tuning_id: str | None = "standard",
    active_track_id: str | None = None,
    excluded: list[str] | None = None,
    confirmed: bool | None = True,
    expected_revision: int | None = None,
    omit_revision: bool = False,
    draft: dict[str, Any] | None = None,
    report: dict[str, Any] | None = None,
    sha_override: str | None = None,
) -> Any:
    data: dict[str, str] = {
        "tabSha256": sha_override or hashlib.sha256(tab_bytes).hexdigest(),
        "excludedNoteIds": json.dumps(excluded or []),
    }
    if tuning_id is not None:
        data["tuningId"] = tuning_id
    if active_track_id is not None:
        data["activeTrackId"] = active_track_id
    if confirmed is not None:
        data["confirmed"] = "true" if confirmed else "false"
    if not omit_revision:
        revision = expected_revision
        if revision is None:
            fetched = client.get(f"/api/v2/projects/{project_id}")
            revision = (
                int(fetched.json()["alignment"]["anchorRevision"])
                if fetched.status_code == 200
                else 0
            )
        data["expectedAnchorRevision"] = str(revision)
    if draft is not None:
        data["draft"] = json.dumps(draft)
    if report is not None:
        data["report"] = json.dumps(report)
    return client.put(
        f"/api/v2/projects/{project_id}/tab",
        files={"tab": (filename, tab_bytes, "application/octet-stream")},
        data=data,
    )


def test_replace_tab_preserves_alignment_when_grid_and_written_tempo_identical(
    client: TestClient,
    data_dir: Path,
) -> None:
    original_midi = make_grid_midi(8, tempo_bpm=120.0)
    created = create_midi_project(client, original_midi, name="Grid Preserved")
    pinned = pin_alignment(client, created["id"], score_beat=4.0, source_seconds=1.5)
    assert pinned["alignment"]["anchorRevision"] == 1

    replacement_midi = make_grid_midi(
        8,
        tempo_bpm=120.0,
        pitches=[69, 67, 65, 64, 62, 60, 59, 57],
    )
    assert replacement_midi != original_midi
    directory = project_dir(data_dir, created["id"])
    old_source_wav = (directory / "source.wav").read_bytes()

    response = replace_tab_request(
        client,
        created["id"],
        replacement_midi,
        confirmed=True,
        expected_revision=1,
    )
    assert response.status_code == 200, response.text
    replaced = response.json()

    assert replaced["alignment"] == pinned["alignment"]
    assert replaced["alignment"]["anchorRevision"] == 1
    assert replaced["alignment"]["anchors"][0]["sourceSeconds"] == 1.5
    assert replaced["sourceAudio"] == pinned["sourceAudio"]
    assert replaced["name"] == "Grid Preserved"
    assert replaced["createdAt"] == pinned["createdAt"]
    assert replaced["updatedAt"] > pinned["updatedAt"]
    assert replaced["importedTab"]["sourceSha256"] == hashlib.sha256(replacement_midi).hexdigest()
    assert replaced["importedTab"]["sourceSha256"] != pinned["importedTab"]["sourceSha256"]
    assert replaced["importedTab"] != pinned["importedTab"]
    assert replaced["importedTab"]["activeTrackId"] == pinned["importedTab"]["activeTrackId"]
    assert replaced["importReport"]["sourceSha256"] == replaced["importedTab"]["sourceSha256"]
    assert replaced["importReport"]["activeTrackId"] == replaced["importedTab"]["activeTrackId"]
    assert replaced["importedTab"]["measures"] == pinned["importedTab"]["measures"]

    assert (directory / "source.wav").read_bytes() == old_source_wav
    assert (directory / "tab-source.mid").read_bytes() == replacement_midi
    assert set(bundle_files(directory)) == {"project.json", "source.wav", "tab-source.mid"}

    with reopen_client(data_dir) as reopened_client:
        reopened = reopened_client.get(f"/api/v2/projects/{created['id']}")
        assert reopened.status_code == 200
        assert reopened.json() == replaced
        assert reopened_client.get(f"/api/v2/projects/{created['id']}/audio").content == (
            old_source_wav
        )


def test_replace_tab_requires_confirmation_and_resets_on_grid_meter_or_tempo_change(
    client: TestClient,
    data_dir: Path,
) -> None:
    created = create_midi_project(client, make_grid_midi(8, tempo_bpm=120.0))
    project_id = created["id"]
    directory = project_dir(data_dir, project_id)
    pinned = pin_alignment(client, project_id, expected_revision=0, score_beat=4.0)
    current_revision = pinned["alignment"]["anchorRevision"]

    # Measure count change without confirmation: conflict before mutating.
    more_measures = make_grid_midi(16, tempo_bpm=120.0)
    before_files = bundle_files(directory)
    for confirmed in (None, False):
        conflict = replace_tab_request(
            client,
            project_id,
            more_measures,
            confirmed=confirmed,
            expected_revision=current_revision,
        )
        assert conflict.status_code == 409
        assert conflict.json()["error"]["code"] == "CONFIRMATION_REQUIRED"
        assert bundle_files(directory) == before_files

    # With confirmation: reset to provisional and increment revision.
    reset_once = replace_tab_request(
        client,
        project_id,
        more_measures,
        confirmed=True,
        expected_revision=current_revision,
    )
    assert reset_once.status_code == 200, reset_once.text
    body = reset_once.json()
    current_revision = body["alignment"]["anchorRevision"]
    assert current_revision == pinned["alignment"]["anchorRevision"] + 1
    assert body["alignment"]["anchors"] == []
    assert body["alignment"]["tempoScale"] == {"numerator": 1, "denominator": 1}
    assert len(body["importedTab"]["measures"]) == 4
    assert body["importedTab"]["sourceSha256"] == hashlib.sha256(more_measures).hexdigest()
    assert (directory / "tab-source.mid").read_bytes() == more_measures

    # Meter-only change: 2/2 has identical measure duration (4 beats) but different meter.
    pinned_again = pin_alignment(
        client, project_id, expected_revision=current_revision, score_beat=4.0
    )
    current_revision = pinned_again["alignment"]["anchorRevision"]
    cut_time = make_grid_midi(8, meter=(2, 2), tempo_bpm=120.0)
    meter_conflict = replace_tab_request(
        client,
        project_id,
        cut_time,
        confirmed=False,
        expected_revision=current_revision,
    )
    assert meter_conflict.status_code == 409
    assert meter_conflict.json()["error"]["code"] == "CONFIRMATION_REQUIRED"
    unchanged = client.get(f"/api/v2/projects/{project_id}").json()
    assert unchanged == pinned_again

    meter_reset = replace_tab_request(
        client,
        project_id,
        cut_time,
        confirmed=True,
        expected_revision=current_revision,
    )
    assert meter_reset.status_code == 200, meter_reset.text
    meter_body = meter_reset.json()
    assert meter_body["alignment"]["anchors"] == []
    assert meter_body["alignment"]["anchorRevision"] == current_revision + 1
    assert meter_body["importedTab"]["measures"][0]["timeSignature"] == {
        "numerator": 2,
        "denominator": 2,
    }
    current_revision = meter_body["alignment"]["anchorRevision"]

    # Written Tempo Map change only (same note count, meter, and measure count).
    pinned_third = pin_alignment(
        client, project_id, expected_revision=current_revision, score_beat=4.0
    )
    current_revision = pinned_third["alignment"]["anchorRevision"]
    faster_tempo = make_grid_midi(8, tempo_bpm=140.0)
    tempo_conflict = replace_tab_request(
        client,
        project_id,
        faster_tempo,
        confirmed=False,
        expected_revision=current_revision,
    )
    assert tempo_conflict.status_code == 409
    assert tempo_conflict.json()["error"]["code"] == "CONFIRMATION_REQUIRED"
    assert client.get(f"/api/v2/projects/{project_id}").json() == pinned_third

    tempo_reset = replace_tab_request(
        client,
        project_id,
        faster_tempo,
        confirmed=True,
        expected_revision=current_revision,
    )
    assert tempo_reset.status_code == 200, tempo_reset.text
    tempo_body = tempo_reset.json()
    assert tempo_body["alignment"]["anchorRevision"] == current_revision + 1
    assert tempo_body["alignment"]["anchors"] == []
    assert (
        tempo_body["importedTab"]["writtenTempoMap"][0]["bpm"]
        != pinned_third["importedTab"]["writtenTempoMap"][0]["bpm"]
    )

    # Unchanged since last conflict/reset checks keep Imported Tab + audio consistent.
    assert tempo_body["sourceAudio"] == created["sourceAudio"]
    assert tempo_body["importReport"]["unrolledMeasureCount"] == len(
        tempo_body["importedTab"]["measures"]
    )
    with reopen_client(data_dir) as reopened_client:
        assert reopened_client.get(f"/api/v2/projects/{project_id}").json() == tempo_body


def test_replace_tab_rejects_stale_invalid_hash_tuning_and_unmapped_midi_without_mutation(
    client: TestClient,
    data_dir: Path,
) -> None:
    created = create_midi_project(client)
    project_id = created["id"]
    pinned = pin_alignment(client, project_id)
    directory = project_dir(data_dir, project_id)
    before_files = bundle_files(directory)

    compatible = make_grid_midi(8, tempo_bpm=120.0, pitches=[62, 64, 65, 67, 69, 71, 72, 74])
    stale = replace_tab_request(
        client,
        project_id,
        compatible,
        confirmed=True,
        expected_revision=0,
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "ALIGNMENT_CONFLICT"

    bad_hash = replace_tab_request(
        client,
        project_id,
        compatible,
        confirmed=True,
        expected_revision=1,
        sha_override="0" * 64,
    )
    assert bad_hash.status_code == 409
    assert bad_hash.json()["error"]["code"] == "HASH_MISMATCH"

    empty_hash = client.put(
        f"/api/v2/projects/{project_id}/tab",
        files={"tab": ("riff.mid", compatible, "audio/midi")},
        data={
            "tabSha256": "",
            "confirmed": "true",
            "tuningId": "standard",
            "expectedAnchorRevision": "1",
        },
    )
    assert empty_hash.status_code == 422
    assert empty_hash.json()["error"]["code"] == "VALIDATION_ERROR"

    no_tuning = replace_tab_request(
        client,
        project_id,
        compatible,
        tuning_id=None,
        confirmed=True,
        expected_revision=1,
    )
    assert no_tuning.status_code == 422
    assert no_tuning.json()["error"]["code"] == "VALIDATION_ERROR"

    bad_midi = client.put(
        f"/api/v2/projects/{project_id}/tab",
        files={"tab": ("broken.mid", b"not a midi file", "audio/midi")},
        data={
            "tabSha256": hashlib.sha256(b"not a midi file").hexdigest(),
            "confirmed": "true",
            "tuningId": "standard",
            "expectedAnchorRevision": "1",
        },
    )
    assert bad_midi.status_code == 422
    assert bad_midi.json()["error"]["code"] == "IMPORT_PARSE_ERROR"

    # MIDI pitch 28 (E1) is below standard-tuning open strings and requires exclusion review.
    unmapped_midi = make_grid_midi(8, pitches=[28, 60, 62, 64, 65, 67, 69, 71])
    unmapped_preview = client.post(
        "/api/v2/midi/preview",
        files={"tab": ("unmapped.mid", unmapped_midi, "audio/midi")},
        data={"tuningId": "standard"},
    )
    assert unmapped_preview.status_code == 200
    unmapped_ids = unmapped_preview.json()["mapping"]["unmappedNoteIds"]
    assert len(unmapped_ids) > 0

    blocked = replace_tab_request(
        client,
        project_id,
        unmapped_midi,
        confirmed=True,
        expected_revision=1,
    )
    assert blocked.status_code == 409
    assert blocked.json()["error"]["code"] == "CONFIRMATION_REQUIRED"

    assert bundle_files(directory) == before_files
    assert client.get(f"/api/v2/projects/{project_id}").json() == pinned

    excluded_ok = replace_tab_request(
        client,
        project_id,
        unmapped_midi,
        excluded=unmapped_ids,
        confirmed=True,
        expected_revision=1,
    )
    assert excluded_ok.status_code == 200, excluded_ok.text
    replaced = excluded_ok.json()
    # Identical 8-beat 4/4 grid and 120 BPM tempo -> alignment is preserved.
    assert replaced["alignment"] == pinned["alignment"]
    excluded_report_ids = {item["noteId"] for item in replaced["importReport"]["excludedNotes"]}
    assert set(unmapped_ids).issubset(excluded_report_ids)
    stored_note_ids = {
        note["id"] for track in replaced["importedTab"]["tracks"] for note in track["notes"]
    }
    assert not (set(unmapped_ids) & stored_note_ids)


def test_replace_tab_enforces_limits_without_mutating_bundle(
    client: TestClient,
    data_dir: Path,
) -> None:
    created = create_midi_project(client)
    project_id = created["id"]
    directory = project_dir(data_dir, project_id)
    before_files = bundle_files(directory)
    bigger_tab = make_grid_midi(16)

    limits_app = create_app(
        data_dir=data_dir,
        practice_limits=PracticeLimits(max_measures=2),
    )
    with TestClient(limits_app) as limited_client:
        over_measures = replace_tab_request(limited_client, project_id, bigger_tab, confirmed=True)
        assert over_measures.status_code == 422
        assert over_measures.json()["error"]["code"] == "VALIDATION_ERROR"

    tab_cap_app = create_app(
        data_dir=data_dir,
        practice_limits=PracticeLimits(max_tab_bytes=32),
    )
    with TestClient(tab_cap_app) as limited_client:
        over_bytes = replace_tab_request(limited_client, project_id, bigger_tab, confirmed=True)
        assert over_bytes.status_code == 413
        assert over_bytes.json()["error"]["code"] == "REQUEST_TOO_LARGE"

    assert bundle_files(directory) == before_files


def test_replace_tab_gp_review_and_active_track_and_snapshot_extension_cleanup(
    client: TestClient,
    data_dir: Path,
) -> None:
    created = create_midi_project(client)
    project_id = created["id"]
    pinned = pin_alignment(client, project_id)
    directory = project_dir(data_dir, project_id)
    assert (directory / "tab-source.mid").is_file()

    gp_bytes = b"FICHIER GUITAR PRO v3.00 replacement snapshot"
    draft = complex_draft()
    gp_review_response = gp_preview(
        client,
        draft,
        tab_bytes=gp_bytes,
        filename="replacement.gp",
        active_track_id="track-2",
    )
    assert gp_review_response.status_code == 200, gp_review_response.text
    gp_review = gp_review_response.json()
    gp_report = gp_review["importReport"]

    # Missing GP review report: REPORT_REQUIRED even before any bundle write.
    before_files = bundle_files(directory)
    missing_report = replace_tab_request(
        client,
        project_id,
        gp_bytes,
        filename="replacement.gp",
        tuning_id=None,
        draft=draft,
        confirmed=True,
        report=None,
    )
    assert missing_report.status_code == 409
    assert missing_report.json()["error"]["code"] == "REPORT_REQUIRED"

    stale_report = {**gp_report, "warnings": []}
    mismatched_report = replace_tab_request(
        client,
        project_id,
        gp_bytes,
        filename="replacement.gp",
        tuning_id=None,
        active_track_id="track-2",
        draft=draft,
        report=stale_report,
        confirmed=True,
    )
    assert mismatched_report.status_code == 409
    assert mismatched_report.json()["error"]["code"] == "REPORT_REQUIRED"

    wrong_gp_hash = replace_tab_request(
        client,
        project_id,
        gp_bytes,
        filename="replacement.gp",
        tuning_id=None,
        active_track_id="track-2",
        draft=draft,
        report=gp_report,
        confirmed=True,
        sha_override="1" * 64,
    )
    assert wrong_gp_hash.status_code == 409
    assert wrong_gp_hash.json()["error"]["code"] == "HASH_MISMATCH"

    # GP grid differs from MIDI grid -> confirmation required before mutating.
    gp_unconfirmed = replace_tab_request(
        client,
        project_id,
        gp_bytes,
        filename="replacement.gp",
        tuning_id=None,
        active_track_id="track-2",
        draft=draft,
        report=gp_report,
        confirmed=False,
    )
    assert gp_unconfirmed.status_code == 409
    assert gp_unconfirmed.json()["error"]["code"] == "CONFIRMATION_REQUIRED"
    assert bundle_files(directory) == before_files

    gp_commit = replace_tab_request(
        client,
        project_id,
        gp_bytes,
        filename="replacement.gp",
        tuning_id=None,
        active_track_id="track-2",
        draft=draft,
        report=gp_report,
        confirmed=True,
        expected_revision=1,
    )
    assert gp_commit.status_code == 200, gp_commit.text
    gp_project = gp_commit.json()
    assert gp_project["importedTab"]["activeTrackId"] == "track-2"
    assert gp_project["importReport"]["activeTrackId"] == "track-2"
    assert gp_project["importedTab"]["sourceSha256"] == hashlib.sha256(gp_bytes).hexdigest()
    active_track = next(
        track for track in gp_project["importedTab"]["tracks"] if track["id"] == "track-2"
    )
    assert active_track["name"] == "Rhythm Guitar"
    assert gp_project["importReport"]["warnings"]
    assert gp_project["importReport"]["losses"]
    assert gp_project["importReport"]["repeatExpansionCount"] > 0
    assert gp_project["alignment"]["anchors"] == []
    assert gp_project["alignment"]["anchorRevision"] == 2
    assert gp_project["sourceAudio"] == pinned["sourceAudio"]
    assert set(bundle_files(directory)) == {
        "project.json",
        "source.wav",
        "tab-source.gp",
    }
    assert (directory / "tab-source.gp").read_bytes() == gp_bytes

    # Switch back to a GP with identical grid/tempo? Switch back to MIDI and verify .gp removed.
    back_midi = make_grid_midi(8, tempo_bpm=120.0)
    back_to_midi = replace_tab_request(
        client,
        project_id,
        back_midi,
        filename="back.mid",
        tuning_id="standard",
        confirmed=True,
        expected_revision=2,
    )
    assert back_to_midi.status_code == 200, back_to_midi.text
    assert back_to_midi.json()["alignment"]["anchorRevision"] == 3
    assert set(bundle_files(directory)) == {
        "project.json",
        "source.wav",
        "tab-source.mid",
    }

    # GP replacement that matches current GP grid and tempo preserves alignment.
    gp_pin = pin_alignment(client, project_id, expected_revision=3, score_beat=1.0)
    simple_draft = single_track_draft(
        [
            {
                "index": 0,
                "startBeat": {"numerator": 0, "denominator": 1},
                "durationBeats": {"numerator": 4, "denominator": 1},
                "timeSignature": {"numerator": 4, "denominator": 4},
                "tempoChanges": [],
            },
            {
                "index": 1,
                "startBeat": {"numerator": 4, "denominator": 1},
                "durationBeats": {"numerator": 4, "denominator": 1},
                "timeSignature": {"numerator": 4, "denominator": 4},
                "tempoChanges": [],
            },
        ],
        [],
        title="Grid Match GP",
        written_tempo_map=[
            {
                "beat": {"numerator": 0, "denominator": 1},
                "bpm": {"numerator": 120, "denominator": 1},
            }
        ],
    )
    gp2_bytes = b"gp same grid bytes"
    preview2 = gp_preview(
        client,
        simple_draft,
        tab_bytes=gp2_bytes,
        filename="same-grid.gp",
        active_track_id="track-1",
    )
    assert preview2.status_code == 200, (
        preview2.text
    )  # Verify grid matches current Imported Tab measures + tempo map, so anchor is preserved.
    current_tab = gp_pin["importedTab"]
    preview_body = preview2.json()
    assert preview_body["measures"] == current_tab["measures"]
    assert preview_body["writtenTempoMap"] == current_tab["writtenTempoMap"]
    gp2_commit = replace_tab_request(
        client,
        project_id,
        gp2_bytes,
        filename="same-grid.gp",
        tuning_id=None,
        active_track_id="track-1",
        draft=simple_draft,
        report=preview2.json()["importReport"],
        confirmed=True,
        expected_revision=gp_pin["alignment"]["anchorRevision"],
    )
    assert gp2_commit.status_code == 200, gp2_commit.text
    gp2_project = gp2_commit.json()
    assert gp2_project["alignment"] == gp_pin["alignment"]
    assert set(bundle_files(directory)) == {
        "project.json",
        "source.wav",
        "tab-source.gp",
    }

    with reopen_client(data_dir) as reopened_client:
        assert reopened_client.get(f"/api/v2/projects/{project_id}").json() == gp2_project


def test_replace_requires_expected_anchor_revision_form_field(
    client: TestClient,
    data_dir: Path,
) -> None:
    created = create_midi_project(client)
    project_id = created["id"]
    directory = project_dir(data_dir, project_id)
    before_files = bundle_files(directory)
    replacement_midi = make_grid_midi(8, pitches=[69, 67, 65, 64, 62, 60, 59, 57])

    audio_response = client.put(
        f"/api/v2/projects/{project_id}/source-audio",
        files={"audio": ("take-2.wav", make_wav_bytes(3.0), "audio/wav")},
        data={"confirmed": "true"},
    )
    assert audio_response.status_code == 422
    assert audio_response.json()["error"]["code"] == "VALIDATION_ERROR"

    tab_response = replace_tab_request(
        client,
        project_id,
        replacement_midi,
        confirmed=True,
        omit_revision=True,
    )
    assert tab_response.status_code == 422
    assert tab_response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert bundle_files(directory) == before_files
    assert_no_staging_or_backup(data_dir)


def test_replace_rejects_alignment_save_interleaved_before_commit(
    client: TestClient,
    data_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import app.api.practice_routes as routes_module
    from app.models.practice import Alignment

    store = client.app.state.practice_store

    def save_concurrent_alignment(revision: int, score_beat: float, source_seconds: float) -> None:
        store.update_alignment(
            project_id,
            revision,
            Alignment.model_validate(
                {
                    "anchorRevision": revision,
                    "tempoScale": {"numerator": 101, "denominator": 100},
                    "anchors": [
                        {
                            "scoreBeat": {
                                "numerator": int(score_beat),
                                "denominator": 1,
                            },
                            "sourceSeconds": source_seconds,
                        }
                    ],
                }
            ),
        )

    created = create_midi_project(client)
    project_id = created["id"]
    pin_alignment(client, project_id, expected_revision=0, score_beat=4.0, source_seconds=0.5)
    before_wav = (project_dir(data_dir, project_id) / "source.wav").read_bytes()
    real_normalize = routes_module._normalize_audio_upload

    def normalize_then_save_alignment(*args: Any, **kwargs: Any) -> Any:
        result = real_normalize(*args, **kwargs)
        save_concurrent_alignment(1, 8.0, 2.5)
        return result

    monkeypatch.setattr(
        routes_module,
        "_normalize_audio_upload",
        normalize_then_save_alignment,
    )
    audio_response = client.put(
        f"/api/v2/projects/{project_id}/source-audio",
        files={"audio": ("take-2.wav", make_wav_bytes(3.0, frequency=330.0), "audio/wav")},
        data={"confirmed": "true", "expectedAnchorRevision": "1"},
    )
    assert audio_response.status_code == 409
    assert audio_response.json()["error"]["code"] == "ALIGNMENT_CONFLICT"
    monkeypatch.undo()

    after_audio = client.get(f"/api/v2/projects/{project_id}").json()
    assert after_audio["alignment"]["anchorRevision"] == 2
    assert after_audio["alignment"]["anchors"][0]["sourceSeconds"] == 2.5
    assert (project_dir(data_dir, project_id) / "source.wav").read_bytes() == before_wav
    assert_no_staging_or_backup(data_dir)

    real_validate = routes_module._validate_tab_import

    async def validate_then_save_alignment(*args: Any, **kwargs: Any) -> Any:
        result = await real_validate(*args, **kwargs)
        save_concurrent_alignment(2, 0.0, 1.0)
        return result

    monkeypatch.setattr(routes_module, "_validate_tab_import", validate_then_save_alignment)
    tab_response = replace_tab_request(
        client,
        project_id,
        make_grid_midi(8, pitches=[69, 67, 65, 64, 62, 60, 59, 57]),
        confirmed=True,
        expected_revision=2,
    )
    assert tab_response.status_code == 409
    assert tab_response.json()["error"]["code"] == "ALIGNMENT_CONFLICT"
    monkeypatch.undo()

    after_tab = client.get(f"/api/v2/projects/{project_id}").json()
    assert after_tab["alignment"]["anchorRevision"] == 3
    assert after_tab["alignment"]["anchors"][0]["sourceSeconds"] == 1.0
    assert after_tab["importedTab"] == after_audio["importedTab"]
    assert_no_staging_or_backup(data_dir)


def test_replace_staged_write_failure_cleans_partial_files_and_reports_storage_error(
    client: TestClient,
    data_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    created = create_midi_project(client)
    project_id = created["id"]
    pinned = pin_alignment(client, project_id)
    directory = project_dir(data_dir, project_id)
    before_files = bundle_files(directory)
    real_write_text = Path.write_text
    real_write_bytes = Path.write_bytes

    def fail_staged_project_json(self: Path, *args: Any, **kwargs: Any) -> Any:
        if self.parent.name.startswith(".staging-") and self.name == "project.json":
            raise RuntimeError("simulated staged metadata write failure")
        return real_write_text(self, *args, **kwargs)

    monkeypatch.setattr(Path, "write_text", fail_staged_project_json)
    failed_json = client.put(
        f"/api/v2/projects/{project_id}/source-audio",
        files={"audio": ("take-2.wav", make_wav_bytes(3.0, frequency=330.0), "audio/wav")},
        data={"confirmed": "true", "expectedAnchorRevision": "1"},
    )
    assert failed_json.status_code == 500
    assert failed_json.json()["error"]["code"] == "STORAGE_ERROR"
    monkeypatch.undo()
    assert bundle_files(directory) == before_files
    assert_no_staging_or_backup(data_dir)

    def fail_staged_tab_bytes(self: Path, *args: Any, **kwargs: Any) -> Any:
        if self.parent.name.startswith(".staging-") and self.name.startswith("tab-source"):
            raise OSError("simulated staged write failure")
        return real_write_bytes(self, *args, **kwargs)

    monkeypatch.setattr(Path, "write_bytes", fail_staged_tab_bytes)
    failed_tab = replace_tab_request(client, project_id, make_grid_midi(4), confirmed=True)
    assert failed_tab.status_code == 500
    assert failed_tab.json()["error"]["code"] == "STORAGE_ERROR"
    monkeypatch.undo()
    assert bundle_files(directory) == before_files
    assert_no_staging_or_backup(data_dir)
    assert client.get(f"/api/v2/projects/{project_id}").json() == pinned

    retry = client.put(
        f"/api/v2/projects/{project_id}/source-audio",
        files={"audio": ("take-2.wav", make_wav_bytes(3.0, frequency=330.0), "audio/wav")},
        data={"confirmed": "true", "expectedAnchorRevision": "1"},
    )
    assert retry.status_code == 200, retry.text
    assert_no_staging_or_backup(data_dir)


def test_replace_rollback_failure_and_interrupted_backup_recover_previous_bundle(
    client: TestClient,
    data_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import app.storage.practice as storage_module

    created = create_midi_project(client)
    project_id = created["id"]
    pinned = pin_alignment(client, project_id)
    directory = project_dir(data_dir, project_id)
    before_files = bundle_files(directory)
    real_rename = storage_module.os.rename

    def fail_all_moves_to_final(src: Any, dst: Any) -> Any:
        if Path(dst).name == project_id:
            raise OSError("simulated rename failure to project directory")
        return real_rename(src, dst)

    def fail_replace_to_final(src: Any, dst: Any) -> Any:
        if Path(dst).name == project_id:
            raise OSError("simulated replace failure to project directory")
        raise AssertionError("unexpected os.replace outside restore path")

    monkeypatch.setattr(storage_module.os, "rename", fail_all_moves_to_final)
    monkeypatch.setattr(storage_module.os, "replace", fail_replace_to_final)
    failed = client.put(
        f"/api/v2/projects/{project_id}/source-audio",
        files={"audio": ("take-2.wav", make_wav_bytes(3.0, frequency=330.0), "audio/wav")},
        data={"confirmed": "true", "expectedAnchorRevision": "1"},
    )
    assert failed.status_code == 500
    assert failed.json()["error"]["code"] == "STORAGE_ERROR"
    monkeypatch.undo()

    recovered_get = client.get(f"/api/v2/projects/{project_id}")
    assert recovered_get.status_code == 200
    assert recovered_get.json() == pinned
    assert bundle_files(directory) == before_files
    assert_no_staging_or_backup(data_dir)

    backup_dir = data_dir / "projects" / f".backup-{project_id}-{'a' * 32}"
    real_rename(directory, backup_dir)
    leftover_staging = data_dir / "projects" / ".staging-leftover"
    leftover_staging.mkdir()
    (leftover_staging / "source.wav").write_bytes(b"partial")

    with reopen_client(data_dir) as reopened_client:
        reopened = reopened_client.get(f"/api/v2/projects/{project_id}")
        assert reopened.status_code == 200
        assert reopened.json() == pinned
    assert bundle_files(directory) == before_files
    assert_no_staging_or_backup(data_dir)
