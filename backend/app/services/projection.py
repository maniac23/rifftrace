from __future__ import annotations

import math
from dataclasses import dataclass

from app.models.project import Grid, Note, Project, QuantizationSettings

UNITS_PER_BEAT = 12
DEFAULT_PROJECTION_GRID: Grid = "1/16"
DEFAULT_MEASURE_COUNT = 1
UNITS_PER_WHOLE = 48

# Legal notation durations expressed in 1/12-beat units, including triplet values.
DURATION_STEPS: tuple[int, ...] = (48, 36, 32, 24, 18, 16, 12, 9, 8, 6, 4, 3, 2, 1)
TUPLET_RATIOS: dict[int, tuple[int, int]] = {
    32: (3, 2),
    16: (3, 2),
    8: (3, 2),
    4: (3, 2),
    2: (3, 2),
    1: (3, 2),
}
GRID_UNITS: dict[Grid, int] = {"1/8": 6, "1/16": 3, "1/8T": 4, "1/16T": 2}


@dataclass(frozen=True)
class ProjectedNote:
    note: Note
    start_units: int
    end_units: int


@dataclass(frozen=True)
class ProjectionSlice:
    start_units: int
    end_units: int
    active_notes: tuple[ProjectedNote, ...]

    @property
    def duration_units(self) -> int:
        return self.end_units - self.start_units

    @property
    def is_rest(self) -> bool:
        return not self.active_notes


@dataclass(frozen=True)
class ProjectionMeasure:
    index: int
    start_units: int
    end_units: int
    slices: tuple[ProjectionSlice, ...]


@dataclass(frozen=True)
class NotationProjection:
    measures: tuple[ProjectionMeasure, ...]
    notes: tuple[ProjectedNote, ...]
    omitted_notes: tuple[Note, ...]
    bar_units: int
    total_units: int

    @property
    def measure_count(self) -> int:
        return len(self.measures)


def projection_grid_units(quantization: QuantizationSettings) -> int:
    grid = quantization.grid if quantization.enabled else DEFAULT_PROJECTION_GRID
    return GRID_UNITS[grid]


def beats_to_grid_units(beats: float, grid_units: int) -> int:
    return math.floor(beats * UNITS_PER_BEAT / grid_units + 0.5) * grid_units


def round_beat_to_notation_grid(
    beat: float,
    quantization: QuantizationSettings,
) -> float:
    return beats_to_grid_units(beat, projection_grid_units(quantization)) / UNITS_PER_BEAT


def measure_units(time_signature_numerator: int, time_signature_denominator: int) -> int:
    return (time_signature_numerator * UNITS_PER_WHOLE) // time_signature_denominator


def decompose_units(units: int) -> tuple[int, ...]:
    """Split a unit count into legal sequential notation durations."""
    parts: list[int] = []
    remaining = units
    for step in DURATION_STEPS:
        while remaining >= step:
            parts.append(step)
            remaining -= step
    return tuple(parts)


def _span_sort_key(span: ProjectedNote) -> tuple[int, int, int, int, str]:
    position = span.note.position
    if position is None:
        return (1, 0, 0, span.note.pitch, span.note.id)
    return (0, position.string, position.fret, span.note.pitch, span.note.id)


def build_notation_projection(
    project: Project,
    *,
    include_unpositioned: bool = True,
) -> NotationProjection:
    omitted_notes = tuple(note for note in project.notes if note.position is None)
    grid_units = projection_grid_units(project.quantization)
    spans: list[ProjectedNote] = []
    for note in project.notes:
        if note.position is None and not include_unpositioned:
            continue
        start_units = max(0, beats_to_grid_units(note.startBeat, grid_units))
        duration_units = max(grid_units, beats_to_grid_units(note.durationBeats, grid_units))
        spans.append(
            ProjectedNote(
                note=note,
                start_units=start_units,
                end_units=start_units + duration_units,
            )
        )
    spans.sort(key=_span_sort_key)

    bar_units = measure_units(
        project.timeSignature.numerator,
        project.timeSignature.denominator,
    )
    last_end_units = max((span.end_units for span in spans), default=0)
    derived_measures = math.ceil(last_end_units / bar_units) if last_end_units > 0 else 0
    measure_count = max(
        DEFAULT_MEASURE_COUNT,
        len(project.measures),
        derived_measures,
    )
    total_units = measure_count * bar_units

    boundaries: set[int] = {0, total_units}
    for measure_index in range(measure_count + 1):
        boundaries.add(measure_index * bar_units)
    for span in spans:
        boundaries.add(min(span.start_units, total_units))
        boundaries.add(min(span.end_units, total_units))
    ordered_boundaries = sorted(boundaries)

    slices_by_measure: list[list[ProjectionSlice]] = [[] for _ in range(measure_count)]
    for slice_start, slice_end in zip(
        ordered_boundaries,
        ordered_boundaries[1:],
        strict=False,
    ):
        if slice_start >= slice_end:
            continue
        measure_index = slice_start // bar_units
        if measure_index >= measure_count:
            continue
        active = tuple(
            span for span in spans if span.start_units < slice_end and span.end_units > slice_start
        )
        slices_by_measure[measure_index].append(
            ProjectionSlice(
                start_units=slice_start,
                end_units=slice_end,
                active_notes=active,
            )
        )

    measures = tuple(
        ProjectionMeasure(
            index=index,
            start_units=index * bar_units,
            end_units=(index + 1) * bar_units,
            slices=tuple(slices_by_measure[index]),
        )
        for index in range(measure_count)
    )
    return NotationProjection(
        measures=measures,
        notes=tuple(spans),
        omitted_notes=omitted_notes,
        bar_units=bar_units,
        total_units=total_units,
    )
