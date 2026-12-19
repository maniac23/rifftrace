from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

from app.models.project import BendCurve, BendPoint

DEFAULT_BEND_DEADBAND_SEMITONES = 0.5
DEFAULT_BEND_TOLERANCE_SEMITONES = 0.25
DEFAULT_BEND_MAX_POINTS = 16
BASIC_PITCH_BEND_UNITS_PER_SEMITONE = 3.0
_EPSILON = 1e-9


@dataclass(frozen=True)
class ContourPoint:
    offset_seconds: float
    semitones: float


BendContour = tuple[ContourPoint, ...]


def clamp_semitones(value: float) -> float:
    return max(-12.0, min(12.0, value))


def _dedupe_points(points: list[tuple[float, float]]) -> list[tuple[float, float]]:
    cleaned: list[tuple[float, float]] = []
    for offset, semitones in points:
        if not math.isfinite(offset) or not math.isfinite(semitones):
            continue
        if cleaned and math.isclose(offset, cleaned[-1][0], abs_tol=1e-9):
            cleaned[-1] = (cleaned[-1][0], semitones)
        elif not cleaned or offset > cleaned[-1][0] + _EPSILON:
            cleaned.append((offset, semitones))
    return cleaned


def _segment_error(
    start: tuple[float, float],
    end: tuple[float, float],
    point: tuple[float, float],
) -> float:
    span = end[0] - start[0]
    if span <= _EPSILON:
        return abs(point[1] - start[1])
    expected = start[1] + (end[1] - start[1]) * ((point[0] - start[0]) / span)
    return abs(point[1] - expected)


def _rdp_simplify(
    points: list[tuple[float, float]],
    tolerance: float,
) -> list[tuple[float, float]]:
    if len(points) <= 2:
        return list(points)
    keep = [False] * len(points)
    keep[0] = True
    keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        left, right = stack.pop()
        if right - left <= 1:
            continue
        best_index = left + 1
        best_error = -1.0
        for index in range(left + 1, right):
            error = _segment_error(points[left], points[right], points[index])
            if error > best_error:
                best_error = error
                best_index = index
        if best_error > tolerance + _EPSILON:
            keep[best_index] = True
            stack.append((left, best_index))
            stack.append((best_index, right))
    return [point for index, point in enumerate(points) if keep[index]]


def _limit_point_count(
    points: list[tuple[float, float]],
    max_points: int,
) -> list[tuple[float, float]]:
    limited = list(points)
    target = max(2, max_points)
    while len(limited) > target:
        best_index = 1
        best_error: float | None = None
        for index in range(1, len(limited) - 1):
            error = _segment_error(limited[index - 1], limited[index + 1], limited[index])
            if best_error is None or error < best_error - _EPSILON:
                best_error = error
                best_index = index
        del limited[best_index]
    return limited


def simplify_control_points(
    points: Sequence[tuple[float, float]],
    *,
    tolerance_semitones: float = DEFAULT_BEND_TOLERANCE_SEMITONES,
    max_points: int = DEFAULT_BEND_MAX_POINTS,
) -> list[tuple[float, float]]:
    cleaned = _dedupe_points(list(points))
    if len(cleaned) <= 2:
        return cleaned
    simplified = _rdp_simplify(cleaned, tolerance_semitones)
    return _limit_point_count(simplified, max_points)


def contour_from_basic_pitch_bins(
    pitch_bends: Sequence[float] | None,
    start_seconds: float,
    end_seconds: float,
    *,
    deadband_semitones: float = DEFAULT_BEND_DEADBAND_SEMITONES,
    tolerance_semitones: float = DEFAULT_BEND_TOLERANCE_SEMITONES,
    max_points: int = DEFAULT_BEND_MAX_POINTS,
) -> BendContour | None:
    duration_seconds = float(end_seconds) - float(start_seconds)
    if pitch_bends is None or duration_seconds <= 0:
        return None
    values = [
        clamp_semitones(float(value) / BASIC_PITCH_BEND_UNITS_PER_SEMITONE)
        for value in pitch_bends
        if value is not None and math.isfinite(float(value))
    ]
    if not values:
        return None
    if max(abs(value) for value in values) <= deadband_semitones + _EPSILON:
        return None

    if len(values) == 1:
        points = [(0.0, values[0]), (duration_seconds, values[0])]
    else:
        last_index = len(values) - 1
        points = [
            (duration_seconds * (index / last_index), value) for index, value in enumerate(values)
        ]
    points[-1] = (duration_seconds, values[-1])
    simplified = simplify_control_points(
        points,
        tolerance_semitones=tolerance_semitones,
        max_points=max_points,
    )
    return tuple(ContourPoint(offset_seconds=offset, semitones=sem) for offset, sem in simplified)


def _interpolate_contour(
    points: Sequence[ContourPoint],
    offset_seconds: float,
) -> float:
    if offset_seconds <= points[0].offset_seconds:
        return points[0].semitones
    if offset_seconds >= points[-1].offset_seconds:
        return points[-1].semitones
    for previous, current in zip(points, points[1:], strict=False):
        if previous.offset_seconds <= offset_seconds <= current.offset_seconds:
            span = current.offset_seconds - previous.offset_seconds
            if span <= _EPSILON:
                return current.semitones
            ratio = (offset_seconds - previous.offset_seconds) / span
            return previous.semitones + (current.semitones - previous.semitones) * ratio
    return points[-1].semitones


def slice_contour(
    contour: BendContour | None,
    start_seconds: float,
    end_seconds: float,
) -> BendContour | None:
    if contour is None or end_seconds <= start_seconds:
        return None
    start_value = _interpolate_contour(contour, start_seconds)
    end_value = _interpolate_contour(contour, end_seconds)
    sliced: list[ContourPoint] = [ContourPoint(offset_seconds=0.0, semitones=start_value)]
    for point in contour:
        if start_seconds + _EPSILON < point.offset_seconds < end_seconds - _EPSILON:
            sliced.append(
                ContourPoint(
                    offset_seconds=point.offset_seconds - start_seconds,
                    semitones=point.semitones,
                )
            )
    sliced.append(
        ContourPoint(
            offset_seconds=end_seconds - start_seconds,
            semitones=end_value,
        )
    )
    return tuple(sliced)


def merge_contours(
    members: Sequence[tuple[int, float, float, BendContour | None]],
    target_pitch: int,
    merged_start_seconds: float,
    merged_end_seconds: float,
    *,
    tolerance_semitones: float = DEFAULT_BEND_TOLERANCE_SEMITONES,
    max_points: int = DEFAULT_BEND_MAX_POINTS,
) -> BendContour | None:
    duration_seconds = merged_end_seconds - merged_start_seconds
    if duration_seconds <= 0:
        return None
    combined: list[tuple[float, float]] = []
    for pitch, start_seconds, _end_seconds, contour in members:
        if contour is None:
            continue
        pitch_shift = pitch - target_pitch
        time_shift = start_seconds - merged_start_seconds
        for point in contour:
            combined.append(
                (
                    max(0.0, min(duration_seconds, point.offset_seconds + time_shift)),
                    clamp_semitones(point.semitones + pitch_shift),
                )
            )
    if not combined:
        return None
    combined.sort(key=lambda point: point[0])
    deduped: list[tuple[float, float]] = []
    group_offsets: list[float] = []
    group_values: list[float] = []
    for offset, semitones in combined:
        if group_offsets and math.isclose(offset, group_offsets[0], abs_tol=1e-6):
            group_offsets.append(offset)
            group_values.append(semitones)
            continue
        if group_values:
            deduped.append(
                (
                    sum(group_offsets) / len(group_offsets),
                    sum(group_values) / len(group_values),
                )
            )
        group_offsets = [offset]
        group_values = [semitones]
    if group_values:
        deduped.append(
            (
                sum(group_offsets) / len(group_offsets),
                sum(group_values) / len(group_values),
            )
        )
    deduped = _dedupe_points(deduped)
    if deduped[0][0] > _EPSILON:
        deduped.insert(0, (0.0, deduped[0][1]))
    else:
        deduped[0] = (0.0, deduped[0][1])
    if deduped[-1][0] < duration_seconds - _EPSILON:
        deduped.append((duration_seconds, deduped[-1][1]))
    else:
        deduped[-1] = (duration_seconds, deduped[-1][1])
    simplified = simplify_control_points(
        deduped,
        tolerance_semitones=tolerance_semitones,
        max_points=max_points,
    )
    return tuple(ContourPoint(offset_seconds=offset, semitones=sem) for offset, sem in simplified)


def contour_to_bend_curve(
    contour: BendContour | None,
    duration_beats: float,
) -> BendCurve | None:
    if contour is None or duration_beats <= 0:
        return None
    last_offset = contour[-1].offset_seconds
    if last_offset <= 0:
        return None
    points: list[BendPoint] = []
    for index, point in enumerate(contour):
        if index == len(contour) - 1:
            offset_beats = duration_beats
        else:
            ratio = max(0.0, min(1.0, point.offset_seconds / last_offset))
            offset_beats = duration_beats * ratio
        points.append(
            BendPoint(
                offsetBeats=offset_beats,
                semitones=clamp_semitones(point.semitones),
            )
        )
    cleaned: list[BendPoint] = []
    for point in points:
        if cleaned and point.offsetBeats <= cleaned[-1].offsetBeats:
            cleaned[-1] = point
        else:
            cleaned.append(point)
    if len(cleaned) < 2:
        return None
    cleaned[0] = cleaned[0].model_copy(update={"offsetBeats": 0.0})
    cleaned[-1] = cleaned[-1].model_copy(update={"offsetBeats": duration_beats})
    if cleaned[-1].offsetBeats <= cleaned[-2].offsetBeats:
        return None
    return BendCurve(points=cleaned)


def _semitone_at(points: Sequence[BendPoint], offset_beats: float) -> float:
    if offset_beats <= points[0].offsetBeats:
        return points[0].semitones
    if offset_beats >= points[-1].offsetBeats:
        return points[-1].semitones
    for previous, current in zip(points, points[1:], strict=False):
        if previous.offsetBeats <= offset_beats <= current.offsetBeats:
            span = current.offsetBeats - previous.offsetBeats
            if span <= _EPSILON:
                return current.semitones
            ratio = (offset_beats - previous.offsetBeats) / span
            return previous.semitones + (current.semitones - previous.semitones) * ratio
    return points[-1].semitones


def adjust_bend_for_duration(
    bend: BendCurve | None,
    old_duration_beats: float,
    new_duration_beats: float,
) -> BendCurve | None:
    if bend is None:
        return None
    if math.isclose(old_duration_beats, new_duration_beats, abs_tol=1e-9):
        return bend
    if new_duration_beats > old_duration_beats:
        last = bend.points[-1]
        points = list(bend.points)
        if not math.isclose(last.offsetBeats, new_duration_beats, abs_tol=1e-9):
            points.append(
                BendPoint(
                    offsetBeats=new_duration_beats,
                    semitones=clamp_semitones(last.semitones),
                )
            )
        return BendCurve(points=points)

    points: list[BendPoint] = []
    for point in bend.points:
        if point.offsetBeats < new_duration_beats - 1e-9:
            points.append(point)
        elif math.isclose(point.offsetBeats, new_duration_beats, abs_tol=1e-9):
            points.append(
                BendPoint(
                    offsetBeats=new_duration_beats,
                    semitones=clamp_semitones(point.semitones),
                )
            )
            break
        else:
            break
    if not points or not math.isclose(points[-1].offsetBeats, new_duration_beats, abs_tol=1e-9):
        value = clamp_semitones(_semitone_at(bend.points, new_duration_beats))
        if points and math.isclose(points[-1].offsetBeats, new_duration_beats, abs_tol=1e-9):
            points[-1] = BendPoint(offsetBeats=new_duration_beats, semitones=value)
        else:
            points.append(BendPoint(offsetBeats=new_duration_beats, semitones=value))
    if len(points) < 2:
        return None
    if points[0].offsetBeats > _EPSILON:
        points.insert(0, BendPoint(offsetBeats=0.0, semitones=points[0].semitones))
    return BendCurve(points=points)
