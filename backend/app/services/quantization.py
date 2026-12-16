from __future__ import annotations

import math

from app.models.project import Grid, QuantizationSettings

GRID_BEATS: dict[Grid, float] = {"1/8": 0.5, "1/16": 0.25}


def grid_step_beats(grid: Grid) -> float:
    return GRID_BEATS[grid]


def convert_seconds_to_beats(seconds: float, tempo_bpm: float) -> float:
    return seconds * tempo_bpm / 60.0


def snap_to_grid(value: float, step: float) -> float:
    return math.floor(value / step + 0.5) * step


def quantize_timing(
    start_beat: float,
    duration_beats: float,
    quantization: QuantizationSettings,
) -> tuple[float, float]:
    if not quantization.enabled:
        return start_beat, duration_beats
    step = grid_step_beats(quantization.grid)
    snapped_start = max(0.0, snap_to_grid(start_beat, step))
    snapped_duration = max(step, snap_to_grid(duration_beats, step))
    return snapped_start, snapped_duration
