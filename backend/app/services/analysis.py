from __future__ import annotations

import inspect
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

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
    deduplicate_same_pitch,
    events_to_notes,
    limit_simultaneous_notes,
    merge_legato_vibrato,
    refine_onsets,
    suppress_harmonic_phantoms,
)

_FLAG_TYPES: tuple[FlagType, ...] = ("low-confidence", "out-of-range", "string-overlap")
PIPELINE_TRACE_STAGES: tuple[str, ...] = (
    "raw_decoded",
    "after_onset_refinement",
    "after_harmonic_suppression",
    "after_merging",
    "after_confidence_gate",
    "after_deduplication",
    "after_note_cap",
    "after_normalization",
    "final_positioned",
)
PipelineTraceStageName = Literal[
    "raw_decoded",
    "after_onset_refinement",
    "after_harmonic_suppression",
    "after_merging",
    "after_confidence_gate",
    "after_deduplication",
    "after_note_cap",
    "after_normalization",
    "final_positioned",
]


@dataclass(frozen=True)
class AnalysisDiagnosticsMetrics:
    counts: AnalysisCounts
    grid_selection: GridSelectionDiagnostics


@dataclass(frozen=True)
class PipelineTraceStage:
    stage: PipelineTraceStageName
    notes: tuple[TranscribedNote | Note, ...]

    def __post_init__(self) -> None:
        if self.stage not in PIPELINE_TRACE_STAGES:
            raise ValueError(f"unknown pipeline trace stage: {self.stage!r}")


def _capture_stage(
    trace_stages: list[PipelineTraceStage] | None,
    stage: PipelineTraceStageName,
    notes: list[TranscribedNote] | list[Note],
) -> None:
    if trace_stages is not None:
        trace_stages.append(PipelineTraceStage(stage=stage, notes=tuple(notes)))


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
    _capture_stage(trace_stages, "raw_decoded", events)
    events = refine_onsets(events, onset_peaks, pipeline_config.onsetRefinement)
    after_onset_refinement = len(events)
    _capture_stage(trace_stages, "after_onset_refinement", events)
    suppressed = suppress_harmonic_phantoms(events, pipeline_config.harmonicSuppression)
    harmonics_suppressed = len(events) - len(suppressed)
    _capture_stage(trace_stages, "after_harmonic_suppression", suppressed)
    merged = merge_legato_vibrato(
        suppressed,
        pipeline_config.merging,
        onset_peaks=onset_peaks,
    )
    merged_notes = len(suppressed) - len(merged)
    _capture_stage(trace_stages, "after_merging", merged)
    gated = apply_confidence_gate(merged, pipeline_config.confidenceGate)
    gate_removed = len(merged) - len(gated)
    _capture_stage(trace_stages, "after_confidence_gate", gated)
    deduplicated = deduplicate_same_pitch(gated, onset_peaks=onset_peaks)
    _capture_stage(trace_stages, "after_deduplication", deduplicated)
    capped = limit_simultaneous_notes(deduplicated)
    _capture_stage(trace_stages, "after_note_cap", capped)
    notes = events_to_notes(capped, tempo_bpm=tempo.bpm)
    final_detected_notes = len(notes)
    _capture_stage(trace_stages, "after_normalization", notes)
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
    _capture_stage(trace_stages, "final_positioned", notes)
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
