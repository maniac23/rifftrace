from __future__ import annotations

import math
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MODEL_VERSION = "basic-pitch-0.4.0"
MODEL_VERSION_LITERAL = Literal["basic-pitch-0.4.0"]

FlagType = Literal["low-confidence", "out-of-range", "string-overlap"]
NoteSource = Literal["detected", "user"]
ReviewStatus = Literal["unreviewed", "confirmed"]
TempoSource = Literal["detected", "manual"]
Grid = Literal["1/8", "1/16"]


class ApiModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _reject_bool(value: object, field_name: str) -> object:
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must be a number, not a boolean")
    return value


class TuningString(ApiModel):
    string: int = Field(ge=1, le=6)
    openPitch: int = Field(ge=0, le=127)

    @field_validator("string", "openPitch", mode="before")
    @classmethod
    def reject_boolean(cls, value: object) -> object:
        return _reject_bool(value, "tuning string value")


class Tuning(ApiModel):
    id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=80)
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


DEFAULT_QUANTIZATION = QuantizationSettings()


class AnalysisSettings(ApiModel):
    onsetThreshold: float = Field(default=0.5, ge=0, le=1)
    frameThreshold: float = Field(default=0.3, ge=0, le=1)
    minimumNoteLengthMs: float = Field(default=125, gt=0)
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


class Position(ApiModel):
    string: int = Field(ge=1, le=6)
    fret: int = Field(ge=0, le=24)
    locked: bool = False

    @field_validator("string", "fret", mode="before")
    @classmethod
    def reject_boolean(cls, value: object) -> object:
        return _reject_bool(value, "position value")


class PositionInput(ApiModel):
    string: int = Field(ge=1, le=6)
    fret: int = Field(ge=0, le=24)
    locked: bool = True

    @field_validator("string", "fret", mode="before")
    @classmethod
    def reject_boolean(cls, value: object) -> object:
        return _reject_bool(value, "position value")

    @field_validator("locked", mode="before")
    @classmethod
    def require_boolean(cls, value: object) -> object:
        if not isinstance(value, bool):
            raise ValueError("locked must be a boolean")
        return value


class NoteCreate(ApiModel):
    pitch: int = Field(ge=0, le=127)
    startBeat: float = Field(ge=0)
    durationBeats: float = Field(gt=0)
    velocity: int = Field(default=100, ge=1, le=127)
    position: PositionInput | None = None

    @field_validator("pitch", "velocity", mode="before")
    @classmethod
    def reject_integer_bool(cls, value: object) -> object:
        return _reject_bool(value, "note value")

    @field_validator("startBeat", "durationBeats", mode="before")
    @classmethod
    def reject_beat_bool(cls, value: object) -> object:
        return _reject_bool(value, "beat value")

    @field_validator("startBeat", "durationBeats")
    @classmethod
    def require_finite(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("beat value must be finite")
        return value


class NoteUpdate(ApiModel):
    pitch: int | None = Field(default=None, ge=0, le=127)
    startBeat: float | None = Field(default=None, ge=0)
    durationBeats: float | None = Field(default=None, gt=0)
    velocity: int | None = Field(default=None, ge=1, le=127)
    position: PositionInput | None = None
    reviewStatus: ReviewStatus | None = None

    @field_validator("pitch", "velocity", mode="before")
    @classmethod
    def reject_integer_bool(cls, value: object) -> object:
        return _reject_bool(value, "note value")

    @field_validator("startBeat", "durationBeats", mode="before")
    @classmethod
    def reject_beat_bool(cls, value: object) -> object:
        return _reject_bool(value, "beat value")

    @field_validator("startBeat", "durationBeats")
    @classmethod
    def require_finite(cls, value: float | None) -> float | None:
        if value is not None and not math.isfinite(value):
            raise ValueError("beat value must be finite")
        return value


class Note(ApiModel):
    id: str = Field(min_length=1)
    pitch: int = Field(ge=0, le=127)
    startBeat: float = Field(ge=0)
    durationBeats: float = Field(gt=0)
    velocity: int = Field(ge=1, le=127)
    confidence: float | None = Field(default=None, ge=0, le=1)
    source: NoteSource
    reviewStatus: ReviewStatus = "unreviewed"
    editedByUser: bool = False
    position: Position | None = None
    flags: list[FlagType] = Field(default_factory=list)

    @field_validator("startBeat", "durationBeats", mode="before")
    @classmethod
    def reject_boolean(cls, value: object) -> object:
        return _reject_bool(value, "beat value")

    @field_validator("startBeat", "durationBeats")
    @classmethod
    def require_finite(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("beat value must be finite")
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
    title: str = Field(min_length=1, max_length=80)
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
