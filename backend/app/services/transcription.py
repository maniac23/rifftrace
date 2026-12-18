from __future__ import annotations

import contextlib
import io
import statistics
import tempfile
import uuid
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol, TypeVar

from app.models.project import AnalysisSettings, Note
from app.services.analysis_pipeline import (
    DEFAULT_PIPELINE_CONFIG,
    AnalysisPipelineConfig,
    ConfidenceGateConfig,
    HarmonicSuppressionConfig,
)
from app.services.note_order import note_order_key
from app.services.quantization import convert_seconds_to_beats

DEFAULT_VELOCITY = 100
MAX_SIMULTANEOUS_NOTES = 6
BASIC_PITCH_SAMPLE_RATE = 22050
_BOUNDARY_EPSILON = 1e-9
_NoteLike = TypeVar("_NoteLike")


@dataclass(frozen=True)
class TranscribedNote:
    pitch: int
    start_seconds: float
    end_seconds: float
    confidence: float


class Transcriber(Protocol):
    def __call__(
        self,
        wav_path: Path,
        analysis: AnalysisSettings,
        pipeline_config: AnalysisPipelineConfig = ...,
    ) -> list[TranscribedNote]: ...


def condition_audio(
    wav_path: Path,
    pipeline_config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
) -> Any:
    """Bandpass-filter source audio and return the harmonic component for Basic Pitch."""
    import librosa
    from scipy.signal import butter, sosfiltfilt

    samples, sample_rate = librosa.load(
        str(wav_path),
        sr=BASIC_PITCH_SAMPLE_RATE,
        mono=True,
    )
    if samples.size == 0:
        return samples

    nyquist = sample_rate / 2.0
    normalized_low = pipeline_config.filter.lowHz / nyquist
    normalized_high = pipeline_config.filter.highHz / nyquist
    sos = butter(
        pipeline_config.filter.order,
        [normalized_low, normalized_high],
        btype="bandpass",
        output="sos",
    )
    required_length = 3 * (2 * len(sos) + 1) + 1
    if samples.size >= required_length:
        filtered = sosfiltfilt(sos, samples)
    else:
        padding = required_length - samples.size
        pad_left = padding // 2
        pad_right = padding - pad_left
        import numpy as np

        padded = np.pad(samples, (pad_left, pad_right))
        filtered = sosfiltfilt(sos, padded)[pad_left : pad_left + samples.size]

    harmonic, _percussive = librosa.effects.hpss(
        filtered,
        margin=pipeline_config.hpss.margin,
        kernel_size=pipeline_config.hpss.kernelSize,
    )
    return harmonic


def _write_harmonic_wav(wav_path: Path, harmonic: Any) -> None:
    import numpy as np
    import soundfile

    clipped = np.clip(harmonic, -1.0, 1.0)
    soundfile.write(str(wav_path), clipped, BASIC_PITCH_SAMPLE_RATE, subtype="PCM_16")


class BasicPitchTranscriber:
    """Basic Pitch 0.4.0 adapter selecting CoreML when available on this runtime."""

    def __init__(self, pipeline_config: AnalysisPipelineConfig | None = None) -> None:
        self._model: Any | None = None
        self._pipeline_config = pipeline_config or DEFAULT_PIPELINE_CONFIG

    def _get_model(self) -> Any:
        if self._model is None:
            import basic_pitch
            from basic_pitch.inference import Model

            self._model = Model(basic_pitch.ICASSP_2022_MODEL_PATH)
        return self._model

    def __call__(
        self,
        wav_path: Path,
        analysis: AnalysisSettings,
        pipeline_config: AnalysisPipelineConfig | None = None,
    ) -> list[TranscribedNote]:
        from basic_pitch.inference import predict

        config = pipeline_config or self._pipeline_config
        harmonic_audio = condition_audio(wav_path, config)
        model = self._get_model()
        with tempfile.TemporaryDirectory() as temp_dir:
            harmonic_path = Path(temp_dir) / "harmonic.wav"
            _write_harmonic_wav(harmonic_path, harmonic_audio)
            with contextlib.redirect_stdout(io.StringIO()):
                _model_output, _midi_data, note_events = predict(
                    harmonic_path,
                    model,
                    onset_threshold=analysis.onsetThreshold,
                    frame_threshold=analysis.frameThreshold,
                    minimum_note_length=analysis.minimumNoteLengthMs,
                    minimum_frequency=config.basicPitch.minimumFrequency,
                    maximum_frequency=config.basicPitch.maximumFrequency,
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


def _resolve_harmonic_config(
    config: AnalysisPipelineConfig | HarmonicSuppressionConfig | None,
) -> HarmonicSuppressionConfig:
    if config is None:
        return DEFAULT_PIPELINE_CONFIG.harmonicSuppression
    if isinstance(config, AnalysisPipelineConfig):
        return config.harmonicSuppression
    return config


def suppress_harmonic_phantoms(
    notes: Sequence[TranscribedNote],
    config: AnalysisPipelineConfig | HarmonicSuppressionConfig | None = None,
    *,
    window_ms: float | None = None,
    interval_semitones: Sequence[int] | None = None,
    max_confidence_ratio: float | None = None,
) -> list[TranscribedNote]:
    suppression = _resolve_harmonic_config(config)
    window_seconds = (suppression.windowMs if window_ms is None else window_ms) / 1000.0
    intervals = tuple(
        suppression.intervalSemitones if interval_semitones is None else interval_semitones
    )
    ratio_limit = (
        suppression.maxConfidenceRatio if max_confidence_ratio is None else max_confidence_ratio
    )

    ordered = sorted(
        enumerate(notes),
        key=lambda item: (-item[1].confidence, item[0]),
    )
    accepted: list[tuple[int, TranscribedNote]] = []
    for index, candidate in ordered:
        is_phantom = False
        for _parent_index, parent in accepted:
            if candidate.pitch - parent.pitch not in intervals:
                continue
            if (
                abs(candidate.start_seconds - parent.start_seconds)
                > window_seconds + _BOUNDARY_EPSILON
            ):
                continue
            if parent.confidence <= 0:
                continue
            if candidate.confidence / parent.confidence < ratio_limit:
                is_phantom = True
                break
        if not is_phantom:
            accepted.append((index, candidate))

    accepted.sort(key=lambda item: item[0])
    return [note for _, note in accepted]


def _resolve_gate_config(
    config: AnalysisPipelineConfig | ConfidenceGateConfig | None,
) -> ConfidenceGateConfig:
    if config is None:
        return DEFAULT_PIPELINE_CONFIG.confidenceGate
    if isinstance(config, AnalysisPipelineConfig):
        return config.confidenceGate
    return config


def _is_protected_note(note: object) -> bool:
    return (
        getattr(note, "source", "detected") == "user"
        or getattr(note, "reviewStatus", "unreviewed") == "confirmed"
        or getattr(note, "editedByUser", False) is True
    )


def confidence_gate_threshold(
    notes: Sequence[object],
    config: AnalysisPipelineConfig | ConfidenceGateConfig | None = None,
    *,
    ratio: float | None = None,
    absolute_floor: float | None = None,
) -> float:
    gate = _resolve_gate_config(config)
    ratio_value = gate.ratio if ratio is None else ratio
    floor = gate.absoluteFloor if absolute_floor is None else absolute_floor
    confidences = [
        float(confidence)
        for note in notes
        if not _is_protected_note(note)
        and (confidence := getattr(note, "confidence", None)) is not None
    ]
    if not confidences:
        return floor
    median = statistics.median(confidences)
    if median <= 0:
        return floor
    return max(floor, ratio_value * median)


def apply_confidence_gate(
    notes: Sequence[_NoteLike],
    config: AnalysisPipelineConfig | ConfidenceGateConfig | None = None,
    *,
    ratio: float | None = None,
    absolute_floor: float | None = None,
) -> list[_NoteLike]:
    threshold = confidence_gate_threshold(
        notes,
        config,
        ratio=ratio,
        absolute_floor=absolute_floor,
    )
    kept: list[_NoteLike] = []
    for note in notes:
        if _is_protected_note(note):
            kept.append(note)
            continue
        confidence = getattr(note, "confidence", None)
        if confidence is not None and float(confidence) >= threshold:
            kept.append(note)
    return kept


def notes_from_events(
    events: list[TranscribedNote],
    *,
    tempo_bpm: float,
) -> list[Note]:
    normalized = limit_simultaneous_notes(deduplicate_same_pitch(events))
    notes: list[Note] = []
    for event in normalized:
        start_seconds = max(0.0, event.start_seconds)
        end_seconds = max(start_seconds, event.end_seconds)
        start_beat = convert_seconds_to_beats(start_seconds, tempo_bpm)
        end_beat = convert_seconds_to_beats(end_seconds, tempo_bpm)
        duration_beats = end_beat - start_beat
        if duration_beats <= 0:
            continue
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
    notes.sort(key=note_order_key)
    return notes
