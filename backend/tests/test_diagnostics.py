from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api import routes
from app.main import create_app
from app.services import quantization
from app.services.analysis_pipeline import (
    AnalysisPipelineConfig,
    GridSelectionConfig,
)
from app.storage import projects as storage_projects
from tests.conftest import (
    FixtureTranscriber,
    fake_tempo_detector,
    make_wav_bytes,
    transcribed_note,
)


def _upload(
    upload_wav: Any,
    data: dict[str, str] | None = None,
) -> dict[str, Any]:
    response = upload_wav(data=data)
    assert response.status_code == 201, response.text
    return response.json()


def _events_for_diagnostics(transcriber: FixtureTranscriber) -> None:
    transcriber.events.extend(
        [
            transcribed_note(48, 0.0, 0.5, confidence=0.9),
            transcribed_note(60, 0.0, 0.5, confidence=0.1),
            transcribed_note(55, 0.6, 0.7, confidence=0.9),
            transcribed_note(55, 0.71, 0.9, confidence=0.9),
            transcribed_note(52, 1.0, 1.2, confidence=0.05),
            transcribed_note(43, 1.4, 1.8, confidence=0.9),
            transcribed_note(57, 2.0, 2.4, confidence=0.85),
        ]
    )


def test_create_writes_diagnostics_sidecar_and_api_returns_it(
    client: TestClient,
    transcriber: FixtureTranscriber,
    data_dir: Path,
    upload_wav: Any,
) -> None:
    _events_for_diagnostics(transcriber)
    project = _upload(
        upload_wav,
        data={
            "analysis": json.dumps({"lowConfidenceThreshold": 0.88}),
            "quantization": json.dumps({"enabled": True, "grid": "1/8"}),
        },
    )

    assert "diagnostics" not in project
    diagnostics_file = data_dir / "projects" / project["id"] / "analysis-diagnostics.json"
    assert diagnostics_file.is_file()
    sidecar = json.loads(diagnostics_file.read_text(encoding="utf-8"))

    def assert_sidecar_shape(payload: dict[str, Any]) -> None:
        assert set(payload) == {"generatedAt", "config", "counts", "gridSelection"}
        assert payload["generatedAt"] == project["updatedAt"]
        assert set(payload["config"]) == {
            "filter",
            "hpss",
            "basicPitch",
            "onsetRefinement",
            "harmonicSuppression",
            "merging",
            "confidenceGate",
            "gridSelection",
            "bendSimplification",
            "solver",
        }
        assert payload["config"]["gridSelection"] == {
            "densityPenalty": 0.04,
            "tripletBias": 0.015,
        }
        counts = payload["counts"]
        assert set(counts) == {
            "rawDetected",
            "afterOnsetRefinement",
            "harmonicsSuppressed",
            "mergedNotes",
            "gateRemoved",
            "finalDetectedNotes",
            "trimmedNotes",
            "unpositionedNotes",
            "flagCounts",
        }
        assert counts["rawDetected"] == 7
        assert counts["afterOnsetRefinement"] == 7
        assert counts["harmonicsSuppressed"] == 1
        assert counts["mergedNotes"] == 1
        assert counts["gateRemoved"] == 1
        assert counts["finalDetectedNotes"] == 4
        assert counts["flagCounts"] == {
            "low-confidence": 1,
            "out-of-range": 0,
            "string-overlap": 0,
        }
        selection = payload["gridSelection"]
        assert set(selection) == {"enabled", "selectedGrid", "candidates"}
        assert selection["enabled"] is True
        assert [candidate["grid"] for candidate in selection["candidates"]] == [
            "1/8",
            "1/16",
            "1/8T",
            "1/16T",
        ]
        selected = [candidate for candidate in selection["candidates"] if candidate["selected"]]
        assert len(selected) == 1
        assert selection["selectedGrid"] == selected[0]["grid"]
        assert project["quantization"]["grid"] == selection["selectedGrid"]
        for candidate in selection["candidates"]:
            assert set(candidate) == {
                "grid",
                "meanResidualBeats",
                "densityPenalty",
                "tripletBias",
                "totalScore",
                "selected",
            }
            assert candidate["totalScore"] == pytest.approx(
                candidate["meanResidualBeats"]
                + candidate["densityPenalty"]
                + candidate["tripletBias"]
            )

    assert_sidecar_shape(sidecar)
    response = client.get(f"/api/projects/{project['id']}/analysis-diagnostics")
    assert response.status_code == 200, response.text
    assert response.json() == sidecar


def test_grid_candidate_scores_reflect_effective_config(
    data_dir: Path,
    transcriber: FixtureTranscriber,
) -> None:
    _events_for_diagnostics(transcriber)
    config = AnalysisPipelineConfig(
        gridSelection=GridSelectionConfig(densityPenalty=0.08, tripletBias=0.02)
    )
    app = create_app(
        data_dir=data_dir,
        tempo_detector=fake_tempo_detector,
        transcriber=transcriber,
        pipeline_config=config,
    )
    with TestClient(app) as client:
        response = client.post(
            "/api/projects",
            files={"audio": ("riff.wav", make_wav_bytes(1.0), "audio/wav")},
        )
        assert response.status_code == 201, response.text
        project = response.json()
        diagnostics = client.get(f"/api/projects/{project['id']}/analysis-diagnostics").json()

    assert diagnostics["config"]["gridSelection"] == {
        "densityPenalty": 0.08,
        "tripletBias": 0.02,
    }
    selection = diagnostics["gridSelection"]
    assert selection["enabled"] is True
    assert [candidate["grid"] for candidate in selection["candidates"]] == [
        "1/8",
        "1/16",
        "1/8T",
        "1/16T",
    ]
    selected = [candidate for candidate in selection["candidates"] if candidate["selected"]]
    assert len(selected) == 1
    assert selection["selectedGrid"] == selected[0]["grid"]
    assert project["quantization"]["grid"] == selection["selectedGrid"]
    onsets = [note["startBeat"] for note in project["notes"]]
    for candidate in diagnostics["gridSelection"]["candidates"]:
        step = quantization.GRID_BEATS[candidate["grid"]]
        mean_residual = sum(
            abs(onset - quantization.snap_to_grid(onset, step)) for onset in onsets
        ) / len(onsets)
        assert candidate["meanResidualBeats"] == pytest.approx(mean_residual)
        expected_density = 0.08 * math.log2(1.0 / step)
        assert candidate["densityPenalty"] == pytest.approx(expected_density)
        expected_bias = 0.02 if candidate["grid"].endswith("T") else 0.0
        assert candidate["tripletBias"] == pytest.approx(expected_bias)
        assert candidate["totalScore"] == pytest.approx(
            mean_residual + candidate["densityPenalty"] + expected_bias
        )


def test_disabled_quantization_and_empty_cleanup_skip_grid_selection(
    transcriber: FixtureTranscriber,
    upload_wav: Any,
    client: TestClient,
) -> None:
    transcriber.events.append(transcribed_note(64, 0.0, 0.5, confidence=0.9))
    disabled = _upload(
        upload_wav,
        data={"quantization": json.dumps({"enabled": False, "grid": "1/8"})},
    )
    disabled_diag = client.get(f"/api/projects/{disabled['id']}/analysis-diagnostics").json()
    assert disabled["quantization"] == {"enabled": False, "grid": "1/8"}
    assert disabled_diag["gridSelection"] == {
        "enabled": False,
        "selectedGrid": None,
        "candidates": [],
    }

    transcriber.events[:] = []
    empty = _upload(
        upload_wav,
        data={"quantization": json.dumps({"enabled": True, "grid": "1/16"})},
    )
    empty_diag = client.get(f"/api/projects/{empty['id']}/analysis-diagnostics").json()
    assert empty["quantization"] == {"enabled": True, "grid": "1/16"}
    assert empty_diag["gridSelection"] == {
        "enabled": True,
        "selectedGrid": None,
        "candidates": [],
    }
    assert empty_diag["counts"]["rawDetected"] == 0
    assert empty_diag["counts"]["flagCounts"] == {
        "low-confidence": 0,
        "out-of-range": 0,
        "string-overlap": 0,
    }


def test_diagnostics_errors_missing_project_and_missing_sidecar(
    client: TestClient,
    upload_wav: Any,
    data_dir: Path,
) -> None:
    missing = client.get("/api/projects/proj_missing/analysis-diagnostics")
    assert missing.status_code == 404
    assert missing.json() == {
        "error": {"code": "PROJECT_NOT_FOUND", "message": "Project not found."}
    }

    project = _upload(upload_wav)
    sidecar = data_dir / "projects" / project["id"] / "analysis-diagnostics.json"
    sidecar.unlink()

    response = client.get(f"/api/projects/{project['id']}/analysis-diagnostics")
    assert response.status_code == 404
    assert response.json() == {
        "error": {
            "code": "DIAGNOSTICS_NOT_FOUND",
            "message": "Analysis diagnostics not found.",
        }
    }


def test_diagnostics_survive_edits_restore_tuning_quantization_and_delete_removes_them(
    client: TestClient,
    transcriber: FixtureTranscriber,
    upload_wav: Any,
    data_dir: Path,
) -> None:
    transcriber.events.append(transcribed_note(64, 0.0, 0.5, confidence=0.9))
    project = _upload(upload_wav)
    project_dir = data_dir / "projects" / project["id"]
    diagnostics_file = project_dir / "analysis-diagnostics.json"
    original_diagnostics = diagnostics_file.read_bytes()
    original_payload = client.get(f"/api/projects/{project['id']}/analysis-diagnostics").json()

    note_id = project["notes"][0]["id"]
    added = client.post(
        f"/api/projects/{project['id']}/notes",
        json={"pitch": 60, "startBeat": 0, "durationBeats": 1},
    )
    assert added.status_code == 200, added.text
    added_note_id = next(note["id"] for note in added.json()["notes"] if note["id"] != note_id)
    edits = [
        client.patch(
            f"/api/projects/{project['id']}/notes/{note_id}",
            json={"reviewStatus": "confirmed", "durationBeats": 0.5},
        ),
        client.patch(
            f"/api/projects/{project['id']}",
            json={"title": "Renamed", "analysis": {"lowConfidenceThreshold": 0.4}},
        ),
        added,
        client.delete(f"/api/projects/{project['id']}/notes/{added_note_id}"),
        client.post(f"/api/projects/{project['id']}/tuning", json={"tuningId": "drop-d"}),
        client.post(
            f"/api/projects/{project['id']}/quantize",
            json={"enabled": True, "grid": "1/8"},
        ),
        client.put(f"/api/projects/{project['id']}", json=project),
        client.put(f"/api/projects/{project['id']}", json=project),
    ]
    for response in edits:
        assert response.status_code == 200, response.text
        assert diagnostics_file.read_bytes() == original_diagnostics
        assert (
            client.get(f"/api/projects/{project['id']}/analysis-diagnostics").json()
            == original_payload
        )

    delete_response = client.delete(f"/api/projects/{project['id']}")
    assert delete_response.status_code == 204
    assert not project_dir.exists()
    gone = client.get(f"/api/projects/{project['id']}/analysis-diagnostics")
    assert gone.status_code == 404
    assert gone.json()["error"]["code"] == "PROJECT_NOT_FOUND"


def test_successful_analysis_replaces_diagnostics_and_failed_analysis_preserves_them(
    client: TestClient,
    transcriber: FixtureTranscriber,
    upload_wav: Any,
    data_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    transcriber.events.append(transcribed_note(64, 0.0, 0.5, confidence=0.9))
    project = _upload(upload_wav)
    project_dir = data_dir / "projects" / project["id"]
    project_file = project_dir / "project.json"
    diagnostics_file = project_dir / "analysis-diagnostics.json"
    old_diagnostics = diagnostics_file.read_bytes()

    transcriber.events[:] = [
        transcribed_note(55, 0.0, 0.4, confidence=0.9),
        transcribed_note(67, 0.5, 0.9, confidence=0.85),
    ]
    analyzed = client.post(f"/api/projects/{project['id']}/analyze", json={})
    assert analyzed.status_code == 200, analyzed.text
    updated = analyzed.json()
    new_diagnostics = client.get(f"/api/projects/{project['id']}/analysis-diagnostics").json()
    assert new_diagnostics["counts"]["rawDetected"] == 2
    assert new_diagnostics["counts"]["finalDetectedNotes"] == 2
    assert new_diagnostics["generatedAt"] == updated["updatedAt"]
    assert diagnostics_file.read_bytes() != old_diagnostics

    project_bytes = project_file.read_bytes()
    diagnostics_bytes = diagnostics_file.read_bytes()

    def failing_analysis(*_args: Any, **_kwargs: Any) -> None:
        raise RuntimeError("solver failed")

    monkeypatch.setattr(routes, "analyze_transcription", failing_analysis)
    failed = client.post(f"/api/projects/{project['id']}/analyze", json={})
    assert failed.status_code == 500
    assert failed.json() == {
        "error": {"code": "ANALYSIS_FAILED", "message": "Audio analysis failed."}
    }
    assert project_file.read_bytes() == project_bytes
    assert diagnostics_file.read_bytes() == diagnostics_bytes
    assert not (project_dir / ".project.json.tmp").exists()
    assert not (project_dir / ".analysis-diagnostics.json.tmp").exists()


def test_diagnostics_write_failure_rolls_back_project_and_diagnostics(
    client: TestClient,
    transcriber: FixtureTranscriber,
    upload_wav: Any,
    data_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    transcriber.events.append(transcribed_note(64, 0.0, 0.5, confidence=0.9))
    project = _upload(upload_wav)
    project_dir = data_dir / "projects" / project["id"]
    project_file = project_dir / "project.json"
    diagnostics_file = project_dir / "analysis-diagnostics.json"
    project_bytes = project_file.read_bytes()
    diagnostics_bytes = diagnostics_file.read_bytes()

    transcriber.events[:] = [transcribed_note(67, 0.0, 0.5, confidence=0.9)]
    original_replace = storage_projects.os.replace

    def failing_replace(source: Any, target: Any) -> None:
        if Path(target).name == "analysis-diagnostics.json":
            raise OSError("disk full")
        original_replace(source, target)

    monkeypatch.setattr(storage_projects.os, "replace", failing_replace)
    response = client.post(f"/api/projects/{project['id']}/analyze", json={})

    assert response.status_code == 500
    assert response.json() == {
        "error": {"code": "ANALYSIS_FAILED", "message": "Audio analysis failed."}
    }
    assert project_file.read_bytes() == project_bytes
    assert diagnostics_file.read_bytes() == diagnostics_bytes
    assert not (project_dir / ".project.json.tmp").exists()
    assert not (project_dir / ".analysis-diagnostics.json.tmp").exists()
    assert not (project_dir / ".project.json.rollback.tmp").exists()


def test_diagnostics_count_trimmed_unpositioned_notes_and_out_of_range_flag(
    client: TestClient,
    transcriber: FixtureTranscriber,
    upload_wav: Any,
) -> None:
    low_e_only_tuning = {
        "id": "custom",
        "name": "Low E Only",
        "strings": [
            *({"string": string, "openPitch": 100} for string in range(1, 6)),
            {"string": 6, "openPitch": 40},
        ],
    }
    transcriber.events = [
        transcribed_note(41, 0.0, 2.0, confidence=0.9),
        transcribed_note(52, 1.0, 2.0, confidence=0.9),
        transcribed_note(127, 4.0, 5.0, confidence=0.9),
    ]
    project = _upload(upload_wav, data={"tuning": json.dumps(low_e_only_tuning)})
    counts = client.get(f"/api/projects/{project['id']}/analysis-diagnostics").json()["counts"]

    assert counts["rawDetected"] == 3
    assert counts["finalDetectedNotes"] == 3
    assert counts["trimmedNotes"] == 1
    assert counts["unpositionedNotes"] == 1
    assert counts["flagCounts"] == {
        "low-confidence": 0,
        "out-of-range": 1,
        "string-overlap": 0,
    }


def test_create_diagnostics_write_failure_leaves_no_project(
    client: TestClient,
    transcriber: FixtureTranscriber,
    upload_wav: Any,
    data_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    transcriber.events.append(transcribed_note(64, 0.0, 0.5, confidence=0.9))
    original_replace = storage_projects.os.replace

    def failing_replace(source: Any, target: Any) -> None:
        if Path(target).name == "analysis-diagnostics.json":
            raise OSError("disk full")
        original_replace(source, target)

    monkeypatch.setattr(storage_projects.os, "replace", failing_replace)
    response = upload_wav()

    assert response.status_code == 500
    assert response.json() == {
        "error": {"code": "ANALYSIS_FAILED", "message": "Audio analysis failed."}
    }
    assert client.get("/api/projects").json() == []
    visible = [path.name for path in (data_dir / "projects").iterdir()]
    assert visible == []


def test_diagnostics_sidecar_persists_across_restart_without_project_mutation(
    app: Any,
    client: TestClient,
    transcriber: FixtureTranscriber,
    upload_wav: Any,
    data_dir: Path,
) -> None:
    transcriber.events.append(transcribed_note(64, 0.0, 0.5, confidence=0.9))
    project = _upload(upload_wav)
    expected = client.get(f"/api/projects/{project['id']}/analysis-diagnostics").json()
    project_payload = json.loads(
        (data_dir / "projects" / project["id"] / "project.json").read_text(encoding="utf-8")
    )
    assert "diagnostics" not in project_payload

    restarted = create_app(
        data_dir=data_dir,
        tempo_detector=fake_tempo_detector,
        transcriber=transcriber,
    )
    with TestClient(restarted) as restarted_client:
        response = restarted_client.get(f"/api/projects/{project['id']}/analysis-diagnostics")
        assert response.status_code == 200
        assert response.json() == expected
        assert restarted_client.get(f"/api/projects/{project['id']}").json() == project
