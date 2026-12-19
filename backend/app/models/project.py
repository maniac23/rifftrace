from __future__ import annotations

import math
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    ValidationInfo,
    field_validator,
    model_validator,
)

MODEL_VERSION = "basic-pitch-0.4.0"
MODEL_VERSION_LITERAL = Literal["basic-pitch-0.4.0"]

FlagType = Literal["low-confidence", "out-of-range", "string-overlap"]
NoteSource = Literal["detected", "user"]
ReviewStatus = Literal["unreviewed", "confirmed"]
TempoSource = Literal["detected", "manual"]
Grid = Literal["1/8", "1/16", "1/8T", "1/16T"]


class ApiModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _reject_bool(value: object, field_name: str) -> object:
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must be a number, not a boolean")
    return value


def _require_integer(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError("must be an integer")
    return value


class TuningString(ApiModel):
    string: int = Field(ge=1, le=6)
    openPitch: int = Field(ge=0, le=127)

    @field_validator("string", "openPitch", mode="before")
    @classmethod
    def require_integer(cls, value: object) -> int:
        return _require_integer(value)


class Tuning(ApiModel):
    id: str = Field(min_length=1, max_length=80)
    name: str
    strings: list[TuningString] = Field(min_length=6, max_length=6)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        trimmed = value.strip()
        if not 1 <= len(trimmed) <= 80:
            raise ValueError("name must be 1-80 trimmed characters")
        return trimmed

    @model_validator(mode="after")
    def validate_strings(self) -> Tuning:
        numbers = [entry.string for entry in self.strings]
        if sorted(numbers) != [1, 2, 3, 4, 5, 6]:
            raise ValueError("strings must contain exactly one entry for each string 1-6")
        return self


class TimeSignature(ApiModel):
    numerator: int = Field(ge=1, le=16)
    denominator: Literal[2, 4, 8, 16]

    @field_validator("numerator", mode="before")
    @classmethod
    def reject_bool(cls, value: object) -> object:
        return _reject_bool(value, "numerator")


DEFAULT_TIME_SIGNATURE = TimeSignature(numerator=4, denominator=4)


class QuantizationSettings(ApiModel):
    enabled: bool = True
    grid: Grid = "1/16"

    @field_validator("enabled", mode="before")
    @classmethod
    def require_boolean(cls, value: object) -> object:
        if not isinstance(value, bool):
            raise ValueError("enabled must be a boolean")
        return value


DEFAULT_QUANTIZATION = QuantizationSettings()


class AnalysisSettings(ApiModel):
    onsetThreshold: float = Field(default=0.5, ge=0, le=1)
    frameThreshold: float = Field(default=0.3, ge=0, le=1)
    minimumNoteLengthMs: float = Field(default=75, gt=0)
    lowConfidenceThreshold: float = Field(default=0.5, ge=0, le=1)
    modelVersion: MODEL_VERSION_LITERAL = MODEL_VERSION

    @field_validator(
        "onsetThreshold",
        "frameThreshold",
        "minimumNoteLengthMs",
        "lowConfidenceThreshold",
        mode="before",
    )
    @classmethod
    def reject_bool(cls, value: object) -> object:
        return _reject_bool(value, "analysis threshold")


class AnalysisOverrides(ApiModel):
    onsetThreshold: float | None = Field(default=None, ge=0, le=1)
    frameThreshold: float | None = Field(default=None, ge=0, le=1)
    minimumNoteLengthMs: float | None = Field(default=None, gt=0)
    lowConfidenceThreshold: float | None = Field(default=None, ge=0, le=1)

    @field_validator(
        "onsetThreshold",
        "frameThreshold",
        "minimumNoteLengthMs",
        "lowConfidenceThreshold",
        mode="before",
    )
    @classmethod
    def reject_bool(cls, value: object) -> object:
        return _reject_bool(value, "analysis threshold")


class PositionBase(ApiModel):
    string: int = Field(ge=1, le=6)
    fret: int = Field(ge=0, le=24)

    @field_validator("string", "fret", mode="before")
    @classmethod
    def reject_boolean(cls, value: object) -> object:
        return _reject_bool(value, "position value")


class Position(PositionBase):
    locked: bool = False


class PositionInput(PositionBase):
    locked: bool = True

    @field_validator("locked", mode="before")
    @classmethod
    def require_boolean(cls, value: object) -> object:
        if not isinstance(value, bool):
            raise ValueError("locked must be a boolean")
        return value


class BendPoint(ApiModel):
    offsetBeats: float = Field(ge=0)
    semitones: float = Field(ge=-12, le=12)

    @field_validator("offsetBeats", "semitones", mode="before")
    @classmethod
    def reject_boolean(cls, value: object) -> object:
        return _reject_bool(value, "bend value")

    @field_validator("offsetBeats", "semitones")
    @classmethod
    def require_finite(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("bend value must be finite")
        return value


class BendCurve(ApiModel):
    points: list[BendPoint] = Field(min_length=2)

    @model_validator(mode="after")
    def validate_strictly_increasing(self) -> BendCurve:
        offsets = [point.offsetBeats for point in self.points]
        for previous, current in zip(offsets, offsets[1:], strict=False):
            if current <= previous:
                raise ValueError("bend point offsets must be strictly increasing")
        return self


class NoteFields(ApiModel):
    pitch: int = Field(ge=0, le=127)
    startBeat: float = Field(ge=0)
    durationBeats: float = Field(gt=0)
    velocity: int = Field(ge=1, le=127)

    @field_validator("pitch", "velocity", mode="before", check_fields=False)
    @classmethod
    def reject_integer_bool(cls, value: object) -> object:
        return _reject_bool(value, "note value")

    @field_validator("startBeat", "durationBeats", mode="before", check_fields=False)
    @classmethod
    def reject_beat_bool(cls, value: object) -> object:
        return _reject_bool(value, "beat value")

    @field_validator("startBeat", "durationBeats", check_fields=False)
    @classmethod
    def require_finite(cls, value: float | None) -> float | None:
        if value is not None and not math.isfinite(value):
            raise ValueError("beat value must be finite")
        return value


class NoteCreate(NoteFields):
    velocity: int = Field(default=100, ge=1, le=127)
    position: PositionInput | None = None


class NoteUpdate(NoteFields):
    pitch: int | None = Field(default=None, ge=0, le=127)
    startBeat: float | None = Field(default=None, ge=0)
    durationBeats: float | None = Field(default=None, gt=0)
    velocity: int | None = Field(default=None, ge=1, le=127)
    position: PositionInput | None = None
    reviewStatus: ReviewStatus | None = None


class Note(NoteFields):
    id: str = Field(min_length=1)
    confidence: float | None = Field(default=None, ge=0, le=1)
    source: NoteSource
    reviewStatus: ReviewStatus = "unreviewed"
    editedByUser: bool = False
    position: Position | None = None
    bend: BendCurve | None = None
    flags: list[FlagType] = Field(default_factory=list)

    @field_validator("bend")
    @classmethod
    def validate_bend_span(cls, value: BendCurve | None, info: ValidationInfo) -> BendCurve | None:
        if value is None:
            return None
        duration = info.data.get("durationBeats")
        if duration is None:
            return value
        first = value.points[0]
        last = value.points[-1]
        if not math.isclose(first.offsetBeats, 0.0, abs_tol=1e-9):
            raise ValueError("bend must start at offsetBeats 0")
        if not math.isclose(last.offsetBeats, duration, abs_tol=1e-9):
            raise ValueError("bend must end at the note duration")
        if last.offsetBeats > duration + 1e-9:
            raise ValueError("bend offsets must stay within the note duration")
        return value


class Measure(ApiModel):
    index: int = Field(ge=0)
    startBeat: float = Field(ge=0)
    durationBeats: float = Field(gt=0)


class AudioMetadata(ApiModel):
    originalFilename: str = Field(min_length=1)
    mimeType: str = Field(min_length=1)
    durationSec: float = Field(gt=0, le=60)
    sampleRate: Literal[44100] = 44100
    channels: Literal[1] = 1
    storedFile: Literal["source.wav"] = "source.wav"

    @field_validator("durationSec", mode="before")
    @classmethod
    def reject_boolean(cls, value: object) -> object:
        return _reject_bool(value, "durationSec")


class Tempo(ApiModel):
    bpm: float = Field(gt=0)
    source: TempoSource
    confidence: float | None = Field(default=None, ge=0, le=1)

    @field_validator("bpm", mode="before")
    @classmethod
    def reject_boolean(cls, value: object) -> object:
        return _reject_bool(value, "bpm")

    @field_validator("bpm")
    @classmethod
    def require_finite(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("bpm must be finite")
        return value


class Project(ApiModel):
    id: str = Field(min_length=1)
    title: str
    createdAt: str = Field(min_length=1)
    updatedAt: str = Field(min_length=1)
    audio: AudioMetadata
    tempo: Tempo
    timeSignature: TimeSignature
    tuning: Tuning
    quantization: QuantizationSettings
    analysis: AnalysisSettings
    measures: list[Measure]
    notes: list[Note]

    @field_validator("title")
    @classmethod
    def trim_title(cls, value: str) -> str:
        trimmed = value.strip()
        if not 1 <= len(trimmed) <= 80:
            raise ValueError("title must be 1-80 trimmed characters")
        return trimmed


class ProjectUpdate(ApiModel):
    title: str | None = None
    tempo: JsonValue = None
    timeSignature: JsonValue = None
    quantization: JsonValue = None
    analysis: JsonValue = None


class ProjectSummary(ApiModel):
    id: str
    title: str
    createdAt: str
    updatedAt: str
    originalFilename: str
    format: str
    durationSec: float
    tempoBpm: float
    tuningName: str
    noteCount: int = Field(ge=0)


class HealthResponse(ApiModel):
    status: Literal["ok"] = "ok"
    ffmpeg: bool
    transcriptionRuntime: str
    version: str
