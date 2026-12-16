from __future__ import annotations

import math
from pathlib import Path
from typing import Protocol

from app.models.project import Tempo

DEFAULT_DETECTED_BPM = 120.0


class TempoDetector(Protocol):
    def __call__(self, wav_path: Path) -> Tempo: ...


def _confidence_from_beats(beats_seconds: list[float]) -> float:
    if len(beats_seconds) < 2:
        return 0.0
    intervals = [b - a for a, b in zip(beats_seconds, beats_seconds[1:], strict=False) if b > a]
    if not intervals:
        return 0.0
    mean = sum(intervals) / len(intervals)
    if mean <= 0:
        return 0.0
    variance = sum((interval - mean) ** 2 for interval in intervals) / len(intervals)
    coefficient_of_variation = math.sqrt(variance) / mean
    return round(max(0.0, min(1.0, 1.0 - coefficient_of_variation)), 3)


def detect_tempo(wav_path: Path) -> Tempo:
    """Detect tempo with librosa and report a beat-consistency confidence."""
    import librosa
    import numpy as np

    samples, sample_rate = librosa.load(str(wav_path), sr=44100, mono=True)
    if samples.size == 0:
        return Tempo(bpm=DEFAULT_DETECTED_BPM, source="detected", confidence=0.0)

    estimated, beat_frames = librosa.beat.beat_track(y=samples, sr=sample_rate)
    bpm_array = np.atleast_1d(estimated)
    bpm = float(bpm_array[0]) if bpm_array.size else 0.0
    if not math.isfinite(bpm) or bpm <= 0:
        return Tempo(bpm=DEFAULT_DETECTED_BPM, source="detected", confidence=0.0)

    beat_times = librosa.frames_to_time(beat_frames, sr=sample_rate)
    confidence = _confidence_from_beats([float(value) for value in beat_times])
    return Tempo(bpm=round(bpm, 2), source="detected", confidence=confidence)
