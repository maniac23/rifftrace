from __future__ import annotations

from app.models.project import Measure, Note, TimeSignature, Tuning
from app.services.analysis_pipeline import DEFAULT_PIPELINE_CONFIG, SolverConfig
from app.services.fretboard import solve_positions
from app.services.measures import derive_measures


def derive_arrangement(
    notes: list[Note],
    tuning: Tuning,
    low_confidence_threshold: float,
    time_signature: TimeSignature,
    tempo_bpm: float = 120.0,
    solver_config: SolverConfig | None = None,
) -> tuple[list[Note], list[Measure]]:
    config = solver_config or DEFAULT_PIPELINE_CONFIG.solver
    solved_notes = solve_positions(
        notes,
        tuning,
        low_confidence_threshold,
        tempo_bpm,
        config,
    )
    return solved_notes, derive_measures(solved_notes, time_signature)
