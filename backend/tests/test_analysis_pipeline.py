from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from typing import Any

import numpy as np
import pytest

from app.models.project import (
    AnalysisSettings,
    Note,
    QuantizationSettings,
    Tempo,
    TimeSignature,
    Tuning,
)
from app.services.analysis import analyze_transcription
from app.services.analysis_pipeline import (
    DEFAULT_PIPELINE_CONFIG,
    AnalysisPipelineConfig,
    BasicPitchConfig,
    BendSimplificationConfig,
    ConfidenceGateConfig,
    FilterConfig,
    HarmonicSuppressionConfig,
    HpssConfig,
    MergingConfig,
    OnsetRefinementConfig,
    SolverConfig,
)
from app.services.transcription import (
    BasicPitchTranscriber,
    ConditionedAudio,
    TranscribedNote,
    TranscriptionResult,
    apply_confidence_gate,
    condition_audio,
    condition_audio_components,
    confidence_gate_threshold,
    deduplicate_same_pitch,
    detect_percussive_onsets,
    events_to_notes,
    extract_frame_strength,
    extract_onset_strength,
    limit_simultaneous_notes,
    merge_legato_vibrato,
    refine_onsets,
    suppress_harmonic_phantoms,
)
from tests.conftest import transcribed_note


def test_default_analysis_settings_and_pipeline_config() -> None:
    settings = AnalysisSettings()
    assert settings.minimumNoteLengthMs == 75
    assert set(settings.model_dump()) == {
        "onsetThreshold",
        "frameThreshold",
        "minimumNoteLengthMs",
        "lowConfidenceThreshold",
        "modelVersion",
    }
    config = DEFAULT_PIPELINE_CONFIG
    assert config.filter == FilterConfig(lowHz=60, highHz=5000, order=4)
    assert config.hpss == HpssConfig(margin=1.0, kernelSize=31)
    assert config.basicPitch == BasicPitchConfig(minimumFrequency=60, maximumFrequency=5000)
    assert config.onsetRefinement == OnsetRefinementConfig(toleranceMs=40)
    assert config.harmonicSuppression == HarmonicSuppressionConfig(
        windowMs=75,
        intervalSemitones=[12, 19, 24, 28, 31, 34, 36],
        maxConfidenceRatio=0.85,
    )
    assert config.merging == MergingConfig(gapMs=30, semitoneWindow=1)
    assert config.confidenceGate == ConfidenceGateConfig(ratio=0.70, absoluteFloor=0.1)
    assert config.bendSimplification == BendSimplificationConfig(
        deadbandSemitones=0.5,
        toleranceSemitones=0.25,
        maxPoints=16,
    )
    assert config.solver == SolverConfig(
        onsetWindowMs=30.0,
        maxFret=24,
        fretWeight=1.0,
        stringWeight=0.5,
        preferredZoneMaxFret=9,
        zoneWeight=0.25,
        handSpanLimit=4,
        spanWeight=12.0,
        zigzagWeight=0.5,
    )


def test_condition_audio_applies_bandpass_then_hpss(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import librosa
    import scipy.signal

    source = np.array([0.1, 0.2, 0.3, 0.4], dtype=np.float32)
    filtered = np.array([0.2, 0.3, 0.4, 0.5], dtype=np.float32)
    harmonic = np.array([0.05, 0.05, 0.05, 0.05], dtype=np.float32)
    calls: dict[str, Any] = {}

    def fake_load(path: str, *, sr: int, mono: bool) -> tuple[np.ndarray, int]:
        calls["load"] = (path, sr, mono)
        return source, sr

    def fake_butter(order: int, freqs: list[float], *, btype: str, output: str) -> Any:
        calls["butter"] = (order, freqs, btype, output)
        return []

    def fake_sosfiltfilt(sos: Any, samples: np.ndarray) -> np.ndarray:
        calls["sosfiltfilt"] = (sos, samples)
        return filtered

    def fake_hpss(
        samples: np.ndarray, *, margin: float, kernel_size: int
    ) -> tuple[np.ndarray, Any]:
        calls["hpss"] = (samples, margin, kernel_size)
        return harmonic, np.zeros_like(samples)

    monkeypatch.setattr(librosa, "load", fake_load)
    monkeypatch.setattr(scipy.signal, "butter", fake_butter)
    monkeypatch.setattr(scipy.signal, "sosfiltfilt", fake_sosfiltfilt)
    monkeypatch.setattr(librosa.effects, "hpss", fake_hpss)

    result = condition_audio(tmp_path / "source.wav")

    assert calls["load"] == (str(tmp_path / "source.wav"), 22050, True)
    assert calls["butter"] == (4, [60.0 / (22050 / 2), 5000.0 / (22050 / 2)], "bandpass", "sos")
    assert calls["sosfiltfilt"] == ([], source)
    assert calls["hpss"] == (filtered, 1.0, 31)
    assert result is harmonic


def test_condition_audio_custom_filter_and_hpss_settings(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import librosa
    import scipy.signal

    calls: dict[str, Any] = {}

    def fake_load(_path: str, *, sr: int, mono: bool) -> tuple[np.ndarray, int]:
        return np.ones(128, dtype=np.float32), sr

    def fake_butter(order: int, freqs: list[float], *, btype: str, output: str) -> Any:
        calls["butter"] = (order, freqs, btype, output)
        return []

    def fake_sosfiltfilt(_sos: Any, samples: np.ndarray) -> np.ndarray:
        return samples

    def fake_hpss(
        samples: np.ndarray, *, margin: float, kernel_size: int
    ) -> tuple[np.ndarray, Any]:
        calls["hpss"] = (margin, kernel_size)
        return samples, samples

    monkeypatch.setattr(librosa, "load", fake_load)
    monkeypatch.setattr(scipy.signal, "butter", fake_butter)
    monkeypatch.setattr(scipy.signal, "sosfiltfilt", fake_sosfiltfilt)
    monkeypatch.setattr(librosa.effects, "hpss", fake_hpss)

    config = AnalysisPipelineConfig(
        filter=FilterConfig(lowHz=100, highHz=4000, order=2),
        hpss=HpssConfig(margin=2.5, kernelSize=15),
    )
    condition_audio(tmp_path / "source.wav", config)

    assert calls["butter"] == (2, [100 / 11025, 4000 / 11025], "bandpass", "sos")
    assert calls["hpss"] == (2.5, 15)


def test_condition_audio_pads_short_audio_before_zero_phase_filtering(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import librosa
    import scipy.signal

    source = np.array([0.1, -0.2, 0.3, -0.4], dtype=np.float32)
    captured: dict[str, Any] = {}
    original_sosfiltfilt = scipy.signal.sosfiltfilt

    def fake_load(_path: str, *, sr: int, mono: bool) -> tuple[np.ndarray, int]:
        return source, sr

    def spy_sosfiltfilt(sos: np.ndarray, samples: np.ndarray) -> np.ndarray:
        captured["input_length"] = samples.size
        return original_sosfiltfilt(sos, samples)

    def fake_hpss(
        samples: np.ndarray, *, margin: float, kernel_size: int
    ) -> tuple[np.ndarray, Any]:
        captured["hpss_samples"] = samples
        return samples, np.zeros_like(samples)

    monkeypatch.setattr(librosa, "load", fake_load)
    monkeypatch.setattr(scipy.signal, "sosfiltfilt", spy_sosfiltfilt)
    monkeypatch.setattr(librosa.effects, "hpss", fake_hpss)

    result = condition_audio(tmp_path / "short.wav")

    assert captured["input_length"] > source.size
    assert captured["hpss_samples"].shape == source.shape
    assert result is captured["hpss_samples"]


def test_condition_audio_components_returns_harmonic_and_percussive(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import librosa
    import scipy.signal

    source = np.ones(4096, dtype=np.float32)
    harmonic = np.full_like(source, 0.2)
    percussive = np.full_like(source, 0.7)

    monkeypatch.setattr(
        librosa,
        "load",
        lambda _path, *, sr, mono: (source, sr),
    )
    monkeypatch.setattr(scipy.signal, "butter", lambda *args, **kwargs: [])
    monkeypatch.setattr(scipy.signal, "sosfiltfilt", lambda _sos, samples: samples)
    monkeypatch.setattr(
        librosa.effects,
        "hpss",
        lambda _samples, *, margin, kernel_size: (harmonic, percussive),
    )

    result = condition_audio_components(tmp_path / "source.wav")

    assert result == ConditionedAudio(harmonic=harmonic, percussive=percussive, raw=source)


def test_detect_percussive_onsets_finds_click_times_and_handles_silence() -> None:
    sample_rate = 22050
    audio = np.zeros(sample_rate * 2, dtype=np.float32)
    for time_seconds in (0.2, 0.7, 1.3):
        start = int(time_seconds * sample_rate)
        audio[start : start + 200] = np.hanning(200) * 0.9

    peaks = detect_percussive_onsets(audio, sample_rate)

    assert len(peaks) == 3
    assert peaks == pytest.approx([0.2, 0.7, 1.3], abs=0.03)
    assert detect_percussive_onsets(np.zeros(4096, dtype=np.float32), sample_rate) == []


def test_condition_audio_silence_succeeds(tmp_path: Path) -> None:
    import soundfile

    path = tmp_path / "silence.wav"
    soundfile.write(str(path), np.zeros(4096, dtype=np.float32), 22050)
    result = condition_audio(path)
    assert result.shape == (4096,)
    assert np.isfinite(result).all()


def test_basic_pitch_transcriber_conditions_audio_and_sets_frequency_bounds(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import basic_pitch.inference

    from app.services import transcription

    raw_audio = np.linspace(-0.5, 0.5, 256, dtype=np.float32)
    harmonic_audio = np.sin(np.linspace(0, 2 * np.pi, 256)).astype(np.float32)
    percussive_audio = np.linspace(0, 1, 256, dtype=np.float32)
    observed: dict[str, Any] = {}

    monkeypatch.setattr(
        transcription,
        "condition_audio_components",
        lambda _path, _config: ConditionedAudio(
            harmonic=harmonic_audio,
            percussive=percussive_audio,
            raw=raw_audio,
        ),
    )

    def fake_detect_onsets(audio: np.ndarray) -> list[float]:
        observed["percussive_audio"] = audio
        return [0.05, 0.2]

    monkeypatch.setattr(transcription, "detect_percussive_onsets", fake_detect_onsets)

    class FakeModel:
        pass

    def fake_predict(audio_path: Any, model: Any, **kwargs: Any) -> tuple[None, None, list[Any]]:
        import soundfile

        observed["audio_path"] = audio_path
        observed["model"] = model
        observed["kwargs"] = kwargs
        observed["exists"] = Path(audio_path).exists()
        observed["audio"] = soundfile.read(str(audio_path))[0]
        return None, None, [(0.1, 0.4, 64, 0.8, None)]

    transcriber = BasicPitchTranscriber()
    monkeypatch.setattr(transcriber, "_get_model", lambda: FakeModel())
    monkeypatch.setattr(basic_pitch.inference, "predict", fake_predict)

    config = AnalysisPipelineConfig(
        basicPitch=BasicPitchConfig(minimumFrequency=82, maximumFrequency=880),
    )
    result = transcriber(
        tmp_path / "source.wav",
        AnalysisSettings(onsetThreshold=0.6, frameThreshold=0.4, minimumNoteLengthMs=90),
        config,
    )

    assert observed["exists"] is True
    assert Path(observed["audio_path"]).name == "model_input.wav"
    assert observed["audio"] == pytest.approx(raw_audio, abs=2e-4)
    assert observed["kwargs"] == {
        "onset_threshold": 0.6,
        "frame_threshold": 0.4,
        "minimum_note_length": 90,
        "minimum_frequency": 82,
        "maximum_frequency": 880,
    }
    assert observed["percussive_audio"] is percussive_audio
    assert result == TranscriptionResult(
        notes=[TranscribedNote(pitch=64, start_seconds=0.1, end_seconds=0.4, confidence=0.8)],
        onset_peaks=(0.05, 0.2),
    )


def test_onset_refinement_snaps_start_to_nearest_peak_preserving_duration() -> None:
    matched = transcribed_note(60, 1.0, 1.4, confidence=0.8)
    unmatched = transcribed_note(67, 2.0, 2.3, confidence=0.7)

    refined = refine_onsets([matched, unmatched], [0.9, 1.02, 1.2, 2.5], tolerance_ms=40)

    assert refined == [
        transcribed_note(60, 1.02, 1.42, confidence=0.8),
        unmatched,
    ]


def test_refine_onsets_preserves_onset_and_frame_strength_evidence() -> None:
    note = transcribed_note(
        60,
        1.02,
        1.5,
        onset_strength=0.77,
        frame_strength=0.66,
    )

    refined = refine_onsets([note], [1.0])

    assert refined[0].start_seconds == pytest.approx(1.0)
    assert refined[0].onset_strength == pytest.approx(0.77)
    assert refined[0].frame_strength == pytest.approx(0.66)


def test_onset_refinement_tolerance_bounds_and_non_negative_start() -> None:
    on_boundary = transcribed_note(60, 1.2, 1.4, confidence=0.8)
    just_outside = transcribed_note(62, 2.0401, 2.2, confidence=0.8)
    near_zero = transcribed_note(64, 0.02, 0.2, confidence=0.8)
    tied = transcribed_note(65, 3.5, 3.6, confidence=0.8)

    refined = refine_onsets(
        [on_boundary, just_outside, near_zero, tied],
        [1.16, 2.0, 0.0, 3.47, 3.53],
    )

    assert refined[0].pitch == 60
    assert refined[0].start_seconds == pytest.approx(1.16)
    assert refined[0].end_seconds == pytest.approx(1.36)
    assert refined[1] == just_outside
    assert refined[2].pitch == 64
    assert refined[2].start_seconds == pytest.approx(0.0)
    assert refined[2].end_seconds == pytest.approx(0.18)
    assert refined[3].pitch == 65
    assert refined[3].start_seconds == pytest.approx(3.47)
    assert refined[3].end_seconds == pytest.approx(3.57)


def test_merge_legato_vibrato_merges_same_pitch_overlap_and_short_gap() -> None:
    overlapping = [
        transcribed_note(60, 1.0, 1.5, confidence=0.7),
        transcribed_note(60, 1.49, 1.8, confidence=0.9),
    ]
    short_gap = [
        transcribed_note(64, 2.0, 2.4, confidence=0.6),
        transcribed_note(64, 2.4299, 2.8, confidence=0.5),
    ]
    at_gap_limit = [
        transcribed_note(64, 2.0, 2.4, confidence=0.6),
        transcribed_note(64, 2.43, 2.8, confidence=0.5),
    ]
    chain = [
        transcribed_note(67, 3.0, 3.4, confidence=0.5),
        transcribed_note(67, 3.39, 3.7, confidence=0.8),
        transcribed_note(67, 3.69, 4.0, confidence=0.6),
    ]

    assert merge_legato_vibrato(overlapping) == [
        TranscribedNote(pitch=60, start_seconds=1.0, end_seconds=1.8, confidence=0.9)
    ]
    assert merge_legato_vibrato(short_gap) == [
        TranscribedNote(pitch=64, start_seconds=2.0, end_seconds=2.8, confidence=0.6)
    ]
    assert set(merge_legato_vibrato(at_gap_limit)) == set(at_gap_limit)
    assert merge_legato_vibrato(chain) == [
        TranscribedNote(pitch=67, start_seconds=3.0, end_seconds=4.0, confidence=0.8)
    ]


def test_merge_legato_vibrato_semitone_window_rules() -> None:
    merged = merge_legato_vibrato(
        [
            transcribed_note(60, 1.0, 1.5, confidence=0.8),
            transcribed_note(61, 1.48, 1.8, confidence=0.6),
        ]
    )
    assert merged == [TranscribedNote(pitch=60, start_seconds=1.0, end_seconds=1.8, confidence=0.8)]

    same_start = [
        transcribed_note(60, 1.0, 1.5, confidence=0.8),
        transcribed_note(61, 1.0, 1.4, confidence=0.7),
    ]
    assert set(merge_legato_vibrato(same_start)) == set(same_start)

    far_pitch = [
        transcribed_note(60, 1.0, 1.5, confidence=0.8),
        transcribed_note(62, 1.48, 1.8, confidence=0.6),
    ]
    assert set(merge_legato_vibrato(far_pitch)) == set(far_pitch)

    at_gap_limit = [
        transcribed_note(60, 1.0, 1.5, confidence=0.8),
        transcribed_note(61, 1.53, 1.8, confidence=0.6),
    ]
    assert set(merge_legato_vibrato(at_gap_limit)) == set(at_gap_limit)

    transitive = [
        transcribed_note(60, 2.0, 2.8, confidence=0.9),
        transcribed_note(61, 2.78, 3.0, confidence=0.5),
        transcribed_note(62, 2.98, 3.5, confidence=0.8),
    ]
    assert merge_legato_vibrato(transitive) == [
        TranscribedNote(pitch=60, start_seconds=2.0, end_seconds=3.0, confidence=0.9),
        TranscribedNote(pitch=62, start_seconds=2.98, end_seconds=3.5, confidence=0.8),
    ]


def test_merge_legato_vibrato_keeps_same_pitch_reattacks_separate() -> None:
    first = transcribed_note(64, 0.0, 0.3, confidence=0.9)
    second = transcribed_note(64, 0.28, 0.6, confidence=0.8)

    assert merge_legato_vibrato([first, second], onset_peaks=[0.28]) == [first, second]
    assert merge_legato_vibrato([first, second], onset_peaks=[0.0]) == [
        TranscribedNote(pitch=64, start_seconds=0.0, end_seconds=0.6, confidence=0.9)
    ]


def test_deduplicate_same_pitch_preserves_overlapping_reattacks_with_onset() -> None:
    first = transcribed_note(64, 0.0, 0.3, confidence=0.9)
    second = transcribed_note(64, 0.28, 0.6, confidence=0.8)

    assert deduplicate_same_pitch([first, second], onset_peaks=[0.28]) == [first, second]
    assert deduplicate_same_pitch([first, second], onset_peaks=[0.0]) == [first]


def test_deduplicate_same_pitch_collapses_fragments_without_distinct_reattack() -> None:
    earlier = transcribed_note(64, 0.464, 0.546, confidence=0.59)
    later = transcribed_note(64, 0.534, 0.789, confidence=0.62)

    assert deduplicate_same_pitch([earlier, later], onset_peaks=[0.5341]) == [later]


@pytest.mark.parametrize("spacing", [0.12, 0.18])
def test_deduplicate_same_pitch_preserves_fast_reattacks_with_strong_onset_evidence(
    spacing: float,
) -> None:
    first = transcribed_note(64, 0.0, 0.4, confidence=0.9, onset_strength=0.8)
    second = transcribed_note(
        64,
        spacing,
        spacing + 0.4,
        confidence=0.8,
        onset_strength=0.7,
    )

    assert deduplicate_same_pitch([first, second], onset_peaks=[spacing]) == [first, second]
    assert deduplicate_same_pitch([first, second]) == [first, second]


def test_deduplicate_same_pitch_fast_reattack_requires_strong_onset_evidence() -> None:
    first = transcribed_note(64, 0.0, 0.4, confidence=0.9, onset_strength=0.8)
    weak_second = transcribed_note(64, 0.12, 0.5, confidence=0.8, onset_strength=0.2)
    no_evidence_second = transcribed_note(64, 0.12, 0.5, confidence=0.8)

    assert deduplicate_same_pitch([first, weak_second]) == [first]
    assert deduplicate_same_pitch([first, no_evidence_second]) == [first]
    assert deduplicate_same_pitch([first, weak_second], onset_peaks=[0.12]) == [first]


def test_fast_reattack_respects_refractory_floor_even_with_strong_onset() -> None:
    first = transcribed_note(64, 0.0, 0.3, confidence=0.9, onset_strength=0.9)
    too_close = transcribed_note(64, 0.07, 0.3, confidence=0.8, onset_strength=0.9)

    assert deduplicate_same_pitch([first, too_close], onset_peaks=[0.07]) == [first]


def test_extract_onset_strength_reads_posterior_window_for_note_pitch() -> None:
    output = {"onset": np.zeros((12, 88), dtype=np.float32)}
    output["onset"][5, 39] = 0.73
    output["onset"][6, 39] = 0.31
    start = 5 * 256 / 22050

    assert extract_onset_strength(output, start_seconds=start, pitch=60) == pytest.approx(0.73)
    assert extract_onset_strength(output, start_seconds=start, pitch=61) == pytest.approx(0.0)
    assert extract_onset_strength({}, start_seconds=start, pitch=60) is None


def test_extract_frame_strength_reads_note_posterior_window_for_note_pitch() -> None:
    output = {"note": np.zeros((20, 88), dtype=np.float32)}
    output["note"][5, 39] = 0.25
    output["note"][8, 39] = 0.81
    start = 5 * 256 / 22050
    end = 8 * 256 / 22050

    assert extract_frame_strength(
        output,
        start_seconds=start,
        end_seconds=end,
        pitch=60,
    ) == pytest.approx(0.81)
    assert extract_frame_strength(output, start_seconds=start, pitch=61) == pytest.approx(0.0)
    assert extract_frame_strength({}, start_seconds=start, pitch=60) is None


def test_merge_legato_vibrato_keeps_distinct_attacks_separate() -> None:
    between = [
        transcribed_note(60, 1.0, 1.5, confidence=0.8),
        transcribed_note(61, 1.48, 1.8, confidence=0.6),
    ]
    assert set(merge_legato_vibrato(between, onset_peaks=[1.2])) == set(between)
    assert set(merge_legato_vibrato(between, onset_peaks=[1.48])) == set(between)

    legato = [
        transcribed_note(60, 1.0, 1.5, confidence=0.8),
        transcribed_note(61, 1.48, 1.8, confidence=0.6),
    ]
    assert merge_legato_vibrato(legato, onset_peaks=[1.0]) == [
        TranscribedNote(pitch=60, start_seconds=1.0, end_seconds=1.8, confidence=0.8)
    ]


def test_merge_legato_vibrato_target_selection_and_deterministic_order() -> None:
    longer_second = merge_legato_vibrato(
        [
            transcribed_note(60, 1.0, 1.3, confidence=0.9),
            transcribed_note(61, 1.28, 1.68, confidence=0.5),
        ]
    )
    assert longer_second == [
        TranscribedNote(pitch=61, start_seconds=1.0, end_seconds=1.68, confidence=0.9)
    ]

    confidence_break = merge_legato_vibrato(
        [
            transcribed_note(60, 1.0, 1.4, confidence=0.4),
            transcribed_note(61, 1.39, 1.79, confidence=0.8),
        ]
    )
    assert confidence_break == [
        TranscribedNote(pitch=61, start_seconds=1.0, end_seconds=1.79, confidence=0.8)
    ]

    pitch_break = merge_legato_vibrato(
        [
            transcribed_note(62, 1.0, 1.4, confidence=0.7),
            transcribed_note(61, 1.39, 1.79, confidence=0.7),
        ]
    )
    assert pitch_break == [
        TranscribedNote(pitch=61, start_seconds=1.0, end_seconds=1.79, confidence=0.7)
    ]

    events = [
        transcribed_note(72, 2.0, 2.4, confidence=0.5),
        transcribed_note(64, 0.5, 0.7, confidence=0.6),
        transcribed_note(72, 2.39, 2.8, confidence=0.9),
    ]
    expected = [
        TranscribedNote(pitch=64, start_seconds=0.5, end_seconds=0.7, confidence=0.6),
        TranscribedNote(pitch=72, start_seconds=2.0, end_seconds=2.8, confidence=0.9),
    ]
    assert merge_legato_vibrato(events) == expected
    assert merge_legato_vibrato(list(reversed(events))) == expected


def test_harmonic_phantom_suppression_boundaries() -> None:
    parent = transcribed_note(57, 1.0, 1.01, confidence=0.9)

    at_window = transcribed_note(69, 1.075, 1.3, confidence=0.4)
    assert suppress_harmonic_phantoms([parent, at_window]) == [parent]

    outside_window = transcribed_note(69, 1.0751, 1.3, confidence=0.4)
    assert suppress_harmonic_phantoms([parent, outside_window]) == [parent, outside_window]

    equal_ratio = transcribed_note(69, 1.0, 1.3, confidence=0.9 * 0.85)
    assert suppress_harmonic_phantoms([parent, equal_ratio]) == [parent, equal_ratio]

    twelfth = transcribed_note(76, 1.01, 1.3, confidence=0.2)
    assert suppress_harmonic_phantoms([parent, twelfth]) == [parent]

    sixteenth = transcribed_note(73, 1.01, 1.3, confidence=0.2)
    assert suppress_harmonic_phantoms([parent, sixteenth]) == [parent, sixteenth]

    high_overtone = transcribed_note(57 + 34, 1.0, 1.3, confidence=0.1)
    assert suppress_harmonic_phantoms([parent, high_overtone]) == [parent]

    non_harmonic = transcribed_note(57 + 7, 1.0, 1.3, confidence=0.1)
    assert suppress_harmonic_phantoms([parent, non_harmonic]) == [parent, non_harmonic]


@pytest.mark.parametrize("interval", [12, 19, 24, 28, 31, 34, 36])
def test_harmonic_phantom_suppression_covers_all_default_intervals(interval: int) -> None:
    parent = transcribed_note(50, 1.0, 1.5, confidence=0.9)
    overtone = transcribed_note(50 + interval, 1.0, 1.4, confidence=0.2)

    assert suppress_harmonic_phantoms([parent, overtone]) == [parent]


def test_harmonic_phantom_suppression_removes_delayed_tail_overtones() -> None:
    parent = transcribed_note(57, 1.0, 1.5, confidence=0.9)
    tail_overtone = transcribed_note(69, 1.25, 1.45, confidence=0.4)
    equal_ratio_tail = transcribed_note(69, 1.25, 1.45, confidence=0.9 * 0.85)
    after_parent = transcribed_note(69, 1.51, 1.6, confidence=0.4)

    assert suppress_harmonic_phantoms([parent, tail_overtone]) == [parent]
    assert suppress_harmonic_phantoms([parent, equal_ratio_tail]) == [parent, equal_ratio_tail]
    assert suppress_harmonic_phantoms([parent, after_parent]) == [parent, after_parent]


def test_harmonic_suppression_removes_strongest_first_and_preserves_order() -> None:
    strongest = transcribed_note(50, 0.0, 0.5, confidence=0.9)
    removed_parent = transcribed_note(69, 0.01, 0.5, confidence=0.4)
    would_be_grandchild = transcribed_note(88, 0.02, 0.5, confidence=0.05)
    unrelated = transcribed_note(55, 0.5, 1.0, confidence=0.1)

    result = suppress_harmonic_phantoms([unrelated, would_be_grandchild, removed_parent, strongest])

    assert result == [unrelated, would_be_grandchild, strongest]


def test_harmonic_suppression_configurable_thresholds_and_config_object() -> None:
    parent = transcribed_note(60, 1.0, 1.02, confidence=0.8)
    candidate = transcribed_note(72, 1.04, 1.2, confidence=0.3)
    config = AnalysisPipelineConfig(
        harmonicSuppression=HarmonicSuppressionConfig(
            windowMs=50,
            intervalSemitones=[12],
            maxConfidenceRatio=0.5,
        )
    )
    assert suppress_harmonic_phantoms([parent, candidate], config) == [parent]

    assert suppress_harmonic_phantoms([parent, candidate], max_confidence_ratio=0.2) == [
        parent,
        candidate,
    ]
    assert suppress_harmonic_phantoms(
        [parent, candidate],
        window_ms=10,
        interval_semitones=[12],
    ) == [parent, candidate]


def test_confidence_gate_uses_median_threshold_and_absolute_floor() -> None:
    notes = [
        transcribed_note(60, 0.0, 0.5, confidence=0.9),
        transcribed_note(62, 0.0, 0.5, confidence=0.8),
        transcribed_note(64, 0.0, 0.5, confidence=0.78),
        transcribed_note(65, 0.0, 0.5, confidence=0.19),
        transcribed_note(67, 0.0, 0.5, confidence=0.05),
    ]
    # Median 0.78 -> threshold max(0.10, 0.70 * 0.78) = 0.546.
    assert apply_confidence_gate(notes) == notes[:3]

    floor_dominated = [
        transcribed_note(60, 0.0, 0.5, confidence=0.12),
        transcribed_note(62, 0.0, 0.5, confidence=0.12),
        transcribed_note(64, 0.0, 0.5, confidence=0.11),
        transcribed_note(65, 0.0, 0.5, confidence=0.09),
    ]
    # Median 0.115 -> 0.70 * median = 0.0805, so the absolute 0.10 floor applies.
    assert confidence_gate_threshold(floor_dominated) == pytest.approx(0.10)
    assert apply_confidence_gate(floor_dominated) == floor_dominated[:3]


def test_confidence_gate_handles_empty_zero_median_and_user_notes() -> None:
    assert apply_confidence_gate([]) == []
    zero_confidences = [
        transcribed_note(60, 0.0, 0.5, confidence=0.0),
        transcribed_note(62, 0.0, 0.5, confidence=0.0),
    ]
    assert confidence_gate_threshold(zero_confidences) == pytest.approx(0.10)
    assert apply_confidence_gate(zero_confidences) == []

    user_notes = [
        SimpleNamespace(source="user", confidence=0.01),
        SimpleNamespace(source="user", confidence=0.0),
    ]
    assert confidence_gate_threshold(user_notes) == pytest.approx(0.10)
    assert apply_confidence_gate(user_notes) == user_notes

    confirmed_notes = [
        SimpleNamespace(source="detected", reviewStatus="confirmed", confidence=0.02),
    ]
    assert confidence_gate_threshold(confirmed_notes) == pytest.approx(0.10)
    assert apply_confidence_gate(confirmed_notes) == confirmed_notes

    edited_notes = [
        SimpleNamespace(source="detected", editedByUser=True, confidence=0.01),
    ]
    assert confidence_gate_threshold(edited_notes) == pytest.approx(0.10)
    assert apply_confidence_gate(edited_notes) == edited_notes

    detected = [
        SimpleNamespace(source="detected", confidence=0.8),
        SimpleNamespace(source="detected", confidence=0.8),
        SimpleNamespace(source="detected", confidence=0.8),
        SimpleNamespace(source="detected", confidence=0.2),
        SimpleNamespace(source="detected", confidence=0.15),
    ]
    all_notes = [*user_notes, *confirmed_notes, *edited_notes, *detected]
    # User, confirmed, and edited Notes are excluded from the median (0.8 -> 0.56);
    # the 0.2 and 0.15 detections drop.
    assert confidence_gate_threshold(all_notes) == pytest.approx(0.56)
    assert apply_confidence_gate(all_notes) == [
        *user_notes,
        *confirmed_notes,
        *edited_notes,
        *detected[:3],
    ]

    missing_confidence = SimpleNamespace(source="detected", confidence=None)
    user_missing_confidence = SimpleNamespace(source="user", confidence=None)
    assert apply_confidence_gate([missing_confidence]) == []
    assert apply_confidence_gate([user_missing_confidence]) == [user_missing_confidence]


def test_confidence_gate_never_gates_user_note_objects_and_supports_config() -> None:
    user_note = Note(
        id="note_user",
        pitch=60,
        startBeat=0,
        durationBeats=1,
        velocity=100,
        confidence=0.01,
        source="user",
        reviewStatus="unreviewed",
        editedByUser=True,
        position=None,
        flags=[],
    )
    detected_low = Note(
        id="note_low",
        pitch=62,
        startBeat=0,
        durationBeats=1,
        velocity=100,
        confidence=0.12,
        source="detected",
        reviewStatus="unreviewed",
        editedByUser=False,
        position=None,
        flags=[],
    )
    config = AnalysisPipelineConfig(
        confidenceGate=ConfidenceGateConfig(ratio=0.25, absoluteFloor=0.15),
    )
    assert apply_confidence_gate([user_note, detected_low], config) == [user_note]
    assert apply_confidence_gate(
        [user_note, detected_low],
        absolute_floor=0.05,
    ) == [user_note, detected_low]


def test_same_pitch_normalization_preserves_overlapping_reattacks_with_onset() -> None:
    events = [
        transcribed_note(64, 0.0, 0.5, confidence=0.9),
        transcribed_note(64, 0.4, 0.8, confidence=0.8),
    ]

    repeated = events_to_notes(
        limit_simultaneous_notes(
            deduplicate_same_pitch(events, onset_peaks=[0.4]),
        ),
        tempo_bpm=120.0,
    )
    assert [(note.startBeat, note.durationBeats, note.confidence) for note in repeated] == [
        (0.0, pytest.approx(1.0), 0.9),
        (pytest.approx(0.8), pytest.approx(0.8), 0.8),
    ]

    merged = events_to_notes(
        limit_simultaneous_notes(
            deduplicate_same_pitch(events, onset_peaks=[0.0]),
        ),
        tempo_bpm=120.0,
    )
    assert [(note.startBeat, note.durationBeats, note.confidence) for note in merged] == [
        (0.0, pytest.approx(1.0), 0.9)
    ]


def test_events_to_notes_skips_non_positive_durations_and_sorts() -> None:
    assert events_to_notes([], tempo_bpm=120) == []
    notes = events_to_notes(
        [
            transcribed_note(64, 0.0, 0.5),
            transcribed_note(60, 0.0, 0.0),
            transcribed_note(67, 0.25, 0.5),
        ],
        tempo_bpm=120,
    )
    assert [(note.pitch, note.startBeat, note.durationBeats) for note in notes] == [
        (64, 0.0, 1.0),
        (67, 0.5, 0.5),
    ]
    assert all(note.durationBeats > 0 for note in notes)


def test_analyze_transcription_injects_pipeline_cleanup_and_converts_beats() -> None:
    captured: dict[str, Any] = {}
    events = [
        transcribed_note(60, 0.0, 0.5, confidence=0.9),
        transcribed_note(72, 0.01, 0.4, confidence=0.3),
        transcribed_note(64, 0.5, 0.0, confidence=0.9),
        transcribed_note(67, 0.5, 1.0, confidence=0.01),
    ]

    def transcriber(
        wav_path: Path,
        analysis: AnalysisSettings,
        pipeline_config: AnalysisPipelineConfig,
    ) -> list[TranscribedNote]:
        captured["wav_path"] = wav_path
        captured["analysis"] = analysis
        captured["config"] = pipeline_config
        return events

    config = AnalysisPipelineConfig(
        harmonicSuppression=HarmonicSuppressionConfig(windowMs=25),
        confidenceGate=ConfidenceGateConfig(ratio=0.25, absoluteFloor=0.10),
    )
    analysis = AnalysisSettings()
    tuning = Tuning(
        id="standard",
        name="Standard E",
        strings=[
            {"string": 6, "openPitch": 40},
            {"string": 5, "openPitch": 45},
            {"string": 4, "openPitch": 50},
            {"string": 3, "openPitch": 55},
            {"string": 2, "openPitch": 59},
            {"string": 1, "openPitch": 64},
        ],
    )
    notes, measures, quantization = analyze_transcription(
        Path("source.wav"),
        transcriber,
        analysis,
        Tempo(bpm=120, source="manual", confidence=None),
        tuning,
        TimeSignature(numerator=4, denominator=4),
        QuantizationSettings(enabled=False, grid="1/16"),
        config,
    )

    assert captured["wav_path"] == Path("source.wav")
    assert captured["analysis"] == analysis
    assert captured["config"] is config
    assert [(note.pitch, note.startBeat, note.durationBeats) for note in notes] == [(60, 0.0, 1.0)]
    assert quantization == QuantizationSettings(enabled=False, grid="1/16")
    assert measures


def _analyze_events(
    transcriber: Any,
    config: AnalysisPipelineConfig = DEFAULT_PIPELINE_CONFIG,
) -> list[Note]:
    notes, _measures, _quantization = analyze_transcription(
        Path("source.wav"),
        transcriber,
        AnalysisSettings(),
        Tempo(bpm=120, source="manual", confidence=None),
        Tuning(
            id="standard",
            name="Standard E",
            strings=[
                {"string": 6, "openPitch": 40},
                {"string": 5, "openPitch": 45},
                {"string": 4, "openPitch": 50},
                {"string": 3, "openPitch": 55},
                {"string": 2, "openPitch": 59},
                {"string": 1, "openPitch": 64},
            ],
        ),
        TimeSignature(numerator=4, denominator=4),
        QuantizationSettings(enabled=False, grid="1/16"),
        config,
    )
    return notes


def test_analyze_transcription_refines_onsets_before_phantom_suppression() -> None:
    def transcriber(
        _wav_path: Path,
        _analysis: AnalysisSettings,
    ) -> TranscriptionResult:
        return TranscriptionResult(
            notes=[
                transcribed_note(57, 0.0, 0.6, confidence=0.9),
                transcribed_note(69, 0.04, 0.4, confidence=0.4),
            ],
            onset_peaks=(0.02,),
        )

    notes = _analyze_events(transcriber)

    assert [(note.pitch, note.startBeat, note.durationBeats) for note in notes] == [
        (57, pytest.approx(0.04), pytest.approx(1.2))
    ]


def test_analyze_transcription_suppresses_phantoms_before_merging() -> None:
    def transcriber(_wav_path: Path, _analysis: AnalysisSettings) -> list[TranscribedNote]:
        return [
            transcribed_note(48, 0.0, 0.8, confidence=0.9),
            transcribed_note(60, 0.01, 0.5, confidence=0.2),
            transcribed_note(61, 0.5, 0.9, confidence=0.8),
        ]

    notes = _analyze_events(transcriber)

    assert [note.pitch for note in notes] == [48, 61]


def test_analyze_transcription_merges_before_confidence_gate() -> None:
    def transcriber(_wav_path: Path, _analysis: AnalysisSettings) -> list[TranscribedNote]:
        return [
            transcribed_note(60, 0.0, 0.5, confidence=0.95),
            transcribed_note(60, 0.48, 0.8, confidence=0.05),
            transcribed_note(72, 0.0, 0.5, confidence=0.9),
        ]

    notes = _analyze_events(transcriber)

    by_pitch = {note.pitch: note for note in notes}
    assert set(by_pitch) == {60, 72}
    assert by_pitch[60].startBeat == pytest.approx(0.0)
    assert by_pitch[60].durationBeats == pytest.approx(1.6)
    assert by_pitch[72].durationBeats == pytest.approx(1.0)


def test_analyze_transcription_passes_onset_peaks_to_merging() -> None:
    def transcriber(
        _wav_path: Path,
        _analysis: AnalysisSettings,
    ) -> TranscriptionResult:
        return TranscriptionResult(
            notes=[
                transcribed_note(60, 0.0, 0.5, confidence=0.8),
                transcribed_note(61, 0.48, 0.8, confidence=0.6),
            ],
            onset_peaks=(0.3,),
        )

    notes = _analyze_events(transcriber)

    assert [note.pitch for note in notes] == [60, 61]


def test_analyze_transcription_preserves_overlapping_same_pitch_reattacks() -> None:
    def transcriber(
        _wav_path: Path,
        _analysis: AnalysisSettings,
    ) -> TranscriptionResult:
        return TranscriptionResult(
            notes=[
                transcribed_note(60, 0.0, 0.5, confidence=0.9),
                transcribed_note(60, 0.4, 0.8, confidence=0.8),
            ],
            onset_peaks=(0.4,),
        )

    notes = [note for note in _analyze_events(transcriber) if note.pitch == 60]

    assert len(notes) == 2
    assert sorted(note.startBeat for note in notes) == pytest.approx([0.0, 0.8])


def test_merge_preserves_maximum_frame_strength_evidence() -> None:
    merged = merge_legato_vibrato(
        [
            transcribed_note(60, 0.0, 0.4, confidence=0.9, frame_strength=0.35),
            transcribed_note(60, 0.3, 0.7, confidence=0.8, frame_strength=0.72),
        ]
    )

    assert len(merged) == 1
    assert merged[0].frame_strength == pytest.approx(0.72)


def test_analyze_transcription_trace_splits_deduplication_and_note_cap() -> None:
    def transcriber(
        _wav_path: Path,
        _analysis: AnalysisSettings,
    ) -> TranscriptionResult:
        return TranscriptionResult(
            notes=[
                transcribed_note(60, 1.0, 1.5, confidence=0.9, onset_strength=0.8),
                transcribed_note(60, 1.05, 1.6, confidence=0.8, onset_strength=0.2),
                *[
                    transcribed_note(pitch, 1.0, 1.2, confidence=0.9)
                    for pitch in (40, 42, 44, 46, 48, 50)
                ],
            ],
            onset_peaks=(1.05,),
        )

    stages: list[Any] = []
    notes, _measures, _quantization, analysis_diagnostics = analyze_transcription(
        Path("source.wav"),
        transcriber,
        AnalysisSettings(),
        Tempo(bpm=120, source="manual", confidence=None),
        Tuning(
            id="standard",
            name="Standard E",
            strings=[
                {"string": 6, "openPitch": 40},
                {"string": 5, "openPitch": 45},
                {"string": 4, "openPitch": 50},
                {"string": 3, "openPitch": 55},
                {"string": 2, "openPitch": 59},
                {"string": 1, "openPitch": 64},
            ],
        ),
        TimeSignature(numerator=4, denominator=4),
        QuantizationSettings(enabled=False, grid="1/16"),
        include_diagnostics=True,
        trace_stages=stages,
    )

    counts_by_stage = {stage.stage: len(stage.notes) for stage in stages}
    assert counts_by_stage["raw_decoded"] == 8
    assert counts_by_stage["after_merging"] == 8
    assert counts_by_stage["after_deduplication"] == 7
    assert counts_by_stage["after_note_cap"] == 6
    assert counts_by_stage["after_normalization"] == 6
    assert len(notes) == 6
    assert notes
    assert [note.pitch for note in notes if note.pitch == 60] == [60]
    assert analysis_diagnostics.counts.finalDetectedNotes == 6


def test_analyze_transcription_empty_events_succeeds() -> None:
    def transcriber(_wav_path: Path, _analysis: AnalysisSettings) -> list[TranscribedNote]:
        return []

    notes, measures, quantization = analyze_transcription(
        Path("quiet.wav"),
        transcriber,
        AnalysisSettings(),
        Tempo(bpm=120, source="manual", confidence=None),
        Tuning(
            id="standard",
            name="Standard E",
            strings=[
                {"string": 6, "openPitch": 40},
                {"string": 5, "openPitch": 45},
                {"string": 4, "openPitch": 50},
                {"string": 3, "openPitch": 55},
                {"string": 2, "openPitch": 59},
                {"string": 1, "openPitch": 64},
            ],
        ),
        TimeSignature(numerator=4, denominator=4),
        QuantizationSettings(enabled=True, grid="1/16"),
    )

    assert notes == []
    assert len(measures) == 1
    assert quantization == QuantizationSettings(enabled=True, grid="1/16")
