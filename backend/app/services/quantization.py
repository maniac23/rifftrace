from __future__ import annotations

import math

from app.models.project import Grid

GRID_BEATS: dict[Grid, float] = {
    "1/8": 0.5,
    "1/16": 0.25,
    "1/8T": 1 / 3,
    "1/16T": 1 / 6,
}


def grid_step_beats(grid: Grid) -> float:
    return GRID_BEATS[grid]


def convert_seconds_to_beats(seconds: float, tempo_bpm: float) -> float:
    return seconds * tempo_bpm / 60.0


def snap_to_grid(value: float, step: float) -> float:
    return math.floor(value / step + 0.5) * step
