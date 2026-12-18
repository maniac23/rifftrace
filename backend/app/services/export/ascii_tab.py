from __future__ import annotations

from app.models.project import Note, Project, QuantizationSettings
from app.services.export.formatting import format_number
from app.services.export.pitch import midi_to_note_name
from app.services.projection import (
    TUPLET_RATIOS,
    UNITS_PER_BEAT,
    NotationProjection,
    ProjectionMeasure,
    build_notation_projection,
    decompose_units,
    round_beat_to_notation_grid,
)

MIN_SLOT_WIDTH = 3
STRING_NUMBERS = (1, 2, 3, 4, 5, 6)
OMITTED_FOOTER_HEADING = "Unpositioned / out of range notes"
TUPLET_LEGEND_HEADING = "Tuplet groups"
TUPLET_GROUP_SIZE = 3


def _single_line(text: str) -> str:
    return " ".join(text.splitlines()).strip()


def _tuning_summary(project: Project) -> str:
    low_to_high = sorted(project.tuning.strings, key=lambda entry: entry.string, reverse=True)
    notes = " ".join(midi_to_note_name(entry.openPitch) for entry in low_to_high)
    return f"{project.tuning.name} ({notes})"


def _append_footer(
    lines: list[str],
    omitted_notes: tuple[Note, ...],
    quantization: QuantizationSettings,
) -> None:
    if not omitted_notes:
        return
    if lines and lines[-1] != "":
        lines.append("")
    lines.append(OMITTED_FOOTER_HEADING)
    ordered = sorted(omitted_notes, key=lambda note: (note.startBeat, note.pitch, note.id))
    for note in ordered:
        beat = format_number(round_beat_to_notation_grid(note.startBeat, quantization))
        flags = ", ".join(note.flags) if note.flags else "none"
        lines.append(
            f"Beat: {beat} | Pitch: {note.pitch} ({midi_to_note_name(note.pitch)}) | Flag: {flags}"
        )


def _measure_tuplet_groups(measure: ProjectionMeasure) -> list[tuple[tuple[int, int], int, int]]:
    events: list[tuple[int, tuple[int, int] | None]] = []
    for projection_slice in measure.slices:
        part_start = projection_slice.start_units
        for step_units in decompose_units(projection_slice.duration_units):
            events.append((part_start, TUPLET_RATIOS.get(step_units)))
            part_start += step_units

    groups: list[tuple[tuple[int, int], int, int]] = []
    index = 0
    while index < len(events):
        ratio = events[index][1]
        if ratio is None:
            index += 1
            continue
        run_end = index
        while run_end < len(events) and events[run_end][1] == ratio:
            run_end += 1
        for group_start in range(index, run_end, TUPLET_GROUP_SIZE):
            group = events[group_start : min(group_start + TUPLET_GROUP_SIZE, run_end)]
            groups.append((ratio, group[0][0], len(group)))
        index = run_end
    return groups


def _append_tuplet_legend(
    lines: list[str],
    projection: NotationProjection,
) -> None:
    groups: list[tuple[tuple[int, int], int, int]] = []
    for measure in projection.measures:
        groups.extend(_measure_tuplet_groups(measure))
    if not groups:
        return
    if lines and lines[-1] != "":
        lines.append("")
    lines.append(TUPLET_LEGEND_HEADING)
    for number, (ratio, start_units, count) in enumerate(groups, start=1):
        actual_notes, normal_notes = ratio
        beat = format_number(start_units / UNITS_PER_BEAT)
        event_label = "event" if count == 1 else "events"
        lines.append(
            f"T{number}: {actual_notes}:{normal_notes} tuplet "
            f"({actual_notes} in the time of {normal_notes}) · "
            f"Beat: {beat} · {count} {event_label}"
        )


def export_ascii_tab(project: Project) -> bytes:
    projection = build_notation_projection(project, include_unpositioned=False)
    lines = [
        f"Title: {_single_line(project.title)}",
        f"Tempo: {format_number(project.tempo.bpm)} BPM",
        f"Meter: {project.timeSignature.numerator}/{project.timeSignature.denominator}",
        f"Tuning: {_tuning_summary(project)}",
        "",
    ]

    for measure in projection.measures:
        lines.append(f"Measure {measure.index + 1}")
        measure_length = measure.end_units - measure.start_units
        slot_widths = [MIN_SLOT_WIDTH] * measure_length
        tokens_by_unit: list[dict[int, list[str]]] = [{} for _ in range(measure_length)]

        for span in projection.notes:
            if not (measure.start_units <= span.start_units < measure.end_units):
                continue
            position = span.note.position
            if position is None:
                continue
            relative_unit = span.start_units - measure.start_units
            tokens_by_unit[relative_unit].setdefault(position.string, []).append(str(position.fret))

        for unit_index in range(measure_length):
            for string_tokens in tokens_by_unit[unit_index].values():
                token = "/".join(string_tokens)
                slot_widths[unit_index] = max(slot_widths[unit_index], len(token))

        for string_number in STRING_NUMBERS:
            cells: list[str] = []
            for unit_index in range(measure_length):
                frets = tokens_by_unit[unit_index].get(string_number)
                width = slot_widths[unit_index]
                cells.append("/".join(frets).rjust(width) if frets else " " * width)
            lines.append(f"{string_number}|{''.join(cells)}|")
        lines.append("")

    _append_tuplet_legend(lines, projection)
    _append_footer(lines, projection.omitted_notes, project.quantization)
    while lines and lines[-1] == "":
        lines.pop()
    return ("\n".join(lines) + "\n").encode("utf-8")
