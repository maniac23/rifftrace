from __future__ import annotations

import math
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.project import TimeSignature, Tuning

PARSER_NAME = "rifftrace-midi"
PARSER_VERSION = "1.0.0"
GP_PARSER_NAME = "alphatab"
GP_PARSER_VERSION = "1.9.0"
SUPPORTED_TIME_SIGNATURE_DENOMINATORS = frozenset({2, 4, 8, 16})
TAB_FILE_EXTENSIONS = frozenset({".mid", ".midi", ".gp", ".gp3", ".gp4", ".gp5", ".gpx"})
GP_FILE_EXTENSIONS = frozenset({".gp", ".gp3", ".gp4", ".gp5", ".gpx"})
HandTechnique = Literal["none", "origin", "destination", "both"]


class PracticeModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _reject_bool(value: object, field_name: str) -> object:
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must be a number, not a boolean")
    return value


def _require_int(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError("must be an integer")
    return value


class Rational(PracticeModel):
    numerator: int
    denominator: int = Field(ge=1)

    @field_validator("numerator", "denominator", mode="before")
    @classmethod
    def require_integer(cls, value: object) -> int:
        return _require_int(value)

    @model_validator(mode="after")
    def require_reduced(self) -> Rational:
        if self.numerator == 0 and self.denominator != 1:
            raise ValueError("zero rational must be 0/1")
        if math.gcd(abs(self.numerator), self.denominator) != 1:
            raise ValueError("rational must be reduced")
        return self

    @classmethod
    def from_fraction(cls, numerator: int, denominator: int = 1) -> Rational:
        if denominator == 0:
            raise ValueError("denominator cannot be zero")
        if denominator < 0:
            numerator = -numerator
            denominator = -denominator
        divisor = math.gcd(abs(numerator), denominator) or 1
        return cls(numerator=numerator // divisor, denominator=denominator // divisor)

    @classmethod
    def from_ticks(cls, ticks: int, ticks_per_beat: int) -> Rational:
        return cls.from_fraction(ticks, ticks_per_beat)

    def to_float(self) -> float:
        return self.numerator / self.denominator

    def is_positive(self) -> bool:
        return self.numerator > 0

    def is_negative(self) -> bool:
        return self.numerator < 0

    def add(self, other: Rational) -> Rational:
        return Rational.from_fraction(
            self.numerator * other.denominator + other.numerator * self.denominator,
            self.denominator * other.denominator,
        )

    def subtract(self, other: Rational) -> Rational:
        return Rational.from_fraction(
            self.numerator * other.denominator - other.numerator * self.denominator,
            self.denominator * other.denominator,
        )

    def compare(self, other: Rational) -> int:
        left = self.numerator * other.denominator
        right = other.numerator * self.denominator
        return (left > right) - (left < right)

    def multiply(self, other: Rational) -> Rational:
        return Rational.from_fraction(
            self.numerator * other.numerator,
            self.denominator * other.denominator,
        )


class Position(PracticeModel):
    string: int = Field(ge=1, le=6)
    fret: int = Field(ge=0, le=24)

    @field_validator("string", "fret", mode="before")
    @classmethod
    def require_integer(cls, value: object) -> int:
        return _require_int(value)


class SourceAudioMetadata(PracticeModel):
    originalFilename: str = Field(min_length=1, max_length=255)
    format: str = Field(min_length=1, max_length=16)
    mimeType: str = Field(min_length=1, max_length=120)
    durationSec: float = Field(gt=0)
    sampleRate: Literal[44100] = 44100
    channels: Literal[1] = 1
    bitDepth: Literal[16] = 16
    storedFile: Literal["source.wav"] = "source.wav"
    sizeBytes: int = Field(ge=1)
    originalSizeBytes: int = Field(ge=1)

    @field_validator("durationSec", mode="before")
    @classmethod
    def reject_duration_bool(cls, value: object) -> object:
        return _reject_bool(value, "durationSec")

    @field_validator("durationSec")
    @classmethod
    def require_finite_duration(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("durationSec must be finite")
        return value

    @field_validator(
        "sampleRate",
        "channels",
        "bitDepth",
        "sizeBytes",
        "originalSizeBytes",
        mode="before",
    )
    @classmethod
    def reject_int_bool(cls, value: object) -> object:
        return _reject_bool(value, "audio metadata value")


class TempoMapEntry(PracticeModel):
    beat: Rational
    bpm: Rational

    @model_validator(mode="after")
    def validate_bpm(self) -> TempoMapEntry:
        if not self.bpm.is_positive():
            raise ValueError("tempo bpm must be positive")
        if self.beat.is_negative():
            raise ValueError("tempo beat must not be negative")
        return self


class TimeSignatureMapEntry(PracticeModel):
    beat: Rational
    numerator: int = Field(ge=1, le=16)
    denominator: Literal[2, 4, 8, 16]

    @field_validator("numerator", mode="before")
    @classmethod
    def reject_bool(cls, value: object) -> object:
        return _reject_bool(value, "numerator")

    @model_validator(mode="after")
    def validate_beat(self) -> TimeSignatureMapEntry:
        if self.beat.is_negative():
            raise ValueError("time signature beat must not be negative")
        return self


class Measure(PracticeModel):
    index: int = Field(ge=0)
    startBeat: Rational
    durationBeats: Rational
    timeSignature: TimeSignature

    @model_validator(mode="after")
    def validate_duration(self) -> Measure:
        if not self.durationBeats.is_positive():
            raise ValueError("measure duration must be positive")
        if self.startBeat.is_negative():
            raise ValueError("measure start must not be negative")
        return self


class Tuplet(PracticeModel):
    numerator: int = Field(ge=1, le=16)
    denominator: int = Field(ge=1, le=16)


class BendPoint(PracticeModel):
    offset: int = Field(ge=0, le=60)
    value: int = Field(ge=-48, le=48)


class NoteNotation(PracticeModel):
    duration: str | None = Field(default=None, max_length=40)
    dynamics: str | None = Field(default=None, max_length=16)
    tieRole: Literal["none", "origin", "middle", "destination"] = "none"
    tuplet: Tuplet | None = None
    palmMute: bool = False
    letRing: bool = False
    hammerPull: HandTechnique = "none"
    bendType: str | None = Field(default=None, max_length=40)
    bendPoints: list[BendPoint] = Field(default_factory=list)
    slideInType: str | None = Field(default=None, max_length=40)
    slideOutType: str | None = Field(default=None, max_length=40)
    harmonicType: str | None = Field(default=None, max_length=40)
    harmonicValue: float | None = Field(default=None, ge=0, le=48)
    vibrato: str | None = Field(default=None, max_length=40)
    isStaccato: bool = False
    isDead: bool = False
    isGhost: bool = False
    isAccentuated: bool = False


class ImportedNote(PracticeModel):
    id: str = Field(min_length=1, max_length=160)
    position: Position
    startBeat: Rational
    durationBeats: Rational
    velocity: int = Field(ge=1, le=127)
    notation: NoteNotation | None = None

    @field_validator("velocity", mode="before")
    @classmethod
    def require_integer(cls, value: object) -> int:
        return _require_int(value)

    @model_validator(mode="after")
    def validate_timing(self) -> ImportedNote:
        if self.startBeat.is_negative():
            raise ValueError("note start beat must not be negative")
        if not self.durationBeats.is_positive():
            raise ValueError("note duration must be positive")
        return self


class ImportedTrack(PracticeModel):
    id: str = Field(min_length=1, max_length=120)
    name: str = Field(min_length=1, max_length=120)
    sourceChannel: int | None = Field(default=None, ge=1, le=16)
    tuning: Tuning
    notes: list[ImportedNote] = Field(default_factory=list)


class ImportedTab(PracticeModel):
    sourceFormat: str = Field(min_length=1, max_length=40)
    parser: str = Field(min_length=1, max_length=80)
    parserVersion: str = Field(min_length=1, max_length=40)
    title: str = Field(min_length=1, max_length=255)
    originalFilename: str = Field(min_length=1, max_length=255)
    sourceSha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    encoding: str | None = Field(default=None, max_length=80)
    writtenTempoMap: list[TempoMapEntry] = Field(min_length=1)
    timeSignatureMap: list[TimeSignatureMapEntry] = Field(min_length=1)
    measures: list[Measure] = Field(min_length=1)
    tracks: list[ImportedTrack] = Field(min_length=1)
    activeTrackId: str = Field(min_length=1, max_length=120)

    @model_validator(mode="after")
    def validate_structure(self) -> ImportedTab:
        _validate_sorted_beats([entry.beat for entry in self.writtenTempoMap], "writtenTempoMap")
        _validate_sorted_beats([entry.beat for entry in self.timeSignatureMap], "timeSignatureMap")
        _validate_measures(self.measures)
        _validate_tracks(self.tracks, self.activeTrackId)
        _validate_note_timeline(self.tracks, self.measures)
        return self


class ImportWarning(PracticeModel):
    code: str = Field(min_length=1, max_length=80)
    message: str = Field(min_length=1, max_length=500)
    count: int = Field(default=1, ge=1)
    trackId: str | None = Field(default=None, max_length=120)
    noteIds: list[str] = Field(default_factory=list)


class ImportLoss(PracticeModel):
    code: str = Field(min_length=1, max_length=80)
    message: str = Field(min_length=1, max_length=500)
    count: int = Field(default=1, ge=1)
    noteIds: list[str] = Field(default_factory=list)


class ExcludedNote(PracticeModel):
    noteId: str = Field(min_length=1, max_length=160)
    pitch: int = Field(ge=0, le=127)
    reason: Literal["unmapped", "user"]


class ImportReport(PracticeModel):
    sourceFormat: str = Field(min_length=1, max_length=40)
    parser: str = Field(min_length=1, max_length=80)
    parserVersion: str = Field(min_length=1, max_length=40)
    originalFilename: str = Field(min_length=1, max_length=255)
    sourceSha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    unrolledMeasureCount: int = Field(ge=0)
    sourceMeasureCount: int = Field(default=0, ge=0)
    repeatExpansionCount: int = Field(default=0, ge=0)
    repeatFallback: bool = False
    encoding: str | None = Field(default=None, max_length=80)
    warnings: list[ImportWarning] = Field(default_factory=list)
    losses: list[ImportLoss] = Field(default_factory=list)
    excludedNotes: list[ExcludedNote] = Field(default_factory=list)
    tuningId: str | None = Field(default=None, max_length=80)
    activeTrackId: str | None = Field(default=None, max_length=120)
    mappingMode: Literal["derived"] = "derived"


class AlignmentAnchor(PracticeModel):
    scoreBeat: Rational
    sourceSeconds: float = Field(ge=0)
    id: str | None = Field(default=None, max_length=120)

    @field_validator("sourceSeconds", mode="before")
    @classmethod
    def reject_bool(cls, value: object) -> object:
        return _reject_bool(value, "sourceSeconds")

    @field_validator("sourceSeconds")
    @classmethod
    def require_finite(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("sourceSeconds must be finite")
        return value


class Alignment(PracticeModel):
    anchorRevision: int = Field(ge=0)
    tempoScale: Rational
    anchors: list[AlignmentAnchor] = Field(default_factory=list)

    @field_validator("anchorRevision", mode="before")
    @classmethod
    def reject_revision_bool(cls, value: object) -> object:
        return _reject_bool(value, "anchorRevision")

    @model_validator(mode="after")
    def validate_alignment(self) -> Alignment:
        if not self.tempoScale.is_positive():
            raise ValueError("tempoScale must be positive")
        try:
            scale = self.tempoScale.to_float()
        except OverflowError:
            raise ValueError("tempoScale must be finite") from None
        if not math.isfinite(scale) or scale <= 0:
            raise ValueError("tempoScale must be finite and positive")
        for previous, current in zip(self.anchors, self.anchors[1:], strict=False):
            if current.scoreBeat.compare(previous.scoreBeat) <= 0:
                raise ValueError("anchors must be strictly ordered by scoreBeat")
            if current.sourceSeconds <= previous.sourceSeconds:
                raise ValueError("anchors must be strictly ordered by sourceSeconds")
        if len(self.anchors) > 1:
            raise ValueError("Slice 1 supports at most one manual Sync anchor")
        if not self.anchors and self.tempoScale.compare(Rational.from_fraction(1)) != 0:
            raise ValueError("tempoScale must be 1 when no manual anchor is present")
        return self


class ManifestFile(PracticeModel):
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    sizeBytes: int = Field(ge=0)

    @field_validator("sizeBytes", mode="before")
    @classmethod
    def reject_bool(cls, value: object) -> object:
        return _reject_bool(value, "sizeBytes")


class Manifest(PracticeModel):
    schemaVersion: Literal[2] = 2
    files: dict[str, ManifestFile] = Field(min_length=2)


class PracticeProject(PracticeModel):
    schemaVersion: Literal[2] = 2
    id: str = Field(min_length=1, max_length=128)
    name: str = Field(min_length=1, max_length=80)
    createdAt: str = Field(min_length=1, max_length=64)
    updatedAt: str = Field(min_length=1, max_length=64)
    sourceAudio: SourceAudioMetadata
    importedTab: ImportedTab
    importReport: ImportReport
    alignment: Alignment
    manifest: Manifest

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        trimmed = value.strip()
        if not 1 <= len(trimmed) <= 80:
            raise ValueError("name must be 1-80 trimmed characters")
        return trimmed

    @model_validator(mode="after")
    def validate_manifest_references(self) -> PracticeProject:
        tab_file = f"tab-source{_safe_extension(self.importedTab.originalFilename)}"
        expected = {"source.wav", tab_file}
        if set(self.manifest.files) != expected:
            raise ValueError(f"manifest files must be exactly {sorted(expected)}")
        tab_entry = self.manifest.files[tab_file]
        if tab_entry.sha256 != self.importedTab.sourceSha256:
            raise ValueError("manifest tab hash must match importedTab.sourceSha256")
        if self.sourceAudio.storedFile != "source.wav":
            raise ValueError("sourceAudio.storedFile must be source.wav")
        report = self.importReport
        tab = self.importedTab
        if (
            report.sourceFormat != tab.sourceFormat
            or report.parser != tab.parser
            or report.parserVersion != tab.parserVersion
            or report.originalFilename != tab.originalFilename
            or report.sourceSha256 != tab.sourceSha256
            or report.unrolledMeasureCount != len(tab.measures)
        ):
            raise ValueError("importReport must reference the Imported Tab provenance")
        if report.activeTrackId != tab.activeTrackId:
            raise ValueError("importReport.activeTrackId must match importedTab.activeTrackId")
        active_track = next(track for track in tab.tracks if track.id == tab.activeTrackId)
        if report.tuningId is not None and report.tuningId != active_track.tuning.id:
            raise ValueError("importReport.tuningId must match the active track tuning")
        stored_note_ids = {note.id for track in tab.tracks for note in track.notes}
        if any(excluded.noteId in stored_note_ids for excluded in report.excludedNotes):
            raise ValueError("excludedNotes must not reference stored Imported Tab notes")
        last_measure = tab.measures[-1]
        timeline_end = last_measure.startBeat.add(last_measure.durationBeats)
        zero = Rational.from_fraction(0)
        for anchor in self.alignment.anchors:
            if anchor.sourceSeconds < 0 or anchor.sourceSeconds > self.sourceAudio.durationSec:
                raise ValueError("alignment anchor sourceSeconds must be within Source Audio")
            if anchor.scoreBeat.compare(zero) < 0 or anchor.scoreBeat.compare(timeline_end) > 0:
                raise ValueError(
                    "alignment anchor scoreBeat must be within the Imported Tab timeline"
                )
        return self


class PracticeProjectSummary(PracticeModel):
    id: str
    name: str
    createdAt: str
    updatedAt: str
    audioDurationSec: float
    audioOriginalFilename: str
    tabFormat: str
    tabTitle: str
    measureCount: int = Field(ge=0)
    noteCount: int = Field(ge=0)
    tuningName: str


class RenamePracticeProjectRequest(PracticeModel):
    name: str

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        trimmed = value.strip()
        if not 1 <= len(trimmed) <= 80:
            raise ValueError("name must be 1-80 trimmed characters")
        return trimmed


class UpdateAlignmentRequest(PracticeModel):
    expectedAnchorRevision: int = Field(ge=0)
    alignment: Alignment

    @field_validator("expectedAnchorRevision", mode="before")
    @classmethod
    def reject_revision_bool(cls, value: object) -> object:
        return _reject_bool(value, "expectedAnchorRevision")


class TrackSummary(PracticeModel):
    id: str
    name: str
    sourceChannel: int | None
    noteCount: int = Field(ge=0)
    unmappedCount: int = Field(ge=0)


class PreviewNote(PracticeModel):
    id: str
    trackId: str
    pitch: int = Field(ge=0, le=127)
    startBeat: Rational
    durationBeats: Rational
    velocity: int = Field(ge=1, le=127)
    position: Position | None = None
    soundingPitch: int | None = Field(default=None, ge=0, le=127)
    derived: Literal[True] = True
    locked: Literal[False] = False
    unmapped: bool = False
    excluded: bool = False


class MidiMappingPreview(PracticeModel):
    tuning: Tuning
    notes: list[PreviewNote]
    unmappedNoteIds: list[str]
    excludedNoteIds: list[str]
    mappedCount: int = Field(ge=0)
    unmappedCount: int = Field(ge=0)


class MidiPreviewResponse(PracticeModel):
    sourceSha256: str
    originalFilename: str
    title: str
    sourceFormat: str
    tracks: list[TrackSummary]
    activeTrackId: str
    writtenTempoMap: list[TempoMapEntry]
    timeSignatureMap: list[TimeSignatureMapEntry]
    measures: list[Measure]
    importReport: ImportReport
    tuning: Tuning | None = None
    mapping: MidiMappingPreview | None = None
    requiresTuning: bool = True


class GuitarProPreviewResponse(PracticeModel):
    sourceSha256: str
    originalFilename: str
    title: str
    sourceFormat: str
    parser: str
    parserVersion: str
    encoding: str
    tracks: list[TrackSummary]
    activeTrackId: str
    tuning: Tuning
    writtenTempoMap: list[TempoMapEntry]
    timeSignatureMap: list[TimeSignatureMapEntry]
    measures: list[Measure]
    noteCount: int = Field(ge=0)
    sourceMeasureCount: int = Field(ge=0)
    repeatExpansionCount: int = Field(ge=0)
    repeatFallback: bool = False
    importReport: ImportReport


def _safe_extension(filename: str) -> str:
    suffix = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if suffix not in TAB_FILE_EXTENSIONS:
        raise ValueError(
            "importedTab.originalFilename must end in .mid, .midi, .gp, .gp3, .gp4, .gp5, or .gpx"
        )
    return suffix


def _validate_sorted_beats(beats: list[Rational], field_name: str) -> None:
    if not beats or beats[0].numerator != 0:
        raise ValueError(f"{field_name} must start at beat 0")
    for previous, current in zip(beats, beats[1:], strict=False):
        if current.compare(previous) <= 0:
            raise ValueError(f"{field_name} beats must be strictly increasing")


def _validate_measures(measures: list[Measure]) -> None:
    cursor = Rational.from_fraction(0)
    for index, measure in enumerate(measures):
        if measure.index != index:
            raise ValueError("measures must have sequential indexes starting at 0")
        if measure.startBeat.compare(cursor) != 0:
            raise ValueError("measures must be contiguous and start at beat 0")
        cursor = measure.startBeat.add(measure.durationBeats)


def _validate_tracks(tracks: list[ImportedTrack], active_track_id: str) -> None:
    seen_tracks: set[str] = set()
    seen_notes: set[str] = set()
    for track in tracks:
        if track.id in seen_tracks:
            raise ValueError(f"duplicate track id '{track.id}'")
        seen_tracks.add(track.id)
        for note in track.notes:
            if note.id in seen_notes:
                raise ValueError(f"duplicate note id '{note.id}'")
            seen_notes.add(note.id)
            sounding = _sounding_pitch(track.tuning, note.position)
            if not 0 <= sounding <= 127:
                raise ValueError(f"note '{note.id}' sounds outside MIDI pitch range")
    if active_track_id not in seen_tracks:
        raise ValueError("activeTrackId must reference an imported track")


def _validate_note_timeline(tracks: list[ImportedTrack], measures: list[Measure]) -> None:
    last = measures[-1]
    timeline_end = last.startBeat.add(last.durationBeats)
    for track in tracks:
        for note in track.notes:
            note_end = note.startBeat.add(note.durationBeats)
            if note_end.compare(timeline_end) > 0:
                raise ValueError(f"note '{note.id}' ends after the final measure")


def _sounding_pitch(tuning: Tuning, position: Position) -> int:
    for entry in tuning.strings:
        if entry.string == position.string:
            return entry.openPitch + position.fret
    raise ValueError(f"tuning has no string {position.string}")


def make_provisional_alignment() -> Alignment:
    return Alignment(
        anchorRevision=0,
        tempoScale=Rational.from_fraction(1),
        anchors=[],
    )


def reset_alignment_to_provisional(anchor_revision: int) -> Alignment:
    provisional = make_provisional_alignment()
    return provisional.model_copy(update={"anchorRevision": anchor_revision})


def tab_alignment_is_preservable(
    current_tab: ImportedTab,
    next_tab: ImportedTab,
    alignment: Alignment,
    audio_duration_sec: float,
) -> bool:
    if not _measure_grid_matches(current_tab.measures, next_tab.measures):
        return False
    if not _written_tempo_map_matches(current_tab.writtenTempoMap, next_tab.writtenTempoMap):
        return False
    last_measure = next_tab.measures[-1]
    timeline_end = last_measure.startBeat.add(last_measure.durationBeats)
    zero = Rational.from_fraction(0)
    for anchor in alignment.anchors:
        if anchor.sourceSeconds < 0 or anchor.sourceSeconds > audio_duration_sec:
            return False
        if anchor.scoreBeat.compare(zero) < 0 or anchor.scoreBeat.compare(timeline_end) > 0:
            return False
    return True


def _measure_grid_matches(current: list[Measure], candidate: list[Measure]) -> bool:
    if len(current) != len(candidate):
        return False
    for left, right in zip(current, candidate, strict=True):
        if left.startBeat.compare(right.startBeat) != 0:
            return False
        if left.durationBeats.compare(right.durationBeats) != 0:
            return False
        if (
            left.timeSignature.numerator != right.timeSignature.numerator
            or left.timeSignature.denominator != right.timeSignature.denominator
        ):
            return False
    return True


def _written_tempo_map_matches(
    current: list[TempoMapEntry], candidate: list[TempoMapEntry]
) -> bool:
    if len(current) != len(candidate):
        return False
    return all(
        left.beat.compare(right.beat) == 0 and left.bpm.compare(right.bpm) == 0
        for left, right in zip(current, candidate, strict=True)
    )
