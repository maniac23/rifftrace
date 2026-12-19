from __future__ import annotations

import io

import mido

from app.models.project import BendPoint, Note, Project

MIDI_TICKS_PER_BEAT = 480
MIDI_FILE_TYPE = 1
MIDI_CHANNEL = 0
UNPOSITIONED_MIDI_CHANNEL = 6
GUITAR_PROGRAM = 30
MIN_VELOCITY = 1
MAX_VELOCITY = 127
NOTE_OFF_VELOCITY = 0
PROGRAM_CHANGE_PRIORITY = 0
NOTE_OFF_PRIORITY = 1
PITCH_WHEEL_RESET_PRIORITY = 2
PITCH_WHEEL_PRIORITY = 3
BEND_NOTE_ON_PRIORITY = 4
NOTE_ON_PRIORITY = 2
PITCH_WHEEL_CENTER = 0
PITCH_WHEEL_RANGE_SEMITONES = 12
PITCH_WHEEL_RESOLUTION = 8192
PITCH_WHEEL_MIN = -PITCH_WHEEL_RESOLUTION
PITCH_WHEEL_MAX = PITCH_WHEEL_RESOLUTION - 1
BEND_INTERPOLATION_STEPS_PER_BEAT = 16
BEND_INTERPOLATION_TICKS = MIDI_TICKS_PER_BEAT // BEND_INTERPOLATION_STEPS_PER_BEAT
RPN_MSB_CONTROLLER = 101
RPN_LSB_CONTROLLER = 100
DATA_ENTRY_MSB_CONTROLLER = 6
DATA_ENTRY_LSB_CONTROLLER = 38
PITCH_BEND_RANGE_RPN_MSB = 0
PITCH_BEND_RANGE_RPN_LSB = 0
PITCH_BEND_RANGE_LSB = 0


def _tick_for_beat(beat: float) -> int:
    return round(beat * MIDI_TICKS_PER_BEAT)


def _clamp_velocity(velocity: int) -> int:
    return min(max(velocity, MIN_VELOCITY), MAX_VELOCITY)


def _conductor_track(project: Project) -> mido.MidiTrack:
    track = mido.MidiTrack()
    track.append(mido.MetaMessage("track_name", name="Conductor", time=0))
    track.append(
        mido.MetaMessage(
            "set_tempo",
            tempo=mido.bpm2tempo(project.tempo.bpm),
            time=0,
        )
    )
    track.append(
        mido.MetaMessage(
            "time_signature",
            numerator=project.timeSignature.numerator,
            denominator=project.timeSignature.denominator,
            time=0,
        )
    )
    track.append(mido.MetaMessage("end_of_track", time=0))
    return track


def _channel_for_note(note: Note) -> int:
    if note.position is None:
        return UNPOSITIONED_MIDI_CHANNEL
    return note.position.string - 1


def _pitch_wheel_value(semitones: float) -> int:
    scaled = round(semitones / PITCH_WHEEL_RANGE_SEMITONES * PITCH_WHEEL_RESOLUTION)
    return min(max(scaled, PITCH_WHEEL_MIN), PITCH_WHEEL_MAX)


def _semitone_at(points: list[BendPoint], offset_beats: float) -> float:
    if offset_beats <= points[0].offsetBeats:
        return points[0].semitones
    for index in range(1, len(points)):
        left = points[index - 1]
        right = points[index]
        if offset_beats <= right.offsetBeats:
            span = right.offsetBeats - left.offsetBeats
            if span <= 0:
                return right.semitones
            progress = (offset_beats - left.offsetBeats) / span
            return left.semitones + (right.semitones - left.semitones) * progress
    return points[-1].semitones


def _bend_tick_offsets(note: Note, start_tick: int, end_tick: int) -> list[int]:
    assert note.bend is not None
    duration_ticks = end_tick - start_tick
    offsets: set[int] = {0}
    for point in note.bend.points:
        tick = min(
            end_tick,
            max(start_tick, _tick_for_beat(note.startBeat + point.offsetBeats)),
        )
        if tick < end_tick:
            offsets.add(tick - start_tick)
    offsets.update(
        range(
            BEND_INTERPOLATION_TICKS,
            duration_ticks,
            BEND_INTERPOLATION_TICKS,
        )
    )
    return sorted(offsets)


def _interpolated_pitch_events(
    note: Note,
    start_tick: int,
    end_tick: int,
) -> list[tuple[int, int]]:
    assert note.bend is not None
    events: list[tuple[int, int]] = []
    previous_pitch: int | None = None
    for offset_ticks in _bend_tick_offsets(note, start_tick, end_tick):
        semitones = _semitone_at(
            note.bend.points,
            offset_ticks / MIDI_TICKS_PER_BEAT,
        )
        pitch = _pitch_wheel_value(semitones)
        if pitch == previous_pitch:
            continue
        events.append((start_tick + offset_ticks, pitch))
        previous_pitch = pitch
    return events


def _append_note_events(
    events: list[tuple[int, int, int, mido.Message]],
    note: Note,
    channel: int,
    note_on_priority: int,
    sequence: int,
) -> int:
    start_tick = _tick_for_beat(note.startBeat)
    end_tick = max(
        _tick_for_beat(note.startBeat + note.durationBeats),
        start_tick + 1,
    )
    velocity = _clamp_velocity(note.velocity)
    events.append(
        (
            start_tick,
            note_on_priority,
            sequence,
            mido.Message(
                "note_on",
                channel=channel,
                note=note.pitch,
                velocity=velocity,
                time=0,
            ),
        )
    )
    sequence += 1
    events.append(
        (
            end_tick,
            NOTE_OFF_PRIORITY,
            sequence,
            mido.Message(
                "note_off",
                channel=channel,
                note=note.pitch,
                velocity=NOTE_OFF_VELOCITY,
                time=0,
            ),
        )
    )
    return sequence + 1


def _bend_sensitive_guitar_events(
    project: Project,
) -> list[tuple[int, int, int, mido.Message]]:
    events: list[tuple[int, int, int, mido.Message]] = []
    sequence = 0
    used_channels = sorted({_channel_for_note(note) for note in project.notes})

    for channel in used_channels:
        events.append(
            (
                0,
                PROGRAM_CHANGE_PRIORITY,
                sequence,
                mido.Message(
                    "program_change",
                    channel=channel,
                    program=GUITAR_PROGRAM,
                    time=0,
                ),
            )
        )
        sequence += 1
        for controller, value in (
            (RPN_MSB_CONTROLLER, PITCH_BEND_RANGE_RPN_MSB),
            (RPN_LSB_CONTROLLER, PITCH_BEND_RANGE_RPN_LSB),
            (DATA_ENTRY_MSB_CONTROLLER, PITCH_WHEEL_RANGE_SEMITONES),
            (DATA_ENTRY_LSB_CONTROLLER, PITCH_BEND_RANGE_LSB),
        ):
            events.append(
                (
                    0,
                    PROGRAM_CHANGE_PRIORITY,
                    sequence,
                    mido.Message(
                        "control_change",
                        channel=channel,
                        control=controller,
                        value=value,
                        time=0,
                    ),
                )
            )
            sequence += 1

    for note in project.notes:
        start_tick = _tick_for_beat(note.startBeat)
        end_tick = max(
            _tick_for_beat(note.startBeat + note.durationBeats),
            start_tick + 1,
        )
        channel = _channel_for_note(note)
        sequence = _append_note_events(
            events,
            note,
            channel,
            BEND_NOTE_ON_PRIORITY,
            sequence,
        )
        if note.bend is None:
            continue
        for tick, pitch in _interpolated_pitch_events(note, start_tick, end_tick):
            events.append(
                (
                    tick,
                    PITCH_WHEEL_PRIORITY,
                    sequence,
                    mido.Message(
                        "pitchwheel",
                        channel=channel,
                        pitch=pitch,
                        time=0,
                    ),
                )
            )
            sequence += 1
        events.append(
            (
                end_tick,
                PITCH_WHEEL_RESET_PRIORITY,
                sequence,
                mido.Message(
                    "pitchwheel",
                    channel=channel,
                    pitch=PITCH_WHEEL_CENTER,
                    time=0,
                ),
            )
        )
        sequence += 1

    return events


def _append_events_to_track(
    track: mido.MidiTrack,
    events: list[tuple[int, int, int, mido.Message]],
) -> None:
    events.sort(key=lambda item: (item[0], item[1], item[2]))
    previous_tick = 0
    for tick, _, _, message in events:
        track.append(message.copy(time=tick - previous_tick))
        previous_tick = tick
    track.append(mido.MetaMessage("end_of_track", time=0))


def _guitar_track(project: Project) -> mido.MidiTrack:
    track = mido.MidiTrack()
    track.append(mido.MetaMessage("track_name", name="Guitar", time=0))

    if any(note.bend is not None for note in project.notes):
        _append_events_to_track(track, _bend_sensitive_guitar_events(project))
        return track

    events: list[tuple[int, int, int, mido.Message]] = []
    sequence = 0
    events.append(
        (
            0,
            PROGRAM_CHANGE_PRIORITY,
            sequence,
            mido.Message(
                "program_change",
                channel=MIDI_CHANNEL,
                program=GUITAR_PROGRAM,
                time=0,
            ),
        )
    )
    sequence += 1

    for note in project.notes:
        sequence = _append_note_events(
            events,
            note,
            MIDI_CHANNEL,
            NOTE_ON_PRIORITY,
            sequence,
        )

    _append_events_to_track(track, events)
    return track


def export_midi(project: Project) -> bytes:
    midi_file = mido.MidiFile(
        type=MIDI_FILE_TYPE,
        ticks_per_beat=MIDI_TICKS_PER_BEAT,
    )
    midi_file.tracks.append(_conductor_track(project))
    midi_file.tracks.append(_guitar_track(project))
    buffer = io.BytesIO()
    midi_file.save(file=buffer)
    return buffer.getvalue()
