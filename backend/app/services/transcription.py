from __future__ import annotations

import contextlib
import io
import uuid
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

from app.models.project import AnalysisSettings, Note, QuantizationSettings
from app.services.quantization import convert_seconds_to_beats, quantize_timing

DEFAULT_VELOCITY = 100
MAX_SIMULTANEOUS_NOTES = 6


@dataclass(frozen=True)
class TranscribedNote:
    pitch: int
    start_seconds: float
    end_seconds: float
    confidence: float


class Transcriber(Protocol):
    def __call__(self, wav_path: Path, analysis: AnalysisSettings) -> list[TranscribedNote]: ...


class BasicPitchTranscriber:
    """Basic Pitch 0.4.0 adapter selecting CoreML when available on this runtime."""

    def __init__(self) -> None:
        self._model: Any | None = None

    def _get_model(self) -> Any:
        if self._model is None:
            import basic_pitch
            from basic_pitch.inference import Model

            self._model = Model(basic_pitch.ICASSP_2022_MODEL_PATH)
        return self._model

    def __call__(self, wav_path: Path, analysis: AnalysisSettings) -> list[TranscribedNote]:
        from basic_pitch.inference import predict

        model = self._get_model()
        with contextlib.redirect_stdout(io.StringIO()):
            _model_output, _midi_data, note_events = predict(
                wav_path,
                model,
                onset_threshold=analysis.onsetThreshold,
                frame_threshold=analysis.frameThreshold,
                minimum_note_length=analysis.minimumNoteLengthMs,
            )

        notes: list[TranscribedNote] = []
        for start_time, end_time, pitch, amplitude, _pitch_bends in note_events:
            notes.append(
                TranscribedNote(
                    pitch=int(pitch),
                    start_seconds=float(start_time),
                    end_seconds=float(end_time),
                    confidence=max(0.0, min(1.0, float(amplitude))),
                )
            )
        return notes


def _cluster_winner(cluster: list[tuple[int, TranscribedNote]]) -> tuple[int, TranscribedNote]:
    return min(
        cluster,
        key=lambda item: (
            -item[1].confidence,
            item[1].start_seconds,
            -(item[1].end_seconds - item[1].start_seconds),
            item[0],
        ),
    )


def deduplicate_same_pitch(notes: list[TranscribedNote]) -> list[TranscribedNote]:
    by_pitch: dict[int, list[tuple[int, TranscribedNote]]] = defaultdict(list)
    for index, note in enumerate(notes):
        by_pitch[note.pitch].append((index, note))

    winners: list[tuple[int, TranscribedNote]] = []
    for pitch in sorted(by_pitch):
        ordered = sorted(
            by_pitch[pitch],
            key=lambda item: (
                item[1].start_seconds,
                -item[1].end_seconds,
                -item[1].confidence,
                item[0],
            ),
        )
        cluster: list[tuple[int, TranscribedNote]] = []
        cluster_end = float("-inf")
        for index, note in ordered:
            if cluster and note.start_seconds >= cluster_end:
                winners.append(_cluster_winner(cluster))
                cluster = []
                cluster_end = float("-inf")
            if not cluster:
                cluster = [(index, note)]
                cluster_end = note.end_seconds
            else:
                cluster.append((index, note))
                cluster_end = max(cluster_end, note.end_seconds)
        if cluster:
            winners.append(_cluster_winner(cluster))

    winners.sort(key=lambda item: item[0])
    return [note for _, note in winners]


def limit_simultaneous_notes(
    notes: list[TranscribedNote],
    max_notes: int = MAX_SIMULTANEOUS_NOTES,
) -> list[TranscribedNote]:
    if len(notes) <= max_notes:
        return list(notes)

    boundaries = sorted(
        {boundary for note in notes for boundary in (note.start_seconds, note.end_seconds)}
    )
    selected_segments: dict[int, list[tuple[float, float]]] = defaultdict(list)
    for left, right in zip(boundaries, boundaries[1:], strict=False):
        if right <= left:
            continue
        active = [
            index
            for index, note in enumerate(notes)
            if note.start_seconds <= left and note.end_seconds >= right
        ]
        if len(active) > max_notes:
            active = sorted(
                active,
                key=lambda index: (
                    -notes[index].confidence,
                    notes[index].start_seconds,
                    -notes[index].pitch,
                    notes[index].end_seconds,
                    index,
                ),
            )[:max_notes]
        for index in active:
            selected_segments[index].append((left, right))

    limited: list[TranscribedNote] = []
    for index, note in enumerate(notes):
        segments = selected_segments.get(index, [])
        if not segments:
            continue
        merged: list[tuple[float, float]] = []
        for left, right in segments:
            if merged and merged[-1][1] == left:
                merged[-1] = (merged[-1][0], right)
            else:
                merged.append((left, right))
        for left, right in merged:
            limited.append(
                TranscribedNote(
                    pitch=note.pitch,
                    start_seconds=left,
                    end_seconds=right,
                    confidence=note.confidence,
                )
            )
    return limited


def notes_from_events(
    events: list[TranscribedNote],
    *,
    tempo_bpm: float,
    quantization: QuantizationSettings,
) -> list[Note]:
    normalized = limit_simultaneous_notes(deduplicate_same_pitch(events))
    notes: list[Note] = []
    for event in normalized:
        start_seconds = max(0.0, event.start_seconds)
        end_seconds = max(start_seconds, event.end_seconds)
        raw_start_beat = convert_seconds_to_beats(start_seconds, tempo_bpm)
        raw_end_beat = convert_seconds_to_beats(end_seconds, tempo_bpm)
        start_beat, duration_beats = quantize_timing(
            raw_start_beat,
            raw_end_beat,
            quantization,
        )
        if duration_beats <= 0:
            raise ValueError("Transcribed note must have a positive duration.")
        notes.append(
            Note(
                id=f"note_{uuid.uuid4().hex}",
                pitch=event.pitch,
                startBeat=start_beat,
                durationBeats=duration_beats,
                velocity=DEFAULT_VELOCITY,
                confidence=max(0.0, min(1.0, event.confidence)),
                source="detected",
                reviewStatus="unreviewed",
                editedByUser=False,
                position=None,
                flags=[],
            )
        )
    notes.sort(key=lambda note: (note.startBeat, -note.pitch, note.id))
    return notes
