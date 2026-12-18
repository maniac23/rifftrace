from __future__ import annotations

import math
from collections.abc import Iterable, Sequence

from app.models.project import Grid, Note

GRID_BEATS: dict[Grid, float] = {
    "1/8": 0.5,
    "1/16": 0.25,
    "1/8T": 1 / 3,
    "1/16T": 1 / 6,
}
CANDIDATE_GRIDS: tuple[Grid, ...] = ("1/8", "1/16", "1/8T", "1/16T")
DEFAULT_STRUM_WINDOW_SECONDS = 0.03
GRID_SELECTION_DENSITY_WEIGHT = 0.04
GRID_SELECTION_TRIPLET_BIAS = 0.015
_GRID_SCORE_TIE_TOLERANCE = 1e-12


def grid_step_beats(grid: Grid) -> float:
    return GRID_BEATS[grid]


def convert_seconds_to_beats(seconds: float, tempo_bpm: float) -> float:
    return seconds * tempo_bpm / 60.0


def snap_to_grid(value: float, step: float) -> float:
    return math.floor(value / step + 0.5) * step


def onset_group_beats(
    notes: Iterable[Note],
    *,
    tempo_bpm: float,
    strum_window_seconds: float = DEFAULT_STRUM_WINDOW_SECONDS,
) -> list[float]:
    ordered = sorted(notes, key=lambda note: (note.startBeat, -note.pitch, note.id))
    if not ordered:
        return []

    window_beats = convert_seconds_to_beats(strum_window_seconds, tempo_bpm)
    groups = [ordered[0].startBeat]
    for note in ordered[1:]:
        if note.startBeat - groups[-1] > window_beats + _GRID_SCORE_TIE_TOLERANCE:
            groups.append(note.startBeat)
    return groups


def grid_score(onset_beats: Sequence[float], grid: Grid) -> float:
    if not onset_beats:
        raise ValueError("grid_score requires at least one onset group")
    step = grid_step_beats(grid)
    mean_residual = sum(abs(beat - snap_to_grid(beat, step)) for beat in onset_beats) / len(
        onset_beats
    )
    density_penalty = GRID_SELECTION_DENSITY_WEIGHT * math.log2(1.0 / step)
    triplet_bias = GRID_SELECTION_TRIPLET_BIAS if grid.endswith("T") else 0.0
    return mean_residual + density_penalty + triplet_bias


def select_rhythmic_grid(onset_beats: Sequence[float]) -> Grid | None:
    if not onset_beats:
        return None
    scores = {grid: grid_score(onset_beats, grid) for grid in CANDIDATE_GRIDS}
    best_score = min(scores.values())
    tied = [
        grid for grid in CANDIDATE_GRIDS if scores[grid] <= best_score + _GRID_SCORE_TIE_TOLERANCE
    ]
    return min(
        tied,
        key=lambda grid: (grid.endswith("T"), -grid_step_beats(grid)),
    )
