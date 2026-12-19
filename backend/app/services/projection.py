from __future__ import annotations

import math
from dataclasses import dataclass

from app.models.project import Grid, Note, Project, QuantizationSettings
from app.services.quantization import GRID_BEATS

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
GRID_UNITS: dict[Grid, int] = {
    grid: round(step_beats * UNITS_PER_BEAT) for grid, step_beats in GRID_BEATS.items()
}
TUPLET_GROUP_SIZE = 3


@dataclass(frozen=True)
class ProjectedBendPoint:
    offset_units: float
    semitones: float


@dataclass(frozen=True)
class ProjectedNote:
    note: Note
    start_units: int
    end_units: int
    bend_points: tuple[ProjectedBendPoint, ...] = ()

    @property
    def span_units(self) -> int:
        return self.end_units - self.start_units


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
class TupletGroup:
    ratio: tuple[int, int]
    start_units: int
    end_units: int
    event_count: int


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


def tuplet_groups(measure: ProjectionMeasure) -> tuple[TupletGroup, ...]:
    events: list[tuple[int, int, tuple[int, int] | None]] = []
    for projection_slice in measure.slices:
        part_start = projection_slice.start_units
        for step_units in decompose_units(projection_slice.duration_units):
            part_end = part_start + step_units
            events.append((part_start, part_end, TUPLET_RATIOS.get(step_units)))
            part_start = part_end

    groups: list[TupletGroup] = []
    index = 0
    while index < len(events):
        ratio = events[index][2]
        if ratio is None:
            index += 1
            continue
        run_end = index
        while run_end < len(events) and events[run_end][2] == ratio:
            run_end += 1
        for group_start in range(index, run_end, TUPLET_GROUP_SIZE):
            group = events[group_start : min(group_start + TUPLET_GROUP_SIZE, run_end)]
            groups.append(
                TupletGroup(
                    ratio=ratio,
                    start_units=group[0][0],
                    end_units=group[-1][1],
                    event_count=len(group),
                )
            )
        index = run_end
    return tuple(groups)


def _span_sort_key(span: ProjectedNote) -> tuple[int, int, int, int, str]:
    position = span.note.position
    if position is None:
        return (1, 0, 0, span.note.pitch, span.note.id)
    return (0, position.string, position.fret, span.note.pitch, span.note.id)


def _project_bend_points(note: Note, duration_units: int) -> tuple[ProjectedBendPoint, ...]:
    if note.bend is None:
        return ()
    scale = duration_units / note.durationBeats
    return tuple(
        ProjectedBendPoint(
            offset_units=point.offsetBeats * scale,
            semitones=point.semitones,
        )
        for point in note.bend.points
    )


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
                bend_points=_project_bend_points(note, duration_units),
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
