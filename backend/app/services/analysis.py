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
    apply_confidence_gate,
    notes_from_events,
    suppress_harmonic_phantoms,
)


def _call_transcriber(
    transcriber: Transcriber,
    wav_path: Path,
    analysis: AnalysisSettings,
    pipeline_config: AnalysisPipelineConfig,
) -> list[TranscribedNote]:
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
    events = _call_transcriber(transcriber, wav_path, analysis, pipeline_config)
    events = suppress_harmonic_phantoms(events, pipeline_config.harmonicSuppression)
    events = apply_confidence_gate(events, pipeline_config.confidenceGate)
    notes = notes_from_events(events, tempo_bpm=tempo.bpm)
    selected_quantization = apply_grid_selection(
        quantization,
        notes,
        tempo_bpm=tempo.bpm,
    )
    notes, measures = derive_arrangement(
        notes,
        tuning,
        analysis.lowConfidenceThreshold,
        time_signature,
    )
    return notes, measures, selected_quantization
