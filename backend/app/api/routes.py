from __future__ import annotations

import json
import math
from datetime import UTC, datetime, timedelta
from functools import partial
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Body, File, Form, Request, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import ValidationError

from app import __version__
from app.errors import ApiError, validation_details
from app.models.diagnostics import AnalysisDiagnostics
from app.models.project import (
    DEFAULT_QUANTIZATION,
    DEFAULT_TIME_SIGNATURE,
    AnalysisOverrides,
    AnalysisSettings,
    AudioMetadata,
    HealthResponse,
    Note,
    NoteCreate,
    NoteUpdate,
    Project,
    ProjectSummary,
    ProjectUpdate,
    QuantizationSettings,
    Tempo,
    TimeSignature,
    Tuning,
)
from app.services.analysis import AnalysisDiagnosticsMetrics, analyze_transcription
from app.services.analysis_pipeline import AnalysisPipelineConfig
from app.services.audio import (
    MAX_DURATION_SECONDS,
    MAX_UPLOAD_BYTES,
    default_mime_type,
    ffmpeg_available,
    normalize_audio,
    probe_duration_seconds,
    sanitize_filename,
    validate_audio_filename,
    validate_duration,
)
from app.services.bends import adjust_bend_for_duration
from app.services.export import (
    export_ascii_tab,
    export_filename,
    export_midi,
    export_musicxml,
    export_project_json,
)
from app.services.measures import derive_measures
from app.services.notes import (
    change_project_tuning,
    new_note_id,
    rebuild_project_notes,
    reevaluate_low_confidence_flags,
    resolve_requested_position,
    snap_edit_timing,
    sounding_pitch,
)
from app.services.tempo import TempoDetector
from app.services.transcription import Transcriber
from app.services.transcription_runtime import detect_transcription_runtime
from app.services.tunings import BUILTIN_TUNING_IDS, builtin_tuning, default_tuning
from app.storage.projects import AnalysisDiagnosticsWriteError, ProjectStore

router = APIRouter(prefix="/api")


def _format_utc_iso(value: datetime) -> str:
    return value.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _utc_now_iso() -> str:
    return _format_utc_iso(datetime.now(UTC))


def _next_updated_at(previous: str) -> str:
    now = datetime.now(UTC)
    try:
        previous_time = datetime.fromisoformat(previous.replace("Z", "+00:00"))
    except ValueError:
        previous_time = None
    if previous_time is not None and now <= previous_time:
        now = previous_time + timedelta(milliseconds=1)
    return _format_utc_iso(now)


def _build_analysis_diagnostics(
    metrics: AnalysisDiagnosticsMetrics,
    pipeline_config: AnalysisPipelineConfig,
    generated_at: str,
) -> AnalysisDiagnostics:
    return AnalysisDiagnostics(
        generatedAt=generated_at,
        config=pipeline_config,
        counts=metrics.counts,
        gridSelection=metrics.grid_selection,
    )


def _validation_error(details: list[str]) -> ApiError:
    return ApiError("VALIDATION_ERROR", details=details)


def _format_pydantic_error(error: ValidationError, field_name: str) -> list[str]:
    return validation_details(list(error.errors()), prefix=field_name) or [
        f"{field_name}: Invalid value."
    ]


def _validate_model(model: type[Any], data: Any, field_name: str) -> Any:
    try:
        return model.model_validate(data)
    except ValidationError as exc:
        raise _validation_error(_format_pydantic_error(exc, field_name)) from None


def _parse_json(raw: str, field_name: str) -> Any:
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        raise _validation_error([f"{field_name}: must be valid JSON."]) from None


def _parse_json_object(raw: str, field_name: str) -> dict[str, Any]:
    parsed = _parse_json(raw, field_name)
    if not isinstance(parsed, dict):
        raise _validation_error([f"{field_name}: must be a JSON object."])
    return parsed


def _clean_title(title: str) -> str:
    trimmed = title.strip()
    if not 1 <= len(trimmed) <= 80:
        raise _validation_error(["title: must be 1-80 trimmed characters."])
    return trimmed


def _resolve_title(title: str | None, original_filename: str) -> str:
    if title is None:
        stem = Path(original_filename).stem.strip()
        candidate = (stem or "Untitled")[:80].strip()
        if not candidate:
            candidate = "Untitled"
        return candidate
    return _clean_title(title)


def _resolve_builtin_tuning_id(tuning_id: Any, field_name: str) -> Tuning:
    if not isinstance(tuning_id, str):
        raise _validation_error([f"{field_name}: must be a built-in tuning id."])
    builtin = builtin_tuning(tuning_id)
    if builtin is None:
        raise _validation_error([f"{field_name}: must be one of {', '.join(BUILTIN_TUNING_IDS)}."])
    return builtin


def _resolve_tuning(raw: str | None) -> Tuning:
    if raw is None or raw.strip() == "":
        return default_tuning()
    parsed = _parse_json_object(raw, "tuning")
    if "tuningId" in parsed:
        if set(parsed) != {"tuningId"}:
            raise _validation_error(["tuning: use either tuningId or a tuning object."])
        return _resolve_builtin_tuning_id(parsed["tuningId"], "tuning.tuningId")

    return _validate_tuning_object(parsed)


def _validate_tuning_object(parsed: dict[str, Any], *, allow_builtin: bool = True) -> Tuning:
    if "id" not in parsed:
        raise _validation_error(["tuning.id: is required."])
    tuning_id = parsed["id"]
    if not isinstance(tuning_id, str):
        raise _validation_error(["tuning.id: must be a string."])

    if tuning_id in BUILTIN_TUNING_IDS:
        if not allow_builtin:
            raise _validation_error(["tuning.id: must be 'custom'."])
        canonical = builtin_tuning(tuning_id)
        assert canonical is not None
        if set(parsed) == {"id"}:
            return canonical
        if "strings" in parsed or "name" in parsed:
            validated = _validate_model(Tuning, parsed, "tuning")
            if validated.model_dump() != canonical.model_dump():
                raise _validation_error(
                    [f"tuning: built-in tuning '{tuning_id}' has fixed name and strings."]
                )
            return canonical
        raise _validation_error(["tuning: contains unknown fields."])

    if tuning_id != "custom":
        raise _validation_error(
            [f"tuning.id: must be 'custom' or one of {', '.join(BUILTIN_TUNING_IDS)}."]
        )

    required_keys = {"id", "name", "strings"}
    if set(parsed) != required_keys:
        raise _validation_error(["tuning: custom tuning requires id, name, and strings."])
    validated = _validate_model(Tuning, parsed, "tuning")
    ordered_strings = sorted(validated.strings, key=lambda entry: entry.string, reverse=True)
    return Tuning(id="custom", name=validated.name, strings=ordered_strings)


def _resolve_tuning_switch(payload: Any) -> Tuning:
    if not isinstance(payload, dict):
        raise _validation_error(["body: must be a JSON object."])
    keys = set(payload)
    if "tuningId" in keys and "tuning" in keys:
        raise _validation_error(["body: provide either tuningId or tuning, not both."])
    if keys == {"tuningId"}:
        return _resolve_builtin_tuning_id(payload["tuningId"], "tuningId")
    if keys == {"tuning"}:
        tuning_object = payload["tuning"]
        if not isinstance(tuning_object, dict):
            raise _validation_error(["tuning: must be an object."])
        return _validate_tuning_object(tuning_object, allow_builtin=False)
    if "tuningId" in keys:
        raise _validation_error(["body: tuningId cannot be combined with other fields."])
    if "tuning" in keys:
        raise _validation_error(["body: tuning cannot be combined with other fields."])
    raise _validation_error(["body: provide either tuningId or tuning."])


def _validate_tempo_value(parsed: Any) -> Tempo:
    if isinstance(parsed, dict):
        if set(parsed) - {"bpm", "source"}:
            raise _validation_error(["tempo: contains unknown fields."])
        if "bpm" not in parsed:
            raise _validation_error(["tempo.bpm: is required."])
        if parsed.get("source") is not None and parsed["source"] != "manual":
            raise _validation_error(["tempo.source: manual override must use source 'manual'."])
        bpm_value = parsed["bpm"]
    else:
        bpm_value = parsed

    if isinstance(bpm_value, bool) or not isinstance(bpm_value, (int, float)):
        raise _validation_error(["tempo.bpm: must be a number greater than 0."])
    bpm = float(bpm_value)
    if not math.isfinite(bpm) or bpm <= 0:
        raise _validation_error(["tempo.bpm: must be a number greater than 0."])
    return Tempo(bpm=bpm, source="manual", confidence=None)


def _resolve_tempo(raw: str | None) -> Tempo | None:
    if raw is None or raw.strip() == "":
        return None
    return _validate_tempo_value(_parse_json(raw, "tempo"))


def _validate_time_signature_value(parsed: Any) -> TimeSignature:
    if not isinstance(parsed, dict):
        raise _validation_error(["timeSignature: must be an object."])
    if set(parsed) - {"numerator", "denominator"}:
        raise _validation_error(["timeSignature: contains unknown fields."])
    return _validate_model(TimeSignature, parsed, "timeSignature")


def _resolve_time_signature(raw: str | None) -> TimeSignature:
    if raw is None or raw.strip() == "":
        return DEFAULT_TIME_SIGNATURE.model_copy()
    parsed = _parse_json_object(raw, "timeSignature")
    merged = {**DEFAULT_TIME_SIGNATURE.model_dump(), **parsed}
    return _validate_time_signature_value(merged)


def _validate_quantization_value(parsed: Any) -> QuantizationSettings:
    if not isinstance(parsed, dict):
        raise _validation_error(["quantization: must be an object."])
    if set(parsed) - {"enabled", "grid"}:
        raise _validation_error(["quantization: contains unknown fields."])
    missing = [field for field in ("enabled", "grid") if field not in parsed]
    if missing:
        raise _validation_error([f"quantization.{field}: Field required" for field in missing])
    return _validate_model(QuantizationSettings, parsed, "quantization")


def _resolve_quantization(raw: str | None) -> QuantizationSettings:
    if raw is None or raw.strip() == "":
        return DEFAULT_QUANTIZATION.model_copy()
    parsed = _parse_json_object(raw, "quantization")
    merged = {**DEFAULT_QUANTIZATION.model_dump(), **parsed}
    return _validate_quantization_value(merged)


def _resolve_analysis(raw: str | None) -> AnalysisSettings:
    if raw is None or raw.strip() == "":
        return AnalysisSettings()
    parsed = _parse_json_object(raw, "analysis")
    overrides = _validate_model(AnalysisOverrides, parsed, "analysis")
    merged = overrides.model_dump(exclude_none=True)
    return _validate_model(AnalysisSettings, merged, "analysis")


ANALYSIS_FIELDS = tuple(field for field in AnalysisSettings.model_fields if field != "modelVersion")


def _validate_analysis_update(parsed: Any, current: AnalysisSettings) -> AnalysisSettings:
    if not isinstance(parsed, dict):
        raise _validation_error(["analysis: must be an object."])
    if set(parsed) - set(ANALYSIS_FIELDS):
        raise _validation_error(["analysis: contains unknown fields."])
    merged = current.model_dump(exclude={"modelVersion"})
    merged.update(parsed)
    return _validate_model(AnalysisSettings, merged, "analysis")


def _validate_analyze_payload(
    payload: Any,
    current_analysis: AnalysisSettings,
) -> tuple[AnalysisSettings, Tempo | None]:
    if payload is None:
        return current_analysis, None
    if not isinstance(payload, dict):
        raise _validation_error(["body: must be a JSON object."])
    if set(payload) - {"analysis", "tempo"}:
        raise _validation_error(["body: contains unknown fields."])

    analysis = current_analysis
    if "analysis" in payload:
        analysis = _validate_analysis_update(payload["analysis"], current_analysis)

    tempo: Tempo | None = None
    if "tempo" in payload:
        if payload["tempo"] is None:
            raise _validation_error(["tempo: must not be null."])
        tempo = _validate_tempo_value(payload["tempo"])
    return analysis, tempo


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        ffmpeg=ffmpeg_available(),
        transcriptionRuntime=detect_transcription_runtime(),
        version=__version__,
    )


@router.get("/projects", response_model=list[ProjectSummary])
def list_projects(request: Request) -> list[ProjectSummary]:
    store: ProjectStore = request.app.state.store
    return [store.summarize(project) for project in store.list_projects()]


@router.get("/projects/{project_id}", response_model=Project)
def get_project(project_id: str, request: Request) -> Project:
    store: ProjectStore = request.app.state.store
    return store.load_project(project_id)


@router.get(
    "/projects/{project_id}/analysis-diagnostics",
    response_model=AnalysisDiagnostics,
)
def get_analysis_diagnostics(project_id: str, request: Request) -> AnalysisDiagnostics:
    store: ProjectStore = request.app.state.store
    return store.load_diagnostics(project_id)


EXPORT_FORMATS = ("mid", "musicxml", "ascii", "json")
EXPORT_SPECS = {
    "mid": (export_midi, "audio/midi", "mid"),
    "musicxml": (export_musicxml, "application/vnd.recordare.musicxml+xml", "musicxml"),
    "ascii": (export_ascii_tab, "text/plain; charset=utf-8", "txt"),
    "json": (export_project_json, "application/json", "json"),
}


@router.get("/projects/{project_id}/export")
def export_project(
    project_id: str,
    request: Request,
    format: str | None = None,
) -> Response:
    store: ProjectStore = request.app.state.store
    project = store.load_project(project_id)
    spec = EXPORT_SPECS.get(format) if format is not None else None
    if spec is None:
        raise _validation_error([f"format: must be one of {', '.join(EXPORT_FORMATS)}."])

    exporter, media_type, extension = spec
    content = exporter(project)
    filename = export_filename(project.title, extension)
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


AUDIO_CHUNK_SIZE = 64 * 1024


def _parse_byte_range(range_header: str, file_size: int) -> tuple[int, int] | None:
    """Parse a single HTTP byte range. Returns inclusive (start, end), or None if invalid."""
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


def _stream_audio_range(path: Path, start: int, end: int):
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
    file_name: str,
    file_size: int,
    byte_range: tuple[int, int] | None,
) -> StreamingResponse:
    start, end = byte_range if byte_range is not None else (0, file_size - 1)
    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(max(end - start + 1, 0)),
        "Content-Disposition": f'inline; filename="{file_name}"',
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


@router.get("/projects/{project_id}/audio")
def get_project_audio(project_id: str, request: Request) -> Response:
    store: ProjectStore = request.app.state.store
    project = store.load_project(project_id)
    audio_path = store.audio_path(project_id, project.audio.storedFile)
    if not audio_path.is_file():
        raise ApiError("PROJECT_NOT_FOUND", "Project audio file is missing.")
    file_size = audio_path.stat().st_size
    range_header = request.headers.get("range")
    if range_header is None:
        return _audio_response(audio_path, project.audio.storedFile, file_size, None)
    byte_range = _parse_byte_range(range_header, file_size)
    if byte_range is None:
        return Response(
            status_code=416,
            headers={"Content-Range": f"bytes */{file_size}", "Accept-Ranges": "bytes"},
        )
    return _audio_response(audio_path, project.audio.storedFile, file_size, byte_range)


def _validate_restore_notes(notes: list[Note], tuning: Tuning) -> None:
    seen_ids: set[str] = set()
    details: list[str] = []
    for index, note in enumerate(notes):
        if note.id in seen_ids:
            details.append(f"notes.{index}.id: duplicate note id '{note.id}'.")
        seen_ids.add(note.id)
        position = note.position
        if position is not None and position.locked:
            sounded = sounding_pitch(tuning, position.string, position.fret)
            if not 0 <= sounded <= 127 or sounded != note.pitch:
                details.append(
                    f"notes.{index}.position: locked position sounds MIDI pitch {sounded} "
                    f"but note pitch is {note.pitch}."
                )
    if details:
        raise _validation_error(details)


def _strip_derived_project_fields(payload: dict[str, Any]) -> dict[str, Any]:
    normalized = dict(payload)
    normalized["measures"] = []
    raw_notes = normalized.get("notes")
    if isinstance(raw_notes, list):
        normalized["notes"] = [
            {**note, "flags": []} if isinstance(note, dict) else note for note in raw_notes
        ]
    return normalized


@router.put("/projects/{project_id}", response_model=Project)
def replace_project(
    project_id: str,
    request: Request,
    payload: Annotated[Any | None, Body()] = None,
) -> Project:
    store: ProjectStore = request.app.state.store
    stored = store.load_project(project_id)
    if not isinstance(payload, dict):
        raise _validation_error(["body: must be a JSON object."])
    candidate = _validate_model(Project, _strip_derived_project_fields(payload), "")
    if candidate.id != project_id:
        raise _validation_error(["id: must match the path project id."])
    if candidate.createdAt != stored.createdAt:
        raise _validation_error(["createdAt: must match the stored project."])
    if candidate.audio != stored.audio:
        raise _validation_error(["audio: must match the stored project audio."])
    tuning = _validate_tuning_object(candidate.tuning.model_dump())
    _validate_restore_notes(candidate.notes, tuning)
    prepared = candidate.model_copy(
        update={
            "id": stored.id,
            "createdAt": stored.createdAt,
            "audio": stored.audio,
            "tuning": tuning,
            "updatedAt": _next_updated_at(stored.updatedAt),
        }
    )
    pipeline_config = request.app.state.pipeline_config
    updated = rebuild_project_notes(
        prepared,
        candidate.notes,
        prepared.updatedAt,
        pipeline_config.solver,
    )
    store.save_project(updated)
    return updated


@router.patch("/projects/{project_id}", response_model=Project)
def update_project(project_id: str, payload: ProjectUpdate, request: Request) -> Project:
    store: ProjectStore = request.app.state.store
    pipeline_config = request.app.state.pipeline_config
    project = store.load_project(project_id)
    provided = payload.model_fields_set
    if not provided:
        raise _validation_error(["body: provide at least one project field."])

    updates: dict[str, Any] = {}
    if "title" in provided:
        if payload.title is None:
            raise _validation_error(["title: is required."])
        updates["title"] = _clean_title(payload.title)
    if "tempo" in provided:
        if payload.tempo is None:
            raise _validation_error(["tempo: must not be null."])
        updates["tempo"] = _validate_tempo_value(payload.tempo)
    if "timeSignature" in provided:
        if payload.timeSignature is None:
            raise _validation_error(["timeSignature: must not be null."])
        resolved_time_signature = _validate_time_signature_value(payload.timeSignature)
        updates["timeSignature"] = resolved_time_signature
        updates["measures"] = derive_measures(project.notes, resolved_time_signature)
    if "quantization" in provided:
        if payload.quantization is None:
            raise _validation_error(["quantization: must not be null."])
        updates["quantization"] = _validate_quantization_value(payload.quantization)
    if "analysis" in provided:
        if payload.analysis is None:
            raise _validation_error(["analysis: must be an object."])
        resolved_analysis = _validate_analysis_update(payload.analysis, project.analysis)
        updates["analysis"] = resolved_analysis

    updated_at = _next_updated_at(project.updatedAt)
    updates["updatedAt"] = updated_at
    if (
        "analysis" in provided
        and resolved_analysis.lowConfidenceThreshold != project.analysis.lowConfidenceThreshold
    ):
        updates["notes"] = reevaluate_low_confidence_flags(
            project.notes,
            resolved_analysis.lowConfidenceThreshold,
        )
    updated = project.model_copy(update=updates)
    if "tempo" in provided:
        updated = rebuild_project_notes(
            updated,
            updated.notes,
            updated_at,
            pipeline_config.solver,
        )
    store.save_project(updated)
    return updated


@router.post("/projects/{project_id}/analyze", response_model=Project)
async def analyze_project(
    project_id: str,
    request: Request,
    payload: Annotated[Any | None, Body()] = None,
) -> Project:
    store: ProjectStore = request.app.state.store
    project = store.load_project(project_id)
    analysis, tempo_override = _validate_analyze_payload(payload, project.analysis)
    source_path = store.audio_path(project.id, project.audio.storedFile)
    tempo_detector: TempoDetector = request.app.state.tempo_detector
    transcriber: Transcriber = request.app.state.transcriber
    pipeline_config = request.app.state.pipeline_config

    try:
        if tempo_override is not None:
            resolved_tempo = tempo_override
        elif project.tempo.source == "manual":
            resolved_tempo = project.tempo
        else:
            resolved_tempo = await run_in_threadpool(tempo_detector, source_path)
        analysis_call = partial(
            analyze_transcription,
            source_path,
            transcriber,
            analysis,
            resolved_tempo,
            project.tuning,
            project.timeSignature,
            project.quantization,
            pipeline_config,
            include_diagnostics=True,
        )
        notes, measures, resolved_quantization, metrics = await run_in_threadpool(analysis_call)
    except Exception:
        raise ApiError("ANALYSIS_FAILED") from None

    updated_at = _next_updated_at(project.updatedAt)
    updated = project.model_copy(
        update={
            "analysis": analysis,
            "tempo": resolved_tempo,
            "quantization": resolved_quantization,
            "notes": notes,
            "measures": measures,
            "updatedAt": updated_at,
        }
    )
    try:
        diagnostics = _build_analysis_diagnostics(metrics, pipeline_config, updated_at)
        store.save_project(updated, diagnostics)
    except Exception:
        raise ApiError("ANALYSIS_FAILED") from None
    return updated


@router.post("/projects/{project_id}/tuning", response_model=Project)
def update_project_tuning(
    project_id: str,
    request: Request,
    payload: Annotated[Any, Body()],
) -> Project:
    store: ProjectStore = request.app.state.store
    project = store.load_project(project_id)
    solver_config = request.app.state.pipeline_config.solver
    resolved_tuning = _resolve_tuning_switch(payload)
    updated = change_project_tuning(
        project,
        resolved_tuning,
        _next_updated_at(project.updatedAt),
        solver_config,
    )
    store.save_project(updated)
    return updated


@router.post("/projects/{project_id}/quantize", response_model=Project)
def quantize_project(
    project_id: str,
    request: Request,
    payload: Annotated[Any, Body()],
) -> Project:
    store: ProjectStore = request.app.state.store
    project = store.load_project(project_id)
    pipeline_config = request.app.state.pipeline_config
    settings = _validate_quantization_value(payload)
    updated_at = _next_updated_at(project.updatedAt)
    with_settings = project.model_copy(update={"quantization": settings})
    if not settings.enabled:
        updated = with_settings.model_copy(update={"updatedAt": updated_at})
        store.save_project(updated)
        return updated
    snapped_notes = []
    for note in project.notes:
        start_beat, duration_beats = snap_edit_timing(note.startBeat, note.durationBeats, settings)
        snapped_notes.append(
            note.model_copy(
                update={
                    "startBeat": start_beat,
                    "durationBeats": duration_beats,
                    "bend": adjust_bend_for_duration(
                        note.bend,
                        note.durationBeats,
                        duration_beats,
                    ),
                }
            )
        )
    updated = rebuild_project_notes(
        with_settings,
        snapped_notes,
        updated_at,
        pipeline_config.solver,
    )
    store.save_project(updated)
    return updated


@router.delete("/projects/{project_id}", status_code=204, response_class=Response)
def delete_project(project_id: str, request: Request) -> Response:
    store: ProjectStore = request.app.state.store
    store.delete_project(project_id)
    return Response(status_code=204)


@router.post("/projects/{project_id}/notes", response_model=Project)
def create_note(project_id: str, payload: NoteCreate, request: Request) -> Project:
    store: ProjectStore = request.app.state.store
    project = store.load_project(project_id)
    solver_config = request.app.state.pipeline_config.solver
    start_beat, duration_beats = snap_edit_timing(
        payload.startBeat,
        payload.durationBeats,
        project.quantization,
    )
    note = Note(
        id=new_note_id(),
        pitch=payload.pitch,
        startBeat=start_beat,
        durationBeats=duration_beats,
        velocity=payload.velocity,
        confidence=None,
        source="user",
        reviewStatus="unreviewed",
        editedByUser=True,
    )
    if payload.position is not None:
        sounding_pitch, position = resolve_requested_position(project.tuning, payload.position)
        note = note.model_copy(update={"pitch": sounding_pitch, "position": position})
    updated = rebuild_project_notes(
        project,
        [*project.notes, note],
        _next_updated_at(project.updatedAt),
        solver_config,
    )
    store.save_project(updated)
    return updated


@router.patch("/projects/{project_id}/notes/{note_id}", response_model=Project)
def update_note(
    project_id: str,
    note_id: str,
    payload: NoteUpdate,
    request: Request,
) -> Project:
    store: ProjectStore = request.app.state.store
    project = store.load_project(project_id)
    solver_config = request.app.state.pipeline_config.solver
    note = next((candidate for candidate in project.notes if candidate.id == note_id), None)
    if note is None:
        raise ApiError("NOTE_NOT_FOUND")

    provided = payload.model_fields_set
    if not provided:
        raise _validation_error(["body: provide at least one note field."])
    null_fields = sorted(field for field in provided if getattr(payload, field) is None)
    if null_fields:
        raise _validation_error([f"{field}: must not be null." for field in null_fields])

    updates: dict[str, Any] = {}
    if "reviewStatus" in provided:
        updates["reviewStatus"] = payload.reviewStatus

    content_fields = {"pitch", "startBeat", "durationBeats", "velocity", "position"}
    if provided & content_fields:
        updates["editedByUser"] = True
        if "velocity" in provided:
            updates["velocity"] = payload.velocity
        if "position" in provided:
            requested_position = payload.position
            assert requested_position is not None
            sounding_pitch, position = resolve_requested_position(
                project.tuning,
                requested_position,
            )
            updates["pitch"] = sounding_pitch
            updates["position"] = position
        elif "pitch" in provided:
            updates["pitch"] = payload.pitch
            updates["position"] = None
        if "startBeat" in provided or "durationBeats" in provided:
            start_beat = payload.startBeat if "startBeat" in provided else note.startBeat
            duration_beats = (
                payload.durationBeats if "durationBeats" in provided else note.durationBeats
            )
            assert start_beat is not None and duration_beats is not None
            snapped_start, snapped_duration = snap_edit_timing(
                start_beat,
                duration_beats,
                project.quantization,
            )
            updates["startBeat"] = snapped_start
            updates["durationBeats"] = snapped_duration
            updates["bend"] = adjust_bend_for_duration(
                note.bend,
                note.durationBeats,
                snapped_duration,
            )

    updated_note = note.model_copy(update=updates)
    notes = [updated_note if candidate.id == note_id else candidate for candidate in project.notes]
    updated = rebuild_project_notes(
        project,
        notes,
        _next_updated_at(project.updatedAt),
        solver_config,
    )
    store.save_project(updated)
    return updated


@router.delete("/projects/{project_id}/notes/{note_id}", response_model=Project)
def delete_note(project_id: str, note_id: str, request: Request) -> Project:
    store: ProjectStore = request.app.state.store
    project = store.load_project(project_id)
    solver_config = request.app.state.pipeline_config.solver
    if not any(candidate.id == note_id for candidate in project.notes):
        raise ApiError("NOTE_NOT_FOUND")
    remaining_notes = [candidate for candidate in project.notes if candidate.id != note_id]
    updated = rebuild_project_notes(
        project,
        remaining_notes,
        _next_updated_at(project.updatedAt),
        solver_config,
    )
    store.save_project(updated)
    return updated


@router.post("/projects", response_model=Project, status_code=201)
async def create_project(
    request: Request,
    audio: Annotated[UploadFile, File()],
    title: Annotated[str | None, Form()] = None,
    tuning: Annotated[str | None, Form()] = None,
    tempo: Annotated[str | None, Form()] = None,
    time_signature: Annotated[str | None, Form(alias="timeSignature")] = None,
    quantization: Annotated[str | None, Form()] = None,
    analysis: Annotated[str | None, Form()] = None,
) -> Project:
    original_filename = sanitize_filename(audio.filename)
    audio_format = validate_audio_filename(original_filename)
    resolved_title = _resolve_title(title, original_filename)
    resolved_tuning = _resolve_tuning(tuning)
    manual_tempo = _resolve_tempo(tempo)
    resolved_time_signature = _resolve_time_signature(time_signature)
    resolved_quantization = _resolve_quantization(quantization)
    resolved_analysis = _resolve_analysis(analysis)

    store: ProjectStore = request.app.state.store
    tempo_detector: TempoDetector = request.app.state.tempo_detector
    transcriber: Transcriber = request.app.state.transcriber
    pipeline_config = request.app.state.pipeline_config
    project_id = ProjectStore.new_project_id()
    upload_path = store.temp_upload_path()
    try:
        total_bytes = 0
        with upload_path.open("wb") as destination:
            while True:
                chunk = await audio.read(1024 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_UPLOAD_BYTES:
                    raise ApiError("AUDIO_TOO_LARGE")
                destination.write(chunk)
        if total_bytes == 0:
            raise ApiError("INVALID_AUDIO")

        await run_in_threadpool(validate_duration, upload_path)

        with store.staging_directory(project_id) as staging:
            normalized_path = staging / "source.wav"
            try:
                await run_in_threadpool(normalize_audio, upload_path, normalized_path)
                normalized_duration = await run_in_threadpool(
                    probe_duration_seconds, normalized_path
                )
            except ApiError:
                raise
            except Exception:
                raise ApiError("ANALYSIS_FAILED") from None
            if normalized_duration > MAX_DURATION_SECONDS:
                raise ApiError("AUDIO_TOO_LONG")
            rounded_duration = round(normalized_duration, 3)
            if rounded_duration <= 0:
                raise ApiError("INVALID_AUDIO")

            if manual_tempo is not None:
                resolved_tempo = manual_tempo
            else:
                try:
                    resolved_tempo = await run_in_threadpool(tempo_detector, normalized_path)
                except Exception:
                    raise ApiError("ANALYSIS_FAILED") from None

            analysis_call = partial(
                analyze_transcription,
                normalized_path,
                transcriber,
                resolved_analysis,
                resolved_tempo,
                resolved_tuning,
                resolved_time_signature,
                resolved_quantization,
                pipeline_config,
                include_diagnostics=True,
            )
            try:
                notes, measures, resolved_quantization, metrics = await run_in_threadpool(
                    analysis_call
                )
            except Exception:
                raise ApiError("ANALYSIS_FAILED") from None

            timestamp = _utc_now_iso()
            project = Project(
                id=project_id,
                title=resolved_title,
                createdAt=timestamp,
                updatedAt=timestamp,
                audio=AudioMetadata(
                    originalFilename=original_filename,
                    mimeType=default_mime_type(audio_format, audio.content_type),
                    durationSec=rounded_duration,
                    sampleRate=44100,
                    channels=1,
                    storedFile="source.wav",
                ),
                tempo=resolved_tempo,
                timeSignature=resolved_time_signature,
                tuning=resolved_tuning,
                quantization=resolved_quantization,
                analysis=resolved_analysis,
                measures=measures,
                notes=notes,
            )
            diagnostics = _build_analysis_diagnostics(metrics, pipeline_config, timestamp)
            try:
                store.finalize_project(project, staging, diagnostics)
            except AnalysisDiagnosticsWriteError:
                raise ApiError("ANALYSIS_FAILED") from None
            except Exception:
                raise ApiError("INTERNAL_ERROR") from None
        return project
    finally:
        upload_path.unlink(missing_ok=True)
        await audio.close()
