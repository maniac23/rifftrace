from __future__ import annotations

import uuid

from app.errors import ApiError
from app.models.project import (
    Note,
    Position,
    PositionInput,
    Project,
    QuantizationSettings,
    Tuning,
)
from app.services.fretboard import solve_positions
from app.services.measures import derive_measures
from app.services.quantization import GRID_BEATS, grid_step_beats, snap_to_grid

DEFAULT_EDIT_GRID_STEP = GRID_BEATS["1/16"]


def new_note_id() -> str:
    return f"note_{uuid.uuid4().hex}"


def edit_grid_step(quantization: QuantizationSettings) -> float:
    if quantization.enabled:
        return grid_step_beats(quantization.grid)
    return DEFAULT_EDIT_GRID_STEP


def snap_edit_timing(
    start_beat: float,
    duration_beats: float,
    quantization: QuantizationSettings,
) -> tuple[float, float]:
    step = edit_grid_step(quantization)
    snapped_start = max(0.0, snap_to_grid(start_beat, step))
    snapped_duration = max(step, snap_to_grid(duration_beats, step))
    return snapped_start, snapped_duration


def resolve_requested_position(
    tuning: Tuning,
    requested: PositionInput,
) -> tuple[int, Position]:
    open_pitch = next(
        (entry.openPitch for entry in tuning.strings if entry.string == requested.string),
        None,
    )
    if open_pitch is None:
        raise ApiError(
            "VALIDATION_ERROR",
            details=[f"position.string: string {requested.string} is not in the current tuning."],
        )
    sounding_pitch = open_pitch + requested.fret
    if not 0 <= sounding_pitch <= 127:
        raise ApiError(
            "VALIDATION_ERROR",
            details=[
                f"position: string {requested.string} fret {requested.fret} sounds MIDI pitch "
                f"{sounding_pitch}; must be within 0-127."
            ],
        )
    return sounding_pitch, Position(
        string=requested.string,
        fret=requested.fret,
        locked=requested.locked,
    )


def rebuild_project_notes(
    project: Project,
    notes: list[Note],
    updated_at: str,
) -> Project:
    solved_notes = solve_positions(
        notes,
        project.tuning,
        project.analysis.lowConfidenceThreshold,
    )
    measures = derive_measures(solved_notes, project.timeSignature)
    return project.model_copy(
        update={
            "notes": solved_notes,
            "measures": measures,
            "updatedAt": updated_at,
        }
    )
