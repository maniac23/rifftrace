from __future__ import annotations

import json
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, File, Form, Request, Response, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import ValidationError

from app.errors import ApiError
from app.models.guitar_pro import GuitarProDraft
from app.models.practice import (
    GP_FILE_EXTENSIONS,
    Alignment,
    GuitarProPreviewResponse,
    ImportedTab,
    ImportReport,
    MidiPreviewResponse,
    PracticeProject,
    PracticeProjectSummary,
    RenamePracticeProjectRequest,
    SourceAudioMetadata,
    TrackSummary,
    UpdateAlignmentRequest,
    make_provisional_alignment,
    reset_alignment_to_provisional,
    tab_alignment_is_preservable,
)
from app.models.project import Tuning
from app.services.audio import (
    default_mime_type,
    normalize_audio,
    probe_duration_seconds,
    sanitize_filename,
    validate_audio_filename,
    validate_audio_integrity,
)
from app.services.guitar_pro_import import GpImportError, preview_guitar_pro
from app.services.midi_import import ParsedMidi, parse_midi_file
from app.services.midi_mapping import (
    build_mapping,
    build_preview_response,
    require_committable_mapping,
)
from app.services.practice_limits import PracticeLimits
from app.services.tunings import builtin_tuning
from app.storage.practice import (
    PracticeProjectStore,
    build_manifest,
    new_project_id,
    next_iso_timestamp,
    now_iso,
    sha256_bytes,
    tab_snapshot_name,
)

router = APIRouter(prefix="/api/v2")
AUDIO_CHUNK_SIZE = 64 * 1024
MAX_EXCLUDED_NOTE_IDS = 100_000


def _get_store(request: Request) -> PracticeProjectStore:
    return request.app.state.practice_store


def _get_limits(request: Request) -> PracticeLimits:
    return request.app.state.practice_limits


def _validation_error(exc: ValidationError) -> ApiError:
    return ApiError("VALIDATION_ERROR", details=[str(error) for error in exc.errors()])


def _parse_excluded(raw: str) -> list[str]:
    try:
        parsed = json.loads(raw) if raw else []
    except (json.JSONDecodeError, TypeError):
        raise ApiError(
            "VALIDATION_ERROR", details=["excludedNoteIds must be valid JSON."]
        ) from None
    if not isinstance(parsed, list) or len(parsed) > MAX_EXCLUDED_NOTE_IDS:
        raise ApiError(
            "VALIDATION_ERROR",
            details=["excludedNoteIds must be a JSON array of note IDs."],
        )
    if any(not isinstance(item, str) for item in parsed):
        raise ApiError(
            "VALIDATION_ERROR",
            details=["excludedNoteIds must contain only strings."],
        )
    return list(parsed)


def _resolve_tuning(tuning_id: str | None, *, required: bool) -> Tuning | None:
    if tuning_id is None or not tuning_id.strip():
        if required:
            raise ApiError("VALIDATION_ERROR", details=["A six-string tuning must be selected."])
        return None
    tuning = builtin_tuning(tuning_id.strip())
    if tuning is None:
        raise ApiError("VALIDATION_ERROR", details=[f"Unknown tuning id: {tuning_id}"])
    return tuning


async def _read_upload(
    upload: UploadFile,
    *,
    max_bytes: int,
    code: str,
    label: str,
) -> bytes:
    content = await upload.read(max_bytes + 1)
    if len(content) > max_bytes:
        raise ApiError(
            code,
            f"{label} is larger than the allowed limit.",
            details=[f"Limit: {max_bytes} bytes."],
        )
    if not content:
        raise ApiError(code, f"{label} is empty.")
    return content


def _parse_midi_upload(
    tab_bytes: bytes,
    filename: str | None,
    store: PracticeProjectStore,
    limits: PracticeLimits,
) -> tuple[ParsedMidi, str, str]:
    if len(tab_bytes) > limits.max_tab_bytes:
        raise ApiError("REQUEST_TOO_LARGE", details=["Tab file is too large."])
    original_filename = sanitize_filename(filename) or "tab.mid"
    if len(original_filename) > 255:
        raise ApiError(
            "VALIDATION_ERROR", details=["Tab filename must be 255 characters or fewer."]
        )
    suffix = Path(original_filename).suffix.lower()
    if suffix not in {".mid", ".midi"}:
        raise ApiError(
            "IMPORT_PARSE_ERROR",
            details=["MIDI import accepts Standard MIDI Files (.mid or .midi) only."],
        )
    source_sha256 = sha256_bytes(tab_bytes)
    temp_path = store.tmp_dir / f"tab-{uuid.uuid4().hex}{suffix}"
    try:
        temp_path.write_bytes(tab_bytes)
        parsed = parse_midi_file(
            temp_path,
            original_filename=original_filename,
            source_sha256=source_sha256,
            limits=limits,
        )
    except OSError:
        raise ApiError("STORAGE_ERROR") from None
    finally:
        temp_path.unlink(missing_ok=True)
    return parsed, original_filename, source_sha256


def _parse_gp_draft(raw: str) -> GuitarProDraft:
    try:
        payload = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        raise ApiError("VALIDATION_ERROR", details=["draft must be valid JSON."]) from None
    try:
        return GuitarProDraft.model_validate(payload)
    except ValidationError as exc:
        raise _validation_error(exc) from None


def _parse_gp_report(raw: str) -> ImportReport:
    try:
        return ImportReport.model_validate_json(raw)
    except ValidationError as exc:
        raise _validation_error(exc) from None


def _gp_preview(
    draft: GuitarProDraft,
    tab_bytes: bytes,
    filename: str | None,
    store: PracticeProjectStore,
    limits: PracticeLimits,
    *,
    active_track_id: str | None,
    encoding_override: str | None,
) -> tuple[GuitarProPreviewResponse, ImportedTab, ImportReport]:
    if len(tab_bytes) > limits.max_tab_bytes:
        raise ApiError("REQUEST_TOO_LARGE", details=["Tab file is too large."])
    original_filename = sanitize_filename(filename) or "tab.gp"
    if len(original_filename) > 255:
        raise ApiError(
            "VALIDATION_ERROR", details=["Tab filename must be 255 characters or fewer."]
        )
    suffix = Path(original_filename).suffix.lower()
    if suffix not in GP_FILE_EXTENSIONS:
        raise ApiError(
            "IMPORT_PARSE_ERROR",
            details=["Guitar Pro import accepts .gp, .gp3, .gp4, .gp5, and .gpx files."],
        )
    try:
        tab, report, source_hash, notes = preview_guitar_pro(
            draft,
            active_track_id=active_track_id or None,
            encoding_override=encoding_override or None,
            source_filename=original_filename,
            tab_bytes=tab_bytes,
            limits=limits,
        )
    except GpImportError as exc:
        details = list(exc.details)
        if exc.proposed_count is not None:
            details.append(f"Proposed count: {exc.proposed_count}")
        raise ApiError(exc.code, exc.message, details=details) from None
    except ValidationError as exc:
        raise _validation_error(exc) from None
    except ValueError as exc:
        raise ApiError("VALIDATION_ERROR", details=[str(exc)]) from None
    imported_track = next(track for track in tab.tracks if track.id == tab.activeTrackId)
    summary_tracks = [
        TrackSummary(
            id=track.id,
            name=track.name,
            sourceChannel=track.sourceChannel,
            noteCount=len(track.notes),
            unmappedCount=0,
        )
        for track in tab.tracks
    ]
    response = GuitarProPreviewResponse(
        sourceSha256=source_hash,
        originalFilename=original_filename,
        title=tab.title,
        sourceFormat=tab.sourceFormat,
        parser=tab.parser,
        parserVersion=tab.parserVersion,
        encoding=report.encoding or draft.encoding,
        tracks=summary_tracks,
        activeTrackId=tab.activeTrackId,
        tuning=imported_track.tuning,
        writtenTempoMap=tab.writtenTempoMap,
        timeSignatureMap=tab.timeSignatureMap,
        measures=tab.measures,
        noteCount=len(notes),
        sourceMeasureCount=report.sourceMeasureCount,
        repeatExpansionCount=report.repeatExpansionCount,
        repeatFallback=report.repeatFallback,
        importReport=report,
    )
    _ = store
    return response, tab, report


def _normalize_audio_upload(
    audio_bytes: bytes,
    filename: str | None,
    supplied_mime: str | None,
    store: PracticeProjectStore,
    limits: PracticeLimits,
) -> tuple[SourceAudioMetadata, bytes]:
    original_filename = sanitize_filename(filename) or "audio.wav"
    audio_format = validate_audio_filename(original_filename)
    if len(audio_bytes) > limits.max_audio_upload_bytes:
        raise ApiError(
            "AUDIO_TOO_LARGE",
            f"Audio files must be {limits.max_audio_upload_bytes} bytes or smaller.",
        )
    input_path = store.tmp_dir / f"upload-{uuid.uuid4().hex}.{audio_format}"
    output_path = store.tmp_dir / f"source-{uuid.uuid4().hex}.wav"
    try:
        input_path.write_bytes(audio_bytes)
        validate_audio_integrity(input_path)
        duration = probe_duration_seconds(input_path)
        if duration > limits.max_audio_seconds:
            raise ApiError(
                "AUDIO_TOO_LONG",
                f"Audio must be {limits.max_audio_seconds:g} seconds or shorter.",
            )
        normalize_audio(input_path, output_path)
        normalized_duration = probe_duration_seconds(output_path)
        normalized = output_path.read_bytes()
    except OSError:
        raise ApiError("STORAGE_ERROR") from None
    finally:
        input_path.unlink(missing_ok=True)
        output_path.unlink(missing_ok=True)
    if len(normalized) > limits.max_source_audio_bytes:
        raise ApiError("REQUEST_TOO_LARGE", details=["Normalized Source Audio is too large."])
    metadata = SourceAudioMetadata(
        originalFilename=original_filename[:255],
        format=audio_format,
        mimeType=default_mime_type(audio_format, supplied_mime),
        durationSec=normalized_duration,
        sampleRate=44100,
        channels=1,
        bitDepth=16,
        storedFile="source.wav",
        sizeBytes=len(normalized),
        originalSizeBytes=len(audio_bytes),
    )
    return metadata, normalized


def _parse_byte_range(range_header: str, file_size: int) -> tuple[int, int] | None:
    if not range_header.startswith("bytes="):
        return None
    spec = range_header[len("bytes=") :].strip()
    if "," in spec or "-" not in spec:
        return None
    start_text, end_text = spec.split("-", 1)
    start_text = start_text.strip()
    end_text = end_text.strip()
    if file_size <= 0:
        return None
    try:
        if start_text == "":
            suffix_length = int(end_text)
            if suffix_length <= 0:
                return None
            start = max(file_size - suffix_length, 0)
            end = file_size - 1
        else:
            start = int(start_text)
            end = file_size - 1 if end_text == "" else int(end_text)
    except ValueError:
        return None
    if start < 0 or start >= file_size or end < start:
        return None
    return start, min(end, file_size - 1)


def _stream_audio_range(path: Path, start: int, end: int) -> Iterator[bytes]:
    remaining = end - start + 1
    with path.open("rb") as audio_file:
        audio_file.seek(start)
        while remaining > 0:
            chunk = audio_file.read(min(AUDIO_CHUNK_SIZE, remaining))
            if not chunk:
                break
            remaining -= len(chunk)
            yield chunk


def _audio_response(
    path: Path,
    file_size: int,
    byte_range: tuple[int, int] | None,
) -> StreamingResponse:
    start, end = byte_range if byte_range is not None else (0, file_size - 1)
    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(max(end - start + 1, 0)),
        "Content-Disposition": 'inline; filename="source.wav"',
    }
    if byte_range is not None:
        headers["Content-Range"] = f"bytes {start}-{end}/{file_size}"
    body = _stream_audio_range(path, start, end) if file_size > 0 else iter(())
    return StreamingResponse(
        body,
        status_code=206 if byte_range is not None else 200,
        media_type="audio/wav",
        headers=headers,
    )


@router.get("/projects", response_model=list[PracticeProjectSummary])
def list_projects(request: Request) -> list[PracticeProjectSummary]:
    store = _get_store(request)
    return [store.summarize(project) for project in store.list_projects()]


@router.get("/projects/{project_id}", response_model=PracticeProject)
def get_project(project_id: str, request: Request) -> PracticeProject:
    return _get_store(request).load_project(project_id)


@router.patch("/projects/{project_id}", response_model=PracticeProject)
def rename_project(
    project_id: str,
    payload: RenamePracticeProjectRequest,
    request: Request,
) -> PracticeProject:
    return _get_store(request).rename_project(project_id, payload.name)


@router.put("/projects/{project_id}/alignment", response_model=PracticeProject)
@router.patch("/projects/{project_id}/alignment", response_model=PracticeProject)
def update_alignment(
    project_id: str,
    payload: UpdateAlignmentRequest,
    request: Request,
) -> PracticeProject:
    return _get_store(request).update_alignment(
        project_id,
        payload.expectedAnchorRevision,
        payload.alignment,
    )


@router.delete("/projects/{project_id}", status_code=204, response_class=Response)
def delete_project(project_id: str, request: Request) -> Response:
    _get_store(request).delete_project(project_id)
    return Response(status_code=204)


@router.get("/projects/{project_id}/audio")
def get_project_audio(project_id: str, request: Request) -> Response:
    store = _get_store(request)
    audio_path = store.audio_path(project_id)
    if not audio_path.is_file():
        raise ApiError("PROJECT_NOT_FOUND", "Project audio file is missing.")
    file_size = audio_path.stat().st_size
    range_header = request.headers.get("range")
    if range_header is None:
        return _audio_response(audio_path, file_size, None)
    byte_range = _parse_byte_range(range_header, file_size)
    if byte_range is None:
        return Response(
            status_code=416,
            headers={"Content-Range": f"bytes */{file_size}", "Accept-Ranges": "bytes"},
        )
    return _audio_response(audio_path, file_size, byte_range)


def _check_expected_anchor_revision(
    existing: PracticeProject,
    expected_anchor_revision: int,
) -> None:
    if expected_anchor_revision != existing.alignment.anchorRevision:
        raise ApiError(
            "ALIGNMENT_CONFLICT",
            details=[
                f"Expected anchorRevision {expected_anchor_revision}, "
                f"found {existing.alignment.anchorRevision}."
            ],
        )


@router.put("/projects/{project_id}/source-audio", response_model=PracticeProject)
async def replace_project_source_audio(
    project_id: str,
    request: Request,
    audio: Annotated[UploadFile, File()],
    expectedAnchorRevision: Annotated[int, Form(ge=0)],
    confirmed: Annotated[bool, Form()] = False,
) -> PracticeProject:
    store = _get_store(request)
    limits = _get_limits(request)
    existing = store.load_project(project_id)
    _check_expected_anchor_revision(existing, expectedAnchorRevision)
    if not confirmed:
        raise ApiError(
            "CONFIRMATION_REQUIRED",
            "Replacing Source Audio resets the Sync Map and requires explicit confirmation.",
        )
    audio_bytes = await _read_upload(
        audio,
        max_bytes=limits.max_audio_upload_bytes,
        code="AUDIO_TOO_LARGE",
        label="Audio file",
    )
    audio_metadata, source_wav = _normalize_audio_upload(
        audio_bytes, audio.filename, audio.content_type, store, limits
    )
    tab_bytes = store.read_tab_bytes(existing)
    alignment = reset_alignment_to_provisional(existing.alignment.anchorRevision + 1)
    try:
        manifest = build_manifest(
            source_wav,
            tab_bytes,
            tab_snapshot_name(existing.importedTab.originalFilename),
        )
        updated = PracticeProject.model_validate(
            existing.model_copy(
                update={
                    "sourceAudio": audio_metadata,
                    "alignment": alignment,
                    "manifest": manifest,
                    "updatedAt": next_iso_timestamp(existing.updatedAt),
                }
            ).model_dump(mode="json")
        )
    except ValidationError as exc:
        raise _validation_error(exc) from None
    return store.replace_project(
        project_id,
        updated,
        source_wav,
        tab_bytes,
        expected_anchor_revision=expectedAnchorRevision,
        expected_updated_at=existing.updatedAt,
    )


@router.put("/projects/{project_id}/tab", response_model=PracticeProject)
async def replace_project_tab(
    project_id: str,
    request: Request,
    tab: Annotated[UploadFile, File()],
    tabSha256: Annotated[str, Form()],
    expectedAnchorRevision: Annotated[int, Form(ge=0)],
    tuningId: Annotated[str | None, Form()] = None,
    confirmed: Annotated[bool, Form()] = False,
    excludedNoteIds: Annotated[str, Form()] = "[]",
    activeTrackId: Annotated[str | None, Form()] = None,
    draft: Annotated[str | None, Form()] = None,
    report: Annotated[str | None, Form()] = None,
    encoding: Annotated[str | None, Form()] = None,
) -> PracticeProject:
    store = _get_store(request)
    limits = _get_limits(request)
    existing = store.load_project(project_id)
    _check_expected_anchor_revision(existing, expectedAnchorRevision)
    tab_bytes, imported_tab, import_report, tab_name = await _validate_tab_import(
        tab,
        tab_sha256=tabSha256,
        tuning_id=tuningId,
        excluded_note_ids=excludedNoteIds,
        active_track_id=activeTrackId,
        draft=draft,
        report=report,
        encoding=encoding,
        store=store,
        limits=limits,
    )
    can_preserve = tab_alignment_is_preservable(
        existing.importedTab,
        imported_tab,
        existing.alignment,
        existing.sourceAudio.durationSec,
    )
    if not confirmed:
        message = (
            "Confirm the import review before replacing the Imported Tab."
            if can_preserve
            else (
                "Replacing the Imported Tab changes the measure grid or Written Tempo "
                "Map (or invalidates the anchor) and resets the Sync Map; explicit "
                "confirmation is required."
            )
        )
        raise ApiError("CONFIRMATION_REQUIRED", message)
    source_wav = store.read_source_wav(existing)
    alignment = (
        existing.alignment
        if can_preserve
        else reset_alignment_to_provisional(existing.alignment.anchorRevision + 1)
    )
    try:
        manifest = build_manifest(source_wav, tab_bytes, tab_name)
        updated = PracticeProject.model_validate(
            existing.model_copy(
                update={
                    "importedTab": imported_tab,
                    "importReport": import_report,
                    "alignment": alignment,
                    "manifest": manifest,
                    "updatedAt": next_iso_timestamp(existing.updatedAt),
                }
            ).model_dump(mode="json")
        )
    except ValidationError as exc:
        raise _validation_error(exc) from None
    return store.replace_project(
        project_id,
        updated,
        source_wav,
        tab_bytes,
        expected_anchor_revision=expectedAnchorRevision,
        expected_updated_at=existing.updatedAt,
    )


@router.post("/midi/preview", response_model=MidiPreviewResponse)
@router.post("/midi/validate", response_model=MidiPreviewResponse)
async def preview_midi(
    request: Request,
    tab: Annotated[UploadFile, File()],
    tuningId: Annotated[str | None, Form()] = None,
    excludedNoteIds: Annotated[str, Form()] = "[]",
    activeTrackId: Annotated[str | None, Form()] = None,
) -> MidiPreviewResponse:
    store = _get_store(request)
    limits = _get_limits(request)
    tab_bytes = await _read_upload(
        tab, max_bytes=limits.max_tab_bytes, code="REQUEST_TOO_LARGE", label="Tab file"
    )
    excluded = _parse_excluded(excludedNoteIds)
    tuning = _resolve_tuning(tuningId, required=False)
    parsed, _, _ = _parse_midi_upload(tab_bytes, tab.filename, store, limits)
    try:
        return build_preview_response(
            parsed,
            tuning=tuning,
            excluded_note_ids=excluded,
            active_track_id=activeTrackId,
        )
    except ValidationError as exc:
        raise _validation_error(exc) from None


@router.post("/guitar-pro/preview", response_model=GuitarProPreviewResponse)
async def preview_guitar_pro_route(
    request: Request,
    tab: Annotated[UploadFile, File()],
    draft: Annotated[str, Form()],
    activeTrackId: Annotated[str | None, Form()] = None,
    encoding: Annotated[str | None, Form()] = None,
) -> GuitarProPreviewResponse:
    store = _get_store(request)
    limits = _get_limits(request)
    tab_bytes = await _read_upload(
        tab, max_bytes=limits.max_tab_bytes, code="REQUEST_TOO_LARGE", label="Tab file"
    )
    parsed_draft = _parse_gp_draft(draft)
    response, _, _ = _gp_preview(
        parsed_draft,
        tab_bytes,
        tab.filename,
        store,
        limits,
        active_track_id=activeTrackId,
        encoding_override=encoding,
    )
    return response


async def _validate_tab_import(
    tab: UploadFile,
    *,
    tab_sha256: str,
    tuning_id: str | None,
    excluded_note_ids: str,
    active_track_id: str | None,
    draft: str | None,
    report: str | None,
    encoding: str | None,
    store: PracticeProjectStore,
    limits: PracticeLimits,
) -> tuple[bytes, ImportedTab, ImportReport, str]:
    tab_bytes = await _read_upload(
        tab, max_bytes=limits.max_tab_bytes, code="REQUEST_TOO_LARGE", label="Tab file"
    )
    raw_filename = sanitize_filename(tab.filename) or "tab.mid"
    suffix = Path(raw_filename).suffix.lower()
    if suffix in GP_FILE_EXTENSIONS:
        if draft is None or not draft.strip() or report is None or not report.strip():
            raise ApiError(
                "REPORT_REQUIRED",
                "A Guitar Pro import review is required before commit.",
            )
        parsed_draft = _parse_gp_draft(draft)
        _, imported_tab, computed_report = _gp_preview(
            parsed_draft,
            tab_bytes,
            tab.filename,
            store,
            limits,
            active_track_id=active_track_id,
            encoding_override=encoding,
        )
        reviewed_report = _parse_gp_report(report)
        if reviewed_report != computed_report:
            raise ApiError(
                "REPORT_REQUIRED",
                "The Guitar Pro import report is stale; review the tab again before commit.",
            )
        import_report = computed_report
        original_tab_filename = imported_tab.originalFilename
        source_sha256 = imported_tab.sourceSha256
    else:
        if tuning_id is None or not tuning_id.strip():
            raise ApiError("VALIDATION_ERROR", details=["A six-string tuning must be selected."])
        excluded = _parse_excluded(excluded_note_ids)
        tuning = _resolve_tuning(tuning_id, required=True)
        assert tuning is not None
        parsed, original_tab_filename, source_sha256 = _parse_midi_upload(
            tab_bytes, tab.filename, store, limits
        )
        try:
            mapping = build_mapping(
                parsed,
                tuning=tuning,
                excluded_note_ids=excluded,
                active_track_id=active_track_id,
            )
            imported_tab = require_committable_mapping(mapping)
            import_report = mapping.report
        except ValidationError as exc:
            raise _validation_error(exc) from None
    if not tab_sha256.strip():
        raise ApiError(
            "VALIDATION_ERROR",
            details=["tabSha256 is required to confirm the previewed tab file."],
        )
    if tab_sha256.strip().lower() != source_sha256:
        raise ApiError(
            "HASH_MISMATCH", details=["Uploaded tab does not match the previewed file hash."]
        )
    return (
        tab_bytes,
        imported_tab,
        import_report,
        tab_snapshot_name(original_tab_filename),
    )


@router.post("/projects", response_model=PracticeProject, status_code=201)
async def create_project(
    request: Request,
    name: Annotated[str, Form()],
    audio: Annotated[UploadFile, File()],
    tab: Annotated[UploadFile, File()],
    tabSha256: Annotated[str, Form()],
    tuningId: Annotated[str | None, Form()] = None,
    confirmed: Annotated[bool, Form()] = False,
    excludedNoteIds: Annotated[str, Form()] = "[]",
    activeTrackId: Annotated[str | None, Form()] = None,
    draft: Annotated[str | None, Form()] = None,
    report: Annotated[str | None, Form()] = None,
    encoding: Annotated[str | None, Form()] = None,
) -> PracticeProject:
    store = _get_store(request)
    limits = _get_limits(request)
    if not confirmed:
        raise ApiError(
            "CONFIRMATION_REQUIRED",
            "The import review must be explicitly confirmed before commit.",
        )
    trimmed_name = name.strip()
    if not 1 <= len(trimmed_name) <= 80:
        raise ApiError("VALIDATION_ERROR", details=["name must be 1-80 trimmed characters."])
    tab_bytes, imported_tab, import_report, tab_name = await _validate_tab_import(
        tab,
        tab_sha256=tabSha256,
        tuning_id=tuningId,
        excluded_note_ids=excludedNoteIds,
        active_track_id=activeTrackId,
        draft=draft,
        report=report,
        encoding=encoding,
        store=store,
        limits=limits,
    )
    audio_bytes = await _read_upload(
        audio,
        max_bytes=limits.max_audio_upload_bytes,
        code="AUDIO_TOO_LARGE",
        label="Audio file",
    )
    audio_metadata, source_wav = _normalize_audio_upload(
        audio_bytes, audio.filename, audio.content_type, store, limits
    )
    try:
        manifest = build_manifest(source_wav, tab_bytes, tab_name)
        timestamp = now_iso()
        alignment: Alignment = make_provisional_alignment()
        project = PracticeProject(
            schemaVersion=2,
            id=new_project_id(),
            name=trimmed_name,
            createdAt=timestamp,
            updatedAt=timestamp,
            sourceAudio=audio_metadata,
            importedTab=imported_tab,
            importReport=import_report,
            alignment=alignment,
            manifest=manifest,
        )
    except ValidationError as exc:
        raise _validation_error(exc) from None
    return store.create_project(project, source_wav, tab_bytes)
