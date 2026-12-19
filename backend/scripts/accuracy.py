from __future__ import annotations

import json
import math
import random
import statistics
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
from app.models.project import Note as ProjectNote
from app.services.analysis import (
    AnalysisDiagnosticsMetrics,
    PipelineTraceStage,
    analyze_transcription,
)
from app.services.analysis_pipeline import (
    DEFAULT_PIPELINE_CONFIG,
    AnalysisPipelineConfig,
    SolverConfig,
)
from app.services.fretboard import solve_positions
from app.services.tempo import detect_tempo
from app.services.transcription import (
    BasicPitchTranscriber,
    TranscribedNote,
    Transcriber,
)
from app.services.tunings import default_tuning

ONSET_TOLERANCE_SECONDS = 0.05
_TOLERANCE_EPSILON = 1e-9
DIAGNOSTIC_ONSET_TOLERANCES_MS = (25, 50, 75)
REPEAT_MAX_SPACING_SECONDS = 0.25
BOOTSTRAP_SAMPLES = 400
BOOTSTRAP_SEED = 20_261_219
CONFIDENCE_BIN_COUNT = 10
NEARBY_PITCH_SEMITONES = 2
NEARBY_ONSET_SECONDS = 0.15
REPEAT_SAME_PITCH_WINDOW_SECONDS = 0.25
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


def validate_fixture_wav(audio_path: Path, *, allow_long_audio: bool = False) -> float:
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
    if frame_count < MIN_FIXTURE_FRAMES or (
        not allow_long_audio and frame_count > MAX_FIXTURE_FRAMES
    ):
        duration_seconds = frame_count / sample_rate
        duration_requirement = "at least 3 seconds" if allow_long_audio else "3-8 seconds"
        raise FixtureValidationError(
            f"Fixture audio {audio_path} must be {duration_requirement} long, "
            f"found {duration_seconds:.3f} seconds"
        )
    return frame_count / sample_rate


def load_fixtures(manifest_path: Path, *, allow_long_audio: bool = False) -> FixtureDataset:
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
        duration_seconds = validate_fixture_wav(audio_path, allow_long_audio=allow_long_audio)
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
    after_deduplication: int = 0
    after_note_cap: int = 0


@dataclass(frozen=True)
class MissedNoteDiagnostic:
    truth_index: int
    pitch: int
    start_seconds: float
    last_matched_stage: str | None
    removed_by: str | None
    category: str
    previous_same_pitch_spacing_seconds: float | None = None
    raw_onset_strength: float | None = None
    raw_frame_strength: float | None = None


@dataclass(frozen=True)
class FalsePositiveDiagnostic:
    detected_index: int
    pitch: int
    start_seconds: float
    confidence: float | None
    category: str
    related_pitch: int | None = None
    parent_confidence_ratio: float | None = None
    while_parent_tail: bool = False


@dataclass(frozen=True)
class PositionOracleMetrics:
    truth_notes: int
    solver_exact: int
    solver_valid_alternatives: int
    solver_unpositioned: int
    solver_accuracy: float
    solver_playable_alternatives: int = 0


@dataclass(frozen=True)
class ConfidenceCalibrationMetrics:
    evaluated: int
    ece: float
    brier: float


@dataclass(frozen=True)
class BootstrapSummary:
    samples: int
    note_precision_ci95: tuple[float, float]
    note_recall_ci95: tuple[float, float]
    note_f1_ci95: tuple[float, float]
    position_accuracy_ci95: tuple[float, float]


@dataclass(frozen=True)
class RepeatBucketMetrics:
    label: str
    truth: int
    matched: int
    recall: float


@dataclass(frozen=True)
class ClipDiagnostics:
    onset_tolerances: tuple[OnsetToleranceMetrics, ...]
    repeat_truth: int
    repeat_matched: int
    duplicate_pitch_truth: int
    harmonic_false_positives: int
    stages: StageDiagnostics
    false_negatives: tuple[MissedNoteDiagnostic, ...] = ()
    false_positives: tuple[FalsePositiveDiagnostic, ...] = ()
    position_oracle: PositionOracleMetrics | None = None
    position_valid_alternatives: int = 0
    confidence_calibration: ConfidenceCalibrationMetrics | None = None
    repeat_buckets: tuple[RepeatBucketMetrics, ...] = ()
    subharmonic_false_positives: int = 0
    tail_harmonic_false_positives: int = 0
    position_playable_alternatives: int = 0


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
    macro_precision: float = 0.0
    macro_recall: float = 0.0
    macro_f1: float = 0.0
    bootstrap: BootstrapSummary | None = None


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
        "repeatBuckets": {
            item.label: {
                "truth": item.truth,
                "matched": item.matched,
                "recall": item.recall,
            }
            for item in diagnostics.repeat_buckets
        },
        "duplicatePitchTruth": diagnostics.duplicate_pitch_truth,
        "harmonicFalsePositives": diagnostics.harmonic_false_positives,
        "subharmonicFalsePositives": diagnostics.subharmonic_false_positives,
        "tailHarmonicFalsePositives": diagnostics.tail_harmonic_false_positives,
        "positionValidAlternatives": diagnostics.position_valid_alternatives,
        "positionPlayableAlternatives": diagnostics.position_playable_alternatives,
        "positionOracle": (
            {
                "truthNotes": diagnostics.position_oracle.truth_notes,
                "solverExact": diagnostics.position_oracle.solver_exact,
                "solverValidAlternatives": (diagnostics.position_oracle.solver_valid_alternatives),
                "solverPlayableAlternatives": (
                    diagnostics.position_oracle.solver_playable_alternatives
                ),
                "solverUnpositioned": diagnostics.position_oracle.solver_unpositioned,
                "solverAccuracy": diagnostics.position_oracle.solver_accuracy,
            }
            if diagnostics.position_oracle is not None
            else None
        ),
        "confidenceCalibration": (
            {
                "evaluated": diagnostics.confidence_calibration.evaluated,
                "ece": diagnostics.confidence_calibration.ece,
                "brier": diagnostics.confidence_calibration.brier,
            }
            if diagnostics.confidence_calibration is not None
            else None
        ),
        "falseNegatives": [
            {
                "truthIndex": item.truth_index,
                "pitch": item.pitch,
                "startSeconds": item.start_seconds,
                "lastMatchedStage": item.last_matched_stage,
                "removedBy": item.removed_by,
                "category": item.category,
                "previousSamePitchSpacingSeconds": item.previous_same_pitch_spacing_seconds,
                "rawOnsetStrength": item.raw_onset_strength,
                "rawFrameStrength": item.raw_frame_strength,
            }
            for item in diagnostics.false_negatives
        ],
        "falsePositives": [
            {
                "detectedIndex": item.detected_index,
                "pitch": item.pitch,
                "startSeconds": item.start_seconds,
                "confidence": item.confidence,
                "category": item.category,
                "relatedPitch": item.related_pitch,
                "parentConfidenceRatio": item.parent_confidence_ratio,
                "whileParentTail": item.while_parent_tail,
            }
            for item in diagnostics.false_positives
        ],
        "stages": {
            "rawDetected": stages.raw_detected,
            "afterOnsetRefinement": stages.after_onset_refinement,
            "harmonicsSuppressed": stages.harmonics_suppressed,
            "mergedNotes": stages.merged_notes,
            "gateRemoved": stages.gate_removed,
            "afterDeduplication": stages.after_deduplication,
            "afterNoteCap": stages.after_note_cap,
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
        "macroNotePrecision": aggregate.macro_precision,
        "macroNoteRecall": aggregate.macro_recall,
        "macroNoteF1": aggregate.macro_f1,
        "bootstrap": (
            {
                "samples": aggregate.bootstrap.samples,
                "notePrecisionCi95": list(aggregate.bootstrap.note_precision_ci95),
                "noteRecallCi95": list(aggregate.bootstrap.note_recall_ci95),
                "noteF1Ci95": list(aggregate.bootstrap.note_f1_ci95),
                "positionAccuracyCi95": list(aggregate.bootstrap.position_accuracy_ci95),
            }
            if aggregate.bootstrap is not None
            else None
        ),
    }


def _macro_average(values: Sequence[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def _bootstrap_summary(evaluations: Sequence[ClipEvaluation]) -> BootstrapSummary | None:
    if not evaluations:
        return None
    rng = random.Random(BOOTSTRAP_SEED)
    clip_count = len(evaluations)
    sampled_precisions: list[float] = []
    sampled_recalls: list[float] = []
    sampled_f1s: list[float] = []
    sampled_positions: list[float] = []
    for _ in range(BOOTSTRAP_SAMPLES):
        selected = [evaluations[rng.randrange(clip_count)] for _ in range(clip_count)]
        true_positives = sum(item.metrics.true_positives for item in selected)
        false_positives = sum(item.metrics.false_positives for item in selected)
        false_negatives = sum(item.metrics.false_negatives for item in selected)
        position_correct = sum(item.metrics.position_correct for item in selected)
        precision, recall, f1 = _precision_recall_f1(
            true_positives,
            false_positives,
            false_negatives,
        )
        sampled_precisions.append(precision)
        sampled_recalls.append(recall)
        sampled_f1s.append(f1)
        sampled_positions.append(_ratio(position_correct, true_positives))
    return BootstrapSummary(
        samples=BOOTSTRAP_SAMPLES,
        note_precision_ci95=_percentile_interval(sampled_precisions),
        note_recall_ci95=_percentile_interval(sampled_recalls),
        note_f1_ci95=_percentile_interval(sampled_f1s),
        position_accuracy_ci95=_percentile_interval(sampled_positions),
    )


def _percentile_interval(values: Sequence[float]) -> tuple[float, float]:
    if not values:
        return (0.0, 0.0)
    ordered = sorted(values)
    return (_percentile(ordered, 0.025), _percentile(ordered, 0.975))


def _percentile(ordered_values: Sequence[float], quantile: float) -> float:
    if len(ordered_values) == 1:
        return ordered_values[0]
    position = (len(ordered_values) - 1) * quantile
    lower = math.floor(position)
    upper = math.ceil(position)
    if lower == upper:
        return ordered_values[lower]
    fraction = position - lower
    return ordered_values[lower] + (ordered_values[upper] - ordered_values[lower]) * fraction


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
        macro_precision=_macro_average([item.metrics.precision for item in evaluations]),
        macro_recall=_macro_average([item.metrics.recall for item in evaluations]),
        macro_f1=_macro_average([item.metrics.f1 for item in evaluations]),
        bootstrap=_bootstrap_summary(evaluations),
    )


def _build_clip_diagnostics(
    truth_notes: Sequence[GroundTruthNote],
    detected_notes: Sequence[DetectedNote],
    *,
    analysis_diagnostics: AnalysisDiagnosticsMetrics,
    pipeline_config: AnalysisPipelineConfig,
    trace_stages: Sequence[PipelineTraceStage],
    tempo_bpm: float,
    tuning: Tuning,
    low_confidence_threshold: float,
    solver_config: SolverConfig,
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
    position_oracle = _build_position_oracle(
        truth_notes,
        tuning=tuning,
        tempo_bpm=tempo_bpm,
        low_confidence_threshold=low_confidence_threshold,
        solver_config=solver_config,
    )
    position_valid_alternatives = 0
    position_playable_alternatives = 0
    matched_sequence_playable = _position_sequence_is_playable(
        [
            (
                detected_notes[pair.detected_index].position,
                truth_notes[pair.truth_index].pitch,
                truth_notes[pair.truth_index].start_seconds,
                truth_notes[pair.truth_index].end_seconds,
            )
            for pair in matching.matches
        ],
        tuning,
        solver_config,
    )
    for pair in matching.matches:
        detected_position = detected_notes[pair.detected_index].position
        truth_position = truth_notes[pair.truth_index].position
        if detected_position == truth_position:
            continue
        if _is_playable_position(
            detected_position,
            truth_notes[pair.truth_index].pitch,
            tuning,
        ):
            position_valid_alternatives += 1
            if matched_sequence_playable:
                position_playable_alternatives += 1
    false_negatives = _build_missed_note_diagnostics(
        truth_notes,
        detected_notes,
        matching=matching,
        trace_stages=trace_stages,
        tempo_bpm=tempo_bpm,
    )
    false_positives = _build_false_positive_diagnostics(
        truth_notes,
        detected_notes,
        matching=matching,
        pipeline_config=pipeline_config,
    )
    harmonic_false_positives = sum(1 for item in false_positives if item.category == "harmonic")
    subharmonic_false_positives = sum(
        1 for item in false_positives if item.category == "subharmonic"
    )
    tail_harmonic_false_positives = sum(
        1 for item in false_positives if item.category == "harmonic" and item.while_parent_tail
    )
    repeat_buckets = _build_repeat_bucket_metrics(truth_notes, matched_truth_indices)
    trace_counts = {stage.stage: len(stage.notes) for stage in trace_stages}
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
            after_deduplication=trace_counts.get("after_deduplication", counts.finalDetectedNotes),
            after_note_cap=trace_counts.get("after_note_cap", counts.finalDetectedNotes),
        ),
        false_negatives=false_negatives,
        false_positives=false_positives,
        position_oracle=position_oracle,
        position_valid_alternatives=position_valid_alternatives,
        confidence_calibration=_confidence_calibration(detected_notes, matching),
        repeat_buckets=repeat_buckets,
        subharmonic_false_positives=subharmonic_false_positives,
        tail_harmonic_false_positives=tail_harmonic_false_positives,
        position_playable_alternatives=position_playable_alternatives,
    )


def _build_position_oracle(
    truth_notes: Sequence[GroundTruthNote],
    *,
    tuning: Tuning,
    tempo_bpm: float,
    low_confidence_threshold: float,
    solver_config: SolverConfig,
) -> PositionOracleMetrics:
    notes: list[ProjectNote] = []
    beats_per_second = tempo_bpm / 60.0
    for index, truth in enumerate(truth_notes):
        start_beat = truth.start_seconds * beats_per_second
        duration_beats = max((truth.end_seconds - truth.start_seconds) * beats_per_second, 1e-6)
        notes.append(
            ProjectNote(
                id=f"oracle-note-{index}",
                pitch=truth.pitch,
                startBeat=start_beat,
                durationBeats=duration_beats,
                velocity=100,
                confidence=1.0,
                source="detected",
            )
        )
    solved = solve_positions(
        notes,
        tuning,
        low_confidence_threshold,
        tempo_bpm,
        solver_config,
    )
    positions_by_id = {note.id: note.position for note in solved}
    exact = 0
    valid_alternatives = 0
    unpositioned = 0
    for truth, oracle_note in zip(truth_notes, notes, strict=True):
        position = positions_by_id.get(oracle_note.id)
        if position is None:
            unpositioned += 1
        elif position.string == truth.position.string and position.fret == truth.position.fret:
            exact += 1
        else:
            valid_alternatives += 1
    sequence_playable = _position_sequence_is_playable(
        [
            (
                positions_by_id.get(oracle_note.id),
                truth.pitch,
                truth.start_seconds,
                truth.end_seconds,
            )
            for truth, oracle_note in zip(truth_notes, notes, strict=True)
        ],
        tuning,
        solver_config,
    )
    playable_alternatives = valid_alternatives if sequence_playable else 0
    return PositionOracleMetrics(
        truth_notes=len(truth_notes),
        solver_exact=exact,
        solver_valid_alternatives=valid_alternatives,
        solver_unpositioned=unpositioned,
        solver_accuracy=_ratio(exact, len(truth_notes)),
        solver_playable_alternatives=playable_alternatives,
    )


def _position_sequence_is_playable(
    items: Sequence[tuple[Position | None, int, float, float]],
    tuning: Tuning,
    solver_config: SolverConfig,
) -> bool:
    if not items:
        return True
    if any(
        not _is_playable_position(position, pitch, tuning)
        for position, pitch, _start, _end in items
    ):
        return False
    positioned = [
        (position, start_seconds, end_seconds)
        for position, _pitch, start_seconds, end_seconds in items
        if position is not None
    ]
    positioned.sort(key=lambda item: item[1])
    for index, (position, start_seconds, end_seconds) in enumerate(positioned):
        for other_position, other_start, other_end in positioned[index + 1 :]:
            if other_start >= end_seconds:
                break
            if (
                position.string == other_position.string
                and start_seconds < other_end
                and other_start < end_seconds
            ):
                return False
    onset_window_seconds = solver_config.onsetWindowMs / 1000.0
    for _position, anchor_start, _anchor_end in positioned:
        group_frets = [
            position.fret
            for position, start_seconds, _end_seconds in positioned
            if abs(start_seconds - anchor_start) <= onset_window_seconds and position.fret > 0
        ]
        if group_frets and max(group_frets) - min(group_frets) > solver_config.handSpanLimit:
            return False
    return True


def _is_playable_position(
    position: Position | None,
    pitch: int,
    tuning: Tuning,
) -> bool:
    if position is None:
        return False
    return any(
        tuning_string.string == position.string
        and tuning_string.openPitch + position.fret == pitch
        and 0 <= position.fret <= 24
        for tuning_string in tuning.strings
    )


def _stage_notes_as_detected(
    stage: PipelineTraceStage,
    *,
    tempo_bpm: float,
) -> list[DetectedNote]:
    seconds_per_beat = 60.0 / tempo_bpm
    converted: list[DetectedNote] = []
    for item in stage.notes:
        if isinstance(item, ProjectNote):
            converted.append(
                DetectedNote(
                    pitch=item.pitch,
                    start_seconds=item.startBeat * seconds_per_beat,
                    end_seconds=(item.startBeat + item.durationBeats) * seconds_per_beat,
                    position=(
                        Position(string=item.position.string, fret=item.position.fret)
                        if item.position is not None
                        else None
                    ),
                    confidence=item.confidence,
                )
            )
        elif isinstance(item, TranscribedNote):
            converted.append(
                DetectedNote(
                    pitch=item.pitch,
                    start_seconds=item.start_seconds,
                    end_seconds=item.end_seconds,
                    position=None,
                    confidence=item.confidence,
                )
            )
    return converted


_STAGE_REMOVAL_LABELS = {
    "after_onset_refinement": "onset_refinement",
    "after_harmonic_suppression": "harmonic_suppression",
    "after_merging": "merging",
    "after_confidence_gate": "confidence_gate",
    "after_deduplication": "deduplication",
    "after_note_cap": "note_cap",
    "after_normalization": "normalization",
    "final_positioned": "positioning",
}


def _raw_strength_for_truth(
    truth: GroundTruthNote,
    trace_stages: Sequence[PipelineTraceStage],
) -> tuple[float | None, float | None]:
    raw_stage = next((stage for stage in trace_stages if stage.stage == "raw_decoded"), None)
    if raw_stage is None:
        return None, None
    candidates = [
        item
        for item in raw_stage.notes
        if isinstance(item, TranscribedNote)
        and item.pitch == truth.pitch
        and abs(item.start_seconds - truth.start_seconds) <= REPEAT_SAME_PITCH_WINDOW_SECONDS
    ]
    if not candidates:
        return None, None
    nearest = min(candidates, key=lambda item: abs(item.start_seconds - truth.start_seconds))
    return nearest.onset_strength, nearest.frame_strength


def _previous_same_pitch_spacing(
    truth_notes: Sequence[GroundTruthNote],
    truth_index: int,
) -> float | None:
    truth = truth_notes[truth_index]
    previous_starts = [
        previous.start_seconds
        for previous in truth_notes[:truth_index]
        if previous.pitch == truth.pitch and previous.start_seconds < truth.start_seconds
    ]
    if not previous_starts:
        return None
    return truth.start_seconds - max(previous_starts)


def _build_missed_note_diagnostics(
    truth_notes: Sequence[GroundTruthNote],
    detected_notes: Sequence[DetectedNote],
    *,
    matching: NoteMatching,
    trace_stages: Sequence[PipelineTraceStage],
    tempo_bpm: float,
) -> tuple[MissedNoteDiagnostic, ...]:
    staged_notes = [
        (stage.stage, _stage_notes_as_detected(stage, tempo_bpm=tempo_bpm))
        for stage in trace_stages
    ]
    diagnostics: list[MissedNoteDiagnostic] = []
    for truth_index in matching.misses:
        truth = truth_notes[truth_index]
        last_stage_name: str | None = None
        last_stage_index = -1
        for stage_index, (stage_name, notes) in enumerate(staged_notes):
            stage_match = match_notes([truth], notes)
            if not stage_match.matches:
                continue
            last_stage_name = stage_name
            last_stage_index = stage_index
        removed_by: str | None = None
        category: str
        if last_stage_name is None:
            raw_notes = staged_notes[0][1] if staged_notes else detected_notes
            if any(
                note.pitch == truth.pitch
                and abs(note.start_seconds - truth.start_seconds)
                <= REPEAT_SAME_PITCH_WINDOW_SECONDS
                for note in raw_notes
            ):
                category = "onset_outside_tolerance"
            else:
                category = "not_decoded"
        elif last_stage_index == len(staged_notes) - 1:
            category = "final_mismatch"
        else:
            next_stage = staged_notes[last_stage_index + 1][0]
            removed_by = _STAGE_REMOVAL_LABELS.get(next_stage, next_stage)
            category = f"removed_by_{removed_by}"
        previous_spacing = _previous_same_pitch_spacing(truth_notes, truth_index)
        raw_onset_strength, raw_frame_strength = _raw_strength_for_truth(truth, trace_stages)
        diagnostics.append(
            MissedNoteDiagnostic(
                truth_index=truth_index,
                pitch=truth.pitch,
                start_seconds=truth.start_seconds,
                last_matched_stage=last_stage_name,
                removed_by=removed_by,
                category=category,
                previous_same_pitch_spacing_seconds=previous_spacing,
                raw_onset_strength=raw_onset_strength,
                raw_frame_strength=raw_frame_strength,
            )
        )
    return tuple(diagnostics)


def _build_false_positive_diagnostics(
    truth_notes: Sequence[GroundTruthNote],
    detected_notes: Sequence[DetectedNote],
    *,
    matching: NoteMatching,
    pipeline_config: AnalysisPipelineConfig,
) -> tuple[FalsePositiveDiagnostic, ...]:
    harmonic_intervals = set(pipeline_config.harmonicSuppression.intervalSemitones)
    harmonic_window = pipeline_config.harmonicSuppression.windowMs / 1000.0
    matched_detected_indexes = {pair.detected_index for pair in matching.matches}
    diagnostics: list[FalsePositiveDiagnostic] = []
    for extra_index in matching.extras:
        extra = detected_notes[extra_index]
        category = "other"
        related_pitch: int | None = None
        parent_confidence_ratio: float | None = None
        while_parent_tail = False
        if any(
            note.pitch == extra.pitch
            and abs(note.start_seconds - extra.start_seconds) <= ONSET_TOLERANCE_SECONDS
            for note in truth_notes
        ):
            category = "duplicate_pitch_fragment"
            related_pitch = extra.pitch
        elif any(
            note.pitch == extra.pitch
            and abs(note.start_seconds - extra.start_seconds) <= REPEAT_SAME_PITCH_WINDOW_SECONDS
            for note in truth_notes
        ):
            category = "onset_outside_tolerance"
            related_pitch = extra.pitch
        else:
            other_indexes = [index for index in range(len(detected_notes)) if index != extra_index]
            preferred_indexes = [
                index for index in other_indexes if index in matched_detected_indexes
            ]
            for candidate_parent in preferred_indexes + [
                index for index in other_indexes if index not in matched_detected_indexes
            ]:
                parent = detected_notes[candidate_parent]
                active_during_extra = (
                    abs(parent.start_seconds - extra.start_seconds) <= harmonic_window
                    or parent.start_seconds <= extra.start_seconds <= parent.end_seconds
                )
                if not active_during_extra:
                    continue
                if extra.pitch > parent.pitch and extra.pitch - parent.pitch in harmonic_intervals:
                    category = "harmonic"
                    related_pitch = parent.pitch
                    if extra.confidence is not None and parent.confidence:
                        parent_confidence_ratio = extra.confidence / parent.confidence
                    while_parent_tail = (
                        parent.start_seconds + harmonic_window
                        < extra.start_seconds
                        <= parent.end_seconds
                    )
                    break
                if parent.pitch > extra.pitch and parent.pitch - extra.pitch in harmonic_intervals:
                    category = "subharmonic"
                    related_pitch = parent.pitch
                    if extra.confidence is not None and parent.confidence:
                        parent_confidence_ratio = extra.confidence / parent.confidence
                    while_parent_tail = (
                        parent.start_seconds + harmonic_window
                        < extra.start_seconds
                        <= parent.end_seconds
                    )
                    break
        if category == "other":
            nearby_truth = [
                note
                for note in truth_notes
                if abs(note.pitch - extra.pitch) <= NEARBY_PITCH_SEMITONES
                and abs(note.start_seconds - extra.start_seconds) <= NEARBY_ONSET_SECONDS
            ]
            if nearby_truth:
                category = "pitch_confusion"
                related_pitch = min(
                    nearby_truth,
                    key=lambda note: (
                        abs(note.pitch - extra.pitch),
                        abs(note.start_seconds - extra.start_seconds),
                    ),
                ).pitch
        diagnostics.append(
            FalsePositiveDiagnostic(
                detected_index=extra_index,
                pitch=extra.pitch,
                start_seconds=extra.start_seconds,
                confidence=extra.confidence,
                category=category,
                related_pitch=related_pitch,
                parent_confidence_ratio=parent_confidence_ratio,
                while_parent_tail=while_parent_tail,
            )
        )
    return tuple(diagnostics)


def _confidence_calibration(
    detected_notes: Sequence[DetectedNote],
    matching: NoteMatching,
) -> ConfidenceCalibrationMetrics | None:
    matched_indexes = {pair.detected_index for pair in matching.matches}
    observations = [
        (note.confidence, 1.0 if index in matched_indexes else 0.0)
        for index, note in enumerate(detected_notes)
        if note.confidence is not None
    ]
    if not observations:
        return None
    brier = statistics.fmean((confidence - outcome) ** 2 for confidence, outcome in observations)
    bins: dict[int, list[tuple[float, float]]] = {}
    for confidence, outcome in observations:
        bin_index = min(
            int(confidence * CONFIDENCE_BIN_COUNT),
            CONFIDENCE_BIN_COUNT - 1,
        )
        bins.setdefault(bin_index, []).append((confidence, outcome))
    ece = 0.0
    for entries in bins.values():
        average_confidence = statistics.fmean(item[0] for item in entries)
        average_outcome = statistics.fmean(item[1] for item in entries)
        ece += len(entries) / len(observations) * abs(average_outcome - average_confidence)
    return ConfidenceCalibrationMetrics(
        evaluated=len(observations),
        ece=ece,
        brier=brier,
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
    return repeat_indices


def _build_repeat_bucket_metrics(
    truth: Sequence[GroundTruthNote],
    matched_truth_indices: set[int],
) -> tuple[RepeatBucketMetrics, ...]:
    counts = {"under_100ms": [0, 0], "100_to_249ms": [0, 0], "250ms_and_over": [0, 0]}
    for index, note in enumerate(truth):
        spacings = [
            note.start_seconds - previous.start_seconds
            for previous_index, previous in enumerate(truth[:index])
            if previous.pitch == note.pitch and note.start_seconds > previous.start_seconds
        ]
        if not spacings:
            continue
        spacing = min(spacings)
        if spacing < 0.1:
            label = "under_100ms"
        elif spacing < REPEAT_MAX_SPACING_SECONDS:
            label = "100_to_249ms"
        else:
            label = "250ms_and_over"
        counts[label][0] += 1
        if index in matched_truth_indices:
            counts[label][1] += 1
    return tuple(
        RepeatBucketMetrics(
            label=label,
            truth=values[0],
            matched=values[1],
            recall=_ratio(values[1], values[0]),
        )
        for label, values in counts.items()
    )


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
    resolved_tuning = clip.tuning or default_tuning()
    tempo = resolved_tempo_detector(audio_path)
    trace_stages: list[PipelineTraceStage] = []
    notes, _measures, quantization, analysis_diagnostics = analyze_transcription(
        audio_path,
        resolved_transcriber,
        resolved_analysis_settings,
        tempo,
        resolved_tuning,
        DEFAULT_TIME_SIGNATURE,
        QuantizationSettings(enabled=True),
        resolved_pipeline_config,
        include_diagnostics=True,
        trace_stages=trace_stages,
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
            confidence=note.confidence,
        )
        for note in notes
    ]
    truth_notes = [event.to_ground_truth() for event in clip.events]
    metrics = evaluate_notes(truth_notes, detected_notes)
    diagnostics = _build_clip_diagnostics(
        truth_notes,
        detected_notes,
        analysis_diagnostics=analysis_diagnostics,
        pipeline_config=resolved_pipeline_config,
        trace_stages=trace_stages,
        tempo_bpm=tempo.bpm,
        tuning=resolved_tuning,
        low_confidence_threshold=resolved_analysis_settings.lowConfidenceThreshold,
        solver_config=resolved_pipeline_config.solver,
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
    allow_long_audio: bool = False,
) -> EvaluationReport:
    dataset = load_fixtures(manifest_path, allow_long_audio=allow_long_audio)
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
    confidence: float | None = None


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
