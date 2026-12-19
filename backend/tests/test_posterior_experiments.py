from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest

from app.services.analysis_pipeline import (
    AnalysisPipelineConfig,
    FilterConfig,
)
from scripts import posterior_cache
from tests.conftest import make_wav_bytes


def _write_wav(path: Path, **kwargs) -> Path:
    path.write_bytes(make_wav_bytes(**kwargs))
    return path


def _tiny_model_output(onset_value: float = 0.8) -> dict[str, np.ndarray]:
    frames = 40
    notes = np.zeros((frames, 88), dtype=np.float32)
    onsets = np.zeros((frames, 88), dtype=np.float32)
    contours = np.zeros((frames, 264), dtype=np.float32)
    onsets[4:7, 39] = onset_value
    return {"note": notes, "onset": onsets, "contour": contours}


def test_cache_key_changes_with_audio_mode_model_pipeline_and_audio(tmp_path: Path):
    wav_path = _write_wav(tmp_path / "riff.wav", duration_seconds=3.0)
    base = posterior_cache.cache_key(wav_path)
    assert base == posterior_cache.cache_key(wav_path)

    assert posterior_cache.cache_key(wav_path, audio_mode="raw") != base
    assert posterior_cache.cache_key(wav_path, model_key="custom-model") != base
    assert (
        posterior_cache.cache_key(
            wav_path,
            pipeline_config=AnalysisPipelineConfig(filter=FilterConfig(lowHz=70.0)),
        )
        != base
    )

    other_wav = _write_wav(tmp_path / "other.wav", duration_seconds=3.0, frequency=330.0)
    assert posterior_cache.cache_key(other_wav) != base


def test_posterior_cache_save_and_load_round_trip(tmp_path: Path):
    cache_dir = tmp_path / "posterior-cache"
    arrays = _tiny_model_output()
    saved = posterior_cache.save_posterior_cache(
        cache_dir,
        "abc123",
        arrays,
        metadata={"audioMode": "harmonic", "source": "riff.wav"},
    )

    loaded = posterior_cache.load_posterior_cache(cache_dir, "abc123")
    assert loaded.key == "abc123"
    assert loaded.path == saved.path
    assert loaded.path.is_file()
    assert loaded.metadata_path.is_file()
    np.testing.assert_array_equal(loaded.arrays["onset"], arrays["onset"])
    np.testing.assert_array_equal(loaded.arrays["note"], arrays["note"])
    assert loaded.metadata["format"] == posterior_cache.POSTERIOR_CACHE_FORMAT
    assert loaded.metadata["audioMode"] == "harmonic"

    saved_metadata = json.loads(loaded.metadata_path.read_text(encoding="utf-8"))
    assert saved_metadata["arrays"]["onset"]["shape"] == list(arrays["onset"].shape)


def test_load_posterior_cache_rejects_bad_format_or_missing_entry(tmp_path: Path):
    cache_dir = tmp_path / "posterior-cache"
    saved = posterior_cache.save_posterior_cache(cache_dir, "bad", _tiny_model_output())
    saved.metadata_path.write_text('{"format": "other"}', encoding="utf-8")

    with pytest.raises(ValueError, match="Unsupported posterior cache format"):
        posterior_cache.load_posterior_cache(cache_dir, "bad")
    with pytest.raises(FileNotFoundError):
        posterior_cache.load_posterior_cache(cache_dir, "missing")


def test_capture_or_load_posteriors_reuses_cache(tmp_path: Path, monkeypatch):
    wav_path = _write_wav(tmp_path / "riff.wav", duration_seconds=3.0)
    cache_dir = tmp_path / "posterior-cache"
    arrays = _tiny_model_output()
    calls: list[Path] = []

    def fake_capture(path: Path, **kwargs):
        calls.append(path)
        return arrays

    monkeypatch.setattr(posterior_cache, "capture_basic_pitch_posteriors", fake_capture)
    first = posterior_cache.capture_or_load_posteriors(wav_path, cache_dir)
    second = posterior_cache.capture_or_load_posteriors(wav_path, cache_dir)

    assert len(calls) == 1
    assert first.key == second.key
    assert calls == [wav_path]
    np.testing.assert_array_equal(second.arrays["onset"], arrays["onset"])

    custom_model = object()
    custom = posterior_cache.capture_or_load_posteriors(
        wav_path,
        cache_dir,
        model=custom_model,
    )
    assert custom.key != first.key
    assert len(calls) == 2


def test_decode_with_options_maps_events_and_onset_evidence(monkeypatch):
    captured: dict[str, object] = {}

    def fake_model_output_to_notes(model_output, **kwargs):
        captured.update(kwargs)
        return None, [(0.05, 0.25, 60, 0.8, None)]

    monkeypatch.setattr(
        "basic_pitch.note_creation.model_output_to_notes",
        fake_model_output_to_notes,
    )
    output = _tiny_model_output(onset_value=0.75)
    options = posterior_cache.DecodeOptions(
        onset_threshold=0.6,
        frame_threshold=0.25,
        minimum_note_length_ms=75.0,
        minimum_frequency=60.0,
        maximum_frequency=5000.0,
        infer_onsets=False,
        melodia_trick=False,
    )

    decoded = posterior_cache.decode_with_options(output, options)

    assert len(decoded) == 1
    assert decoded[0].pitch == 60
    assert decoded[0].start_seconds == pytest.approx(0.05)
    assert decoded[0].end_seconds == pytest.approx(0.25)
    assert decoded[0].confidence == pytest.approx(0.8)
    assert decoded[0].onset_strength == pytest.approx(0.75)
    assert captured["onset_thresh"] == pytest.approx(0.6)
    assert captured["frame_thresh"] == pytest.approx(0.25)
    assert captured["infer_onsets"] is False
    assert captured["melodia_trick"] is False
    assert captured["min_note_len"] == round(0.075 * 22050 / 256)


def test_sweep_decoder_options_runs_every_option(monkeypatch):
    seen_thresholds: list[float] = []

    def fake_decode(model_output, options):
        assert options is not None
        seen_thresholds.append(options.onset_threshold)
        return (posterior_cache.DecodedNote(60, 0.1, 0.2, 0.7, 0.8),)

    monkeypatch.setattr(posterior_cache, "decode_with_options", fake_decode)
    options = [
        posterior_cache.DecodeOptions(onset_threshold=0.4),
        posterior_cache.DecodeOptions(onset_threshold=0.6),
    ]

    results = posterior_cache.sweep_decoder_options(_tiny_model_output(), options)

    assert seen_thresholds == [0.4, 0.6]
    assert [option for option, _notes in results] == options
    assert all(len(notes) == 1 for _option, notes in results)


def test_condition_audio_mode_supports_raw_and_bandpassed_and_rejects_unknown(tmp_path: Path):
    wav_path = _write_wav(tmp_path / "riff.wav", duration_seconds=3.0)
    raw = posterior_cache.condition_audio_mode(wav_path, audio_mode="raw")
    bandpassed = posterior_cache.condition_audio_mode(wav_path, audio_mode="bandpassed")

    assert raw.ndim == 1
    assert bandpassed.shape == raw.shape
    assert np.isfinite(raw).all()
    assert np.isfinite(bandpassed).all()
    assert not np.allclose(raw, bandpassed)

    with pytest.raises(ValueError, match="Unsupported audio mode"):
        posterior_cache.condition_audio_mode(wav_path, audio_mode="unknown")
