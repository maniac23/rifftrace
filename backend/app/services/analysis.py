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
from app.services.fretboard import solve_positions
from app.services.measures import derive_measures
from app.services.transcription import Transcriber, notes_from_events


def analyze_transcription(
    wav_path: Path,
    transcriber: Transcriber,
    analysis: AnalysisSettings,
    tempo: Tempo,
    quantization: QuantizationSettings,
    tuning: Tuning,
    time_signature: TimeSignature,
) -> tuple[list[Note], list[Measure]]:
    events = transcriber(wav_path, analysis)
    notes = notes_from_events(events, tempo_bpm=tempo.bpm, quantization=quantization)
    solved_notes = solve_positions(notes, tuning, analysis.lowConfidenceThreshold)
    return solved_notes, derive_measures(solved_notes, time_signature)
