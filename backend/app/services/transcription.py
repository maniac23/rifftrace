from __future__ import annotations

import contextlib
import io
import math
import statistics
import tempfile
import uuid
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol, TypeVar

from app.models.project import AnalysisSettings, Note
from app.services.analysis_pipeline import (
    DEFAULT_PIPELINE_CONFIG,
    AnalysisPipelineConfig,
    ConfidenceGateConfig,
    HarmonicSuppressionConfig,
    MergingConfig,
    OnsetRefinementConfig,
)
from app.services.bends import (
    BendContour,
    contour_from_basic_pitch_bins,
    contour_to_bend_curve,
    merge_contours,
    slice_contour,
)
from app.services.note_order import note_order_key
from app.services.quantization import convert_seconds_to_beats

DEFAULT_VELOCITY = 100
MAX_SIMULTANEOUS_NOTES = 6
BASIC_PITCH_SAMPLE_RATE = 22050
BASIC_PITCH_FFT_HOP = 256
_ONSET_HOP_LENGTH = 512
_ONSET_LOOKAROUND_FRAMES = 2
_BOUNDARY_EPSILON = 1e-9
_SAME_PITCH_REATTACK_MIN_SPACING_SECONDS = 0.25
_FAST_REATTACK_MIN_SPACING_SECONDS = 0.10
_STRONG_REATTACK_ONSET_STRENGTH = 0.65
_REATTACK_ONSET_TOLERANCE_SECONDS = 0.04
_NoteLike = TypeVar("_NoteLike")


@dataclass(frozen=True)
class TranscribedNote:
    pitch: int
    start_seconds: float
    end_seconds: float
    confidence: float
    bend: BendContour | None = None
    onset_strength: float | None = None
    frame_strength: float | None = None


@dataclass(frozen=True)
class ConditionedAudio:
    harmonic: Any
    percussive: Any
    raw: Any | None = None


@dataclass(frozen=True)
class TranscriptionResult:
    notes: list[TranscribedNote]
    onset_peaks: tuple[float, ...] = ()


class Transcriber(Protocol):
    def __call__(
        self,
        wav_path: Path,
        analysis: AnalysisSettings,
        pipeline_config: AnalysisPipelineConfig = ...,
    ) -> list[TranscribedNote] | TranscriptionResult: ...


def bandpass_filter(
    samples: Any,
    sample_rate: int,
    pipeline_config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
) -> Any:
    """Apply the configured zero-phase Butterworth bandpass, padding short inputs."""
    import numpy as np
    from scipy.signal import butter, sosfiltfilt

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
        return sosfiltfilt(sos, samples)
    padding = required_length - samples.size
    pad_left = padding // 2
    pad_right = padding - pad_left
    padded = np.pad(samples, (pad_left, pad_right))
    return sosfiltfilt(sos, padded)[pad_left : pad_left + samples.size]


def condition_audio_components(
    wav_path: Path,
    pipeline_config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
) -> ConditionedAudio:
    """Bandpass-filter source audio and separate harmonic and percussive components."""
    import librosa

    samples, sample_rate = librosa.load(
        str(wav_path),
        sr=BASIC_PITCH_SAMPLE_RATE,
        mono=True,
    )
    if samples.size == 0:
        return ConditionedAudio(harmonic=samples, percussive=samples, raw=samples)

    filtered = bandpass_filter(samples, sample_rate, pipeline_config)
    harmonic, percussive = librosa.effects.hpss(
        filtered,
        margin=pipeline_config.hpss.margin,
        kernel_size=pipeline_config.hpss.kernelSize,
    )
    return ConditionedAudio(harmonic=harmonic, percussive=percussive, raw=samples)


# Compatibility wrapper retained for harmonic-only callers.
def condition_audio(  # noqa: V103
    wav_path: Path,
    pipeline_config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
) -> Any:
    """Bandpass-filter source audio and return its harmonic component."""
    return condition_audio_components(wav_path, pipeline_config).harmonic


def detect_percussive_onsets(
    percussive_audio: Any,
    sample_rate: int = BASIC_PITCH_SAMPLE_RATE,
) -> list[float]:
    import librosa
    import numpy as np

    audio = np.asarray(percussive_audio, dtype=np.float32)
    if audio.size == 0 or not np.any(audio):
        return []
    onset_envelope = librosa.onset.onset_strength(
        y=audio,
        sr=sample_rate,
        hop_length=_ONSET_HOP_LENGTH,
    )
    if onset_envelope.size == 0 or not np.any(onset_envelope > 0):
        return []
    frames = librosa.onset.onset_detect(
        onset_envelope=onset_envelope,
        sr=sample_rate,
        hop_length=_ONSET_HOP_LENGTH,
        units="frames",
        backtrack=False,
    )
    return sorted(float(frame) * _ONSET_HOP_LENGTH / sample_rate for frame in frames)


def _extract_posterior_strength(
    model_output: Any,
    *,
    key: str,
    start_seconds: float,
    end_seconds: float | None = None,
    pitch: int,
    sample_rate: int = BASIC_PITCH_SAMPLE_RATE,
) -> float | None:
    if not isinstance(model_output, Mapping):
        return None
    values = model_output.get(key)
    if values is None:
        return None
    import numpy as np

    array = np.asarray(values)
    if array.ndim != 2 or array.shape[1] <= 87:
        return None
    pitch_index = pitch - 21
    if pitch_index < 0 or pitch_index >= 88 or array.shape[0] == 0:
        return None
    frame = round(start_seconds * sample_rate / BASIC_PITCH_FFT_HOP)
    right_frame = frame
    if end_seconds is not None:
        right_frame = round(end_seconds * sample_rate / BASIC_PITCH_FFT_HOP)
    left = max(0, frame - _ONSET_LOOKAROUND_FRAMES)
    right = min(
        array.shape[0],
        max(frame, right_frame) + _ONSET_LOOKAROUND_FRAMES + 1,
    )
    if left >= right:
        return None
    value = float(np.max(array[left:right, pitch_index]))
    return max(0.0, min(1.0, value))


def extract_onset_strength(
    model_output: Any,
    *,
    start_seconds: float,
    pitch: int,
    sample_rate: int = BASIC_PITCH_SAMPLE_RATE,
) -> float | None:
    return _extract_posterior_strength(
        model_output,
        key="onset",
        start_seconds=start_seconds,
        pitch=pitch,
        sample_rate=sample_rate,
    )


def extract_frame_strength(
    model_output: Any,
    *,
    start_seconds: float,
    end_seconds: float | None = None,
    pitch: int,
    sample_rate: int = BASIC_PITCH_SAMPLE_RATE,
) -> float | None:
    return _extract_posterior_strength(
        model_output,
        key="note",
        start_seconds=start_seconds,
        end_seconds=end_seconds,
        pitch=pitch,
        sample_rate=sample_rate,
    )


def _write_model_input_wav(wav_path: Path, model_input: Any) -> None:
    import numpy as np
    import soundfile

    clipped = np.clip(model_input, -1.0, 1.0)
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
    ) -> TranscriptionResult:
        from basic_pitch.inference import predict

        config = pipeline_config or self._pipeline_config
        components = condition_audio_components(wav_path, config)
        model_input = components.raw if components.raw is not None else components.harmonic
        model = self._get_model()
        with tempfile.TemporaryDirectory() as temp_dir:
            model_input_path = Path(temp_dir) / "model_input.wav"
            _write_model_input_wav(model_input_path, model_input)
            with contextlib.redirect_stdout(io.StringIO()):
                model_output, _midi_data, note_events = predict(
                    model_input_path,
                    model,
                    onset_threshold=analysis.onsetThreshold,
                    frame_threshold=analysis.frameThreshold,
                    minimum_note_length=analysis.minimumNoteLengthMs,
                    minimum_frequency=config.basicPitch.minimumFrequency,
                    maximum_frequency=config.basicPitch.maximumFrequency,
                )

        notes: list[TranscribedNote] = []
        bend_config = config.bendSimplification
        for start_time, end_time, pitch, amplitude, pitch_bends in note_events:
            bend = contour_from_basic_pitch_bins(
                pitch_bends,
                float(start_time),
                float(end_time),
                deadband_semitones=bend_config.deadbandSemitones,
                tolerance_semitones=bend_config.toleranceSemitones,
                max_points=bend_config.maxPoints,
            )
            notes.append(
                TranscribedNote(
                    pitch=int(pitch),
                    start_seconds=float(start_time),
                    end_seconds=float(end_time),
                    confidence=max(0.0, min(1.0, float(amplitude))),
                    bend=bend,
                    onset_strength=extract_onset_strength(
                        model_output,
                        start_seconds=float(start_time),
                        pitch=int(pitch),
                    ),
                    frame_strength=extract_frame_strength(
                        model_output,
                        start_seconds=float(start_time),
                        end_seconds=float(end_time),
                        pitch=int(pitch),
                    ),
                )
            )
        onset_peaks = tuple(detect_percussive_onsets(components.percussive))
        return TranscriptionResult(notes=notes, onset_peaks=onset_peaks)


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


def _is_distinct_reattack(
    previous: TranscribedNote,
    note: TranscribedNote,
    onset_peaks: Sequence[float],
) -> bool:
    spacing = note.start_seconds - previous.start_seconds
    if spacing + _BOUNDARY_EPSILON < _FAST_REATTACK_MIN_SPACING_SECONDS:
        return False
    strong_onset = (
        note.onset_strength is not None and note.onset_strength >= _STRONG_REATTACK_ONSET_STRENGTH
    )
    if spacing + _BOUNDARY_EPSILON < _SAME_PITCH_REATTACK_MIN_SPACING_SECONDS:
        return strong_onset
    return any(
        previous.start_seconds + _BOUNDARY_EPSILON < peak <= note.start_seconds + _BOUNDARY_EPSILON
        and note.start_seconds - peak <= _REATTACK_ONSET_TOLERANCE_SECONDS + _BOUNDARY_EPSILON
        for peak in onset_peaks
    )


def deduplicate_same_pitch(
    notes: list[TranscribedNote],
    onset_peaks: Sequence[float] = (),
) -> list[TranscribedNote]:
    peaks = tuple(float(peak) for peak in onset_peaks)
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
            if cluster and (
                note.start_seconds >= cluster_end
                or _is_distinct_reattack(cluster[-1][1], note, peaks)
            ):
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
            if math.isclose(left, note.start_seconds, abs_tol=_BOUNDARY_EPSILON) and math.isclose(
                right, note.end_seconds, abs_tol=_BOUNDARY_EPSILON
            ):
                bend = note.bend
            else:
                bend = slice_contour(
                    note.bend,
                    left - note.start_seconds,
                    right - note.start_seconds,
                )
            limited.append(
                TranscribedNote(
                    pitch=note.pitch,
                    start_seconds=left,
                    end_seconds=right,
                    confidence=note.confidence,
                    bend=bend,
                    onset_strength=note.onset_strength,
                    frame_strength=note.frame_strength,
                )
            )
    return limited


def _resolve_onset_refinement_config(
    config: AnalysisPipelineConfig | OnsetRefinementConfig | None,
) -> OnsetRefinementConfig:
    if config is None:
        return DEFAULT_PIPELINE_CONFIG.onsetRefinement
    if isinstance(config, AnalysisPipelineConfig):
        return config.onsetRefinement
    return config


def refine_onsets(
    notes: Sequence[TranscribedNote],
    onset_peaks: Sequence[float],
    config: AnalysisPipelineConfig | OnsetRefinementConfig | None = None,
    *,
    tolerance_ms: float | None = None,
) -> list[TranscribedNote]:
    refinement = _resolve_onset_refinement_config(config)
    tolerance_seconds = (refinement.toleranceMs if tolerance_ms is None else tolerance_ms) / 1000.0
    peaks = sorted({max(0.0, float(peak)) for peak in onset_peaks})
    refined: list[TranscribedNote] = []
    for note in notes:
        candidates = [
            peak
            for peak in peaks
            if abs(peak - note.start_seconds) <= tolerance_seconds + _BOUNDARY_EPSILON
        ]
        if not candidates:
            refined.append(note)
            continue
        new_start = min(
            candidates,
            key=lambda peak: (abs(peak - note.start_seconds), peak),
        )
        duration = note.end_seconds - note.start_seconds
        refined.append(
            TranscribedNote(
                pitch=note.pitch,
                start_seconds=new_start,
                end_seconds=new_start + duration,
                confidence=note.confidence,
                bend=note.bend,
                onset_strength=note.onset_strength,
                frame_strength=note.frame_strength,
            )
        )
    return refined


def _resolve_merging_config(
    config: AnalysisPipelineConfig | MergingConfig | None,
) -> MergingConfig:
    if config is None:
        return DEFAULT_PIPELINE_CONFIG.merging
    if isinstance(config, AnalysisPipelineConfig):
        return config.merging
    return config


def _intervals_within_merge_gap(
    first: TranscribedNote,
    second: TranscribedNote,
    gap_seconds: float,
) -> bool:
    if first.start_seconds > second.start_seconds:
        first, second = second, first
    gap = second.start_seconds - first.end_seconds
    return gap < gap_seconds - _BOUNDARY_EPSILON


def _has_intervening_onset(
    first: TranscribedNote,
    second: TranscribedNote,
    onset_peaks: Sequence[float],
) -> bool:
    earlier_start = min(first.start_seconds, second.start_seconds)
    later_start = max(first.start_seconds, second.start_seconds)
    return any(
        peak > earlier_start + _BOUNDARY_EPSILON and peak <= later_start + _BOUNDARY_EPSILON
        for peak in onset_peaks
    )


def _merge_target_key(
    item: tuple[int, TranscribedNote],
) -> tuple[float, float, int, float, float, int]:
    index, note = item
    return (
        -(note.end_seconds - note.start_seconds),
        -note.confidence,
        note.pitch,
        note.start_seconds,
        note.end_seconds,
        index,
    )


def merge_legato_vibrato(
    notes: Sequence[TranscribedNote],
    config: AnalysisPipelineConfig | MergingConfig | None = None,
    *,
    onset_peaks: Sequence[float] = (),
    gap_ms: float | None = None,
    semitone_window: int | None = None,
) -> list[TranscribedNote]:
    merging = _resolve_merging_config(config)
    gap_seconds = (merging.gapMs if gap_ms is None else gap_ms) / 1000.0
    window = merging.semitoneWindow if semitone_window is None else semitone_window
    ordered_notes = sorted(
        notes,
        key=lambda note: (
            note.start_seconds,
            note.pitch,
            note.end_seconds,
            -note.confidence,
        ),
    )
    if not ordered_notes:
        return []

    parent = list(range(len(ordered_notes)))
    min_pitch = [note.pitch for note in ordered_notes]
    max_pitch = [note.pitch for note in ordered_notes]

    def find(index: int) -> int:
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    def union(first: int, second: int) -> None:
        first_root = find(first)
        second_root = find(second)
        if first_root == second_root:
            return
        combined_min = min(min_pitch[first_root], min_pitch[second_root])
        combined_max = max(max_pitch[first_root], max_pitch[second_root])
        if combined_max - combined_min > window:
            return
        parent[second_root] = first_root
        min_pitch[first_root] = combined_min
        max_pitch[first_root] = combined_max

    peaks = tuple(float(peak) for peak in onset_peaks)
    for first_index in range(len(ordered_notes)):
        first = ordered_notes[first_index]
        for second_index in range(first_index + 1, len(ordered_notes)):
            second = ordered_notes[second_index]
            if not _intervals_within_merge_gap(first, second, gap_seconds):
                continue
            pitch_difference = abs(first.pitch - second.pitch)
            if pitch_difference != 0:
                if not 1 <= pitch_difference <= window:
                    continue
                if abs(first.start_seconds - second.start_seconds) <= _BOUNDARY_EPSILON:
                    continue
            if pitch_difference == 0 and _is_distinct_reattack(first, second, peaks):
                continue
            if _has_intervening_onset(first, second, peaks):
                continue
            union(first_index, second_index)

    groups: dict[int, list[int]] = defaultdict(list)
    for index in range(len(ordered_notes)):
        groups[find(index)].append(index)

    merged: list[TranscribedNote] = []
    for indices in groups.values():
        members = [ordered_notes[index] for index in indices]
        target = min(
            zip(indices, members, strict=True),
            key=_merge_target_key,
        )[1]
        merged_start = min(note.start_seconds for note in members)
        merged_end = max(note.end_seconds for note in members)
        merged_bend = merge_contours(
            [(note.pitch, note.start_seconds, note.end_seconds, note.bend) for note in members],
            target.pitch,
            merged_start,
            merged_end,
        )
        onset_strengths = [
            note.onset_strength for note in members if note.onset_strength is not None
        ]
        frame_strengths = [
            note.frame_strength for note in members if note.frame_strength is not None
        ]
        merged.append(
            TranscribedNote(
                pitch=target.pitch,
                start_seconds=merged_start,
                end_seconds=merged_end,
                confidence=max(note.confidence for note in members),
                bend=merged_bend,
                onset_strength=max(onset_strengths) if onset_strengths else None,
                frame_strength=max(frame_strengths) if frame_strengths else None,
            )
        )

    merged.sort(
        key=lambda note: (
            note.start_seconds,
            -note.pitch,
            note.end_seconds,
            -note.confidence,
        )
    )
    return merged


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
            if parent.confidence <= 0:
                continue
            if candidate.confidence / parent.confidence >= ratio_limit:
                continue
            start_delta = candidate.start_seconds - parent.start_seconds
            near_onset = abs(start_delta) <= window_seconds + _BOUNDARY_EPSILON
            during_tail = (
                start_delta > window_seconds + _BOUNDARY_EPSILON
                and candidate.start_seconds <= parent.end_seconds + _BOUNDARY_EPSILON
            )
            if near_onset or during_tail:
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


def events_to_notes(
    events: Sequence[TranscribedNote],
    *,
    tempo_bpm: float,
) -> list[Note]:
    notes: list[Note] = []
    for event in events:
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
                bend=contour_to_bend_curve(event.bend, duration_beats),
                flags=[],
            )
        )
    notes.sort(key=note_order_key)
    return notes
