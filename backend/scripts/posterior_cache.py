from __future__ import annotations

import contextlib
import hashlib
import io
import json
import tempfile
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from app.models.project import (
    DEFAULT_TIME_SIGNATURE,
    MODEL_VERSION,
    AnalysisSettings,
    QuantizationSettings,
    Tempo,
    TimeSignature,
    Tuning,
)
from app.services.analysis import PipelineTraceStage, analyze_transcription
from app.services.analysis_pipeline import DEFAULT_PIPELINE_CONFIG, AnalysisPipelineConfig
from app.services.tempo import detect_tempo
from app.services.transcription import (
    BASIC_PITCH_FFT_HOP,
    BASIC_PITCH_SAMPLE_RATE,
    TranscribedNote,
    TranscriptionResult,
    bandpass_filter,
    extract_frame_strength,
    extract_onset_strength,
)
from app.services.tunings import default_tuning

POSTERIOR_CACHE_FORMAT = "basic-pitch-posterior-cache-v1"
_SUPPORTED_AUDIO_MODES = ("raw", "bandpassed", "harmonic", "blend")
_DEFAULT_ANALYSIS = AnalysisSettings()
_DEFAULT_BASIC_PITCH = DEFAULT_PIPELINE_CONFIG.basicPitch


@dataclass(frozen=True)
class DecodeOptions:
    onset_threshold: float = _DEFAULT_ANALYSIS.onsetThreshold
    frame_threshold: float = _DEFAULT_ANALYSIS.frameThreshold
    minimum_note_length_ms: float = _DEFAULT_ANALYSIS.minimumNoteLengthMs
    minimum_frequency: float = _DEFAULT_BASIC_PITCH.minimumFrequency
    maximum_frequency: float = _DEFAULT_BASIC_PITCH.maximumFrequency
    infer_onsets: bool = True
    melodia_trick: bool = True


@dataclass(frozen=True)
class DecodedNote:
    pitch: int
    start_seconds: float
    end_seconds: float
    confidence: float
    onset_strength: float | None
    frame_strength: float | None = None


@dataclass(frozen=True)
class CachedPosteriors:
    key: str
    arrays: dict[str, np.ndarray]
    metadata: dict[str, object]
    path: Path
    metadata_path: Path


def condition_audio_mode(
    wav_path: Path,
    *,
    audio_mode: str = "harmonic",
    pipeline_config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
) -> np.ndarray:
    if audio_mode not in _SUPPORTED_AUDIO_MODES:
        raise ValueError(
            f"Unsupported audio mode {audio_mode!r}; expected one of {_SUPPORTED_AUDIO_MODES}"
        )
    import librosa

    if audio_mode == "harmonic":
        from app.services.transcription import condition_audio_components

        return condition_audio_components(wav_path, pipeline_config).harmonic

    samples, sample_rate = librosa.load(
        str(wav_path),
        sr=BASIC_PITCH_SAMPLE_RATE,
        mono=True,
    )
    if audio_mode == "raw":
        return np.asarray(samples, dtype=np.float32)
    if audio_mode == "bandpassed":
        return np.asarray(
            bandpass_filter(samples, sample_rate, pipeline_config),
            dtype=np.float32,
        )

    from app.services.transcription import condition_audio_components

    components = condition_audio_components(wav_path, pipeline_config)
    return np.asarray(components.harmonic + components.percussive, dtype=np.float32)


def cache_key(
    wav_path: Path,
    *,
    audio_mode: str = "harmonic",
    pipeline_config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
    model_key: str = MODEL_VERSION,
) -> str:
    digest = hashlib.sha256()
    with Path(wav_path).open("rb") as wav_file:
        for chunk in iter(lambda: wav_file.read(1024 * 1024), b""):
            digest.update(chunk)
    key_payload = {
        "audioMode": audio_mode,
        "pipelineConfig": pipeline_config.model_dump(mode="json"),
        "modelKey": model_key,
        "audioSha256": digest.hexdigest(),
    }
    canonical = json.dumps(key_payload, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(canonical).hexdigest()


def capture_basic_pitch_posteriors(
    wav_path: Path,
    *,
    audio_mode: str = "harmonic",
    pipeline_config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
    model: object | None = None,
) -> dict[str, np.ndarray]:
    import soundfile
    from basic_pitch import ICASSP_2022_MODEL_PATH
    from basic_pitch.inference import Model, run_inference

    conditioned = condition_audio_mode(
        wav_path,
        audio_mode=audio_mode,
        pipeline_config=pipeline_config,
    )
    resolved_model = model or Model(ICASSP_2022_MODEL_PATH)
    with tempfile.TemporaryDirectory() as temp_dir:
        conditioned_path = Path(temp_dir) / f"{audio_mode}.wav"
        soundfile.write(
            str(conditioned_path),
            np.clip(conditioned, -1.0, 1.0),
            BASIC_PITCH_SAMPLE_RATE,
            subtype="PCM_16",
        )
        with contextlib.redirect_stdout(io.StringIO()):
            model_output = run_inference(conditioned_path, resolved_model)
    return {str(name): np.asarray(value) for name, value in model_output.items()}


def decode_with_options(
    model_output: Mapping[str, np.ndarray],
    options: DecodeOptions | None = None,
) -> tuple[DecodedNote, ...]:
    from basic_pitch.note_creation import model_output_to_notes

    resolved = options or DecodeOptions()
    min_note_len = int(
        np.round(
            resolved.minimum_note_length_ms
            / 1000.0
            * (BASIC_PITCH_SAMPLE_RATE / BASIC_PITCH_FFT_HOP)
        )
    )
    _midi, note_events = model_output_to_notes(
        model_output,
        onset_thresh=resolved.onset_threshold,
        frame_thresh=resolved.frame_threshold,
        infer_onsets=resolved.infer_onsets,
        min_note_len=min_note_len,
        min_freq=resolved.minimum_frequency,
        max_freq=resolved.maximum_frequency,
        include_pitch_bends=False,
        melodia_trick=resolved.melodia_trick,
    )
    decoded: list[DecodedNote] = []
    for event in note_events:
        start_seconds, end_seconds, pitch, amplitude = event[:4]
        decoded.append(
            DecodedNote(
                pitch=int(pitch),
                start_seconds=float(start_seconds),
                end_seconds=float(end_seconds),
                confidence=max(0.0, min(1.0, float(amplitude))),
                onset_strength=extract_onset_strength(
                    model_output,
                    start_seconds=float(start_seconds),
                    pitch=int(pitch),
                ),
                frame_strength=extract_frame_strength(
                    model_output,
                    start_seconds=float(start_seconds),
                    end_seconds=float(end_seconds),
                    pitch=int(pitch),
                ),
            )
        )
    return tuple(decoded)


def posterior_onset_peaks(
    model_output: Mapping[str, np.ndarray],
    *,
    threshold: float = 0.5,
    min_gap_seconds: float = 0.04,
) -> tuple[float, ...]:
    """Detect onset times directly from Basic Pitch onset posteriors."""
    onset = model_output.get("onset")
    if onset is None:
        return ()
    array = np.asarray(onset)
    if array.ndim != 2 or array.shape[0] == 0 or array.shape[1] == 0:
        return ()
    envelope = np.max(array, axis=1)
    candidates: list[tuple[int, float]] = []
    for index in range(array.shape[0]):
        value = float(envelope[index])
        if value < threshold:
            continue
        left = max(0, index - 1)
        right = min(array.shape[0], index + 2)
        if value < float(np.max(envelope[left:right])):
            continue
        candidates.append((index, value))
    selected: list[tuple[int, float]] = []
    frame_seconds = BASIC_PITCH_FFT_HOP / BASIC_PITCH_SAMPLE_RATE
    for index, value in candidates:
        if selected and (index - selected[-1][0]) * frame_seconds < min_gap_seconds:
            if value > selected[-1][1]:
                selected[-1] = (index, value)
            continue
        selected.append((index, value))
    return tuple(index * frame_seconds for index, _value in selected)


def decoded_notes_to_transcribed(notes: Sequence[DecodedNote]) -> list[TranscribedNote]:
    return [
        TranscribedNote(
            pitch=note.pitch,
            start_seconds=note.start_seconds,
            end_seconds=note.end_seconds,
            confidence=note.confidence,
            onset_strength=note.onset_strength,
            frame_strength=note.frame_strength,
        )
        for note in notes
    ]


def posterior_transcription(
    model_output: Mapping[str, np.ndarray],
    options: DecodeOptions | None = None,
    *,
    onset_peak_threshold: float = 0.5,
    onset_peaks: Sequence[float] | None = None,
) -> TranscriptionResult:
    decoded = decode_with_options(model_output, options)
    resolved_peaks = (
        tuple(onset_peaks)
        if onset_peaks is not None
        else posterior_onset_peaks(
            model_output,
            threshold=onset_peak_threshold,
        )
    )
    return TranscriptionResult(
        notes=decoded_notes_to_transcribed(decoded),
        onset_peaks=resolved_peaks,
    )


@dataclass(frozen=True)
class PosteriorReplayTranscriber:
    model_output: Mapping[str, np.ndarray]
    options: DecodeOptions | None = None
    onset_peak_threshold: float = 0.5
    onset_peaks: Sequence[float] | None = None
    _results: list[TranscriptionResult] = field(default_factory=list, repr=False, compare=False)

    def __call__(
        self,
        _wav_path: Path,
        _analysis: AnalysisSettings,
        _pipeline_config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
    ) -> TranscriptionResult:
        result = posterior_transcription(
            self.model_output,
            self.options,
            onset_peak_threshold=self.onset_peak_threshold,
            onset_peaks=self.onset_peaks,
        )
        self._results.append(result)
        return result

    @property
    def results(self) -> tuple[TranscriptionResult, ...]:
        return tuple(self._results)


def replay_posteriors(
    wav_path: Path,
    model_output: Mapping[str, np.ndarray],
    options: DecodeOptions | None = None,
    *,
    analysis: AnalysisSettings | None = None,
    tempo: Tempo | None = None,
    tuning: Tuning | None = None,
    time_signature: TimeSignature = DEFAULT_TIME_SIGNATURE,
    quantization: QuantizationSettings | None = None,
    pipeline_config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
    include_diagnostics: bool = False,
    trace_stages: list[PipelineTraceStage] | None = None,
    onset_peak_threshold: float = 0.5,
    onset_peaks: Sequence[float] | None = None,
):
    resolved_analysis = analysis or AnalysisSettings()
    resolved_tempo = tempo or detect_tempo(wav_path)
    resolved_quantization = quantization or QuantizationSettings(enabled=True)
    transcriber = PosteriorReplayTranscriber(
        model_output=model_output,
        options=options,
        onset_peak_threshold=onset_peak_threshold,
        onset_peaks=onset_peaks,
    )
    return analyze_transcription(
        wav_path,
        transcriber,
        resolved_analysis,
        resolved_tempo,
        tuning or default_tuning(),
        time_signature,
        resolved_quantization,
        pipeline_config,
        include_diagnostics=include_diagnostics,
        trace_stages=trace_stages,
    )


def save_posterior_cache(
    cache_dir: Path,
    key: str,
    model_output: Mapping[str, np.ndarray],
    *,
    metadata: Mapping[str, object] | None = None,
) -> CachedPosteriors:
    cache_dir = Path(cache_dir)
    cache_dir.mkdir(parents=True, exist_ok=True)
    arrays = {name: np.asarray(value) for name, value in model_output.items()}
    path = cache_dir / f"{key}.npz"
    metadata_path = cache_dir / f"{key}.json"
    np.savez_compressed(path, **arrays)
    saved_metadata: dict[str, object] = {
        "format": POSTERIOR_CACHE_FORMAT,
        "key": key,
        "arrays": {
            name: {
                "shape": list(array.shape),
                "dtype": str(array.dtype),
            }
            for name, array in arrays.items()
        },
    }
    if metadata is not None:
        saved_metadata.update(metadata)
    metadata_path.write_text(
        json.dumps(saved_metadata, indent=2, sort_keys=True),
        encoding="utf-8",
    )
    return CachedPosteriors(
        key=key,
        arrays=arrays,
        metadata=saved_metadata,
        path=path,
        metadata_path=metadata_path,
    )


def load_posterior_cache(cache_dir: Path, key: str) -> CachedPosteriors:
    cache_dir = Path(cache_dir)
    path = cache_dir / f"{key}.npz"
    metadata_path = cache_dir / f"{key}.json"
    if not path.is_file() or not metadata_path.is_file():
        raise FileNotFoundError(f"No cached posteriorgram for key {key} in {cache_dir}")
    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    if metadata.get("format") != POSTERIOR_CACHE_FORMAT:
        raise ValueError(f"Unsupported posterior cache format in {metadata_path}")
    with np.load(path, allow_pickle=False) as archive:
        arrays = {name: np.asarray(archive[name]) for name in archive.files}
    return CachedPosteriors(
        key=key,
        arrays=arrays,
        metadata=metadata,
        path=path,
        metadata_path=metadata_path,
    )


def capture_or_load_posteriors(
    wav_path: Path,
    cache_dir: Path,
    *,
    audio_mode: str = "harmonic",
    pipeline_config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
    model: object | None = None,
) -> CachedPosteriors:
    model_key = (
        MODEL_VERSION
        if model is None
        else f"{MODEL_VERSION}:{type(model).__module__}.{type(model).__qualname__}:{id(model)}"
    )
    key = cache_key(
        wav_path,
        audio_mode=audio_mode,
        pipeline_config=pipeline_config,
        model_key=model_key,
    )
    try:
        return load_posterior_cache(cache_dir, key)
    except FileNotFoundError:
        pass
    model_output = capture_basic_pitch_posteriors(
        wav_path,
        audio_mode=audio_mode,
        pipeline_config=pipeline_config,
        model=model,
    )
    return save_posterior_cache(
        cache_dir,
        key,
        model_output,
        metadata={
            "source": str(wav_path),
            "audioMode": audio_mode,
            "pipelineConfig": pipeline_config.model_dump(mode="json"),
            "modelKey": model_key,
            "modelVersion": MODEL_VERSION,
        },
    )


def sweep_decoder_options(
    model_output: Mapping[str, np.ndarray],
    options: Sequence[DecodeOptions],
) -> list[tuple[DecodeOptions, tuple[DecodedNote, ...]]]:
    return [(option, decode_with_options(model_output, option)) for option in options]
