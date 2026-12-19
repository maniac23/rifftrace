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
)
from app.services.analysis import analyze_transcription
from app.services.tempo import detect_tempo
from app.services.transcription import BasicPitchTranscriber, Transcriber
from app.services.tunings import default_tuning

ONSET_TOLERANCE_SECONDS = 0.05
_TOLERANCE_EPSILON = 1e-9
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


class FixtureClip(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=120)
    file: str = Field(min_length=1)
    attribution: str = Field(min_length=1)
    license: str = Field(min_length=1)
    expectedGrid: Grid
    events: list[FixtureEvent] = Field(min_length=1)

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
class ClipEvaluation:
    clip_id: str
    duration_seconds: float
    expected_grid: Grid
    actual_grid: Grid
    metrics: NoteMetrics

    @property
    def grid_correct(self) -> bool:
        return self.actual_grid == self.expected_grid


@dataclass(frozen=True)
class AggregateMetrics:
    clip_count: int
    true_positives: int
    false_positives: int
    false_negatives: int
    precision: float
    recall: float
    f1: float
    fingering_correct: int
    fingering_matched: int
    fingering_accuracy: float
    grid_correct: int
    grid_accuracy: float


@dataclass(frozen=True)
class EvaluationReport:
    manifest_path: Path
    clips: tuple[ClipEvaluation, ...]
    skipped: tuple[str, ...]
    aggregate: AggregateMetrics | None

    def to_dict(self) -> dict[str, object]:
        return {
            "manifest": str(self.manifest_path),
            "clips": [_clip_evaluation_to_dict(clip) for clip in self.clips],
            "skipped": list(self.skipped),
            "aggregate": (
                _aggregate_metrics_to_dict(self.aggregate) if self.aggregate is not None else None
            ),
        }


def _clip_evaluation_to_dict(clip: ClipEvaluation) -> dict[str, object]:
    return {
        "id": clip.clip_id,
        "durationSeconds": clip.duration_seconds,
        "expectedGrid": clip.expected_grid,
        "actualGrid": clip.actual_grid,
        "gridCorrect": clip.grid_correct,
        "truePositives": clip.metrics.true_positives,
        "falsePositives": clip.metrics.false_positives,
        "falseNegatives": clip.metrics.false_negatives,
        "notePrecision": clip.metrics.precision,
        "noteRecall": clip.metrics.recall,
        "noteF1": clip.metrics.f1,
        "fingeringCorrect": clip.metrics.fingering_correct,
        "fingeringMatched": clip.metrics.fingering_matched,
        "fingeringAccuracy": clip.metrics.fingering_accuracy,
    }


def _aggregate_metrics_to_dict(aggregate: AggregateMetrics) -> dict[str, object]:
    return {
        "clipCount": aggregate.clip_count,
        "truePositives": aggregate.true_positives,
        "falsePositives": aggregate.false_positives,
        "falseNegatives": aggregate.false_negatives,
        "notePrecision": aggregate.precision,
        "noteRecall": aggregate.recall,
        "noteF1": aggregate.f1,
        "fingeringCorrect": aggregate.fingering_correct,
        "fingeringMatched": aggregate.fingering_matched,
        "fingeringAccuracy": aggregate.fingering_accuracy,
        "gridCorrect": aggregate.grid_correct,
        "gridAccuracy": aggregate.grid_accuracy,
    }


def aggregate_evaluations(
    evaluations: Sequence[ClipEvaluation],
) -> AggregateMetrics:
    true_positives = sum(item.metrics.true_positives for item in evaluations)
    false_positives = sum(item.metrics.false_positives for item in evaluations)
    false_negatives = sum(item.metrics.false_negatives for item in evaluations)
    fingering_correct = sum(item.metrics.fingering_correct for item in evaluations)
    grid_correct = sum(1 for item in evaluations if item.grid_correct)
    clip_count = len(evaluations)
    return AggregateMetrics(
        clip_count=clip_count,
        true_positives=true_positives,
        false_positives=false_positives,
        false_negatives=false_negatives,
        precision=_ratio(true_positives, true_positives + false_positives),
        recall=_ratio(true_positives, true_positives + false_negatives),
        f1=_ratio(
            2 * true_positives,
            2 * true_positives + false_positives + false_negatives,
        ),
        fingering_correct=fingering_correct,
        fingering_matched=true_positives,
        fingering_accuracy=_ratio(fingering_correct, true_positives),
        grid_correct=grid_correct,
        grid_accuracy=_ratio(grid_correct, clip_count),
    )


def evaluate_clip(
    clip: FixtureClip,
    audio_path: Path,
    *,
    duration_seconds: float | None = None,
    transcriber: Transcriber | None = None,
    tempo_detector: TempoDetector | None = None,
) -> ClipEvaluation:
    resolved_duration = (
        duration_seconds if duration_seconds is not None else validate_fixture_wav(audio_path)
    )
    resolved_tempo_detector = tempo_detector or detect_tempo
    resolved_transcriber = transcriber or BasicPitchTranscriber()
    tempo = resolved_tempo_detector(audio_path)
    notes, _measures, quantization = analyze_transcription(
        audio_path,
        resolved_transcriber,
        AnalysisSettings(),
        tempo,
        default_tuning(),
        DEFAULT_TIME_SIGNATURE,
        QuantizationSettings(enabled=True),
    )
    seconds_per_beat = 60.0 / tempo.bpm
    detected_notes = [
        DetectedNote(
            pitch=note.pitch,
            start_seconds=note.startBeat * seconds_per_beat,
            end_seconds=(note.startBeat + note.durationBeats) * seconds_per_beat,
            position=(
                (note.position.string, note.position.fret) if note.position is not None else None
            ),
        )
        for note in notes
    ]
    truth_notes = [
        GroundTruthNote(
            pitch=event.pitch,
            start_seconds=event.startSeconds,
            end_seconds=event.endSeconds,
            string=event.string,
            fret=event.fret,
        )
        for event in clip.events
    ]
    return ClipEvaluation(
        clip_id=clip.id,
        duration_seconds=resolved_duration,
        expected_grid=clip.expectedGrid,
        actual_grid=quantization.grid,
        metrics=evaluate_notes(truth_notes, detected_notes),
    )


def evaluate_manifest(
    manifest_path: Path = DEFAULT_FIXTURE_MANIFEST,
    *,
    transcriber: Transcriber | None = None,
    tempo_detector: TempoDetector | None = None,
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
    string: int
    fret: int


@dataclass(frozen=True)
class DetectedNote:
    pitch: int
    start_seconds: float
    end_seconds: float
    position: tuple[int, int] | None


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
    fingering_correct: int
    fingering_matched: int
    fingering_accuracy: float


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

    def augment(truth_index: int, visited: set[int]) -> bool:
        for detected_index in candidates[truth_index]:
            if detected_index in visited:
                continue
            visited.add(detected_index)
            existing_truth = truth_for_detection.get(detected_index)
            if existing_truth is None or augment(existing_truth, visited):
                truth_for_detection[detected_index] = truth_index
                return True
        return False

    for truth_index in range(len(truth)):
        augment(truth_index, set())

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
    fingering_correct = sum(
        1
        for pair in matching.matches
        if detected[pair.detected_index].position
        == (truth[pair.truth_index].string, truth[pair.truth_index].fret)
    )
    return NoteMetrics(
        true_positives=true_positives,
        false_positives=false_positives,
        false_negatives=false_negatives,
        precision=_ratio(true_positives, true_positives + false_positives),
        recall=_ratio(true_positives, true_positives + false_negatives),
        f1=_ratio(
            2 * true_positives,
            2 * true_positives + false_positives + false_negatives,
        ),
        fingering_correct=fingering_correct,
        fingering_matched=true_positives,
        fingering_accuracy=_ratio(fingering_correct, true_positives),
    )
