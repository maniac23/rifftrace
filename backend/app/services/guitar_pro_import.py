from __future__ import annotations

import hashlib
from functools import cmp_to_key

from app.models.guitar_pro import (
    GP_LEGACY_SOURCE_FORMATS,
    GP_SOURCE_FORMATS,
    GpDraftMeasure,
    GpDraftTrack,
    GuitarProDraft,
)
from app.models.practice import (
    GP_PARSER_NAME,
    GP_PARSER_VERSION,
    SUPPORTED_TIME_SIGNATURE_DENOMINATORS,
    ImportedNote,
    ImportedTab,
    ImportedTrack,
    ImportReport,
    ImportWarning,
    Measure,
    Rational,
    TempoMapEntry,
    TimeSignatureMapEntry,
)
from app.services.practice_limits import PracticeLimits


class GpImportError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        details: list[str] | None = None,
        *,
        proposed_count: int | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or []
        self.proposed_count = proposed_count


def _fallback_warning() -> ImportWarning:
    return ImportWarning(
        code="repeat-structure-invalid",
        message=(
            "Repeat structure was malformed or non-progressing; imported one source-order "
            "pass without repeat expansion."
        ),
        count=1,
    )


def _analyze_repeat_groups(measures: list[GpDraftMeasure]) -> dict[int, tuple[int, int]]:
    groups: dict[int, tuple[int, int]] = {}
    open_start: int | None = None
    for index, measure in enumerate(measures):
        if measure.isRepeatStart:
            if open_start is not None:
                raise ValueError("nested repeats are not supported")
            open_start = index
        if measure.isRepeatEnd:
            if open_start is None:
                raise ValueError(f"measure {index} ends a repeat that never started")
            group_end = index
            while (
                group_end + 1 < len(measures)
                and not measures[group_end + 1].isRepeatStart
                and measures[group_end + 1].alternateEndings != 0
            ):
                group_end += 1
            repeat_count = max(2, measure.repeatCount)
            _validate_endings(measures, open_start, group_end, repeat_count)
            groups[open_start] = (group_end, repeat_count)
            open_start = None
            continue
        if (
            measure.alternateEndings
            and open_start is None
            and not any(start <= index <= end for start, (end, _count) in groups.items())
        ):
            raise ValueError(f"measure {index} has alternate endings outside a repeat")
    if open_start is not None:
        raise ValueError("repeat start has no matching repeat end")
    return groups


def _validate_endings(
    measures: list[GpDraftMeasure], start: int, end: int, repeat_count: int
) -> None:
    first_ending: int | None = None
    for index in range(start, end + 1):
        if measures[index].alternateEndings:
            first_ending = index
            break
    if first_ending is None:
        return
    covered = 0
    for measure in measures[first_ending : end + 1]:
        if not measure.alternateEndings:
            raise ValueError("alternate endings must form a trailing block of the repeat group")
        if measure.alternateEndings >= (1 << repeat_count):
            raise ValueError("alternate ending exceeds the repeat count")
        covered |= measure.alternateEndings
    if covered != (1 << repeat_count) - 1:
        raise ValueError("alternate endings do not cover every repeat pass")


def _measure_emissions(
    measures: list[GpDraftMeasure], groups: dict[int, tuple[int, int]]
) -> list[int]:
    emissions = [1] * len(measures)
    for start, (end, repeat_count) in groups.items():
        for index in range(start, end + 1):
            alternate_endings = measures[index].alternateEndings
            emissions[index] = alternate_endings.bit_count() if alternate_endings else repeat_count
    return emissions


def _unroll(
    measures: list[GpDraftMeasure], limits: PracticeLimits
) -> tuple[list[tuple[GpDraftMeasure, int]], int, bool, list[int]]:
    try:
        groups = _analyze_repeat_groups(measures)
    except ValueError as error:
        try:
            validate_draft_limits(limits, len(measures))
        except GpImportError as limit_error:
            raise limit_error from error
        return [(measure, 1) for measure in measures], 0, True, [1] * len(measures)

    emissions = _measure_emissions(measures, groups)
    validate_draft_limits(limits, sum(emissions))

    emitted: list[tuple[GpDraftMeasure, int]] = []
    index = 0
    while index < len(measures):
        group = groups.get(index)
        if group is not None:
            end_index, repeat_count = group
            for pass_number in range(1, repeat_count + 1):
                for source_index in range(index, end_index + 1):
                    source = measures[source_index]
                    if source.alternateEndings != 0 and not (
                        source.alternateEndings & (1 << (pass_number - 1))
                    ):
                        continue
                    emitted.append((source, pass_number))
            index = end_index + 1
            continue
        emitted.append((measures[index], 1))
        index += 1
    return emitted, len(emitted), False, emissions


def _parse_source_format(draft: GuitarProDraft) -> str:
    if draft.sourceFormat not in GP_SOURCE_FORMATS:
        raise GpImportError("VALIDATION_ERROR", "Unsupported Guitar Pro source format.")
    if draft.parser != GP_PARSER_NAME or draft.parserVersion != GP_PARSER_VERSION:
        raise GpImportError(
            "VALIDATION_ERROR",
            f"Unsupported Guitar Pro parser '{draft.parser}' {draft.parserVersion}.",
        )
    return draft.sourceFormat


def _validate_encoding(draft: GuitarProDraft, override: str | None) -> str:
    encoding = draft.encoding.strip().lower()
    if draft.sourceFormat in GP_LEGACY_SOURCE_FORMATS:
        allowed = {"windows-1252", "utf-8", "iso-8859-1", "shift_jis"}
        if encoding not in allowed:
            raise GpImportError("VALIDATION_ERROR", f"Unsupported encoding '{encoding}'.")
    elif encoding != "utf-8":
        raise GpImportError("VALIDATION_ERROR", "GP6–GP8 imports must use utf-8 encoding.")
    if override is not None:
        normalized = override.strip().lower()
        if draft.sourceFormat not in GP_LEGACY_SOURCE_FORMATS:
            raise GpImportError(
                "VALIDATION_ERROR",
                "Encoding override is only available for GP3–GP5 files.",
            )
        if normalized not in allowed:
            raise GpImportError("VALIDATION_ERROR", f"Unsupported encoding '{override}'.")
        encoding = normalized
    return encoding


def _resolve_track(draft: GuitarProDraft, active_track_id: str | None) -> GpDraftTrack:
    tracks_by_id = {track.id: track for track in draft.tracks}
    chosen = active_track_id or draft.suggestedActiveTrackId or draft.tracks[0].id
    if chosen is None:
        raise GpImportError("ACTIVE_TRACK_REQUIRED", "Choose an active guitar track before commit.")
    if chosen not in tracks_by_id:
        raise GpImportError("VALIDATION_ERROR", "Active track must reference an imported track.")
    track = tracks_by_id[chosen]
    if sorted(entry.string for entry in track.tuning.strings) != [1, 2, 3, 4, 5, 6]:
        raise GpImportError("VALIDATION_ERROR", "Active track must be a six-string guitar track.")
    return track


def _proposed_note_count(
    track: GpDraftTrack,
    measures: list[GpDraftMeasure],
    emissions: list[int],
) -> int:
    measure_ends = [measure.startBeat.add(measure.durationBeats) for measure in measures]
    counts: dict[int, int] = {}
    for note in track.notes:
        low = 0
        high = len(measures)
        while low < high:
            middle = (low + high) // 2
            if measures[middle].startBeat.compare(note.startBeat) <= 0:
                low = middle + 1
            else:
                high = middle
        candidate = low - 1
        if (
            candidate >= 0
            and note.startBeat.compare(measures[candidate].startBeat) >= 0
            and note.startBeat.compare(measure_ends[candidate]) < 0
        ):
            counts[candidate] = counts.get(candidate, 0) + 1
    return sum(counts.get(index, 0) * emissions[index] for index in range(len(measures)))


def _expand_notes(
    track: GpDraftTrack,
    emitted: list[tuple[GpDraftMeasure, int]],
) -> list[ImportedNote]:
    notes: list[ImportedNote] = []
    measure_start = Rational.from_fraction(0)
    for measure, pass_number in emitted:
        measure_duration = _expanded_duration(measure)
        for source_note in track.notes:
            if source_note.startBeat.compare(measure.startBeat) < 0:
                continue
            if source_note.startBeat.compare(measure.startBeat.add(measure.durationBeats)) >= 0:
                continue
            offset = source_note.startBeat.subtract(measure.startBeat)
            notes.append(
                ImportedNote(
                    id=f"{track.id}-m{measure.index}-p{pass_number}-{source_note.id}",
                    position=source_note.position,
                    startBeat=measure_start.add(offset),
                    durationBeats=source_note.durationBeats,
                    velocity=source_note.velocity,
                    notation=source_note.notation,
                )
            )
        measure_start = measure_start.add(measure_duration)
    return notes


def _expanded_duration(measure: GpDraftMeasure) -> Rational:
    return measure.durationBeats


def _build_timeline(
    draft: GuitarProDraft, emitted: list[tuple[GpDraftMeasure, int]]
) -> tuple[
    list[Measure],
    list[TimeSignatureMapEntry],
    list[TempoMapEntry],
    Rational,
]:
    measures: list[Measure] = []
    time_signatures: list[TimeSignatureMapEntry] = []
    tempo_changes: list[tuple[Rational, Rational]] = []
    cursor = Rational.from_fraction(0)
    for index, (source, _pass_number) in enumerate(emitted):
        duration = _expanded_duration(source)
        measures.append(
            Measure(
                index=index,
                startBeat=cursor,
                durationBeats=duration,
                timeSignature=source.timeSignature,
            )
        )
        if not time_signatures or (
            time_signatures[-1].numerator != source.timeSignature.numerator
            or time_signatures[-1].denominator != source.timeSignature.denominator
        ):
            time_signatures.append(
                TimeSignatureMapEntry(
                    beat=cursor,
                    numerator=source.timeSignature.numerator,
                    denominator=source.timeSignature.denominator,
                )
            )
        for change in source.tempoChanges:
            change_beat = cursor.add(change.beatOffset)
            if change_beat.compare(cursor) >= 0:
                change_beat_cmp = change_beat.compare(cursor.add(duration))
                if change_beat_cmp < 0 or change.beatOffset.numerator == 0:
                    tempo_changes.append((change_beat, change.bpm))
        cursor = cursor.add(duration)

    # Merge source-level tempo map with measure-local tempo automations.
    if not tempo_changes:
        for entry in draft.writtenTempoMap:
            tempo_changes.append((entry.beat, entry.bpm))

    def _compare_tempo(left: tuple[Rational, Rational], right: tuple[Rational, Rational]) -> int:
        return left[0].compare(right[0])

    tempo_changes.sort(key=cmp_to_key(_compare_tempo))
    deduped: list[tuple[Rational, Rational]] = []
    for beat, bpm in tempo_changes:
        if deduped and deduped[-1][0].compare(beat) == 0:
            deduped[-1] = (beat, bpm)
        else:
            deduped.append((beat, bpm))
    if not deduped or deduped[0][0].numerator != 0:
        deduped.insert(0, (Rational.from_fraction(0), draft.writtenTempoMap[0].bpm))
    tempo_map = [TempoMapEntry(beat=beat, bpm=bpm) for beat, bpm in deduped]
    for beat, bpm in tempo_changes:
        if beat.compare(cursor) > 0:
            raise GpImportError("VALIDATION_ERROR", "Tempo map extends past the timeline.")
        if bpm.numerator <= 0:
            raise GpImportError("VALIDATION_ERROR", "Tempo must be positive.")
    return measures, time_signatures, tempo_map, cursor


def _normalize_draft(draft: GuitarProDraft, limits: PracticeLimits) -> None:
    if len(draft.tracks) > limits.max_tracks:
        raise GpImportError(
            "IMPORT_LIMIT_EXCEEDED",
            f"Source has {len(draft.tracks)} supported guitar tracks, "
            f"exceeding the limit of {limits.max_tracks}.",
            proposed_count=len(draft.tracks),
        )
    if len(draft.writtenTempoMap) > limits.max_tempo_changes:
        raise GpImportError(
            "IMPORT_LIMIT_EXCEEDED", "Written tempo map exceeds the configured limit."
        )
    for measure in draft.measures:
        if len(measure.tempoChanges) > limits.max_tempo_changes:
            raise GpImportError(
                "IMPORT_LIMIT_EXCEEDED", "Measure tempo events exceed the configured limit."
            )
        denominator = measure.timeSignature.denominator
        if denominator not in SUPPORTED_TIME_SIGNATURE_DENOMINATORS:
            raise GpImportError(
                "VALIDATION_ERROR",
                f"Unsupported time signature denominator {denominator}.",
            )
        if measure.timeSignature.numerator < 1 or measure.timeSignature.numerator > 16:
            raise GpImportError("VALIDATION_ERROR", "Time signature numerator is out of range.")
        if measure.durationBeats.is_negative() or not measure.durationBeats.is_positive():
            raise GpImportError("VALIDATION_ERROR", "Measure duration must be positive.")
        if (
            measure.isAnacrusis
            and measure.durationBeats.compare(
                Rational.from_fraction(measure.timeSignature.numerator * 4, denominator)
            )
            > 0
        ):
            raise GpImportError("VALIDATION_ERROR", "Pickup measure cannot exceed full measure.")
    if len(draft.writtenTempoMap) > limits.max_time_signatures:
        raise GpImportError("IMPORT_LIMIT_EXCEEDED", "Time signature map exceeds the limit.")


def preview_guitar_pro(
    draft: GuitarProDraft,
    *,
    active_track_id: str | None,
    encoding_override: str | None,
    source_filename: str,
    tab_bytes: bytes,
    limits: PracticeLimits,
) -> tuple[ImportedTab, ImportReport, str, list[ImportedNote]]:
    if len(tab_bytes) > limits.max_tab_bytes:
        raise GpImportError(
            "REQUEST_TOO_LARGE",
            f"Tab file exceeds the configured limit of {limits.max_tab_bytes} bytes.",
        )
    source_format = _parse_source_format(draft)
    encoding = _validate_encoding(draft, encoding_override)
    _normalize_draft(draft, limits)
    track = _resolve_track(draft, active_track_id)
    emitted, _expansion_count, fallback, emissions = _unroll(draft.measures, limits)
    measures, time_signatures, tempo_map, timeline_end = _build_timeline(draft, emitted)
    proposed_notes = sum(
        _proposed_note_count(candidate, draft.measures, emissions) for candidate in draft.tracks
    )
    if proposed_notes > limits.max_notes:
        raise GpImportError(
            "IMPORT_LIMIT_EXCEEDED",
            f"Import would create {proposed_notes} notes, "
            f"exceeding the limit of {limits.max_notes}.",
            proposed_count=proposed_notes,
        )
    for entry in draft.writtenTempoMap:
        if entry.beat.compare(timeline_end) >= 0:
            raise GpImportError("VALIDATION_ERROR", "Written tempo map exceeds the timeline.")

    warnings = list(draft.warnings)
    if fallback:
        warnings.append(_fallback_warning())
    source_hash = hashlib.sha256(tab_bytes).hexdigest()

    imported_tracks = [
        ImportedTrack(
            id=candidate.id,
            name=candidate.name,
            sourceChannel=candidate.sourceChannel,
            tuning=candidate.tuning,
            notes=_expand_notes(candidate, emitted),
        )
        for candidate in draft.tracks
    ]
    imported_track = next(imported for imported in imported_tracks if imported.id == track.id)
    report = ImportReport(
        sourceFormat=source_format,
        parser=GP_PARSER_NAME,
        parserVersion=GP_PARSER_VERSION,
        originalFilename=source_filename,
        sourceSha256=source_hash,
        unrolledMeasureCount=len(measures),
        sourceMeasureCount=len(draft.measures),
        repeatExpansionCount=(0 if fallback else max(0, len(measures) - len(draft.measures))),
        repeatFallback=fallback,
        encoding=encoding,
        warnings=warnings,
        losses=list(draft.losses),
        excludedNotes=[],
        tuningId=imported_track.tuning.id,
        activeTrackId=imported_track.id,
        mappingMode="derived",
    )
    tab = ImportedTab(
        sourceFormat=source_format,
        parser=GP_PARSER_NAME,
        parserVersion=GP_PARSER_VERSION,
        title=draft.title,
        originalFilename=source_filename,
        sourceSha256=source_hash,
        encoding=encoding,
        writtenTempoMap=tempo_map,
        timeSignatureMap=time_signatures,
        measures=measures,
        tracks=imported_tracks,
        activeTrackId=imported_track.id,
    )
    tab.validate_structure()
    return tab, report, source_hash, imported_track.notes


def validate_draft_limits(limits: PracticeLimits, proposed: int) -> None:
    if proposed > limits.max_measures:
        raise GpImportError(
            "IMPORT_LIMIT_EXCEEDED",
            f"Import would create {proposed} expanded measures, exceeding the limit of "
            f"{limits.max_measures}.",
            proposed_count=proposed,
        )
