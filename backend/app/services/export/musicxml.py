from __future__ import annotations

import xml.etree.ElementTree as ET

from app.models.project import Project
from app.services.export.pitch import musicxml_pitch_parts
from app.services.projection import (
    DURATION_STEPS,
    UNITS_PER_BEAT,
    NotationProjection,
    ProjectedNote,
    ProjectionSlice,
    build_notation_projection,
    decompose_units,
)

DIVISIONS_PER_QUARTER = UNITS_PER_BEAT
DURATION_TYPES: dict[int, tuple[str, int]] = {
    16: ("whole", 0),
    12: ("half", 1),
    8: ("half", 0),
    6: ("quarter", 1),
    4: ("quarter", 0),
    3: ("eighth", 1),
    2: ("eighth", 0),
    1: ("16th", 0),
}
assert set(DURATION_TYPES) == set(DURATION_STEPS)
DEFAULT_VOICE = "1"
PART_ID = "P1"
PART_NAME = "Guitar"


def _format_number(value: float) -> str:
    if float(value).is_integer():
        return str(int(value))
    formatted = f"{value:.6f}".rstrip("0").rstrip(".")
    return formatted or "0"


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
    bpm_text = _format_number(bpm)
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


def _append_rest(measure: ET.Element, duration_units: int) -> None:
    note_type, dots = DURATION_TYPES[duration_units]
    note = _sub(measure, "note")
    _sub(note, "rest")
    _sub(note, "duration", str(duration_units))
    _sub(note, "voice", DEFAULT_VOICE)
    _sub(note, "type", note_type)
    for _ in range(dots):
        _sub(note, "dot")


def _append_note(
    measure: ET.Element,
    projected: ProjectedNote,
    *,
    is_chord_member: bool,
    segment_start: int,
    segment_end: int,
    duration_units: int,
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

    if incoming_tie or outgoing_tie or position is not None:
        notations = _sub(note, "notations")
        if incoming_tie:
            _sub(notations, "tied", type="stop")
        if outgoing_tie:
            _sub(notations, "tied", type="start")
        if position is not None:
            technical = _sub(notations, "technical")
            _sub(technical, "string", str(position.string))
            _sub(technical, "fret", str(position.fret))


def _append_slice(measure: ET.Element, projection_slice: ProjectionSlice) -> None:
    part_start = projection_slice.start_units
    for step_units in decompose_units(projection_slice.duration_units):
        part_end = part_start + step_units
        if projection_slice.is_rest:
            _append_rest(measure, step_units)
        else:
            for index, projected in enumerate(projection_slice.active_notes):
                _append_note(
                    measure,
                    projected,
                    is_chord_member=index > 0,
                    segment_start=part_start,
                    segment_end=part_end,
                    duration_units=step_units,
                )
        part_start = part_end


def _build_part(project: Project, projection: NotationProjection) -> ET.Element:
    part = ET.Element("part", {"id": PART_ID})
    for measure_index, projected_measure in enumerate(projection.measures):
        measure = _sub(part, "measure", number=str(measure_index + 1))
        if measure_index == 0:
            _append_attributes(measure, project)
            _append_tempo_direction(measure, project.tempo.bpm)
        for projection_slice in projected_measure.slices:
            _append_slice(measure, projection_slice)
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
