from __future__ import annotations

import contextlib
import hashlib
import io
import json
import tempfile
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from app.models.project import AnalysisSettings
from app.services.analysis_pipeline import DEFAULT_PIPELINE_CONFIG, AnalysisPipelineConfig
from app.services.transcription import (
    BASIC_PITCH_SAMPLE_RATE,
    extract_onset_strength,
)

POSTERIOR_CACHE_FORMAT = "basic-pitch-posterior-cache-v1"
_SUPPORTED_AUDIO_MODES = ("raw", "bandpassed", "harmonic", "blend")
_BASIC_PITCH_FFT_HOP = 256


@dataclass(frozen=True)
class DecodeOptions:
    onset_threshold: float = 0.5
    frame_threshold: float = 0.3
    minimum_note_length_ms: float = 75.0
    minimum_frequency: float = 60.0
    maximum_frequency: float = 5000.0
    infer_onsets: bool = True
    melodia_trick: bool = True


@dataclass(frozen=True)
class DecodedNote:
    pitch: int
    start_seconds: float
    end_seconds: float
    confidence: float
    onset_strength: float | None


@dataclass(frozen=True)
class CachedPosteriors:
    key: str
    arrays: dict[str, np.ndarray]
    metadata: dict[str, object]
    path: Path
    metadata_path: Path


def _bandpass_filter(
    samples: np.ndarray,
    sample_rate: int,
    config: AnalysisPipelineConfig,
) -> np.ndarray:
    from scipy.signal import butter, sosfiltfilt

    if samples.size == 0:
        return samples
    nyquist = sample_rate / 2.0
    sos = butter(
        config.filter.order,
        [config.filter.lowHz / nyquist, config.filter.highHz / nyquist],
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
            _bandpass_filter(samples, sample_rate, pipeline_config),
            dtype=np.float32,
        )

    from app.services.transcription import condition_audio_components

    components = condition_audio_components(wav_path, pipeline_config)
    return np.asarray(components.harmonic + components.percussive, dtype=np.float32)


def _analysis_payload(analysis: AnalysisSettings) -> dict[str, object]:
    return analysis.model_dump(mode="json")


def cache_key(
    wav_path: Path,
    *,
    audio_mode: str = "harmonic",
    analysis: AnalysisSettings | None = None,
    pipeline_config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
    model_version: str = "basic-pitch-0.4.0",
) -> str:
    resolved_analysis = analysis or AnalysisSettings()
    digest = hashlib.sha256()
    with Path(wav_path).open("rb") as wav_file:
        for chunk in iter(lambda: wav_file.read(1024 * 1024), b""):
            digest.update(chunk)
    key_payload = {
        "audioMode": audio_mode,
        "analysis": _analysis_payload(resolved_analysis),
        "pipelineConfig": pipeline_config.model_dump(mode="json"),
        "modelVersion": model_version,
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
            * (BASIC_PITCH_SAMPLE_RATE / _BASIC_PITCH_FFT_HOP)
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
            )
        )
    return tuple(decoded)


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
    analysis: AnalysisSettings | None = None,
    pipeline_config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
    model: object | None = None,
) -> CachedPosteriors:
    resolved_analysis = analysis or AnalysisSettings()
    key = cache_key(
        wav_path,
        audio_mode=audio_mode,
        analysis=resolved_analysis,
        pipeline_config=pipeline_config,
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
            "analysis": _analysis_payload(resolved_analysis),
            "pipelineConfig": pipeline_config.model_dump(mode="json"),
            "modelVersion": "basic-pitch-0.4.0",
        },
    )


def sweep_decoder_options(
    model_output: Mapping[str, np.ndarray],
    options: Sequence[DecodeOptions],
) -> list[tuple[DecodeOptions, tuple[DecodedNote, ...]]]:
    return [(option, decode_with_options(model_output, option)) for option in options]
