from __future__ import annotations

import math
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

TempoSource = Literal["detected", "manual"]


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


class HealthResponse(ApiModel):
    status: Literal["ok"] = "ok"
    ffmpeg: bool
    version: str
