from __future__ import annotations

import asyncio
import json
import threading
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.models.project import AnalysisSettings
from app.services.transcription import TranscribedNote
from tests.conftest import (
    FixtureTranscriber,
    fake_tempo_detector,
    make_harmonic_stack_wav_bytes,
    make_wav_bytes,
    transcribed_note,
)

PROJECT_KEYS = {
    "id",
    "title",
    "createdAt",
    "updatedAt",
    "audio",
    "tempo",
    "timeSignature",
    "tuning",
    "quantization",
    "analysis",
    "measures",
    "notes",
}
NOTE_KEYS = {
    "id",
    "pitch",
    "startBeat",
    "durationBeats",
    "velocity",
    "confidence",
    "source",
    "reviewStatus",
    "editedByUser",
    "position",
    "bend",
    "flags",
}
ANALYSIS_FAILED_ENVELOPE = {
    "error": {"code": "ANALYSIS_FAILED", "message": "Audio analysis failed."}
}


def _post_project(
    client: TestClient,
    *,
    data: dict[str, str] | None = None,
    content: bytes | None = None,
    filename: str = "riff.wav",
) -> Any:
    return client.post(
        "/api/projects",
        files={
            "audio": (
                filename,
                content if content is not None else make_wav_bytes(1.0),
                "audio/wav",
            )
        },
        data=data or {},
    )


def _client_with_events(
    data_dir: Path,
    events: list[TranscribedNote],
) -> tuple[TestClient, FixtureTranscriber]:
    transcriber = FixtureTranscriber(events=events)
    app = create_app(
        data_dir=data_dir,
        tempo_detector=fake_tempo_detector,
        transcriber=transcriber,
    )
    return TestClient(app), transcriber


def _without_ids(notes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{key: value for key, value in note.items() if key != "id"} for note in notes]


def test_create_transcribes_converts_and_persists_unsnapped_notes(
    data_dir: Path,
):
    events = [
        transcribed_note(64, 0.10, 0.22, confidence=0.49),
        transcribed_note(40, 0.5, 1.0, confidence=0.9),
    ]
    client, transcriber = _client_with_events(data_dir, events)
    with client:
        response = _post_project(client)

        assert response.status_code == 201, response.text
        project = response.json()
        assert set(project) == PROJECT_KEYS
        assert project["measures"] == [{"index": 0, "startBeat": 0.0, "durationBeats": 4.0}]
        for note in project["notes"]:
            assert set(note) == NOTE_KEYS
            assert isinstance(note["id"], str)
            assert note["id"]
        notes_without_ids = _without_ids(project["notes"])
        assert [
            (note["pitch"], note["startBeat"], note["durationBeats"]) for note in notes_without_ids
        ] == [
            (64, pytest.approx(0.2), pytest.approx(0.24)),
            (40, pytest.approx(1.0), pytest.approx(1.0)),
        ]
        assert [
            {key: value for key, value in note.items() if key not in {"startBeat", "durationBeats"}}
            for note in notes_without_ids
        ] == [
            {
                "pitch": 64,
                "velocity": 100,
                "confidence": 0.49,
                "source": "detected",
                "reviewStatus": "unreviewed",
                "editedByUser": False,
                "position": {"string": 1, "fret": 0, "locked": False},
                "bend": None,
                "flags": ["low-confidence"],
            },
            {
                "pitch": 40,
                "velocity": 100,
                "confidence": 0.9,
                "source": "detected",
                "reviewStatus": "unreviewed",
                "editedByUser": False,
                "position": {"string": 6, "fret": 0, "locked": False},
                "bend": None,
                "flags": [],
            },
        ]

        assert len(transcriber.calls) == 1
        call = transcriber.calls[0]
        assert call.existed is True
        assert call.wav_path.name == "source.wav"
        assert call.analysis == AnalysisSettings()

        project_dir = data_dir / "projects" / project["id"]
        stored = json.loads((project_dir / "project.json").read_text(encoding="utf-8"))
        assert stored == project
        assert (project_dir / "source.wav").is_file()
        assert list((data_dir / "projects").glob(".staging-*")) == []
        assert list((data_dir / ".tmp").iterdir()) == []
        assert client.get(f"/api/projects/{project['id']}").json() == project
        summaries = client.get("/api/projects").json()
        assert summaries[0]["noteCount"] == 2


def test_adapter_receives_canonical_thresholds_after_overrides(data_dir: Path):
    client, transcriber = _client_with_events(data_dir, [])
    with client:
        response = _post_project(
            client,
            data={
                "analysis": json.dumps(
                    {
                        "onsetThreshold": 0.6,
                        "frameThreshold": 0.4,
                        "minimumNoteLengthMs": 150,
                        "lowConfidenceThreshold": 0.7,
                    }
                )
            },
        )

    assert response.status_code == 201, response.text
    project = response.json()
    expected = AnalysisSettings(
        onsetThreshold=0.6,
        frameThreshold=0.4,
        minimumNoteLengthMs=150,
        lowConfidenceThreshold=0.7,
    )
    assert project["analysis"] == expected.model_dump()
    assert transcriber.calls[0].analysis == expected
    assert project["analysis"]["modelVersion"] == "basic-pitch-0.4.0"


def test_analysis_preserves_fractional_timing_regardless_of_quantization_grid(
    data_dir: Path,
):
    events = [
        transcribed_note(64, 0.05, 0.06, confidence=0.9),
    ]
    unlocked_client, _ = _client_with_events(data_dir, events)
    with unlocked_client:
        response = _post_project(
            unlocked_client,
            data={
                "tempo": json.dumps(120),
                "quantization": json.dumps({"enabled": False, "grid": "1/8"}),
            },
        )
    assert response.status_code == 201, response.text
    note = response.json()["notes"][0]
    assert note["startBeat"] == pytest.approx(0.1)
    assert note["durationBeats"] == pytest.approx(0.02)

    eighth_events = [
        transcribed_note(64, 0.30, 0.40, confidence=0.9),
        transcribed_note(40, 0.70, 1.00, confidence=0.9),
    ]
    eighth_client, _ = _client_with_events(data_dir, eighth_events)
    with eighth_client:
        response = _post_project(
            eighth_client,
            data={
                "tempo": json.dumps(120),
                "quantization": json.dumps({"enabled": True, "grid": "1/8"}),
            },
        )
    assert response.status_code == 201, response.text
    notes = response.json()["notes"]
    assert [(note["pitch"], note["startBeat"], note["durationBeats"]) for note in notes] == [
        (64, pytest.approx(0.6), pytest.approx(0.2)),
        (40, pytest.approx(1.4), pytest.approx(0.6)),
    ]


def test_analysis_preserves_fractional_onsets_offsets_and_tiny_durations(
    data_dir: Path,
):
    events = [
        transcribed_note(64, 0.30, 1.10, confidence=0.9),
        transcribed_note(40, 1.2, 1.21, confidence=0.9),
    ]
    client, _ = _client_with_events(data_dir, events)
    with client:
        response = _post_project(
            client,
            data={
                "tempo": json.dumps(120),
                "quantization": json.dumps({"enabled": True, "grid": "1/16"}),
            },
        )

    assert response.status_code == 201, response.text
    notes = response.json()["notes"]
    assert [(note["pitch"], note["startBeat"], note["durationBeats"]) for note in notes] == [
        (64, pytest.approx(0.6), pytest.approx(1.6)),
        (40, pytest.approx(2.4), pytest.approx(0.02)),
    ]


def test_measures_are_contiguous_full_bars_from_beat_zero(data_dir: Path):
    events = [
        transcribed_note(64, 0.0, 0.5, confidence=0.9),
        transcribed_note(40, 3.0, 4.0, confidence=0.9),
    ]
    client, _ = _client_with_events(data_dir, events)
    with client:
        response = _post_project(
            client,
            data={
                "tempo": json.dumps(120),
                "timeSignature": json.dumps({"numerator": 3, "denominator": 4}),
            },
        )

    assert response.status_code == 201, response.text
    project = response.json()
    assert project["measures"] == [
        {"index": 0, "startBeat": 0.0, "durationBeats": 3.0},
        {"index": 1, "startBeat": 3.0, "durationBeats": 3.0},
        {"index": 2, "startBeat": 6.0, "durationBeats": 3.0},
    ]


def test_empty_project_has_one_contiguous_full_bar_measure(data_dir: Path):
    client, _ = _client_with_events(data_dir, [])
    with client:
        response = _post_project(client)

    assert response.status_code == 201, response.text
    project = response.json()
    assert project["notes"] == []
    assert project["measures"] == [{"index": 0, "startBeat": 0.0, "durationBeats": 4.0}]


def test_overlapping_same_pitch_detections_merge_without_touching_other_pitches(
    data_dir: Path,
):
    events = [
        transcribed_note(64, 0.0, 0.5, confidence=0.6),
        transcribed_note(64, 0.25, 0.75, confidence=0.8),
        transcribed_note(64, 1.0, 1.25, confidence=0.7),
        transcribed_note(40, 0.0, 0.5, confidence=0.5),
    ]
    client, _ = _client_with_events(data_dir, events)
    with client:
        response = _post_project(client)

    assert response.status_code == 201, response.text
    notes = response.json()["notes"]
    assert [
        (note["pitch"], note["startBeat"], note["durationBeats"], note["confidence"])
        for note in notes
    ] == [
        (64, 0.0, 1.5, 0.8),
        (40, 0.0, 1.0, 0.5),
        (64, 2.0, 0.5, 0.7),
    ]
    assert notes[0]["flags"] == []
    assert notes[1]["flags"] == []
    assert notes[2]["flags"] == []


def test_more_than_six_simultaneous_detections_trim_to_highest_confidence_per_region(
    data_dir: Path,
):
    pitches = [40, 42, 44, 46, 48, 50, 53]
    confidences = [0.49, 0.48, 0.47, 0.46, 0.45, 0.44, 0.43]
    events = [
        transcribed_note(pitch, 0.0, 0.5, confidence=confidence)
        for pitch, confidence in zip(pitches, confidences, strict=True)
    ]
    events.append(transcribed_note(67, 2.0, 2.5, confidence=0.42))
    client, _ = _client_with_events(data_dir, events)
    with client:
        response = _post_project(client)

    assert response.status_code == 201, response.text
    project = response.json()
    notes = project["notes"]
    assert len(notes) == 7
    assert sorted(note["pitch"] for note in notes) == [40, 42, 44, 46, 48, 50, 67]
    by_pitch = {note["pitch"]: note for note in notes}
    assert by_pitch[50]["flags"] == ["low-confidence"]
    assert by_pitch[67]["startBeat"] == 4.0
    assert by_pitch[67]["flags"] == ["low-confidence"]
    assert by_pitch[67]["position"] == {"string": 1, "fret": 3, "locked": False}
    assert project["measures"] == [
        {"index": 0, "startBeat": 0.0, "durationBeats": 4.0},
        {"index": 1, "startBeat": 4.0, "durationBeats": 4.0},
    ]


def test_simultaneous_trim_keeps_non_peak_regions_of_quieter_notes(data_dir: Path):
    events = [transcribed_note(40, 0.0, 1.0, confidence=0.64)]
    events.extend(
        transcribed_note(pitch, 0.25, 0.75, confidence=0.9) for pitch in (45, 50, 55, 59, 64, 69)
    )
    client, _ = _client_with_events(data_dir, events)
    with client:
        response = _post_project(
            client,
            data={
                "tempo": json.dumps(120),
                "quantization": json.dumps({"enabled": False, "grid": "1/16"}),
                "analysis": json.dumps({"lowConfidenceThreshold": 0.8}),
            },
        )

    assert response.status_code == 201, response.text
    notes = response.json()["notes"]
    low_notes = [note for note in notes if note["pitch"] == 40]
    high_notes = [note for note in notes if note["pitch"] != 40]
    assert len(high_notes) == 6
    assert sorted((note["startBeat"], note["durationBeats"]) for note in low_notes) == [
        (0.0, 0.5),
        (1.5, 0.5),
    ]
    assert all(note["flags"] == ["low-confidence"] for note in low_notes)


def test_create_applies_solver_flags_and_never_drops_flagged_notes(data_dir: Path):
    events = [
        transcribed_note(20, 0.0, 0.5, confidence=0.9),
        transcribed_note(41, 0.0, 0.5, confidence=0.64),
        transcribed_note(40, 0.0, 0.5, confidence=0.9),
    ]
    client, _ = _client_with_events(data_dir, events)
    with client:
        response = _post_project(
            client,
            data={"analysis": json.dumps({"lowConfidenceThreshold": 0.7})},
        )

    assert response.status_code == 201, response.text
    notes = response.json()["notes"]
    assert len(notes) == 3
    by_pitch = {note["pitch"]: note for note in notes}
    assert by_pitch[20]["position"] is None
    assert by_pitch[20]["flags"] == ["out-of-range"]
    assert by_pitch[41]["position"] == {"string": 6, "fret": 1, "locked": False}
    assert by_pitch[41]["flags"] == ["low-confidence"]
    assert by_pitch[40]["position"] == {"string": 6, "fret": 0, "locked": False}
    assert by_pitch[40]["flags"] == ["string-overlap"]


def test_transcriber_failure_returns_exact_analysis_failed_and_leaves_no_artifacts(
    data_dir: Path,
):
    def failing_transcriber(_wav_path: Path, _analysis: AnalysisSettings) -> list[TranscribedNote]:
        raise RuntimeError("boom")

    app = create_app(
        data_dir=data_dir,
        tempo_detector=fake_tempo_detector,
        transcriber=failing_transcriber,
    )
    with TestClient(app) as client:
        response = _post_project(client)
        assert response.status_code == 500
        assert response.json() == ANALYSIS_FAILED_ENVELOPE
        assert client.get("/api/projects").json() == []

    assert [path for path in (data_dir / "projects").iterdir()] == []
    assert list((data_dir / ".tmp").iterdir()) == []


def test_unexpected_normalization_failure_returns_analysis_failed_and_cleans_up(
    app, client, data_dir, monkeypatch
):
    def failing_normalize(_source: Path, _destination: Path) -> None:
        raise RuntimeError("ffmpeg crashed")

    monkeypatch.setattr("app.api.routes.normalize_audio", failing_normalize)
    response = _post_project(client)

    assert response.status_code == 500
    assert response.json() == ANALYSIS_FAILED_ENVELOPE
    assert client.get("/api/projects").json() == []
    assert [path for path in (data_dir / "projects").iterdir()] == []
    assert list((data_dir / ".tmp").iterdir()) == []


def test_analysis_runs_in_a_worker_thread_without_blocking_the_event_loop(data_dir: Path):
    started = threading.Event()
    release = threading.Event()

    def blocking_transcriber(_wav_path: Path, _analysis: AnalysisSettings) -> list[TranscribedNote]:
        started.set()
        release.wait(timeout=5.0)
        return []

    app = create_app(
        data_dir=data_dir,
        tempo_detector=fake_tempo_detector,
        transcriber=blocking_transcriber,
    )

    async def run_scenario() -> None:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            create_task = asyncio.create_task(
                client.post(
                    "/api/projects",
                    files={"audio": ("riff.wav", make_wav_bytes(1.0), "audio/wav")},
                )
            )
            await asyncio.to_thread(started.wait, 2.0)
            assert started.is_set()
            try:
                health = await asyncio.wait_for(client.get("/api/health"), timeout=1.0)
                assert health.status_code == 200
            finally:
                release.set()
            response = await asyncio.wait_for(create_task, timeout=5.0)
            assert response.status_code == 201, response.text

    asyncio.run(run_scenario())


def test_real_audio_smoke_through_ffmpeg_librosa_and_basic_pitch(tmp_path: Path):
    data_dir = tmp_path / "data"
    app = create_app(data_dir=data_dir)
    with TestClient(app) as client:
        response = client.post(
            "/api/projects",
            files={
                "audio": (
                    "harmonic-stack.wav",
                    make_harmonic_stack_wav_bytes(),
                    "audio/wav",
                )
            },
        )

    assert response.status_code == 201, response.text
    project = response.json()
    assert set(project) == PROJECT_KEYS
    assert project["tempo"]["source"] == "detected"
    assert project["tempo"]["bpm"] > 0
    assert project["analysis"]["modelVersion"] == "basic-pitch-0.4.0"
    assert project["notes"]
    for note in project["notes"]:
        assert set(note) == NOTE_KEYS
        assert note["source"] == "detected"
        assert note["reviewStatus"] == "unreviewed"
        assert note["editedByUser"] is False
        assert 0 <= note["confidence"] <= 1
        if note["position"] is not None:
            assert note["position"]["locked"] is False
            open_pitches = {
                entry["string"]: entry["openPitch"] for entry in project["tuning"]["strings"]
            }
            assert (
                open_pitches[note["position"]["string"]] + note["position"]["fret"] == note["pitch"]
            )
        else:
            assert "out-of-range" in note["flags"]
    detected_pitches = {note["pitch"] for note in project["notes"]}
    assert detected_pitches & {52, 55, 57}
    measures = project["measures"]
    assert measures[0] == {"index": 0, "startBeat": 0.0, "durationBeats": 4.0}
    assert all(
        measure["index"] == index
        and measure["startBeat"] == index * 4.0
        and measure["durationBeats"] == 4.0
        for index, measure in enumerate(measures)
    )
    project_dir = data_dir / "projects" / project["id"]
    assert (project_dir / "project.json").is_file()
    assert (project_dir / "source.wav").is_file()
