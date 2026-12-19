from __future__ import annotations

import math
from collections.abc import Iterable, Sequence

from app.models.diagnostics import GridSelectionCandidate, GridSelectionDiagnostics
from app.models.project import Grid, Note, QuantizationSettings
from app.services.analysis_pipeline import GridSelectionConfig
from app.services.note_order import note_order_key

GRID_BEATS: dict[Grid, float] = {
    "1/8": 0.5,
    "1/16": 0.25,
    "1/8T": 1 / 3,
    "1/16T": 1 / 6,
}
CANDIDATE_GRIDS: tuple[Grid, ...] = tuple(GRID_BEATS)
DEFAULT_STRUM_WINDOW_SECONDS = 0.03
_DEFAULT_GRID_CONFIG = GridSelectionConfig()
GRID_SELECTION_DENSITY_WEIGHT = _DEFAULT_GRID_CONFIG.densityPenalty
GRID_SELECTION_TRIPLET_BIAS = _DEFAULT_GRID_CONFIG.tripletBias
_GRID_SCORE_TIE_TOLERANCE = 1e-12
_ONSET_WINDOW_TOLERANCE = 1e-12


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
    ordered = sorted(notes, key=note_order_key)
    if not ordered:
        return []

    window_beats = convert_seconds_to_beats(strum_window_seconds, tempo_bpm)
    groups = [ordered[0].startBeat]
    for note in ordered[1:]:
        if note.startBeat - groups[-1] > window_beats + _ONSET_WINDOW_TOLERANCE:
            groups.append(note.startBeat)
    return groups


def grid_score_components(
    onset_beats: Sequence[float],
    grid: Grid,
    config: GridSelectionConfig | None = None,
) -> tuple[float, float, float, float]:
    if not onset_beats:
        raise ValueError("grid_score requires at least one onset group")
    resolved_config = config or _DEFAULT_GRID_CONFIG
    step = grid_step_beats(grid)
    mean_residual = sum(abs(beat - snap_to_grid(beat, step)) for beat in onset_beats) / len(
        onset_beats
    )
    density_penalty = resolved_config.densityPenalty * math.log2(1.0 / step)
    triplet_bias = resolved_config.tripletBias if grid.endswith("T") else 0.0
    total_score = mean_residual + density_penalty + triplet_bias
    return mean_residual, density_penalty, triplet_bias, total_score


def grid_score(
    onset_beats: Sequence[float],
    grid: Grid,
    config: GridSelectionConfig | None = None,
) -> float:
    return grid_score_components(onset_beats, grid, config)[3]


def _select_from_scores(scores: dict[Grid, float]) -> Grid:
    best_score = min(scores.values())
    tied = [
        grid for grid in CANDIDATE_GRIDS if scores[grid] <= best_score + _GRID_SCORE_TIE_TOLERANCE
    ]
    return min(
        tied,
        key=lambda grid: (grid.endswith("T"), -grid_step_beats(grid)),
    )


def select_rhythmic_grid(
    onset_beats: Sequence[float],
    config: GridSelectionConfig | None = None,
) -> Grid | None:
    if not onset_beats:
        return None
    scores = {grid: grid_score(onset_beats, grid, config) for grid in CANDIDATE_GRIDS}
    return _select_from_scores(scores)


def evaluate_grid_selection(
    onset_beats: Sequence[float],
    config: GridSelectionConfig | None = None,
) -> tuple[Grid | None, list[GridSelectionCandidate]]:
    if not onset_beats:
        return None, []
    resolved_config = config or _DEFAULT_GRID_CONFIG
    components = {
        grid: grid_score_components(onset_beats, grid, resolved_config) for grid in CANDIDATE_GRIDS
    }
    selected_grid = _select_from_scores({grid: values[3] for grid, values in components.items()})
    candidates = [
        GridSelectionCandidate(
            grid=grid,
            meanResidualBeats=components[grid][0],
            densityPenalty=components[grid][1],
            tripletBias=components[grid][2],
            totalScore=components[grid][3],
            selected=grid == selected_grid,
        )
        for grid in CANDIDATE_GRIDS
    ]
    return selected_grid, candidates


def apply_grid_selection(
    quantization: QuantizationSettings,
    notes: Iterable[Note],
    *,
    tempo_bpm: float,
    strum_window_seconds: float = DEFAULT_STRUM_WINDOW_SECONDS,
    grid_config: GridSelectionConfig | None = None,
) -> QuantizationSettings:
    if not quantization.enabled:
        return quantization
    selected_grid = select_rhythmic_grid(
        onset_group_beats(
            notes,
            tempo_bpm=tempo_bpm,
            strum_window_seconds=strum_window_seconds,
        ),
        grid_config,
    )
    if selected_grid is None:
        return quantization
    return quantization.model_copy(update={"grid": selected_grid})


def apply_grid_selection_with_diagnostics(
    quantization: QuantizationSettings,
    notes: Iterable[Note],
    *,
    tempo_bpm: float,
    strum_window_seconds: float = DEFAULT_STRUM_WINDOW_SECONDS,
    grid_config: GridSelectionConfig | None = None,
) -> tuple[QuantizationSettings, GridSelectionDiagnostics]:
    if not quantization.enabled:
        return quantization, GridSelectionDiagnostics(
            enabled=False,
            selectedGrid=None,
            candidates=[],
        )
    note_list = list(notes)
    updated = apply_grid_selection(
        quantization,
        note_list,
        tempo_bpm=tempo_bpm,
        strum_window_seconds=strum_window_seconds,
        grid_config=grid_config,
    )
    onset_beats = onset_group_beats(
        note_list,
        tempo_bpm=tempo_bpm,
        strum_window_seconds=strum_window_seconds,
    )
    selected_grid, candidates = evaluate_grid_selection(onset_beats, grid_config)
    return updated, GridSelectionDiagnostics(
        enabled=True,
        selectedGrid=selected_grid,
        candidates=candidates,
    )
