from __future__ import annotations

from dataclasses import dataclass

from app.errors import ApiError
from app.models.practice import (
    PARSER_NAME,
    PARSER_VERSION,
    ExcludedNote,
    ImportedNote,
    ImportedTab,
    ImportedTrack,
    ImportLoss,
    ImportReport,
    ImportWarning,
    MidiMappingPreview,
    MidiPreviewResponse,
    Position,
    PreviewNote,
    TrackSummary,
)
from app.models.project import Tuning
from app.services.midi_import import ParsedMidi

MAX_FRET = 24


@dataclass(frozen=True)
class MappingResult:
    preview: MidiMappingPreview
    imported_tab: ImportedTab | None
    report: ImportReport
    unmapped_note_ids: tuple[str, ...]


def derive_position(pitch: int, tuning: Tuning) -> Position | None:
    """Deterministically choose the lowest-fret position on the selected tuning."""
    candidates: list[Position] = []
    for entry in tuning.strings:
        fret = pitch - entry.openPitch
        if 0 <= fret <= MAX_FRET:
            candidates.append(Position(string=entry.string, fret=fret))
    if not candidates:
        return None
    candidates.sort(key=lambda position: (position.fret, -position.string))
    return candidates[0]


def _resolve_active_track(parsed: ParsedMidi, active_track_id: str | None) -> str:
    if active_track_id is None or not active_track_id.strip():
        return parsed.tracks[0].id
    trimmed = active_track_id.strip()
    if trimmed not in {track.id for track in parsed.tracks}:
        raise ApiError("VALIDATION_ERROR", details=[f"Unknown active track id: {trimmed}"])
    return trimmed


def build_preview_response(
    parsed: ParsedMidi,
    *,
    tuning: Tuning | None,
    excluded_note_ids: list[str],
    active_track_id: str | None = None,
) -> MidiPreviewResponse:
    excluded_set = _validate_exclusions(parsed, excluded_note_ids)
    resolved_active_track_id = _resolve_active_track(parsed, active_track_id)
    if tuning is None:
        tracks = [
            TrackSummary(
                id=track.id,
                name=track.name,
                sourceChannel=track.source_channel,
                noteCount=len(track.notes),
                unmappedCount=0,
            )
            for track in parsed.tracks
        ]
        return MidiPreviewResponse(
            sourceSha256=parsed.source_sha256,
            originalFilename=parsed.original_filename,
            title=parsed.title,
            sourceFormat="midi",
            tracks=tracks,
            activeTrackId=resolved_active_track_id,
            writtenTempoMap=list(parsed.written_tempo_map),
            timeSignatureMap=list(parsed.time_signature_map),
            measures=list(parsed.measures),
            importReport=_base_report(
                parsed, tuning=None, active_track_id=resolved_active_track_id
            ),
            tuning=None,
            mapping=None,
            requiresTuning=True,
        )

    result = build_mapping(
        parsed,
        tuning=tuning,
        excluded_note_ids=excluded_note_ids,
        active_track_id=resolved_active_track_id,
    )
    tracks = _track_summaries(parsed, tuning, excluded_set)
    return MidiPreviewResponse(
        sourceSha256=parsed.source_sha256,
        originalFilename=parsed.original_filename,
        title=parsed.title,
        sourceFormat="midi",
        tracks=tracks,
        activeTrackId=resolved_active_track_id,
        writtenTempoMap=list(parsed.written_tempo_map),
        timeSignatureMap=list(parsed.time_signature_map),
        measures=list(parsed.measures),
        importReport=result.report,
        tuning=tuning,
        mapping=result.preview,
        requiresTuning=False,
    )


def build_mapping(
    parsed: ParsedMidi,
    *,
    tuning: Tuning,
    excluded_note_ids: list[str],
    active_track_id: str | None = None,
) -> MappingResult:
    excluded_set = _validate_exclusions(parsed, excluded_note_ids)
    resolved_active_track_id = _resolve_active_track(parsed, active_track_id)
    preview_notes: list[PreviewNote] = []
    imported_tracks: list[ImportedTrack] = []
    unmapped_ids: list[str] = []
    blocking_unmapped: list[str] = []
    excluded_report: list[ExcludedNote] = []
    mapped_count = 0

    for parsed_track in parsed.tracks:
        imported_notes: list[ImportedNote] = []
        for note in parsed_track.notes:
            position = derive_position(note.pitch, tuning)
            is_excluded = note.id in excluded_set
            is_unmapped = position is None
            if is_unmapped:
                unmapped_ids.append(note.id)
                if not is_excluded:
                    blocking_unmapped.append(note.id)
            if is_excluded:
                excluded_report.append(
                    ExcludedNote(
                        noteId=note.id,
                        pitch=note.pitch,
                        reason="unmapped" if is_unmapped else "user",
                    )
                )
            preview_notes.append(
                PreviewNote(
                    id=note.id,
                    trackId=parsed_track.id,
                    pitch=note.pitch,
                    startBeat=note.start_beat,
                    durationBeats=note.duration_beats,
                    velocity=note.velocity,
                    position=position,
                    soundingPitch=note.pitch if position is not None else None,
                    unmapped=is_unmapped,
                    excluded=is_excluded,
                )
            )
            if is_excluded:
                continue
            if position is None:
                continue
            mapped_count += 1
            imported_notes.append(
                ImportedNote(
                    id=note.id,
                    position=position,
                    startBeat=note.start_beat,
                    durationBeats=note.duration_beats,
                    velocity=note.velocity,
                )
            )
        imported_tracks.append(
            ImportedTrack(
                id=parsed_track.id,
                name=parsed_track.name,
                sourceChannel=parsed_track.source_channel,
                tuning=tuning,
                notes=imported_notes,
            )
        )

    report = _base_report(
        parsed,
        tuning=tuning,
        excluded_notes=excluded_report,
        active_track_id=resolved_active_track_id,
    )
    preview = MidiMappingPreview(
        tuning=tuning,
        notes=preview_notes,
        unmappedNoteIds=unmapped_ids,
        excludedNoteIds=[note.noteId for note in excluded_report],
        mappedCount=mapped_count,
        unmappedCount=len(blocking_unmapped),
    )

    imported_tab: ImportedTab | None = None
    if not blocking_unmapped:
        imported_tab = ImportedTab(
            sourceFormat="midi",
            parser=PARSER_NAME,
            parserVersion=PARSER_VERSION,
            title=parsed.title,
            originalFilename=parsed.original_filename,
            sourceSha256=parsed.source_sha256,
            encoding=None,
            writtenTempoMap=list(parsed.written_tempo_map),
            timeSignatureMap=list(parsed.time_signature_map),
            measures=list(parsed.measures),
            tracks=imported_tracks,
            activeTrackId=resolved_active_track_id,
        )
    return MappingResult(
        preview=preview,
        imported_tab=imported_tab,
        report=report,
        unmapped_note_ids=tuple(blocking_unmapped),
    )


def require_committable_mapping(result: MappingResult) -> ImportedTab:
    if result.unmapped_note_ids:
        raise ApiError(
            "CONFIRMATION_REQUIRED",
            "Unmapped notes must be excluded or resolved by changing tuning before commit.",
            details=[f"Unmapped note: {note_id}" for note_id in result.unmapped_note_ids],
        )
    if result.imported_tab is None:
        raise ApiError("VALIDATION_ERROR", details=["MIDI mapping is incomplete."])
    return result.imported_tab


def _validate_exclusions(parsed: ParsedMidi, excluded_note_ids: list[str]) -> set[str]:
    known_ids = {note.id for track in parsed.tracks for note in track.notes}
    result: set[str] = set()
    for note_id in excluded_note_ids:
        if note_id not in known_ids:
            raise ApiError(
                "VALIDATION_ERROR",
                details=[f"Unknown excluded note id: {note_id}"],
            )
        result.add(note_id)
    return result


def _track_summaries(
    parsed: ParsedMidi,
    tuning: Tuning,
    excluded_set: set[str],
) -> list[TrackSummary]:
    summaries: list[TrackSummary] = []
    for track in parsed.tracks:
        unmapped = sum(
            1
            for note in track.notes
            if note.id not in excluded_set and derive_position(note.pitch, tuning) is None
        )
        summaries.append(
            TrackSummary(
                id=track.id,
                name=track.name,
                sourceChannel=track.source_channel,
                noteCount=len(track.notes),
                unmappedCount=unmapped,
            )
        )
    return summaries


def _base_report(
    parsed: ParsedMidi,
    *,
    tuning: Tuning | None,
    excluded_notes: list[ExcludedNote] | None = None,
    active_track_id: str | None = None,
) -> ImportReport:
    excluded_notes = excluded_notes or []
    losses = list(parsed.losses)
    if excluded_notes:
        losses.append(
            ImportLoss(
                code="NOTES_EXCLUDED",
                message=(
                    f"{len(excluded_notes)} note{'s were' if len(excluded_notes) != 1 else ' was'} "
                    "explicitly excluded from the import."
                ),
                count=len(excluded_notes),
                noteIds=[note.noteId for note in excluded_notes],
            )
        )
    warnings: list[ImportWarning] = list(parsed.warnings)
    return ImportReport(
        sourceFormat="midi",
        parser=PARSER_NAME,
        parserVersion=PARSER_VERSION,
        originalFilename=parsed.original_filename,
        sourceSha256=parsed.source_sha256,
        unrolledMeasureCount=len(parsed.measures),
        repeatFallback=False,
        warnings=warnings,
        losses=losses,
        excludedNotes=excluded_notes,
        tuningId=tuning.id if tuning is not None else None,
        activeTrackId=active_track_id or parsed.tracks[0].id,
        mappingMode="derived",
    )
