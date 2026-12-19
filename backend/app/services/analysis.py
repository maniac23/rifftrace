from __future__ import annotations

import inspect
from dataclasses import dataclass
from pathlib import Path

from app.models.diagnostics import AnalysisCounts, FlagCounts, GridSelectionDiagnostics
from app.models.project import (
    AnalysisSettings,
    FlagType,
    Measure,
    Note,
    QuantizationSettings,
    Tempo,
    TimeSignature,
    Tuning,
)
from app.services.analysis_pipeline import DEFAULT_PIPELINE_CONFIG, AnalysisPipelineConfig
from app.services.derivation import derive_arrangement
from app.services.quantization import apply_grid_selection_with_diagnostics
from app.services.transcription import (
    TranscribedNote,
    Transcriber,
    TranscriptionResult,
    apply_confidence_gate,
    merge_legato_vibrato,
    notes_from_events,
    refine_onsets,
    suppress_harmonic_phantoms,
)

_FLAG_TYPES: tuple[FlagType, ...] = ("low-confidence", "out-of-range", "string-overlap")


@dataclass(frozen=True)
class AnalysisDiagnosticsMetrics:
    counts: AnalysisCounts
    grid_selection: GridSelectionDiagnostics


@dataclass(frozen=True)
class PipelineTraceStage:
    stage: str
    notes: tuple[TranscribedNote | Note, ...]

    def __post_init__(self) -> None:
        if not self.stage:
            raise ValueError("pipeline trace stage must not be empty")


def _flag_counts(notes: list[Note]) -> FlagCounts:
    totals = dict.fromkeys(_FLAG_TYPES, 0)
    for note in notes:
        for flag in note.flags:
            totals[flag] += 1
    return FlagCounts(
        low_confidence=totals["low-confidence"],
        out_of_range=totals["out-of-range"],
        string_overlap=totals["string-overlap"],
    )


def _call_transcriber(
    transcriber: Transcriber,
    wav_path: Path,
    analysis: AnalysisSettings,
    pipeline_config: AnalysisPipelineConfig,
) -> list[TranscribedNote] | TranscriptionResult:
    try:
        signature = inspect.signature(transcriber)
    except (TypeError, ValueError):
        return transcriber(wav_path, analysis, pipeline_config)

    parameters = list(signature.parameters.values())
    if any(parameter.kind is inspect.Parameter.VAR_POSITIONAL for parameter in parameters):
        return transcriber(wav_path, analysis, pipeline_config)
    positional = [
        parameter
        for parameter in parameters
        if parameter.kind
        in (inspect.Parameter.POSITIONAL_ONLY, inspect.Parameter.POSITIONAL_OR_KEYWORD)
    ]
    if len(positional) >= 3:
        return transcriber(wav_path, analysis, pipeline_config)
    for keyword_name in ("pipeline_config", "config"):
        parameter = signature.parameters.get(keyword_name)
        if parameter is not None and parameter.kind is inspect.Parameter.KEYWORD_ONLY:
            return transcriber(wav_path, analysis, **{keyword_name: pipeline_config})
    return transcriber(wav_path, analysis)


def analyze_transcription(
    wav_path: Path,
    transcriber: Transcriber,
    analysis: AnalysisSettings,
    tempo: Tempo,
    tuning: Tuning,
    time_signature: TimeSignature,
    quantization: QuantizationSettings,
    pipeline_config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
    *,
    include_diagnostics: bool = False,
    trace_stages: list[PipelineTraceStage] | None = None,
) -> (
    tuple[list[Note], list[Measure], QuantizationSettings]
    | tuple[list[Note], list[Measure], QuantizationSettings, AnalysisDiagnosticsMetrics]
):
    transcription = _call_transcriber(transcriber, wav_path, analysis, pipeline_config)
    if isinstance(transcription, TranscriptionResult):
        events = list(transcription.notes)
        onset_peaks = transcription.onset_peaks
    else:
        events = list(transcription)
        onset_peaks = ()
    raw_detected = len(events)
    if trace_stages is not None:
        trace_stages.append(PipelineTraceStage(stage="raw_decoded", notes=tuple(events)))
    events = refine_onsets(events, onset_peaks, pipeline_config.onsetRefinement)
    after_onset_refinement = len(events)
    if trace_stages is not None:
        trace_stages.append(PipelineTraceStage(stage="after_onset_refinement", notes=tuple(events)))
    suppressed = suppress_harmonic_phantoms(events, pipeline_config.harmonicSuppression)
    harmonics_suppressed = len(events) - len(suppressed)
    if trace_stages is not None:
        trace_stages.append(
            PipelineTraceStage(stage="after_harmonic_suppression", notes=tuple(suppressed))
        )
    merged = merge_legato_vibrato(
        suppressed,
        pipeline_config.merging,
        onset_peaks=onset_peaks,
    )
    merged_notes = len(suppressed) - len(merged)
    if trace_stages is not None:
        trace_stages.append(PipelineTraceStage(stage="after_merging", notes=tuple(merged)))
    gated = apply_confidence_gate(merged, pipeline_config.confidenceGate)
    gate_removed = len(merged) - len(gated)
    if trace_stages is not None:
        trace_stages.append(PipelineTraceStage(stage="after_confidence_gate", notes=tuple(gated)))
    notes = notes_from_events(gated, tempo_bpm=tempo.bpm, onset_peaks=onset_peaks)
    final_detected_notes = len(notes)
    if trace_stages is not None:
        trace_stages.append(PipelineTraceStage(stage="after_normalization", notes=tuple(notes)))
    selected_quantization, grid_selection = apply_grid_selection_with_diagnostics(
        quantization,
        notes,
        tempo_bpm=tempo.bpm,
        strum_window_seconds=pipeline_config.solver.onsetWindowMs / 1000.0,
        grid_config=pipeline_config.gridSelection,
    )
    durations_before_solver = [note.durationBeats for note in notes]
    notes, measures = derive_arrangement(
        notes,
        tuning,
        analysis.lowConfidenceThreshold,
        time_signature,
        tempo.bpm,
        pipeline_config.solver,
    )
    if trace_stages is not None:
        trace_stages.append(PipelineTraceStage(stage="final_positioned", notes=tuple(notes)))
    if not include_diagnostics:
        return notes, measures, selected_quantization
    trimmed_notes = sum(
        before != after.durationBeats
        for before, after in zip(durations_before_solver, notes, strict=True)
    )
    unpositioned_notes = sum(note.position is None for note in notes)
    metrics = AnalysisDiagnosticsMetrics(
        counts=AnalysisCounts(
            rawDetected=raw_detected,
            afterOnsetRefinement=after_onset_refinement,
            harmonicsSuppressed=harmonics_suppressed,
            mergedNotes=merged_notes,
            gateRemoved=gate_removed,
            finalDetectedNotes=final_detected_notes,
            trimmedNotes=trimmed_notes,
            unpositionedNotes=unpositioned_notes,
            flagCounts=_flag_counts(notes),
        ),
        grid_selection=grid_selection,
    )
    return notes, measures, selected_quantization, metrics
