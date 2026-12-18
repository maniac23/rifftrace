from __future__ import annotations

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
from app.services.derivation import derive_arrangement
from app.services.quantization import apply_grid_selection
from app.services.transcription import Transcriber, notes_from_events


def analyze_transcription(
    wav_path: Path,
    transcriber: Transcriber,
    analysis: AnalysisSettings,
    tempo: Tempo,
    tuning: Tuning,
    time_signature: TimeSignature,
    quantization: QuantizationSettings,
) -> tuple[list[Note], list[Measure], QuantizationSettings]:
    events = transcriber(wav_path, analysis)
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
