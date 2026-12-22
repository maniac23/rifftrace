from __future__ import annotations

from typing import Literal

from pydantic import Field, field_validator, model_validator

from app.models.practice import (
    GP_PARSER_NAME,
    GP_PARSER_VERSION,
    HandTechnique,
    ImportLoss,
    ImportWarning,
    NoteNotation,
    Position,
    PracticeModel,
    Rational,
    TempoMapEntry,
)
from app.models.project import TimeSignature, Tuning

GP_DRAFT_SCHEMA_VERSION = 1
GP_SOURCE_FORMATS = frozenset({"gp3", "gp4", "gp5", "gp6", "gp7", "gp8"})
GP_LEGACY_SOURCE_FORMATS = frozenset({"gp3", "gp4", "gp5"})
GP_ENCODINGS = frozenset({"windows-1252", "utf-8", "iso-8859-1", "shift_jis"})
DEFAULT_LEGACY_ENCODING = "windows-1252"
DEFAULT_MODERN_ENCODING = "utf-8"
GP_TICKS_PER_QUARTER = 960
MAX_REPEAT_COUNT = 1_000


class GpDraftTempoChange(PracticeModel):
    """Tempo change placed relative to the start of its source measure."""

    beatOffset: Rational
    bpm: Rational

    @model_validator(mode="after")
    def validate_change(self) -> GpDraftTempoChange:
        if self.beatOffset.is_negative():
            raise ValueError("tempo beatOffset must not be negative")
        if not self.bpm.is_positive():
            raise ValueError("tempo bpm must be positive")
        return self


class GpDraftMeasure(PracticeModel):
    index: int = Field(ge=0)
    startBeat: Rational
    durationBeats: Rational
    timeSignature: TimeSignature
    isAnacrusis: bool = False
    isRepeatStart: bool = False
    isRepeatEnd: bool = False
    repeatCount: int = Field(default=1, ge=1, le=MAX_REPEAT_COUNT)
    alternateEndings: int = Field(default=0, ge=0, le=255)
    tempoChanges: list[GpDraftTempoChange] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_measure(self) -> GpDraftMeasure:
        if not self.durationBeats.is_positive():
            raise ValueError("source measure duration must be positive")
        if self.startBeat.is_negative():
            raise ValueError("source measure start must not be negative")
        return self


class GpDraftNote(PracticeModel):
    id: str = Field(min_length=1, max_length=160)
    position: Position
    startBeat: Rational
    durationBeats: Rational
    velocity: int = Field(ge=1, le=127)
    notation: NoteNotation = Field(default_factory=NoteNotation)

    @field_validator("velocity", mode="before")
    @classmethod
    def reject_velocity_bool(cls, value: object) -> object:
        if isinstance(value, bool):
            raise ValueError("velocity must be an integer, not a boolean")
        return value

    @model_validator(mode="after")
    def validate_note(self) -> GpDraftNote:
        if self.startBeat.is_negative():
            raise ValueError("source note start beat must not be negative")
        if not self.durationBeats.is_positive():
            raise ValueError("source note duration must be positive")
        return self


class GpDraftTrack(PracticeModel):
    id: str = Field(min_length=1, max_length=120)
    name: str = Field(min_length=1, max_length=120)
    sourceChannel: int | None = Field(default=None, ge=1, le=16)
    tuning: Tuning
    notes: list[GpDraftNote] = Field(default_factory=list)


class GuitarProDraft(PracticeModel):
    schemaVersion: Literal[1] = GP_DRAFT_SCHEMA_VERSION
    sourceFormat: Literal["gp3", "gp4", "gp5", "gp6", "gp7", "gp8"]
    parser: Literal["alphatab"] = GP_PARSER_NAME
    parserVersion: Literal["1.9.0"] = GP_PARSER_VERSION
    title: str = Field(min_length=1, max_length=255)
    encoding: str = Field(min_length=1, max_length=80)
    writtenTempoMap: list[TempoMapEntry] = Field(min_length=1)
    measures: list[GpDraftMeasure] = Field(min_length=1)
    tracks: list[GpDraftTrack] = Field(min_length=1)
    suggestedActiveTrackId: str | None = Field(default=None, max_length=120)
    warnings: list[ImportWarning] = Field(default_factory=list)
    losses: list[ImportLoss] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_draft(self) -> GuitarProDraft:
        encoding = self.encoding.strip().lower()
        if encoding not in GP_ENCODINGS:
            raise ValueError(f"Unsupported encoding '{self.encoding}'")
        if self.sourceFormat in GP_LEGACY_SOURCE_FORMATS:
            if self.encoding != encoding:
                raise ValueError("encoding must be normalized lowercase")
        elif encoding != DEFAULT_MODERN_ENCODING:
            raise ValueError("GP6–GP8 files must use utf-8 encoding")
        _validate_source_measures(self.measures)
        _validate_tempo_map(self.writtenTempoMap)
        _validate_tracks(self.tracks, self.suggestedActiveTrackId)
        _validate_notes(self.tracks, self.measures)
        return self


def _validate_source_measures(measures: list[GpDraftMeasure]) -> None:
    cursor = Rational.from_fraction(0)
    for index, measure in enumerate(measures):
        if measure.index != index:
            raise ValueError("source measures must have sequential indexes starting at 0")
        if measure.startBeat.compare(cursor) != 0:
            raise ValueError("source measures must be contiguous starting at beat 0")
        cursor = measure.startBeat.add(measure.durationBeats)
        for change in measure.tempoChanges:
            if change.beatOffset.compare(measure.durationBeats) >= 0:
                raise ValueError("tempo change must fall inside its source measure")


def _validate_tempo_map(entries: list[TempoMapEntry]) -> None:
    if entries[0].beat.numerator != 0:
        raise ValueError("writtenTempoMap must start at beat 0")
    for previous, current in zip(entries, entries[1:], strict=False):
        if current.beat.compare(previous.beat) <= 0:
            raise ValueError("writtenTempoMap beats must be strictly increasing")


def _validate_tracks(tracks: list[GpDraftTrack], suggested: str | None) -> None:
    seen_tracks: set[str] = set()
    for track in tracks:
        if track.id in seen_tracks:
            raise ValueError(f"duplicate track id '{track.id}'")
        seen_tracks.add(track.id)
        string_numbers = sorted(entry.string for entry in track.tuning.strings)
        if string_numbers != [1, 2, 3, 4, 5, 6]:
            raise ValueError("supported GP tracks must be six-string guitar tracks")
    if suggested is not None and suggested not in seen_tracks:
        raise ValueError("suggestedActiveTrackId must reference a draft track")


def _validate_notes(tracks: list[GpDraftTrack], measures: list[GpDraftMeasure]) -> None:
    timeline_end = measures[-1].startBeat.add(measures[-1].durationBeats)
    seen_notes: set[str] = set()
    for track in tracks:
        for note in track.notes:
            if note.id in seen_notes:
                raise ValueError(f"duplicate note id '{note.id}'")
            seen_notes.add(note.id)
            if note.startBeat.compare(timeline_end) >= 0:
                raise ValueError(f"note '{note.id}' starts outside the source timeline")
            note_end = note.startBeat.add(note.durationBeats)
            if note_end.compare(timeline_end) > 0:
                raise ValueError(f"note '{note.id}' ends outside the source timeline")


__all__ = [
    "GP_DRAFT_SCHEMA_VERSION",
    "GP_LEGACY_SOURCE_FORMATS",
    "GP_SOURCE_FORMATS",
    "GuitarProDraft",
    "GpDraftMeasure",
    "GpDraftNote",
    "GpDraftTempoChange",
    "GpDraftTrack",
    "HandTechnique",
]
