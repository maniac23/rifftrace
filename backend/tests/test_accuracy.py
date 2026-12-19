from __future__ import annotations

import json
import math
import struct
import wave
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.models.project import AnalysisSettings
from app.services.analysis_pipeline import AnalysisPipelineConfig, HarmonicSuppressionConfig
from scripts.accuracy import (
    ClipEvaluation,
    DetectedNote,
    FixtureManifest,
    FixtureValidationError,
    GroundTruthNote,
    NoteMetrics,
    Position,
    aggregate_evaluations,
    evaluate_clip,
    evaluate_manifest,
    evaluate_notes,
    load_fixtures,
    match_notes,
)
from tests.conftest import FixtureTranscriber, fake_tempo_detector, transcribed_note


def _truth(
    pitch: int,
    start: float,
    *,
    string: int = 1,
    fret: int = 0,
) -> GroundTruthNote:
    return GroundTruthNote(
        pitch=pitch,
        start_seconds=start,
        end_seconds=start + 0.2,
        position=Position(string=string, fret=fret),
    )


def _detected(
    pitch: int,
    start: float,
    position: Position | tuple[int, int] | None = (1, 0),
    *,
    confidence: float | None = None,
) -> DetectedNote:
    resolved_position = Position(*position) if isinstance(position, tuple) else position
    return DetectedNote(
        pitch=pitch,
        start_seconds=start,
        end_seconds=start + 0.2,
        position=resolved_position,
        confidence=confidence,
    )


def test_match_notes_requires_exact_pitch_and_onset_within_fifty_ms():
    truth = [_truth(60, 1.0), _truth(64, 2.0), _truth(67, 3.0)]
    detected = [
        _detected(60, 1.05),
        _detected(63, 2.0),
        _detected(67, 3.0501),
    ]

    matching = match_notes(truth, detected)

    assert [(pair.truth_index, pair.detected_index) for pair in matching.matches] == [(0, 0)]
    assert matching.misses == (1, 2)
    assert matching.extras == (1, 2)


def test_match_notes_is_one_to_one_and_finds_maximum_cardinality():
    truth = [_truth(60, 0.0), _truth(60, 0.06)]
    detected = [_detected(60, 0.04), _detected(60, 0.08)]

    matching = match_notes(truth, detected)

    assert len(matching.matches) == 2
    assert sorted(pair.truth_index for pair in matching.matches) == [0, 1]
    assert sorted(pair.detected_index for pair in matching.matches) == [0, 1]
    assert matching.misses == ()
    assert matching.extras == ()


def test_match_notes_never_reuses_one_detection_for_duplicate_truth_notes():
    truth = [_truth(60, 1.0), _truth(60, 1.02)]
    detected = [_detected(60, 1.01)]

    matching = match_notes(truth, detected)

    assert len(matching.matches) == 1
    assert len(matching.misses) == 1
    assert matching.extras == ()


def test_evaluate_notes_reports_precision_recall_f1_and_exact_position():
    truth = [
        _truth(60, 1.0, string=1, fret=0),
        _truth(64, 2.0, string=2, fret=3),
        _truth(67, 3.0, string=3, fret=5),
    ]
    detected = [
        _detected(60, 1.05, (1, 0)),
        _detected(64, 2.0, (3, 3)),
        _detected(72, 3.0, (4, 13)),
    ]

    metrics = evaluate_notes(truth, detected)

    assert metrics.true_positives == 2
    assert metrics.false_positives == 1
    assert metrics.false_negatives == 1
    assert metrics.precision == pytest.approx(2 / 3)
    assert metrics.recall == pytest.approx(2 / 3)
    assert metrics.f1 == pytest.approx(2 / 3)
    assert metrics.position_correct == 1
    assert metrics.position_matched == 2
    assert metrics.position_accuracy == pytest.approx(0.5)


def test_evaluate_notes_handles_no_matches_without_division_errors():
    truth = [_truth(60, 1.0)]
    detected = [_detected(64, 1.0)]

    metrics = evaluate_notes(truth, detected)

    assert (metrics.true_positives, metrics.false_positives, metrics.false_negatives) == (0, 1, 1)
    assert metrics.precision == 0.0
    assert metrics.recall == 0.0
    assert metrics.f1 == 0.0
    assert metrics.position_correct == 0
    assert metrics.position_matched == 0
    assert metrics.position_accuracy == 0.0


def test_evaluate_notes_treats_missing_position_as_incorrect_position():
    truth = [_truth(60, 1.0, string=1, fret=0)]
    detected = [_detected(60, 1.0, position=None)]

    metrics = evaluate_notes(truth, detected)

    assert metrics.true_positives == 1
    assert metrics.precision == 1.0
    assert metrics.recall == 1.0
    assert metrics.f1 == 1.0
    assert metrics.position_correct == 0
    assert metrics.position_matched == 1
    assert metrics.position_accuracy == 0.0


def _write_wav(
    path: Path,
    duration_seconds: float,
    *,
    channels: int = 1,
    sample_rate: int = 44_100,
    sample_width_bytes: int = 2,
) -> None:
    frame_count = int(round(sample_rate * duration_seconds))
    frames = bytearray()
    for index in range(frame_count):
        value = int(12_000 * math.sin(2 * math.pi * 220.0 * index / sample_rate))
        for _channel in range(channels):
            frames.extend(struct.pack("<h", value))
    with wave.open(str(path), "wb") as wav_file:
        wav_file.setnchannels(channels)
        wav_file.setsampwidth(sample_width_bytes)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(bytes(frames))


def _clip_manifest(clip: dict) -> dict:
    return {"clips": [clip]}


def _valid_clip_payload(**overrides: object) -> dict:
    payload: dict[str, object] = {
        "id": "clean-riff",
        "file": "clean-riff.wav",
        "attribution": "Fixture author",
        "license": "CC0-1.0",
        "expectedGrid": "1/8",
        "events": [
            {
                "pitch": 60,
                "startSeconds": 0.5,
                "endSeconds": 1.0,
                "string": 2,
                "fret": 1,
            }
        ],
    }
    payload.update(overrides)
    return payload


def test_load_fixtures_skips_clear_when_manifest_is_absent(tmp_path: Path):
    manifest_path = tmp_path / "missing" / "manifest.json"

    dataset = load_fixtures(manifest_path)

    assert dataset.clips == ()
    assert dataset.skipped
    assert str(manifest_path) in dataset.skipped[0]
    assert "manifest" in dataset.skipped[0].lower()


def test_load_fixtures_skips_clips_with_missing_wav_files(tmp_path: Path):
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(
        json.dumps(_clip_manifest(_valid_clip_payload())),
        encoding="utf-8",
    )

    dataset = load_fixtures(manifest_path)

    assert dataset.clips == ()
    assert any(
        "clean-riff" in message and "clean-riff.wav" in message for message in dataset.skipped
    )


def test_load_fixtures_loads_valid_manifest_and_wav_metadata(tmp_path: Path):
    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 3.0)
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(
        json.dumps(_clip_manifest(_valid_clip_payload())),
        encoding="utf-8",
    )

    dataset = load_fixtures(manifest_path)

    assert dataset.skipped == ()
    assert len(dataset.clips) == 1
    loaded = dataset.clips[0]
    assert loaded.clip.id == "clean-riff"
    assert loaded.clip.attribution == "Fixture author"
    assert loaded.clip.license == "CC0-1.0"
    assert loaded.clip.expectedGrid == "1/8"
    assert loaded.clip.events[0].pitch == 60
    assert loaded.clip.events[0].startSeconds == 0.5
    assert loaded.clip.events[0].endSeconds == 1.0
    assert (loaded.clip.events[0].string, loaded.clip.events[0].fret) == (2, 1)
    assert loaded.audio_path == audio_path
    assert loaded.duration_seconds == pytest.approx(3.0)


@pytest.mark.parametrize(
    ("wav_options", "message"),
    [
        ({"channels": 2}, "mono"),
        ({"sample_rate": 48_000}, "44100"),
        ({"sample_width_bytes": 3}, "16-bit"),
        ({"duration_seconds": 2.9}, "3-8 seconds"),
        ({"duration_seconds": 8.1}, "3-8 seconds"),
    ],
)
def test_load_fixtures_rejects_unsupported_wav_format(
    tmp_path: Path,
    wav_options: dict[str, object],
    message: str,
):
    clip = _valid_clip_payload()
    audio_path = tmp_path / str(clip["file"])
    options: dict[str, object] = {"duration_seconds": 3.0} | wav_options
    _write_wav(audio_path, **options)
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(json.dumps(_clip_manifest(clip)), encoding="utf-8")

    with pytest.raises(FixtureValidationError, match=message):
        load_fixtures(manifest_path)


def test_load_fixtures_rejects_manifest_missing_attribution():
    with pytest.raises(ValidationError, match="attribution"):
        FixtureManifest.model_validate(_clip_manifest(_valid_clip_payload(attribution="")))


def test_fixture_manifest_requires_license_and_known_rhythmic_grid():
    with pytest.raises(ValidationError, match="license"):
        FixtureManifest.model_validate(_clip_manifest(_valid_clip_payload(license="")))
    with pytest.raises(ValidationError, match="expectedGrid"):
        FixtureManifest.model_validate(_clip_manifest(_valid_clip_payload(expectedGrid="1/4")))


@pytest.mark.parametrize(
    "event_override",
    [
        {"pitch": 128},
        {"startSeconds": -1},
        {"endSeconds": 0.5},
        {"string": 0},
        {"fret": 25},
        {"fret": True},
    ],
)
def test_fixture_manifest_validates_ground_truth_event_fields(event_override: dict):
    event = {
        "pitch": 60,
        "startSeconds": 0.5,
        "endSeconds": 1.0,
        "string": 2,
        "fret": 1,
    } | event_override
    with pytest.raises(ValidationError):
        FixtureManifest.model_validate(_clip_manifest(_valid_clip_payload(events=[event])))


def test_fixture_manifest_rejects_unknown_fields_and_duplicate_clip_ids():
    with pytest.raises(ValidationError):
        FixtureManifest.model_validate(_clip_manifest(_valid_clip_payload(unexpectedField=True)))
    first = _valid_clip_payload()
    second = _valid_clip_payload(file="other.wav")
    with pytest.raises(ValidationError, match="unique"):
        FixtureManifest.model_validate({"clips": [first, second]})


def test_load_fixtures_wraps_invalid_manifest_json(tmp_path: Path):
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text("{not json", encoding="utf-8")

    with pytest.raises(FixtureValidationError, match="manifest"):
        load_fixtures(manifest_path)


def test_load_fixtures_skips_empty_manifest(tmp_path: Path):
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text('{"clips": []}', encoding="utf-8")

    dataset = load_fixtures(manifest_path)

    assert dataset.clips == ()
    assert "no clips" in dataset.skipped[0]


def _manifest_clip(expected_grid: str = "1/8", *, clip_id: str = "clean-riff") -> dict:
    return _valid_clip_payload(
        id=clip_id,
        expectedGrid=expected_grid,
        events=[
            {
                "pitch": 60,
                "startSeconds": 0.5,
                "endSeconds": 1.0,
                "string": 2,
                "fret": 1,
            },
            {
                "pitch": 64,
                "startSeconds": 1.5,
                "endSeconds": 2.0,
                "string": 1,
                "fret": 0,
            },
        ],
    )


def test_evaluate_clip_runs_real_analysis_pipeline_and_reports_metrics(tmp_path: Path):
    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 3.0)
    clip = FixtureManifest.model_validate(_clip_manifest(_manifest_clip())).clips[0]
    transcriber = FixtureTranscriber(
        events=[
            transcribed_note(60, 0.5, 1.0),
            transcribed_note(64, 1.5, 2.0),
        ]
    )

    evaluation = evaluate_clip(
        clip,
        audio_path,
        duration_seconds=3.0,
        transcriber=transcriber,
        tempo_detector=fake_tempo_detector,
    )

    assert evaluation.clip_id == "clean-riff"
    assert evaluation.expected_grid == "1/8"
    assert evaluation.actual_grid == "1/8"
    assert evaluation.grid_correct is True
    assert evaluation.grid_accuracy == 1.0
    assert evaluation.duration_seconds == pytest.approx(3.0)
    assert evaluation.metrics.true_positives == 2
    assert evaluation.metrics.false_positives == 0
    assert evaluation.metrics.false_negatives == 0
    assert evaluation.metrics.precision == 1.0
    assert evaluation.metrics.recall == 1.0
    assert evaluation.metrics.f1 == 1.0
    assert evaluation.metrics.position_accuracy == 1.0
    assert len(transcriber.calls) == 1
    assert transcriber.calls[0].existed is True


def test_evaluate_clip_uses_optional_manifest_tuning(tmp_path: Path):
    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 3.0)
    clip = FixtureManifest.model_validate(
        _clip_manifest(
            _valid_clip_payload(
                events=[
                    {
                        "pitch": 38,
                        "startSeconds": 0.5,
                        "endSeconds": 1.0,
                        "string": 6,
                        "fret": 0,
                    }
                ],
                tuning={
                    "id": "d-standard",
                    "name": "D standard",
                    "strings": [
                        {"string": 1, "openPitch": 62},
                        {"string": 2, "openPitch": 57},
                        {"string": 3, "openPitch": 53},
                        {"string": 4, "openPitch": 48},
                        {"string": 5, "openPitch": 43},
                        {"string": 6, "openPitch": 38},
                    ],
                },
            )
        )
    ).clips[0]
    transcriber = FixtureTranscriber(events=[transcribed_note(38, 0.5, 1.0)])

    evaluation = evaluate_clip(
        clip,
        audio_path,
        duration_seconds=3.0,
        transcriber=transcriber,
        tempo_detector=fake_tempo_detector,
    )

    assert evaluation.metrics.true_positives == 1
    assert evaluation.metrics.position_accuracy == 1.0


def test_evaluate_clip_accepts_analysis_and_pipeline_config_overrides(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    from scripts import accuracy

    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 3.0)
    clip = FixtureManifest.model_validate(_clip_manifest(_manifest_clip())).clips[0]
    analysis_settings = AnalysisSettings(onsetThreshold=0.42)
    pipeline_config = AnalysisPipelineConfig(
        harmonicSuppression=HarmonicSuppressionConfig(windowMs=30)
    )
    captured: dict[str, object] = {}
    original = accuracy.analyze_transcription

    def wrapped(*args: object, **kwargs: object):
        captured["analysis"] = args[2]
        captured["pipeline_config"] = kwargs.get(
            "pipeline_config", args[7] if len(args) > 7 else None
        )
        return original(*args, **kwargs)

    monkeypatch.setattr(accuracy, "analyze_transcription", wrapped)
    transcriber = FixtureTranscriber(
        events=[
            transcribed_note(60, 0.5, 1.0),
            transcribed_note(64, 1.5, 2.0),
        ]
    )

    evaluate_clip(
        clip,
        audio_path,
        duration_seconds=3.0,
        transcriber=transcriber,
        tempo_detector=fake_tempo_detector,
        analysis_settings=analysis_settings,
        pipeline_config=pipeline_config,
    )

    assert captured["analysis"] == analysis_settings
    assert captured["pipeline_config"] == pipeline_config


def test_evaluate_clip_reports_grid_mismatch(tmp_path: Path):
    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 3.0)
    clip = FixtureManifest.model_validate(_clip_manifest(_manifest_clip("1/16"))).clips[0]
    transcriber = FixtureTranscriber(
        events=[
            transcribed_note(60, 0.5, 1.0),
            transcribed_note(64, 1.5, 2.0),
        ]
    )

    evaluation = evaluate_clip(
        clip,
        audio_path,
        transcriber=transcriber,
        tempo_detector=fake_tempo_detector,
    )

    assert evaluation.actual_grid == "1/8"
    assert evaluation.expected_grid == "1/16"
    assert evaluation.grid_correct is False
    assert evaluation.grid_accuracy == 0.0
    assert evaluation.metrics.f1 == 1.0


def test_evaluate_manifest_aggregates_per_clip_and_grid_accuracy(tmp_path: Path):
    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 3.0)
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(
        json.dumps(
            {
                "clips": [
                    _manifest_clip("1/8", clip_id="clean-riff-a"),
                    _manifest_clip("1/16", clip_id="clean-riff-b"),
                ]
            }
        ),
        encoding="utf-8",
    )
    transcriber = FixtureTranscriber(
        events=[
            transcribed_note(60, 0.5, 1.0),
            transcribed_note(64, 1.5, 2.0),
        ]
    )

    report = evaluate_manifest(
        manifest_path,
        transcriber=transcriber,
        tempo_detector=fake_tempo_detector,
    )

    assert report.skipped == ()
    assert [clip.clip_id for clip in report.clips] == ["clean-riff-a", "clean-riff-b"]
    assert [clip.grid_correct for clip in report.clips] == [True, False]
    assert [clip.grid_accuracy for clip in report.clips] == [1.0, 0.0]
    assert report.aggregate is not None
    assert report.aggregate.clip_count == 2
    assert report.aggregate.true_positives == 4
    assert report.aggregate.false_positives == 0
    assert report.aggregate.false_negatives == 0
    assert report.aggregate.precision == 1.0
    assert report.aggregate.recall == 1.0
    assert report.aggregate.f1 == 1.0
    assert report.aggregate.grid_correct == 1
    assert report.aggregate.grid_accuracy == pytest.approx(0.5)
    assert len(transcriber.calls) == 2


def test_evaluate_manifest_skips_when_clip_audio_is_absent(tmp_path: Path):
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(
        json.dumps(_clip_manifest(_manifest_clip())),
        encoding="utf-8",
    )

    report = evaluate_manifest(manifest_path)

    assert report.clips == ()
    assert report.aggregate is None
    assert any("clean-riff" in message for message in report.skipped)


def test_aggregate_evaluations_pools_counts_and_recomputes_metrics():
    evaluations = [
        ClipEvaluation(
            clip_id="a",
            duration_seconds=3.0,
            expected_grid="1/8",
            actual_grid="1/8",
            metrics=NoteMetrics(
                true_positives=2,
                false_positives=1,
                false_negatives=0,
                precision=2 / 3,
                recall=1.0,
                f1=0.8,
                position_correct=1,
                position_matched=2,
                position_accuracy=0.5,
            ),
        ),
        ClipEvaluation(
            clip_id="b",
            duration_seconds=4.0,
            expected_grid="1/16",
            actual_grid="1/8",
            metrics=NoteMetrics(
                true_positives=1,
                false_positives=0,
                false_negatives=2,
                precision=1.0,
                recall=1 / 3,
                f1=0.5,
                position_correct=1,
                position_matched=1,
                position_accuracy=1.0,
            ),
        ),
    ]

    aggregate = aggregate_evaluations(evaluations)

    assert aggregate.clip_count == 2
    assert (aggregate.true_positives, aggregate.false_positives, aggregate.false_negatives) == (
        3,
        1,
        2,
    )
    assert aggregate.precision == pytest.approx(0.75)
    assert aggregate.recall == pytest.approx(0.6)
    assert aggregate.f1 == pytest.approx(2 / 3)
    assert aggregate.position_correct == 2
    assert aggregate.position_matched == 3
    assert aggregate.position_accuracy == pytest.approx(2 / 3)
    assert aggregate.grid_correct == 1
    assert aggregate.grid_accuracy == pytest.approx(0.5)


def test_evaluate_accuracy_cli_reports_clear_skip_without_failing(tmp_path: Path, capsys):
    from scripts.evaluate_accuracy import main

    missing_manifest = tmp_path / "absent" / "manifest.json"

    exit_code = main(["--manifest", str(missing_manifest)])

    output = capsys.readouterr()
    assert exit_code == 0
    assert "SKIP" in output.out
    assert str(missing_manifest) in output.out


def test_evaluate_accuracy_cli_runs_default_runner_and_emits_json(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys,
):
    from scripts.evaluate_accuracy import main

    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 3.0)
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(
        json.dumps(_clip_manifest(_manifest_clip())),
        encoding="utf-8",
    )
    monkeypatch.setattr(
        "scripts.accuracy.BasicPitchTranscriber",
        lambda: FixtureTranscriber(
            events=[
                transcribed_note(60, 0.5, 1.0),
                transcribed_note(64, 1.5, 2.0),
            ]
        ),
    )
    monkeypatch.setattr("scripts.accuracy.detect_tempo", fake_tempo_detector)

    exit_code = main(["--manifest", str(manifest_path), "--json"])

    captured = capsys.readouterr()
    assert exit_code == 0
    payload = json.loads(captured.out)
    assert payload["manifest"] == str(manifest_path)
    assert payload["skipped"] == []
    assert payload["aggregate"]["clipCount"] == 1
    assert payload["aggregate"]["noteF1"] == 1.0
    assert payload["aggregate"]["gridAccuracy"] == 1.0
    assert payload["clips"][0]["id"] == "clean-riff"
    assert payload["clips"][0]["gridCorrect"] is True
    assert payload["clips"][0]["gridAccuracy"] == 1.0
    assert payload["clips"][0]["positionAccuracy"] == 1.0


def test_evaluate_accuracy_cli_prints_per_clip_and_aggregate_text(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys,
):
    from scripts.evaluate_accuracy import main

    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 3.0)
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(
        json.dumps(_clip_manifest(_manifest_clip())),
        encoding="utf-8",
    )
    monkeypatch.setattr(
        "scripts.accuracy.BasicPitchTranscriber",
        lambda: FixtureTranscriber(
            events=[
                transcribed_note(60, 0.5, 1.0),
                transcribed_note(64, 1.5, 2.0),
            ]
        ),
    )
    monkeypatch.setattr("scripts.accuracy.detect_tempo", fake_tempo_detector)

    exit_code = main(["--manifest", str(manifest_path)])

    output = capsys.readouterr().out
    assert exit_code == 0
    assert "clean-riff" in output
    assert "1/8" in output
    assert "F1" in output
    assert "Position" in output
    assert "Grid" in output
    assert "Aggregate" in output


def test_evaluate_accuracy_cli_returns_nonzero_for_invalid_manifest(tmp_path: Path, capsys):
    from scripts.evaluate_accuracy import main

    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text("{not json", encoding="utf-8")

    exit_code = main(["--manifest", str(manifest_path)])

    captured = capsys.readouterr()
    assert exit_code == 1
    assert captured.out == ""
    assert "ERROR:" in captured.err


def test_evaluate_clip_reports_onset_tolerance_repeat_and_harmonic_diagnostics(tmp_path: Path):
    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 3.0)
    clip = FixtureManifest.model_validate(
        _clip_manifest(
            _valid_clip_payload(
                events=[
                    {
                        "pitch": 60,
                        "startSeconds": 0.5,
                        "endSeconds": 0.56,
                        "string": 2,
                        "fret": 1,
                    },
                    {
                        "pitch": 60,
                        "startSeconds": 0.65,
                        "endSeconds": 0.72,
                        "string": 2,
                        "fret": 1,
                    },
                    {
                        "pitch": 60,
                        "startSeconds": 0.66,
                        "endSeconds": 0.73,
                        "string": 2,
                        "fret": 1,
                    },
                    {
                        "pitch": 64,
                        "startSeconds": 1.5,
                        "endSeconds": 1.8,
                        "string": 1,
                        "fret": 0,
                    },
                ]
            )
        )
    ).clips[0]
    transcriber = FixtureTranscriber(
        events=[
            transcribed_note(60, 0.5, 1.2),
            transcribed_note(64, 1.53, 1.8),
            transcribed_note(72, 0.52, 0.7),
        ]
    )

    evaluation = evaluate_clip(
        clip,
        audio_path,
        duration_seconds=3.0,
        transcriber=transcriber,
        tempo_detector=fake_tempo_detector,
    )

    diagnostics = evaluation.diagnostics
    assert diagnostics is not None
    tolerances = {item.tolerance_ms: item for item in diagnostics.onset_tolerances}
    assert tolerances[25].f1 < tolerances[50].f1
    assert tolerances[50].f1 == tolerances[75].f1
    assert diagnostics.repeat_truth == 2
    assert diagnostics.repeat_matched == 0
    assert diagnostics.duplicate_pitch_truth == 2
    assert diagnostics.harmonic_false_positives >= 1
    assert diagnostics.stages.raw_detected == 3
    assert diagnostics.stages.final_detected_notes == 3
    assert diagnostics.stages.grid_candidates
    assert sum(candidate.selected for candidate in diagnostics.stages.grid_candidates) == 1


def test_evaluate_accuracy_cli_details_emits_diagnostics_json_and_text(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys,
):
    from scripts.evaluate_accuracy import main

    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 3.0)
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(json.dumps(_clip_manifest(_manifest_clip())), encoding="utf-8")
    monkeypatch.setattr(
        "scripts.accuracy.BasicPitchTranscriber",
        lambda: FixtureTranscriber(
            events=[
                transcribed_note(60, 0.5, 1.0),
                transcribed_note(64, 1.5, 2.0),
            ]
        ),
    )
    monkeypatch.setattr("scripts.accuracy.detect_tempo", fake_tempo_detector)

    assert main(["--manifest", str(manifest_path), "--json", "--details"]) == 0
    payload = json.loads(capsys.readouterr().out)
    diagnostics = payload["clips"][0]["diagnostics"]
    assert [item["toleranceMs"] for item in diagnostics["onsetTolerances"]] == [25, 50, 75]
    assert diagnostics["stages"]["finalDetectedNotes"] == 2
    assert diagnostics["stages"]["gridCandidates"]

    assert main(["--manifest", str(manifest_path), "--details"]) == 0
    output = capsys.readouterr().out
    assert "Diagnostics for clean-riff" in output
    assert "Onset tolerances" in output
    assert "Grid candidates" in output


def test_aggregate_evaluations_reports_macro_averages_and_deterministic_bootstrap():
    evaluations = [
        ClipEvaluation(
            clip_id="a",
            duration_seconds=3.0,
            expected_grid="1/8",
            actual_grid="1/8",
            metrics=NoteMetrics(
                true_positives=2,
                false_positives=1,
                false_negatives=0,
                precision=2 / 3,
                recall=1.0,
                f1=0.8,
                position_correct=1,
                position_matched=2,
                position_accuracy=0.5,
            ),
        ),
        ClipEvaluation(
            clip_id="b",
            duration_seconds=4.0,
            expected_grid="1/16",
            actual_grid="1/8",
            metrics=NoteMetrics(
                true_positives=1,
                false_positives=0,
                false_negatives=2,
                precision=1.0,
                recall=1 / 3,
                f1=0.5,
                position_correct=1,
                position_matched=1,
                position_accuracy=1.0,
            ),
        ),
    ]

    first = aggregate_evaluations(evaluations)
    second = aggregate_evaluations(evaluations)

    assert first.macro_precision == pytest.approx((2 / 3 + 1.0) / 2)
    assert first.macro_recall == pytest.approx((1.0 + 1 / 3) / 2)
    assert first.macro_f1 == pytest.approx(0.65)
    assert first.bootstrap is not None
    assert first.bootstrap == second.bootstrap
    assert first.bootstrap.samples == 400
    assert first.bootstrap.note_f1_ci95[0] <= first.bootstrap.note_f1_ci95[1]
    assert first.bootstrap.position_accuracy_ci95[0] <= (first.bootstrap.position_accuracy_ci95[1])


def test_validate_fixture_wav_can_allow_long_research_audio(tmp_path: Path):
    from scripts.accuracy import validate_fixture_wav

    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 9.0)

    with pytest.raises(FixtureValidationError, match="3-8"):
        validate_fixture_wav(audio_path)
    assert validate_fixture_wav(audio_path, allow_long_audio=True) == pytest.approx(9.0)

    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(
        json.dumps(_clip_manifest(_valid_clip_payload())),
        encoding="utf-8",
    )
    with pytest.raises(FixtureValidationError, match="3-8"):
        load_fixtures(manifest_path)
    research_dataset = load_fixtures(manifest_path, allow_long_audio=True)

    assert len(research_dataset.clips) == 1
    assert research_dataset.clips[0].duration_seconds == pytest.approx(9.0)

    short_path = tmp_path / "short.wav"
    _write_wav(short_path, 2.0)
    with pytest.raises(FixtureValidationError, match="at least 3 seconds"):
        validate_fixture_wav(short_path, allow_long_audio=True)


def test_evaluate_clip_attributes_false_negatives_false_positives_and_oracle(tmp_path: Path):
    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 3.0)
    clip = FixtureManifest.model_validate(
        _clip_manifest(
            _valid_clip_payload(
                events=[
                    {
                        "pitch": 60,
                        "startSeconds": 0.5,
                        "endSeconds": 0.8,
                        "string": 2,
                        "fret": 1,
                    },
                    {
                        "pitch": 72,
                        "startSeconds": 0.5,
                        "endSeconds": 0.8,
                        "string": 1,
                        "fret": 8,
                    },
                    {
                        "pitch": 64,
                        "startSeconds": 1.5,
                        "endSeconds": 1.8,
                        "string": 1,
                        "fret": 0,
                    },
                ]
            )
        )
    ).clips[0]
    transcriber = FixtureTranscriber(
        events=[
            transcribed_note(60, 0.5, 0.8, confidence=0.9),
            transcribed_note(72, 0.52, 0.8, confidence=0.2),
            transcribed_note(65, 1.52, 1.8, confidence=0.5),
        ]
    )

    evaluation = evaluate_clip(
        clip,
        audio_path,
        duration_seconds=3.0,
        transcriber=transcriber,
        tempo_detector=fake_tempo_detector,
    )

    diagnostics = evaluation.diagnostics
    assert diagnostics is not None
    assert diagnostics.false_negatives
    suppressed = [item for item in diagnostics.false_negatives if item.pitch == 72]
    assert suppressed
    assert suppressed[0].removed_by == "harmonic_suppression"
    assert suppressed[0].last_matched_stage == "after_onset_refinement"
    missed = [item for item in diagnostics.false_negatives if item.pitch == 64]
    assert missed and missed[0].category == "not_decoded"

    categories = {item.pitch: item.category for item in diagnostics.false_positives}
    assert categories[65] == "pitch_confusion"
    assert diagnostics.position_oracle is not None
    assert diagnostics.position_oracle.truth_notes == 3
    assert diagnostics.position_oracle.solver_unpositioned == 0
    assert diagnostics.position_oracle.solver_exact >= 1

    calibration = diagnostics.confidence_calibration
    assert calibration is not None
    assert calibration.evaluated >= 1
    assert calibration.ece >= 0.0
    assert calibration.brier >= 0.0

    bucket_counts = {bucket.label: bucket.truth for bucket in diagnostics.repeat_buckets}
    assert bucket_counts["under_100ms"] == 0


def test_accuracy_diagnostics_serialize_repeat_buckets_and_attribution(tmp_path: Path):
    from scripts.accuracy import EvaluationReport

    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 3.0)
    clip = FixtureManifest.model_validate(
        _clip_manifest(
            _valid_clip_payload(
                events=[
                    {
                        "pitch": 60,
                        "startSeconds": 0.5,
                        "endSeconds": 0.6,
                        "string": 2,
                        "fret": 1,
                    },
                    {
                        "pitch": 60,
                        "startSeconds": 0.65,
                        "endSeconds": 0.75,
                        "string": 2,
                        "fret": 1,
                    },
                    {
                        "pitch": 64,
                        "startSeconds": 1.5,
                        "endSeconds": 1.8,
                        "string": 1,
                        "fret": 0,
                    },
                ]
            )
        )
    ).clips[0]
    transcriber = FixtureTranscriber(
        events=[
            transcribed_note(60, 0.5, 0.6, confidence=0.9),
            transcribed_note(60, 0.66, 0.75, confidence=0.8),
            transcribed_note(64, 1.52, 1.8, confidence=0.7),
        ]
    )
    evaluation = evaluate_clip(
        clip,
        audio_path,
        duration_seconds=3.0,
        transcriber=transcriber,
        tempo_detector=fake_tempo_detector,
    )
    report = EvaluationReport(
        manifest_path=tmp_path / "manifest.json",
        clips=(evaluation,),
        skipped=(),
        aggregate=aggregate_evaluations([evaluation]),
    )

    payload = report.to_dict(include_details=True)
    clip_payload = payload["clips"][0]
    diagnostics = clip_payload["diagnostics"]
    assert diagnostics["falseNegatives"] == []
    assert diagnostics["falsePositives"] == []
    assert diagnostics["repeatBuckets"]["100_to_249ms"]["truth"] == 1
    assert diagnostics["repeatBuckets"]["100_to_249ms"]["matched"] == 1
    assert diagnostics["positionOracle"]["truthNotes"] == 3
    assert diagnostics["positionOracle"]["solverPlayableAlternatives"] >= 0
    assert diagnostics["confidenceCalibration"]["evaluated"] == 3
    assert diagnostics["positionPlayableAlternatives"] >= 0
    assert diagnostics["subharmonicFalsePositives"] == 0
    assert diagnostics["tailHarmonicFalsePositives"] == 0
    aggregate = payload["aggregate"]
    assert aggregate["macroNoteF1"] == pytest.approx(evaluation.metrics.f1)
    assert aggregate["bootstrap"]["samples"] == 400
    assert diagnostics["stages"]["afterDeduplication"] == 3
    assert diagnostics["stages"]["afterNoteCap"] == 3


def test_evaluate_clip_reports_raw_repeat_evidence_and_taxonomy_counts(tmp_path: Path):
    audio_path = tmp_path / "clean-riff.wav"
    _write_wav(audio_path, 3.0)
    clip = FixtureManifest.model_validate(
        _clip_manifest(
            _valid_clip_payload(
                events=[
                    {
                        "pitch": 60,
                        "startSeconds": 0.5,
                        "endSeconds": 0.8,
                        "string": 2,
                        "fret": 1,
                    },
                    {
                        "pitch": 60,
                        "startSeconds": 0.65,
                        "endSeconds": 0.9,
                        "string": 2,
                        "fret": 1,
                    },
                    {
                        "pitch": 64,
                        "startSeconds": 1.5,
                        "endSeconds": 2.0,
                        "string": 1,
                        "fret": 0,
                    },
                    {
                        "pitch": 76,
                        "startSeconds": 2.4,
                        "endSeconds": 2.8,
                        "string": 2,
                        "fret": 17,
                    },
                ]
            )
        )
    ).clips[0]
    transcriber = FixtureTranscriber(
        events=[
            transcribed_note(
                60,
                0.73,
                0.9,
                confidence=0.8,
                onset_strength=0.72,
                frame_strength=0.81,
            ),
            transcribed_note(64, 1.5, 2.0, confidence=0.9),
            transcribed_note(88, 1.8, 1.9, confidence=0.8),
            transcribed_note(76, 2.4, 2.8, confidence=0.9),
            transcribed_note(52, 2.42, 2.6, confidence=0.7),
        ]
    )

    evaluation = evaluate_clip(
        clip,
        audio_path,
        duration_seconds=3.0,
        transcriber=transcriber,
        tempo_detector=fake_tempo_detector,
    )

    diagnostics = evaluation.diagnostics
    assert diagnostics is not None
    missed = {item.truth_index: item for item in diagnostics.false_negatives}
    assert missed[0].category == "onset_outside_tolerance"
    assert missed[1].category == "onset_outside_tolerance"
    assert missed[0].raw_onset_strength == pytest.approx(0.72)
    assert missed[0].raw_frame_strength == pytest.approx(0.81)
    assert missed[1].previous_same_pitch_spacing_seconds == pytest.approx(0.15)

    extras = {item.pitch: item for item in diagnostics.false_positives}
    assert extras[88].category == "harmonic"
    assert extras[88].related_pitch == 64
    assert extras[88].parent_confidence_ratio == pytest.approx(0.8 / 0.9)
    assert extras[88].while_parent_tail is True
    assert extras[52].category == "subharmonic"
    assert extras[52].related_pitch == 76
    assert diagnostics.harmonic_false_positives == 1
    assert diagnostics.subharmonic_false_positives == 1
    assert diagnostics.tail_harmonic_false_positives == 1


def test_position_sequence_playability_checks_strings_and_hand_span():
    from app.services.fretboard import SolverConfig
    from app.services.tunings import default_tuning
    from scripts.accuracy import _position_sequence_is_playable

    tuning = default_tuning()
    solver_config = SolverConfig()

    assert _position_sequence_is_playable(
        [
            (Position(1, 0), 64, 0.0, 0.2),
            (Position(2, 3), 62, 0.5, 0.7),
        ],
        tuning,
        solver_config,
    )
    assert not _position_sequence_is_playable(
        [
            (Position(1, 0), 64, 0.0, 0.2),
            (Position(1, 5), 69, 0.1, 0.3),
        ],
        tuning,
        solver_config,
    )
    assert not _position_sequence_is_playable(
        [
            (Position(1, 1), 65, 1.0, 1.2),
            (Position(2, 10), 69, 1.01, 1.3),
        ],
        tuning,
        solver_config,
    )
    assert not _position_sequence_is_playable(
        [(Position(1, 1), 66, 1.0, 1.2)],
        tuning,
        solver_config,
    )
