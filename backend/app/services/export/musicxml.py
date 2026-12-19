from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass

from app.models.project import Project
from app.services.export.formatting import format_number
from app.services.export.pitch import musicxml_pitch_parts
from app.services.projection import (
    DURATION_STEPS,
    TUPLET_RATIOS,
    UNITS_PER_BEAT,
    NotationProjection,
    ProjectedBendPoint,
    ProjectedNote,
    ProjectionMeasure,
    ProjectionSlice,
    build_notation_projection,
    decompose_units,
    tuplet_groups,
)

DIVISIONS_PER_QUARTER = UNITS_PER_BEAT
DURATION_TYPES: dict[int, tuple[str, int]] = {
    48: ("whole", 0),
    36: ("half", 1),
    32: ("whole", 0),
    24: ("half", 0),
    18: ("quarter", 1),
    16: ("half", 0),
    12: ("quarter", 0),
    9: ("eighth", 1),
    8: ("quarter", 0),
    6: ("eighth", 0),
    4: ("eighth", 0),
    3: ("16th", 0),
    2: ("16th", 0),
    1: ("32nd", 0),
}
assert set(DURATION_TYPES) == set(DURATION_STEPS)
DEFAULT_VOICE = "1"
PART_ID = "P1"
PART_NAME = "Guitar"
TUPLET_NUMBER = "1"
BEND_EPSILON = 1e-6


@dataclass
class _MeasurePart:
    duration_units: int
    projection_slice: ProjectionSlice
    part_start: int
    tuplet_start: bool = False
    tuplet_stop: bool = False


def _sub(parent: ET.Element, tag: str, text: str | None = None, **attrs: str) -> ET.Element:
    element = ET.SubElement(parent, tag, attrs)
    if text is not None:
        element.text = text
    return element


def _append_pitch(parent: ET.Element, pitch: int) -> None:
    step, alter, octave = musicxml_pitch_parts(pitch)
    pitch_element = _sub(parent, "pitch")
    _sub(pitch_element, "step", step)
    if alter != 0:
        _sub(pitch_element, "alter", str(alter))
    _sub(pitch_element, "octave", str(octave))


def _append_tempo_direction(measure: ET.Element, bpm: float) -> None:
    bpm_text = format_number(bpm)
    direction = _sub(measure, "direction", placement="above")
    direction_type = _sub(direction, "direction-type")
    metronome = _sub(direction_type, "metronome")
    _sub(metronome, "beat-unit", "quarter")
    _sub(metronome, "per-minute", bpm_text)
    _sub(direction, "sound", tempo=bpm_text)


def _append_attributes(measure: ET.Element, project: Project) -> None:
    attributes = _sub(measure, "attributes")
    _sub(attributes, "divisions", str(DIVISIONS_PER_QUARTER))
    time = _sub(attributes, "time")
    _sub(time, "beats", str(project.timeSignature.numerator))
    _sub(time, "beat-type", str(project.timeSignature.denominator))
    clef = _sub(attributes, "clef")
    _sub(clef, "sign", "TAB")
    _sub(clef, "line", "5")

    staff_details = _sub(attributes, "staff-details")
    _sub(staff_details, "staff-lines", "6")
    tuning_strings = sorted(project.tuning.strings, key=lambda entry: entry.string, reverse=True)
    for line_number, entry in enumerate(tuning_strings, start=1):
        tuning = _sub(staff_details, "staff-tuning", line=str(line_number))
        step, alter, octave = musicxml_pitch_parts(entry.openPitch)
        _sub(tuning, "tuning-step", step)
        if alter != 0:
            _sub(tuning, "tuning-alter", str(alter))
        _sub(tuning, "tuning-octave", str(octave))


def _append_time_modification(note: ET.Element, duration_units: int) -> None:
    ratio = TUPLET_RATIOS.get(duration_units)
    if ratio is None:
        return
    actual_notes, normal_notes = ratio
    time_modification = _sub(note, "time-modification")
    _sub(time_modification, "actual-notes", str(actual_notes))
    _sub(time_modification, "normal-notes", str(normal_notes))


def _append_tuplet_notations(
    notations: ET.Element,
    *,
    tuplet_start: bool,
    tuplet_stop: bool,
) -> None:
    if tuplet_start:
        _sub(notations, "tuplet", type="start", number=TUPLET_NUMBER)
    if tuplet_stop:
        _sub(notations, "tuplet", type="stop", number=TUPLET_NUMBER)


def _append_rest(
    measure: ET.Element,
    duration_units: int,
    *,
    tuplet_start: bool = False,
    tuplet_stop: bool = False,
) -> None:
    note_type, dots = DURATION_TYPES[duration_units]
    note = _sub(measure, "note")
    _sub(note, "rest")
    _sub(note, "duration", str(duration_units))
    _sub(note, "voice", DEFAULT_VOICE)
    _sub(note, "type", note_type)
    for _ in range(dots):
        _sub(note, "dot")
    _append_time_modification(note, duration_units)
    if tuplet_start or tuplet_stop:
        notations = _sub(note, "notations")
        _append_tuplet_notations(
            notations,
            tuplet_start=tuplet_start,
            tuplet_stop=tuplet_stop,
        )


def _bend_semitone_at(points: tuple[ProjectedBendPoint, ...], offset_units: float) -> float:
    if offset_units <= points[0].offset_units:
        return points[0].semitones
    for index in range(1, len(points)):
        left = points[index - 1]
        right = points[index]
        if offset_units <= right.offset_units:
            span = right.offset_units - left.offset_units
            if span <= 0:
                return right.semitones
            progress = (offset_units - left.offset_units) / span
            return left.semitones + (right.semitones - left.semitones) * progress
    return points[-1].semitones


def _segment_bend_points(
    projected: ProjectedNote,
    segment_start: int,
    segment_end: int,
) -> list[ProjectedBendPoint]:
    points = projected.bend_points
    if not points:
        return []
    total_units = projected.span_units
    local_start = max(
        0.0,
        min(float(total_units), float(segment_start - projected.start_units)),
    )
    local_end = max(
        0.0,
        min(float(total_units), float(segment_end - projected.start_units)),
    )
    if local_end <= local_start:
        return []

    sliced = [
        ProjectedBendPoint(
            offset_units=local_start,
            semitones=_bend_semitone_at(points, local_start),
        )
    ]
    for point in points:
        if local_start + BEND_EPSILON < point.offset_units < local_end - BEND_EPSILON:
            sliced.append(point)
    sliced.append(
        ProjectedBendPoint(
            offset_units=local_end,
            semitones=_bend_semitone_at(points, local_end),
        )
    )
    return sliced


def _append_bend(
    technical: ET.Element,
    projected: ProjectedNote,
    *,
    segment_start: int,
    segment_end: int,
) -> None:
    points = _segment_bend_points(projected, segment_start, segment_end)
    if not points:
        return
    segment_begin = points[0].offset_units
    total_units = points[-1].offset_units - segment_begin
    if total_units <= 0:
        return
    if all(abs(point.semitones) <= BEND_EPSILON for point in points):
        return

    def percent(offset_units: float) -> float:
        return max(0.0, min(100.0, (offset_units - segment_begin) / total_units * 100.0))

    def add_bend(
        alter: float,
        first_beat: float,
        last_beat: float,
        *,
        release_offset: float | None = None,
        pre_bend: bool = False,
    ) -> None:
        bend = _sub(
            technical,
            "bend",
            shape="curved",
            **{
                "first-beat": format_number(first_beat),
                "last-beat": format_number(last_beat),
            },
        )
        _sub(bend, "bend-alter", format_number(alter))
        if pre_bend:
            _sub(bend, "pre-bend")
        elif release_offset is not None:
            _sub(bend, "release", offset=format_number(release_offset))

    start_value = points[0].semitones
    if abs(start_value) > BEND_EPSILON:
        add_bend(
            start_value,
            percent(points[0].offset_units),
            percent(points[0].offset_units),
            pre_bend=True,
        )

    peak_index = 0
    peak_delta = 0.0
    for index, point in enumerate(points[1:], start=1):
        delta = point.semitones - start_value
        if abs(delta) > abs(peak_delta) + BEND_EPSILON:
            peak_index = index
            peak_delta = delta

    if abs(peak_delta) <= BEND_EPSILON:
        return

    ramp_start_index = 0
    for index in range(1, peak_index):
        if abs(points[index].semitones - start_value) <= BEND_EPSILON:
            ramp_start_index = index
        else:
            break

    peak_value = points[peak_index].semitones
    add_bend(
        peak_delta,
        percent(points[ramp_start_index].offset_units),
        percent(points[peak_index].offset_units),
    )

    end_value = points[-1].semitones
    if peak_index < len(points) - 1 and abs(end_value - peak_value) > BEND_EPSILON:
        add_bend(
            end_value - peak_value,
            percent(points[peak_index].offset_units),
            percent(points[-1].offset_units),
            release_offset=points[peak_index].offset_units - segment_begin,
        )


def _append_note(
    measure: ET.Element,
    projected: ProjectedNote,
    *,
    is_chord_member: bool,
    segment_start: int,
    segment_end: int,
    duration_units: int,
    tuplet_start: bool = False,
    tuplet_stop: bool = False,
) -> None:
    note_type, dots = DURATION_TYPES[duration_units]
    incoming_tie = segment_start > projected.start_units
    outgoing_tie = segment_end < projected.end_units
    position = projected.note.position
    emit_bend = position is not None and bool(projected.bend_points)

    note = _sub(measure, "note")
    if is_chord_member:
        _sub(note, "chord")
    _append_pitch(note, projected.note.pitch)
    _sub(note, "duration", str(duration_units))
    if incoming_tie:
        _sub(note, "tie", type="stop")
    if outgoing_tie:
        _sub(note, "tie", type="start")
    _sub(note, "voice", DEFAULT_VOICE)
    _sub(note, "type", note_type)
    for _ in range(dots):
        _sub(note, "dot")
    _append_time_modification(note, duration_units)

    if incoming_tie or outgoing_tie or position is not None or tuplet_start or tuplet_stop:
        notations = _sub(note, "notations")
        _append_tuplet_notations(
            notations,
            tuplet_start=tuplet_start,
            tuplet_stop=tuplet_stop,
        )
        if incoming_tie:
            _sub(notations, "tied", type="stop")
        if outgoing_tie:
            _sub(notations, "tied", type="start")
        if position is not None:
            technical = _sub(notations, "technical")
            _sub(technical, "string", str(position.string))
            _sub(technical, "fret", str(position.fret))
            if emit_bend:
                _append_bend(
                    technical,
                    projected,
                    segment_start=segment_start,
                    segment_end=segment_end,
                )


def _measure_parts(measure: ProjectionMeasure) -> list[_MeasurePart]:
    parts: list[_MeasurePart] = []
    for projection_slice in measure.slices:
        part_start = projection_slice.start_units
        for step_units in decompose_units(projection_slice.duration_units):
            part_end = part_start + step_units
            parts.append(
                _MeasurePart(
                    duration_units=step_units,
                    projection_slice=projection_slice,
                    part_start=part_start,
                )
            )
            part_start = part_end
    groups = tuplet_groups(measure)
    starts = {(group.start_units, group.ratio) for group in groups}
    stops = {(group.end_units, group.ratio) for group in groups}
    for part in parts:
        ratio = TUPLET_RATIOS.get(part.duration_units)
        if ratio is None:
            continue
        part.tuplet_start = (part.part_start, ratio) in starts
        part.tuplet_stop = (part.part_start + part.duration_units, ratio) in stops
    return parts


def _append_part(measure: ET.Element, part: _MeasurePart) -> None:
    if part.projection_slice.is_rest:
        _append_rest(
            measure,
            part.duration_units,
            tuplet_start=part.tuplet_start,
            tuplet_stop=part.tuplet_stop,
        )
        return
    for index, projected in enumerate(part.projection_slice.active_notes):
        _append_note(
            measure,
            projected,
            is_chord_member=index > 0,
            segment_start=part.part_start,
            segment_end=part.part_start + part.duration_units,
            duration_units=part.duration_units,
            tuplet_start=part.tuplet_start if index == 0 else False,
            tuplet_stop=part.tuplet_stop if index == 0 else False,
        )


def _build_part(project: Project, projection: NotationProjection) -> ET.Element:
    part = ET.Element("part", {"id": PART_ID})
    for measure_index, projected_measure in enumerate(projection.measures):
        measure = _sub(part, "measure", number=str(measure_index + 1))
        if measure_index == 0:
            _append_attributes(measure, project)
            _append_tempo_direction(measure, project.tempo.bpm)
        for emitted_part in _measure_parts(projected_measure):
            _append_part(measure, emitted_part)
    return part


def export_musicxml(project: Project) -> bytes:
    projection = build_notation_projection(project, include_unpositioned=True)
    root = ET.Element("score-partwise", {"version": "4.0"})

    work = _sub(root, "work")
    _sub(work, "work-title", project.title)
    identification = _sub(root, "identification")
    encoding = _sub(identification, "encoding")
    _sub(encoding, "software", "RiffTrace")

    part_list = _sub(root, "part-list")
    score_part = _sub(part_list, "score-part", id=PART_ID)
    _sub(score_part, "part-name", PART_NAME)

    root.append(_build_part(project, projection))
    ET.indent(root, space="  ")
    return ET.tostring(root, encoding="utf-8", xml_declaration=True) + b"\n"
