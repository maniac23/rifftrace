from __future__ import annotations

import inspect
from pathlib import Path

from app.models.project import (
    AnalysisSettings,
    Measure,
    Note,
    QuantizationSettings,
    Tempo,
    TimeSignature,
    Tuning,
)
from app.services.analysis_pipeline import DEFAULT_PIPELINE_CONFIG, AnalysisPipelineConfig
from app.services.derivation import derive_arrangement
from app.services.quantization import apply_grid_selection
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
) -> tuple[list[Note], list[Measure], QuantizationSettings]:
    transcription = _call_transcriber(transcriber, wav_path, analysis, pipeline_config)
    if isinstance(transcription, TranscriptionResult):
        events = list(transcription.notes)
        onset_peaks = transcription.onset_peaks
    else:
        events = list(transcription)
        onset_peaks = ()
    events = refine_onsets(events, onset_peaks, pipeline_config.onsetRefinement)
    events = suppress_harmonic_phantoms(events, pipeline_config.harmonicSuppression)
    events = merge_legato_vibrato(
        events,
        pipeline_config.merging,
        onset_peaks=onset_peaks,
    )
    events = apply_confidence_gate(events, pipeline_config.confidenceGate)
    notes = notes_from_events(events, tempo_bpm=tempo.bpm)
    selected_quantization = apply_grid_selection(
        quantization,
        notes,
        tempo_bpm=tempo.bpm,
        strum_window_seconds=pipeline_config.solver.onsetWindowMs / 1000.0,
    )
    notes, measures = derive_arrangement(
        notes,
        tuning,
        analysis.lowConfidenceThreshold,
        time_signature,
        tempo.bpm,
        pipeline_config.solver,
    )
    return notes, measures, selected_quantization
