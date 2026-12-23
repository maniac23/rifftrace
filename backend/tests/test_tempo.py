from __future__ import annotations

import math
from pathlib import Path

import numpy as np
import pytest
from pydantic import ValidationError

from app.models.shared import Tempo
from app.services.tempo import TempoDetector, _confidence_from_beats, detect_tempo


def test_tempo_confidence_rewards_consistent_beats() -> None:
    assert _confidence_from_beats([]) == 0.0
    assert _confidence_from_beats([1.0]) == 0.0
    assert _confidence_from_beats([0.0, 0.5, 1.0, 1.5]) == 1.0
    irregular = _confidence_from_beats([0.0, 0.5, 1.4, 1.5])
    assert 0.0 < irregular < 1.0


def test_tempo_model_rejects_non_positive_or_non_finite_values() -> None:
    with pytest.raises(ValidationError):
        Tempo(bpm=0, source="detected")
    with pytest.raises(ValidationError):
        Tempo(bpm=math.inf, source="detected")
    with pytest.raises(ValidationError):
        Tempo(bpm=True, source="detected")


def _run_detector(detector: TempoDetector, wav_path: Path) -> Tempo:
    return detector(wav_path)


def test_detect_tempo_uses_librosa_estimate_and_beat_confidence(monkeypatch, tmp_path) -> None:
    monkeypatch.setattr("librosa.load", lambda *_args, **_kwargs: (np.ones(1024), 44100))
    monkeypatch.setattr(
        "librosa.beat.beat_track",
        lambda **_kwargs: (np.array([120.0]), np.array([0, 11025, 22050, 33075])),
    )
    monkeypatch.setattr(
        "librosa.frames_to_time",
        lambda _frames, sr: np.array([0.0, 0.5, 1.0, 1.5]) * (44100 / sr),
    )

    tempo = _run_detector(detect_tempo, tmp_path / "take.wav")
    assert tempo == Tempo(bpm=120.0, source="detected", confidence=1.0)


def test_detect_tempo_defaults_for_empty_audio(monkeypatch, tmp_path) -> None:
    monkeypatch.setattr("librosa.load", lambda *_args, **_kwargs: (np.array([]), 44100))

    tempo = detect_tempo(tmp_path / "empty.wav")
    assert tempo == Tempo(bpm=120.0, source="detected", confidence=0.0)
