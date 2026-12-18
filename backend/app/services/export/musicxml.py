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
    ProjectedNote,
    ProjectionMeasure,
    ProjectionSlice,
    build_notation_projection,
    decompose_units,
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
TUPLET_GROUP_SIZE = 3


@dataclass
class _MeasurePart:
    duration_units: int
    projection_slice: ProjectionSlice
    part_start: int
    part_end: int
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


def _append_time_modification(
    note: ET.Element,
    duration_units: int,
) -> tuple[int, int] | None:
    ratio = TUPLET_RATIOS.get(duration_units)
    if ratio is None:
        return None
    actual_notes, normal_notes = ratio
    time_modification = _sub(note, "time-modification")
    _sub(time_modification, "actual-notes", str(actual_notes))
    _sub(time_modification, "normal-notes", str(normal_notes))
    return ratio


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
                    part_end=part_end,
                )
            )
            part_start = part_end
    _assign_tuplet_groups(parts)
    return parts


def _assign_tuplet_groups(parts: list[_MeasurePart]) -> None:
    index = 0
    while index < len(parts):
        ratio = TUPLET_RATIOS.get(parts[index].duration_units)
        if ratio is None:
            index += 1
            continue
        run_end = index
        while run_end < len(parts) and TUPLET_RATIOS.get(parts[run_end].duration_units) == ratio:
            run_end += 1
        for group_start in range(index, run_end, TUPLET_GROUP_SIZE):
            group = parts[group_start : min(group_start + TUPLET_GROUP_SIZE, run_end)]
            group[0].tuplet_start = True
            group[-1].tuplet_stop = True
        index = run_end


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
            segment_end=part.part_end,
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
