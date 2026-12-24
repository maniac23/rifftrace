from __future__ import annotations

import struct
from collections import defaultdict, deque
from dataclasses import dataclass, field
from pathlib import Path

import mido
from mido import Message, MetaMessage, MidiFile

from app.errors import ApiError
from app.models.practice import (
    SUPPORTED_TIME_SIGNATURE_DENOMINATORS,
    ImportLoss,
    ImportWarning,
    Measure,
    Rational,
    TempoMapEntry,
    TimeSignatureMapEntry,
)
from app.models.shared import TimeSignature
from app.services.practice_limits import PracticeLimits

PERCUSSION_CHANNEL = 9
DEFAULT_TEMPO_MICROSECONDS = 500_000
DEFAULT_TIME_SIGNATURE_NUMERATOR = 4
DEFAULT_TIME_SIGNATURE_DENOMINATOR = 4


@dataclass(frozen=True)
class ParsedNote:
    id: str
    track_id: str
    pitch: int
    start_beat: Rational
    duration_beats: Rational
    velocity: int


@dataclass(frozen=True)
class ParsedTrack:
    id: str
    name: str
    source_channel: int | None
    notes: tuple[ParsedNote, ...]


@dataclass(frozen=True)
class ParsedMidi:
    title: str
    original_filename: str
    source_sha256: str
    tracks: tuple[ParsedTrack, ...]
    written_tempo_map: tuple[TempoMapEntry, ...]
    time_signature_map: tuple[TimeSignatureMapEntry, ...]
    measures: tuple[Measure, ...]
    warnings: tuple[ImportWarning, ...]
    losses: tuple[ImportLoss, ...]


@dataclass
class _RawNote:
    pitch: int
    start_tick: int
    duration_ticks: int
    velocity: int
    channel: int
    order: int


@dataclass
class _TrackCollector:
    track_id: str
    name: str
    channel: int | None
    notes: list[_RawNote] = field(default_factory=list)


@dataclass
class _WarningDraft:
    code: str
    message: str
    count: int = 1
    track_id: str | None = None
    note_ids: list[str] = field(default_factory=list)


@dataclass
class _LossCounts:
    pitch_bend: int = 0
    sustain: int = 0
    controller: int = 0
    articulation: int = 0
    program_change: int = 0
    sysex: int = 0


def parse_midi_file(
    path: Path,
    *,
    original_filename: str,
    source_sha256: str,
    limits: PracticeLimits,
) -> ParsedMidi:
    try:
        midi = MidiFile(str(path), clip=False)
    except (OSError, EOFError, ValueError, KeyError, IndexError, TypeError, struct.error) as exc:
        raise _parse_error(f"The MIDI file could not be read: {exc}") from None

    if midi.type not in (0, 1):
        raise _parse_error(f"MIDI file type {midi.type} is not supported; only type 0 and 1 work.")
    if midi.ticks_per_beat <= 0:
        raise _parse_error("SMPTE MIDI timing is not supported; use ticks-per-quarter-note timing.")
    if not midi.tracks:
        raise _parse_error("The MIDI file contains no tracks.")

    ticks_per_beat = midi.ticks_per_beat
    track_events = [_collect_events(track) for track in midi.tracks]
    tempo_map, time_signature_map = _extract_maps(track_events, ticks_per_beat, limits)
    warnings: list[_WarningDraft] = []
    losses = _LossCounts(
        sysex=sum(
            1 for events in track_events for _, message in events if message.type in {"sysex", "f7"}
        )
    )
    collectors: list[_TrackCollector] = []

    if midi.type == 0:
        _collect_type_zero(
            track_events[0],
            ticks_per_beat,
            warnings,
            losses,
            collectors,
            limits,
        )
    else:
        playable_track_count = 0
        for index, events in enumerate(track_events):
            before_count = len(collectors)
            _collect_type_one_track(
                index,
                events,
                ticks_per_beat,
                warnings,
                losses,
                collectors,
                limits,
                note_track_number=playable_track_count + 1,
            )
            if len(collectors) > before_count:
                playable_track_count += 1

    if len(collectors) > limits.max_tracks:
        raise _validation_error(
            f"MIDI contains {len(collectors)} playable tracks; the limit is {limits.max_tracks}."
        )

    tracks: list[ParsedTrack] = []
    total_notes = 0
    for collector in collectors:
        sorted_notes = sorted(
            collector.notes,
            key=lambda note: (note.start_tick, note.pitch, note.channel, note.order),
        )
        final_notes: list[ParsedNote] = []
        for ordinal, raw_note in enumerate(sorted_notes, start=1):
            final_notes.append(
                ParsedNote(
                    id=f"note-{collector.track_id}-{ordinal}",
                    track_id=collector.track_id,
                    pitch=raw_note.pitch,
                    start_beat=Rational.from_ticks(raw_note.start_tick, ticks_per_beat),
                    duration_beats=Rational.from_ticks(raw_note.duration_ticks, ticks_per_beat),
                    velocity=raw_note.velocity,
                )
            )
        total_notes += len(final_notes)
        if total_notes > limits.max_notes:
            raise _validation_error(
                "MIDI contains more than "
                f"{limits.max_notes} notes; the limit is {limits.max_notes}."
            )
        if final_notes:
            tracks.append(
                ParsedTrack(
                    id=collector.track_id,
                    name=collector.name,
                    source_channel=collector.channel,
                    notes=tuple(final_notes),
                )
            )

    if not tracks:
        raise _parse_error("The MIDI file has no non-percussion notes.")

    final_warnings = [
        ImportWarning(
            code=draft.code,
            message=draft.message,
            count=draft.count,
            trackId=draft.track_id,
            noteIds=draft.note_ids,
        )
        for draft in warnings
    ]
    losses_list = _build_losses(losses)
    max_end_beat = _max_note_end_beat(tracks)
    measures = _build_measures(time_signature_map, max_end_beat, limits)
    title = _title_from_filename(original_filename)

    return ParsedMidi(
        title=title,
        original_filename=original_filename,
        source_sha256=source_sha256,
        tracks=tuple(tracks),
        written_tempo_map=tuple(tempo_map),
        time_signature_map=tuple(time_signature_map),
        measures=tuple(measures),
        warnings=tuple(final_warnings),
        losses=tuple(losses_list),
    )


def _collect_events(track: mido.MidiTrack) -> list[tuple[int, Message | MetaMessage]]:
    tick = 0
    events: list[tuple[int, Message | MetaMessage]] = []
    for message in track:
        tick += int(message.time)
        events.append((tick, message))
    return events


def _extract_maps(
    track_events: list[list[tuple[int, Message | MetaMessage]]],
    ticks_per_beat: int,
    limits: PracticeLimits,
) -> tuple[list[TempoMapEntry], list[TimeSignatureMapEntry]]:
    tempos: dict[int, int] = {}
    time_signatures: dict[int, tuple[int, int]] = {}
    for events in track_events:
        for tick, message in events:
            if message.is_meta and message.type == "set_tempo":
                tempo = int(message.tempo)
                if tempo <= 0:
                    raise _parse_error("MIDI tempo must be positive.")
                tempos[tick] = tempo
            elif message.is_meta and message.type == "time_signature":
                numerator = int(message.numerator)
                denominator = int(message.denominator)
                if denominator not in SUPPORTED_TIME_SIGNATURE_DENOMINATORS:
                    raise _parse_error(
                        f"MIDI time signature denominator {denominator} is not supported."
                    )
                time_signatures[tick] = (numerator, denominator)

    if len(tempos) > limits.max_tempo_changes:
        raise _validation_error(
            f"MIDI contains more than {limits.max_tempo_changes} tempo changes."
        )
    if len(time_signatures) > limits.max_time_signatures:
        raise _validation_error(
            f"MIDI contains more than {limits.max_time_signatures} time signature changes."
        )
    if 0 not in tempos:
        tempos[0] = DEFAULT_TEMPO_MICROSECONDS
    if 0 not in time_signatures:
        time_signatures[0] = (
            DEFAULT_TIME_SIGNATURE_NUMERATOR,
            DEFAULT_TIME_SIGNATURE_DENOMINATOR,
        )

    tempo_map = [
        TempoMapEntry(
            beat=Rational.from_ticks(tick, ticks_per_beat),
            bpm=Rational.from_fraction(60_000_000, tempo),
        )
        for tick, tempo in sorted(tempos.items())
    ]
    time_signature_map = [
        TimeSignatureMapEntry(
            beat=Rational.from_ticks(tick, ticks_per_beat),
            numerator=numerator,
            denominator=denominator,
        )
        for tick, (numerator, denominator) in sorted(time_signatures.items())
    ]
    return tempo_map, time_signature_map


def _collect_type_zero(
    events: list[tuple[int, Message | MetaMessage]],
    ticks_per_beat: int,
    warnings: list[_WarningDraft],
    losses: _LossCounts,
    collectors: list[_TrackCollector],
    limits: PracticeLimits,
) -> None:
    del ticks_per_beat
    track_name = _track_name(events)
    end_tick = events[-1][0] if events else 0
    channels = sorted(
        {int(message.channel) for _, message in events if _is_channel_message(message)}
    )
    for channel in channels:
        channel_events = [
            (tick, message)
            for tick, message in events
            if not _is_channel_message(message) or int(message.channel) == channel
        ]
        if channel == PERCUSSION_CHANNEL:
            percussion_count = _count_note_ons(channel_events)
            if percussion_count:
                warnings.append(
                    _WarningDraft(
                        code="PERCUSSION_NOTES_SKIPPED",
                        message=f"Skipped {percussion_count} channel-10 percussion notes.",
                        count=percussion_count,
                        track_id=f"midi-channel-{channel + 1}",
                    )
                )
            continue
        collector = _TrackCollector(
            track_id=f"midi-channel-{channel + 1}",
            name=track_name or f"Channel {channel + 1}",
            channel=channel + 1,
        )
        _collect_notes_for_channel(
            collector,
            channel_events,
            channel,
            end_tick,
            warnings,
            losses,
        )
        if collector.notes:
            collectors.append(collector)
        if len(collectors) > limits.max_tracks:
            break


def _collect_type_one_track(
    track_index: int,
    events: list[tuple[int, Message | MetaMessage]],
    ticks_per_beat: int,
    warnings: list[_WarningDraft],
    losses: _LossCounts,
    collectors: list[_TrackCollector],
    limits: PracticeLimits,
    *,
    note_track_number: int,
) -> None:
    del ticks_per_beat
    track_id = f"midi-track-{track_index + 1}"
    end_tick = events[-1][0] if events else 0
    channels = sorted(
        {int(message.channel) for _, message in events if _is_channel_message(message)}
    )
    percussion_count = 0
    if PERCUSSION_CHANNEL in channels:
        percussion_events = [
            (tick, message)
            for tick, message in events
            if _is_channel_message(message) and int(message.channel) == PERCUSSION_CHANNEL
        ]
        percussion_count = _count_note_ons(percussion_events)
        if percussion_count:
            warnings.append(
                _WarningDraft(
                    code="PERCUSSION_NOTES_SKIPPED",
                    message=f"Skipped {percussion_count} channel-10 percussion notes.",
                    count=percussion_count,
                    track_id=track_id,
                )
            )
    playable_channels = [channel for channel in channels if channel != PERCUSSION_CHANNEL]
    if not playable_channels:
        return
    base_name = _track_name(events) or f"Note track {note_track_number}"
    for channel in playable_channels:
        channel_events = [
            (tick, message)
            for tick, message in events
            if not _is_channel_message(message) or int(message.channel) == channel
        ]
        if len(playable_channels) == 1:
            channel_track_id = track_id
            channel_track_name = base_name
        else:
            channel_track_id = f"{track_id}-channel-{channel + 1}"
            channel_track_name = f"{base_name} · Channel {channel + 1}"[:120]
        collector = _TrackCollector(
            track_id=channel_track_id,
            name=channel_track_name,
            channel=channel + 1,
        )
        _collect_notes_for_channel(
            collector,
            channel_events,
            channel,
            end_tick,
            warnings,
            losses,
        )
        if collector.notes:
            collectors.append(collector)
            if len(collectors) > limits.max_tracks:
                return


def _collect_notes_for_channel(
    collector: _TrackCollector,
    events: list[tuple[int, Message | MetaMessage]],
    channel: int | None,
    end_tick: int,
    warnings: list[_WarningDraft],
    losses: _LossCounts,
) -> None:
    pending: dict[tuple[int, int], deque[tuple[int, int, int]]] = defaultdict(deque)
    unmatched_offs = 0
    zero_length_skipped = 0
    dangling_notes: list[_RawNote] = []
    order = 0
    for tick, message in events:
        if not _is_channel_message(message):
            continue
        message_channel = int(message.channel)
        if channel is not None and message_channel != channel:
            continue
        if message_channel == PERCUSSION_CHANNEL:
            continue
        if message.type == "note_on" and int(message.velocity) > 0:
            pending[(message_channel, int(message.note))].append(
                (tick, int(message.velocity), order)
            )
            order += 1
            continue
        if message.type == "note_off" or (message.type == "note_on" and int(message.velocity) == 0):
            pitch = int(message.note)
            queue = pending.get((message_channel, pitch))
            if not queue:
                unmatched_offs += 1
                continue
            on_tick, velocity, on_order = queue.popleft()
            if tick <= on_tick:
                zero_length_skipped += 1
                continue
            collector.notes.append(
                _RawNote(
                    pitch=pitch,
                    start_tick=on_tick,
                    duration_ticks=tick - on_tick,
                    velocity=velocity,
                    channel=message_channel,
                    order=on_order,
                )
            )
            continue
        _count_lossy_message(message, losses)

    for key in sorted(pending):
        message_channel, pitch = key
        queue = pending[key]
        while queue:
            on_tick, velocity, on_order = queue.popleft()
            if end_tick <= on_tick:
                zero_length_skipped += 1
                continue
            dangling_notes.append(
                _RawNote(
                    pitch=pitch,
                    start_tick=on_tick,
                    duration_ticks=end_tick - on_tick,
                    velocity=velocity,
                    channel=message_channel,
                    order=on_order,
                )
            )
    if dangling_notes:
        collector.notes.extend(dangling_notes)
        warnings.append(
            _WarningDraft(
                code="DANGLING_NOTE_CLOSED",
                message=(
                    f"Closed {len(dangling_notes)} dangling note"
                    f"{'s' if len(dangling_notes) != 1 else ''} at the end of the track."
                ),
                count=len(dangling_notes),
                track_id=collector.track_id,
            )
        )
    if zero_length_skipped:
        warnings.append(
            _WarningDraft(
                code="ZERO_LENGTH_NOTE_SKIPPED",
                message=f"Skipped {zero_length_skipped} zero-length notes.",
                count=zero_length_skipped,
                track_id=collector.track_id,
            )
        )
    if unmatched_offs:
        warnings.append(
            _WarningDraft(
                code="UNMATCHED_NOTE_OFF_SKIPPED",
                message=f"Skipped {unmatched_offs} unmatched note-off events.",
                count=unmatched_offs,
                track_id=collector.track_id,
            )
        )


def _count_lossy_message(message: Message | MetaMessage, losses: _LossCounts) -> None:
    if message.type == "pitchwheel":
        losses.pitch_bend += 1
    elif message.type == "control_change":
        if int(message.control) == 64:
            losses.sustain += 1
        else:
            losses.controller += 1
    elif message.type in {"polytouch", "aftertouch"}:
        losses.articulation += 1
    elif message.type == "program_change":
        losses.program_change += 1


def _build_losses(counts: _LossCounts) -> list[ImportLoss]:
    losses: list[ImportLoss] = []
    if counts.pitch_bend:
        losses.append(
            ImportLoss(
                code="PITCH_BEND_DROPPED",
                message=(
                    f"Dropped {counts.pitch_bend} pitch bend events; MIDI import is pitch-only."
                ),
                count=counts.pitch_bend,
            )
        )
    if counts.sustain:
        losses.append(
            ImportLoss(
                code="SUSTAIN_DROPPED",
                message=f"Dropped {counts.sustain} sustain pedal events.",
                count=counts.sustain,
            )
        )
    if counts.controller:
        losses.append(
            ImportLoss(
                code="CONTROLLER_DROPPED",
                message=f"Dropped {counts.controller} MIDI controller events.",
                count=counts.controller,
            )
        )
    if counts.articulation:
        losses.append(
            ImportLoss(
                code="ARTICULATION_DROPPED",
                message=f"Dropped {counts.articulation} aftertouch/articulation events.",
                count=counts.articulation,
            )
        )
    if counts.program_change:
        losses.append(
            ImportLoss(
                code="PROGRAM_CHANGE_DROPPED",
                message=f"Dropped {counts.program_change} program change events.",
                count=counts.program_change,
            )
        )
    if counts.sysex:
        losses.append(
            ImportLoss(
                code="SYSEX_DROPPED",
                message=f"Dropped {counts.sysex} system-exclusive events.",
                count=counts.sysex,
            )
        )
    return losses


def _build_measures(
    time_signature_map: list[TimeSignatureMapEntry],
    max_end_beat: Rational,
    limits: PracticeLimits,
) -> list[Measure]:
    measures: list[Measure] = []
    start = Rational.from_fraction(0)
    zero = Rational.from_fraction(0)
    while max_end_beat.compare(start) > 0 or not measures:
        if len(measures) >= limits.max_measures:
            raise _validation_error(
                "MIDI expands to more than "
                f"{limits.max_measures} measures; "
                f"the limit is {limits.max_measures}."
            )
        active = time_signature_map[0]
        for entry in time_signature_map:
            if entry.beat.compare(start) <= 0:
                active = entry
            else:
                break
        meter_duration = Rational.from_fraction(active.numerator * 4, active.denominator)
        duration = meter_duration
        for entry in time_signature_map:
            if entry.beat.compare(start) > 0 and entry.beat.compare(start.add(meter_duration)) < 0:
                duration = entry.beat.subtract(start)
                break
        measures.append(
            Measure(
                index=len(measures),
                startBeat=start,
                durationBeats=duration,
                timeSignature=TimeSignature(
                    numerator=active.numerator, denominator=active.denominator
                ),
            )
        )
        start = start.add(duration)
        if max_end_beat.compare(zero) == 0:
            break
    return measures


def _max_note_end_beat(tracks: list[ParsedTrack]) -> Rational:
    max_end = Rational.from_fraction(0)
    for track in tracks:
        for note in track.notes:
            end = note.start_beat.add(note.duration_beats)
            if end.compare(max_end) > 0:
                max_end = end
    return max_end


def _track_name(events: list[tuple[int, Message | MetaMessage]]) -> str | None:
    for _, message in events:
        if message.is_meta and message.type == "track_name":
            name = str(message.name).strip()
            if name:
                return name[:120]
    return None


def _count_note_ons(events: list[tuple[int, Message | MetaMessage]]) -> int:
    return sum(
        1
        for _, message in events
        if _is_channel_message(message) and message.type == "note_on" and int(message.velocity) > 0
    )


def _is_channel_message(message: Message | MetaMessage) -> bool:
    return not message.is_meta and hasattr(message, "channel")


def _title_from_filename(filename: str) -> str:
    stem = Path(filename).stem.strip()
    return (stem or filename or "Untitled")[:255]


def _parse_error(message: str) -> ApiError:
    return ApiError("IMPORT_PARSE_ERROR", details=[message])


def _validation_error(message: str) -> ApiError:
    return ApiError("VALIDATION_ERROR", details=[message])
