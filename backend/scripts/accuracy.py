from __future__ import annotations

import json
import math
import wave
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)

from app.models.project import (
    DEFAULT_TIME_SIGNATURE,
    AnalysisSettings,
    Grid,
    QuantizationSettings,
    Tempo,
    Tuning,
)
from app.services.analysis import AnalysisDiagnosticsMetrics, analyze_transcription
from app.services.analysis_pipeline import DEFAULT_PIPELINE_CONFIG, AnalysisPipelineConfig
from app.services.tempo import detect_tempo
from app.services.transcription import BasicPitchTranscriber, Transcriber
from app.services.tunings import default_tuning

ONSET_TOLERANCE_SECONDS = 0.05
_TOLERANCE_EPSILON = 1e-9
DIAGNOSTIC_ONSET_TOLERANCES_MS = (25, 50, 75)
REPEAT_MAX_SPACING_SECONDS = 0.25
DEFAULT_FIXTURE_MANIFEST = (
    Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "guitar" / "manifest.json"
)

TempoDetector = Callable[[Path], Tempo]

SUPPORTED_SAMPLE_RATE = 44_100
SUPPORTED_CHANNELS = 1
SUPPORTED_SAMPLE_WIDTH_BYTES = 2
MIN_FIXTURE_DURATION_SECONDS = 3.0
MAX_FIXTURE_DURATION_SECONDS = 8.0
MIN_FIXTURE_FRAMES = int(MIN_FIXTURE_DURATION_SECONDS * SUPPORTED_SAMPLE_RATE)
MAX_FIXTURE_FRAMES = int(MAX_FIXTURE_DURATION_SECONDS * SUPPORTED_SAMPLE_RATE)


class FixtureValidationError(ValueError):
    pass


@dataclass(frozen=True)
class Position:
    string: int
    fret: int


class FixtureEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pitch: int = Field(ge=0, le=127)
    startSeconds: float = Field(ge=0)
    endSeconds: float
    string: int = Field(ge=1, le=6)
    fret: int = Field(ge=0, le=24)

    @field_validator("pitch", "string", "fret", mode="before")
    @classmethod
    def _validate_integer(cls, value: object) -> object:
        if isinstance(value, bool) or not isinstance(value, int):
            raise ValueError("must be an integer")
        return value

    @field_validator("startSeconds", "endSeconds", mode="before")
    @classmethod
    def _validate_number(cls, value: object) -> object:
        if isinstance(value, bool) or not isinstance(value, int | float):
            raise ValueError("must be a number")
        converted = float(value)
        if not math.isfinite(converted):
            raise ValueError("must be finite")
        return converted

    @model_validator(mode="after")
    def _validate_interval(self) -> FixtureEvent:
        if self.endSeconds <= self.startSeconds:
            raise ValueError("endSeconds must be greater than startSeconds")
        return self

    def to_ground_truth(self) -> GroundTruthNote:
        return GroundTruthNote(
            pitch=self.pitch,
            start_seconds=self.startSeconds,
            end_seconds=self.endSeconds,
            position=Position(string=self.string, fret=self.fret),
        )


class FixtureClip(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=120)
    file: str = Field(min_length=1)
    attribution: str = Field(min_length=1)
    license: str = Field(min_length=1)
    expectedGrid: Grid
    events: list[FixtureEvent] = Field(min_length=1)
    tuning: Tuning | None = None

    @field_validator("id", "attribution", "license", mode="after")
    @classmethod
    def _require_non_blank_text(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("must not be blank")
        return stripped

    @field_validator("file", mode="after")
    @classmethod
    def _require_relative_wav_path(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("must not be blank")
        path = Path(stripped)
        if path.is_absolute() or ".." in path.parts:
            raise ValueError("must be a relative path inside the fixture directory")
        if path.suffix.lower() != ".wav":
            raise ValueError("must reference a .wav file")
        return stripped


class FixtureManifest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    clips: list[FixtureClip]

    @model_validator(mode="after")
    def _validate_unique_clip_ids(self) -> FixtureManifest:
        ids = [clip.id for clip in self.clips]
        if len(ids) != len(set(ids)):
            raise ValueError("clip ids must be unique")
        return self


@dataclass(frozen=True)
class LoadedFixtureClip:
    clip: FixtureClip
    audio_path: Path
    duration_seconds: float


@dataclass(frozen=True)
class FixtureDataset:
    manifest_path: Path
    clips: tuple[LoadedFixtureClip, ...]
    skipped: tuple[str, ...]


def validate_fixture_wav(audio_path: Path) -> float:
    try:
        with wave.open(str(audio_path), "rb") as wav_file:
            channels = wav_file.getnchannels()
            sample_rate = wav_file.getframerate()
            sample_width = wav_file.getsampwidth()
            compression_type = wav_file.getcomptype()
            frame_count = wav_file.getnframes()
    except (OSError, EOFError, wave.Error) as exc:
        raise FixtureValidationError(f"Invalid WAV fixture {audio_path}: {exc}") from exc

    if channels != SUPPORTED_CHANNELS:
        raise FixtureValidationError(
            f"Fixture audio {audio_path} must be mono (1 channel), found {channels} channels"
        )
    if sample_rate != SUPPORTED_SAMPLE_RATE:
        raise FixtureValidationError(
            f"Fixture audio {audio_path} must be 44100 Hz, found {sample_rate} Hz"
        )
    if sample_width != SUPPORTED_SAMPLE_WIDTH_BYTES:
        raise FixtureValidationError(
            f"Fixture audio {audio_path} must be 16-bit PCM, found {sample_width * 8}-bit samples"
        )
    if compression_type != "NONE":
        raise FixtureValidationError(
            f"Fixture audio {audio_path} must be uncompressed PCM, found {compression_type!r}"
        )
    if frame_count < MIN_FIXTURE_FRAMES or frame_count > MAX_FIXTURE_FRAMES:
        duration_seconds = frame_count / sample_rate
        raise FixtureValidationError(
            f"Fixture audio {audio_path} must be 3-8 seconds long, "
            f"found {duration_seconds:.3f} seconds"
        )
    return frame_count / sample_rate


def load_fixtures(manifest_path: Path) -> FixtureDataset:
    manifest_path = Path(manifest_path)
    if not manifest_path.is_file():
        return FixtureDataset(
            manifest_path=manifest_path,
            clips=(),
            skipped=(
                f"Fixture manifest not found at {manifest_path}; add real clips or "
                "run the synthetic accuracy tests instead",
            ),
        )

    try:
        raw_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise FixtureValidationError(f"Invalid fixture manifest {manifest_path}: {exc}") from exc

    try:
        manifest = FixtureManifest.model_validate(raw_manifest)
    except ValidationError as exc:
        raise FixtureValidationError(f"Invalid fixture manifest {manifest_path}: {exc}") from exc

    if not manifest.clips:
        return FixtureDataset(
            manifest_path=manifest_path,
            clips=(),
            skipped=(f"Fixture manifest {manifest_path} contains no clips",),
        )

    loaded_clips: list[LoadedFixtureClip] = []
    skipped: list[str] = []
    for clip in manifest.clips:
        audio_path = manifest_path.parent / clip.file
        if not audio_path.is_file():
            skipped.append(
                f"Skipping clip {clip.id!r}: audio file {clip.file!r} is missing at {audio_path}"
            )
            continue
        duration_seconds = validate_fixture_wav(audio_path)
        loaded_clips.append(
            LoadedFixtureClip(
                clip=clip,
                audio_path=audio_path,
                duration_seconds=duration_seconds,
            )
        )

    if not loaded_clips:
        skipped.append(f"No usable fixture clips found for manifest {manifest_path}")
    return FixtureDataset(
        manifest_path=manifest_path,
        clips=tuple(loaded_clips),
        skipped=tuple(skipped),
    )


@dataclass(frozen=True)
class OnsetToleranceMetrics:
    tolerance_ms: int
    precision: float
    recall: float
    f1: float


@dataclass(frozen=True)
class GridCandidateMetrics:
    grid: Grid
    mean_residual_beats: float
    density_penalty: float
    triplet_bias: float
    total_score: float
    selected: bool


@dataclass(frozen=True)
class StageDiagnostics:
    raw_detected: int
    after_onset_refinement: int
    harmonics_suppressed: int
    merged_notes: int
    gate_removed: int
    final_detected_notes: int
    trimmed_notes: int
    unpositioned_notes: int
    grid_candidates: tuple[GridCandidateMetrics, ...]


@dataclass(frozen=True)
class ClipDiagnostics:
    onset_tolerances: tuple[OnsetToleranceMetrics, ...]
    repeat_truth: int
    repeat_matched: int
    duplicate_pitch_truth: int
    harmonic_false_positives: int
    stages: StageDiagnostics


@dataclass(frozen=True)
class ClipEvaluation:
    clip_id: str
    duration_seconds: float
    expected_grid: Grid
    actual_grid: Grid
    metrics: NoteMetrics
    diagnostics: ClipDiagnostics | None = None

    @property
    def grid_correct(self) -> bool:
        return self.actual_grid == self.expected_grid

    @property
    def grid_accuracy(self) -> float:
        return 1.0 if self.grid_correct else 0.0


@dataclass(frozen=True)
class AggregateMetrics:
    clip_count: int
    true_positives: int
    false_positives: int
    false_negatives: int
    precision: float
    recall: float
    f1: float
    position_correct: int
    position_matched: int
    position_accuracy: float
    grid_correct: int
    grid_accuracy: float


@dataclass(frozen=True)
class EvaluationReport:
    manifest_path: Path
    clips: tuple[ClipEvaluation, ...]
    skipped: tuple[str, ...]
    aggregate: AggregateMetrics | None

    def to_dict(self, *, include_details: bool = False) -> dict[str, object]:
        return {
            "manifest": str(self.manifest_path),
            "clips": [
                _clip_evaluation_to_dict(clip, include_details=include_details)
                for clip in self.clips
            ],
            "skipped": list(self.skipped),
            "aggregate": (
                _aggregate_metrics_to_dict(self.aggregate) if self.aggregate is not None else None
            ),
        }


def _common_metrics_payload(
    *,
    true_positives: int,
    false_positives: int,
    false_negatives: int,
    precision: float,
    recall: float,
    f1: float,
    position_correct: int,
    position_matched: int,
    position_accuracy: float,
) -> dict[str, object]:
    return {
        "truePositives": true_positives,
        "falsePositives": false_positives,
        "falseNegatives": false_negatives,
        "notePrecision": precision,
        "noteRecall": recall,
        "noteF1": f1,
        "positionCorrect": position_correct,
        "positionMatched": position_matched,
        "positionAccuracy": position_accuracy,
    }


def _diagnostics_to_dict(diagnostics: ClipDiagnostics) -> dict[str, object]:
    stages = diagnostics.stages
    return {
        "onsetTolerances": [
            {
                "toleranceMs": item.tolerance_ms,
                "notePrecision": item.precision,
                "noteRecall": item.recall,
                "noteF1": item.f1,
            }
            for item in diagnostics.onset_tolerances
        ],
        "repeatTruth": diagnostics.repeat_truth,
        "repeatMatched": diagnostics.repeat_matched,
        "repeatRecall": _ratio(diagnostics.repeat_matched, diagnostics.repeat_truth),
        "duplicatePitchTruth": diagnostics.duplicate_pitch_truth,
        "harmonicFalsePositives": diagnostics.harmonic_false_positives,
        "stages": {
            "rawDetected": stages.raw_detected,
            "afterOnsetRefinement": stages.after_onset_refinement,
            "harmonicsSuppressed": stages.harmonics_suppressed,
            "mergedNotes": stages.merged_notes,
            "gateRemoved": stages.gate_removed,
            "finalDetectedNotes": stages.final_detected_notes,
            "trimmedNotes": stages.trimmed_notes,
            "unpositionedNotes": stages.unpositioned_notes,
            "gridCandidates": [
                {
                    "grid": candidate.grid,
                    "meanResidualBeats": candidate.mean_residual_beats,
                    "densityPenalty": candidate.density_penalty,
                    "tripletBias": candidate.triplet_bias,
                    "totalScore": candidate.total_score,
                    "selected": candidate.selected,
                }
                for candidate in stages.grid_candidates
            ],
        },
    }


def _clip_evaluation_to_dict(
    clip: ClipEvaluation,
    *,
    include_details: bool = False,
) -> dict[str, object]:
    payload: dict[str, object] = {
        "id": clip.clip_id,
        "durationSeconds": clip.duration_seconds,
        "expectedGrid": clip.expected_grid,
        "actualGrid": clip.actual_grid,
        "gridCorrect": clip.grid_correct,
        "gridAccuracy": clip.grid_accuracy,
        **_common_metrics_payload(
            true_positives=clip.metrics.true_positives,
            false_positives=clip.metrics.false_positives,
            false_negatives=clip.metrics.false_negatives,
            precision=clip.metrics.precision,
            recall=clip.metrics.recall,
            f1=clip.metrics.f1,
            position_correct=clip.metrics.position_correct,
            position_matched=clip.metrics.position_matched,
            position_accuracy=clip.metrics.position_accuracy,
        ),
    }
    if include_details and clip.diagnostics is not None:
        payload["diagnostics"] = _diagnostics_to_dict(clip.diagnostics)
    return payload


def _aggregate_metrics_to_dict(aggregate: AggregateMetrics) -> dict[str, object]:
    return {
        "clipCount": aggregate.clip_count,
        **_common_metrics_payload(
            true_positives=aggregate.true_positives,
            false_positives=aggregate.false_positives,
            false_negatives=aggregate.false_negatives,
            precision=aggregate.precision,
            recall=aggregate.recall,
            f1=aggregate.f1,
            position_correct=aggregate.position_correct,
            position_matched=aggregate.position_matched,
            position_accuracy=aggregate.position_accuracy,
        ),
        "gridCorrect": aggregate.grid_correct,
        "gridAccuracy": aggregate.grid_accuracy,
    }


def aggregate_evaluations(
    evaluations: Sequence[ClipEvaluation],
) -> AggregateMetrics:
    true_positives = sum(item.metrics.true_positives for item in evaluations)
    false_positives = sum(item.metrics.false_positives for item in evaluations)
    false_negatives = sum(item.metrics.false_negatives for item in evaluations)
    position_correct = sum(item.metrics.position_correct for item in evaluations)
    grid_correct = sum(1 for item in evaluations if item.grid_correct)
    clip_count = len(evaluations)
    precision, recall, f1 = _precision_recall_f1(
        true_positives,
        false_positives,
        false_negatives,
    )
    return AggregateMetrics(
        clip_count=clip_count,
        true_positives=true_positives,
        false_positives=false_positives,
        false_negatives=false_negatives,
        precision=precision,
        recall=recall,
        f1=f1,
        position_correct=position_correct,
        position_matched=true_positives,
        position_accuracy=_ratio(position_correct, true_positives),
        grid_correct=grid_correct,
        grid_accuracy=_ratio(grid_correct, clip_count),
    )


def _build_clip_diagnostics(
    truth_notes: Sequence[GroundTruthNote],
    detected_notes: Sequence[DetectedNote],
    *,
    metrics: NoteMetrics,
    analysis_diagnostics: AnalysisDiagnosticsMetrics,
    pipeline_config: AnalysisPipelineConfig,
) -> ClipDiagnostics:
    tolerance_metrics = []
    for tolerance_ms in DIAGNOSTIC_ONSET_TOLERANCES_MS:
        tolerance_result = evaluate_notes(
            truth_notes,
            detected_notes,
            onset_tolerance_seconds=tolerance_ms / 1000.0,
        )
        tolerance_metrics.append(
            OnsetToleranceMetrics(
                tolerance_ms=tolerance_ms,
                precision=tolerance_result.precision,
                recall=tolerance_result.recall,
                f1=tolerance_result.f1,
            )
        )
    matching = match_notes(truth_notes, detected_notes)
    repeat_indices = _repeat_truth_indices(truth_notes)
    matched_truth_indices = {pair.truth_index for pair in matching.matches}
    harmonic_intervals = tuple(pipeline_config.harmonicSuppression.intervalSemitones)
    harmonic_false_positives = 0
    for extra_index in matching.extras:
        extra = detected_notes[extra_index]
        if any(
            other_index != extra_index
            and extra.pitch - other.pitch in harmonic_intervals
            and abs(extra.start_seconds - other.start_seconds)
            <= pipeline_config.harmonicSuppression.windowMs / 1000.0
            for other_index, other in enumerate(detected_notes)
        ):
            harmonic_false_positives += 1
    counts = analysis_diagnostics.counts
    grid_candidates = tuple(
        GridCandidateMetrics(
            grid=candidate.grid,
            mean_residual_beats=candidate.meanResidualBeats,
            density_penalty=candidate.densityPenalty,
            triplet_bias=candidate.tripletBias,
            total_score=candidate.totalScore,
            selected=candidate.selected,
        )
        for candidate in analysis_diagnostics.grid_selection.candidates
    )
    return ClipDiagnostics(
        onset_tolerances=tuple(tolerance_metrics),
        repeat_truth=len(repeat_indices),
        repeat_matched=len(repeat_indices & matched_truth_indices),
        duplicate_pitch_truth=_duplicate_pitch_truth_count(truth_notes),
        harmonic_false_positives=harmonic_false_positives,
        stages=StageDiagnostics(
            raw_detected=counts.rawDetected,
            after_onset_refinement=counts.afterOnsetRefinement,
            harmonics_suppressed=counts.harmonicsSuppressed,
            merged_notes=counts.mergedNotes,
            gate_removed=counts.gateRemoved,
            final_detected_notes=counts.finalDetectedNotes,
            trimmed_notes=counts.trimmedNotes,
            unpositioned_notes=counts.unpositionedNotes,
            grid_candidates=grid_candidates,
        ),
    )


def _repeat_truth_indices(truth: Sequence[GroundTruthNote]) -> set[int]:
    repeat_indices: set[int] = set()
    for index, note in enumerate(truth):
        for previous_index in range(index):
            previous = truth[previous_index]
            if (
                previous.pitch == note.pitch
                and 0 < note.start_seconds - previous.start_seconds < REPEAT_MAX_SPACING_SECONDS
            ):
                repeat_indices.add(index)
                repeat_indices.add(previous_index)
    return repeat_indices


def _duplicate_pitch_truth_count(truth: Sequence[GroundTruthNote]) -> int:
    return sum(
        1
        for index, note in enumerate(truth)
        if any(
            other_index != index
            and other.pitch == note.pitch
            and abs(other.start_seconds - note.start_seconds) <= ONSET_TOLERANCE_SECONDS
            for other_index, other in enumerate(truth)
        )
    )


def evaluate_clip(
    clip: FixtureClip,
    audio_path: Path,
    *,
    duration_seconds: float | None = None,
    transcriber: Transcriber | None = None,
    tempo_detector: TempoDetector | None = None,
    analysis_settings: AnalysisSettings | None = None,
    pipeline_config: AnalysisPipelineConfig | None = None,
) -> ClipEvaluation:
    resolved_duration = (
        duration_seconds if duration_seconds is not None else validate_fixture_wav(audio_path)
    )
    resolved_tempo_detector = tempo_detector or detect_tempo
    resolved_transcriber = transcriber or BasicPitchTranscriber()
    resolved_analysis_settings = analysis_settings or AnalysisSettings()
    resolved_pipeline_config = pipeline_config or DEFAULT_PIPELINE_CONFIG
    tempo = resolved_tempo_detector(audio_path)
    notes, _measures, quantization, analysis_diagnostics = analyze_transcription(
        audio_path,
        resolved_transcriber,
        resolved_analysis_settings,
        tempo,
        clip.tuning or default_tuning(),
        DEFAULT_TIME_SIGNATURE,
        QuantizationSettings(enabled=True),
        resolved_pipeline_config,
        include_diagnostics=True,
    )
    seconds_per_beat = 60.0 / tempo.bpm
    detected_notes = [
        DetectedNote(
            pitch=note.pitch,
            start_seconds=note.startBeat * seconds_per_beat,
            end_seconds=(note.startBeat + note.durationBeats) * seconds_per_beat,
            position=(
                Position(string=note.position.string, fret=note.position.fret)
                if note.position is not None
                else None
            ),
        )
        for note in notes
    ]
    truth_notes = [event.to_ground_truth() for event in clip.events]
    metrics = evaluate_notes(truth_notes, detected_notes)
    diagnostics = _build_clip_diagnostics(
        truth_notes,
        detected_notes,
        metrics=metrics,
        analysis_diagnostics=analysis_diagnostics,
        pipeline_config=resolved_pipeline_config,
    )
    return ClipEvaluation(
        clip_id=clip.id,
        duration_seconds=resolved_duration,
        expected_grid=clip.expectedGrid,
        actual_grid=quantization.grid,
        metrics=metrics,
        diagnostics=diagnostics,
    )


def evaluate_manifest(
    manifest_path: Path = DEFAULT_FIXTURE_MANIFEST,
    *,
    transcriber: Transcriber | None = None,
    tempo_detector: TempoDetector | None = None,
    analysis_settings: AnalysisSettings | None = None,
    pipeline_config: AnalysisPipelineConfig | None = None,
) -> EvaluationReport:
    dataset = load_fixtures(manifest_path)
    resolved_transcriber = transcriber
    if resolved_transcriber is None and dataset.clips:
        resolved_transcriber = BasicPitchTranscriber()
    evaluations = tuple(
        evaluate_clip(
            loaded.clip,
            loaded.audio_path,
            duration_seconds=loaded.duration_seconds,
            transcriber=resolved_transcriber,
            tempo_detector=tempo_detector,
            analysis_settings=analysis_settings,
            pipeline_config=pipeline_config,
        )
        for loaded in dataset.clips
    )
    return EvaluationReport(
        manifest_path=dataset.manifest_path,
        clips=evaluations,
        skipped=dataset.skipped,
        aggregate=(aggregate_evaluations(evaluations) if evaluations else None),
    )


@dataclass(frozen=True)
class GroundTruthNote:
    pitch: int
    start_seconds: float
    end_seconds: float
    position: Position


@dataclass(frozen=True)
class DetectedNote:
    pitch: int
    start_seconds: float
    end_seconds: float
    position: Position | None


@dataclass(frozen=True)
class NoteMatch:
    truth_index: int
    detected_index: int
    onset_delta_seconds: float


@dataclass(frozen=True)
class NoteMatching:
    matches: tuple[NoteMatch, ...]
    misses: tuple[int, ...]
    extras: tuple[int, ...]


@dataclass(frozen=True)
class NoteMetrics:
    true_positives: int
    false_positives: int
    false_negatives: int
    precision: float
    recall: float
    f1: float
    position_correct: int
    position_matched: int
    position_accuracy: float


def match_notes(
    truth: Sequence[GroundTruthNote],
    detected: Sequence[DetectedNote],
    *,
    onset_tolerance_seconds: float = ONSET_TOLERANCE_SECONDS,
) -> NoteMatching:
    candidates: list[list[int]] = []
    for expected in truth:
        matching_detections = [
            (abs(actual.start_seconds - expected.start_seconds), index)
            for index, actual in enumerate(detected)
            if actual.pitch == expected.pitch
            and abs(actual.start_seconds - expected.start_seconds)
            <= onset_tolerance_seconds + _TOLERANCE_EPSILON
        ]
        candidates.append([index for _delta, index in sorted(matching_detections)])

    truth_for_detection: dict[int, int] = {}

    def try_assign_detection(truth_index: int, visited: set[int]) -> bool:
        for detected_index in candidates[truth_index]:
            if detected_index in visited:
                continue
            visited.add(detected_index)
            existing_truth = truth_for_detection.get(detected_index)
            if existing_truth is None or try_assign_detection(existing_truth, visited):
                truth_for_detection[detected_index] = truth_index
                return True
        return False

    for truth_index in range(len(truth)):
        try_assign_detection(truth_index, set())

    detection_for_truth = {
        truth_index: detected_index for detected_index, truth_index in truth_for_detection.items()
    }
    matches = tuple(
        NoteMatch(
            truth_index=truth_index,
            detected_index=detection_for_truth[truth_index],
            onset_delta_seconds=(
                detected[detection_for_truth[truth_index]].start_seconds
                - truth[truth_index].start_seconds
            ),
        )
        for truth_index in sorted(detection_for_truth)
    )
    misses = tuple(
        truth_index for truth_index in range(len(truth)) if truth_index not in detection_for_truth
    )
    extras = tuple(
        detected_index
        for detected_index in range(len(detected))
        if detected_index not in truth_for_detection
    )
    return NoteMatching(matches=matches, misses=misses, extras=extras)


def _ratio(numerator: int, denominator: int) -> float:
    return numerator / denominator if denominator else 0.0


def _precision_recall_f1(
    true_positives: int,
    false_positives: int,
    false_negatives: int,
) -> tuple[float, float, float]:
    return (
        _ratio(true_positives, true_positives + false_positives),
        _ratio(true_positives, true_positives + false_negatives),
        _ratio(
            2 * true_positives,
            2 * true_positives + false_positives + false_negatives,
        ),
    )


def evaluate_notes(
    truth: Sequence[GroundTruthNote],
    detected: Sequence[DetectedNote],
    *,
    onset_tolerance_seconds: float = ONSET_TOLERANCE_SECONDS,
) -> NoteMetrics:
    matching = match_notes(
        truth,
        detected,
        onset_tolerance_seconds=onset_tolerance_seconds,
    )
    true_positives = len(matching.matches)
    false_positives = len(matching.extras)
    false_negatives = len(matching.misses)
    position_correct = sum(
        1
        for pair in matching.matches
        if detected[pair.detected_index].position == truth[pair.truth_index].position
    )
    precision, recall, f1 = _precision_recall_f1(
        true_positives,
        false_positives,
        false_negatives,
    )
    return NoteMetrics(
        true_positives=true_positives,
        false_positives=false_positives,
        false_negatives=false_negatives,
        precision=precision,
        recall=recall,
        f1=f1,
        position_correct=position_correct,
        position_matched=true_positives,
        position_accuracy=_ratio(position_correct, true_positives),
    )
