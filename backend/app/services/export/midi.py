from __future__ import annotations

import io

import mido

from app.models.project import Project

MIDI_TICKS_PER_BEAT = 480
MIDI_FILE_TYPE = 1
MIDI_CHANNEL = 0
GUITAR_PROGRAM = 30
MIN_VELOCITY = 1
MAX_VELOCITY = 127
NOTE_OFF_VELOCITY = 0
PROGRAM_CHANGE_PRIORITY = 0
NOTE_OFF_PRIORITY = 1
NOTE_ON_PRIORITY = 2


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


def _guitar_track(project: Project) -> mido.MidiTrack:
    track = mido.MidiTrack()
    track.append(mido.MetaMessage("track_name", name="Guitar", time=0))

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
        start_tick = _tick_for_beat(note.startBeat)
        end_tick = max(
            _tick_for_beat(note.startBeat + note.durationBeats),
            start_tick + 1,
        )
        velocity = _clamp_velocity(note.velocity)
        events.append(
            (
                start_tick,
                NOTE_ON_PRIORITY,
                sequence,
                mido.Message(
                    "note_on",
                    channel=MIDI_CHANNEL,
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
                    channel=MIDI_CHANNEL,
                    note=note.pitch,
                    velocity=NOTE_OFF_VELOCITY,
                    time=0,
                ),
            )
        )
        sequence += 1

    events.sort(key=lambda item: (item[0], item[1], item[2]))
    previous_tick = 0
    for tick, _, _, message in events:
        track.append(message.copy(time=tick - previous_tick))
        previous_tick = tick
    track.append(mido.MetaMessage("end_of_track", time=0))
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
