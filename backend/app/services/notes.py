from __future__ import annotations

import uuid

from app.errors import ApiError
from app.models.project import (
    FlagType,
    Note,
    Position,
    PositionInput,
    Project,
    QuantizationSettings,
    Tuning,
)
from app.services.analysis_pipeline import DEFAULT_PIPELINE_CONFIG, SolverConfig
from app.services.derivation import derive_arrangement
from app.services.fretboard import is_low_confidence_note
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


def sounding_pitch(tuning: Tuning, string_number: int, fret: int) -> int:
    open_pitch = next(entry.openPitch for entry in tuning.strings if entry.string == string_number)
    return open_pitch + fret


def resolve_requested_position(
    tuning: Tuning,
    requested: PositionInput,
) -> tuple[int, Position]:
    sounding_pitch_value = sounding_pitch(tuning, requested.string, requested.fret)
    if not 0 <= sounding_pitch_value <= 127:
        raise ApiError(
            "VALIDATION_ERROR",
            details=[
                f"position: string {requested.string} fret {requested.fret} sounds MIDI pitch "
                f"{sounding_pitch_value}; must be within 0-127."
            ],
        )
    return sounding_pitch_value, Position(
        string=requested.string,
        fret=requested.fret,
        locked=requested.locked,
    )


def clear_invalid_tuning_locks(notes: list[Note], tuning: Tuning) -> list[Note]:
    prepared: list[Note] = []
    for note in notes:
        position = note.position
        if (
            position is not None
            and position.locked
            and sounding_pitch(tuning, position.string, position.fret) != note.pitch
        ):
            prepared.append(note.model_copy(update={"position": None}))
        else:
            prepared.append(note)
    return prepared


def reevaluate_low_confidence_flags(notes: list[Note], threshold: float) -> list[Note]:
    updated: list[Note] = []
    for note in notes:
        other_flags = [flag for flag in note.flags if flag != "low-confidence"]
        flags: list[FlagType] = []
        if is_low_confidence_note(note, threshold):
            flags.append("low-confidence")
        flags.extend(other_flags)
        updated.append(note.model_copy(update={"flags": flags}))
    return updated


def rebuild_project_notes(
    project: Project,
    notes: list[Note],
    updated_at: str,
    solver_config: SolverConfig | None = None,
) -> Project:
    solved_notes, measures = derive_arrangement(
        notes,
        project.tuning,
        project.analysis.lowConfidenceThreshold,
        project.timeSignature,
        project.tempo.bpm,
        solver_config or DEFAULT_PIPELINE_CONFIG.solver,
    )
    return project.model_copy(
        update={
            "notes": solved_notes,
            "measures": measures,
            "updatedAt": updated_at,
        }
    )


def change_project_tuning(
    project: Project,
    tuning: Tuning,
    updated_at: str,
    solver_config: SolverConfig | None = None,
) -> Project:
    prepared_notes = clear_invalid_tuning_locks(project.notes, tuning)
    retuned_project = project.model_copy(update={"tuning": tuning})
    return rebuild_project_notes(
        retuned_project,
        prepared_notes,
        updated_at,
        solver_config,
    )
