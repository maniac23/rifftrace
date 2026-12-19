from __future__ import annotations

import copy
import io
from typing import Any

import mido
from fastapi.testclient import TestClient

from tests.conftest import transcribed_note


def _upload(upload_wav: Any, transcriber: Any) -> dict[str, Any]:
    transcriber.events = [
        transcribed_note(64, 0.0, 0.5, confidence=0.3),
        transcribed_note(60, 0.5, 1.0, confidence=0.9),
    ]
    response = upload_wav()
    assert response.status_code == 201
    return response.json()


def _customize_project(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> dict[str, Any]:
    project = _upload(upload_wav, transcriber)
    body = copy.deepcopy(project)
    body["title"] = "E minor riff"
    body["tempo"] = {"bpm": 108, "source": "manual", "confidence": None}
    body["timeSignature"] = {"numerator": 3, "denominator": 4}
    body["tuning"] = {
        "id": "custom",
        "name": "Open D",
        "strings": [
            {"string": 6, "openPitch": 38},
            {"string": 5, "openPitch": 45},
            {"string": 4, "openPitch": 50},
            {"string": 3, "openPitch": 54},
            {"string": 2, "openPitch": 57},
            {"string": 1, "openPitch": 62},
        ],
    }
    body["quantization"] = {"enabled": False, "grid": "1/8"}
    body["analysis"] = {
        "onsetThreshold": 0.4,
        "frameThreshold": 0.25,
        "minimumNoteLengthMs": 140,
        "lowConfidenceThreshold": 0.6,
        "modelVersion": "basic-pitch-0.4.0",
    }
    body["notes"] = [
        {
            "id": "note_confirmed",
            "pitch": 62,
            "startBeat": 0.25,
            "durationBeats": 0.5,
            "velocity": 101,
            "confidence": 0.3,
            "source": "detected",
            "reviewStatus": "confirmed",
            "editedByUser": False,
            "position": {"string": 1, "fret": 0, "locked": True},
            "flags": [],
        },
        {
            "id": "note_fractional",
            "pitch": 64,
            "startBeat": 1 / 3,
            "durationBeats": 1 / 6,
            "velocity": 77,
            "confidence": 0.2,
            "source": "detected",
            "reviewStatus": "unreviewed",
            "editedByUser": True,
            "position": {"string": 1, "fret": 2, "locked": False},
            "flags": [],
        },
        {
            "id": "note_out_of_range",
            "pitch": 0,
            "startBeat": 1.0,
            "durationBeats": 0.25,
            "velocity": 1,
            "confidence": None,
            "source": "user",
            "reviewStatus": "unreviewed",
            "editedByUser": True,
            "position": None,
            "flags": [],
        },
    ]
    response = client.put(f"/api/projects/{project['id']}", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def test_json_export_returns_canonical_project_and_round_trips_through_restore(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    project = _customize_project(client, upload_wav, transcriber)
    stored = client.get(f"/api/projects/{project['id']}").json()
    assert stored == project

    response = client.get(f"/api/projects/{project['id']}/export", params={"format": "json"})

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/json")
    assert response.headers["content-disposition"] == ('attachment; filename="E minor riff.json"')
    exported = response.json()
    assert exported == stored
    assert exported["notes"][1]["startBeat"] == stored["notes"][1]["startBeat"]
    assert exported["notes"][1]["durationBeats"] == stored["notes"][1]["durationBeats"]
    assert exported["notes"][0]["reviewStatus"] == "confirmed"
    assert exported["notes"][0]["editedByUser"] is False
    assert exported["notes"][0]["position"] == {"string": 1, "fret": 0, "locked": True}
    assert exported["notes"][2]["position"] is None
    assert "out-of-range" in exported["notes"][2]["flags"]
    assert "low-confidence" in exported["notes"][1]["flags"]

    changed = client.patch(
        f"/api/projects/{project['id']}",
        json={
            "title": "Changed",
            "tempo": {"bpm": 90, "source": "manual"},
            "quantization": {"enabled": True, "grid": "1/16"},
        },
    )
    assert changed.status_code == 200

    restore_response = client.put(f"/api/projects/{project['id']}", json=exported)

    assert restore_response.status_code == 200, restore_response.text
    restored = restore_response.json()
    assert restored["title"] == stored["title"]
    assert restored["tempo"] == stored["tempo"]
    assert restored["timeSignature"] == stored["timeSignature"]
    assert restored["tuning"] == stored["tuning"]
    assert restored["quantization"] == stored["quantization"]
    assert restored["analysis"] == stored["analysis"]
    assert restored["measures"] == stored["measures"]
    assert restored["notes"] == stored["notes"]


def test_midi_export_emits_conductor_and_guitar_tracks_with_all_notes(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    project = _customize_project(client, upload_wav, transcriber)
    same_tick_body = copy.deepcopy(project)
    same_tick_body["notes"] = [
        {
            **project["notes"][0],
            "id": "note_touch_a",
            "pitch": 64,
            "startBeat": 0.0,
            "durationBeats": 0.5,
            "velocity": 100,
            "position": {"string": 1, "fret": 2, "locked": True},
        },
        {
            **project["notes"][0],
            "id": "note_touch_b",
            "pitch": 64,
            "startBeat": 0.5,
            "durationBeats": 0.5,
            "velocity": 127,
            "position": {"string": 1, "fret": 2, "locked": True},
        },
        {
            **project["notes"][1],
            "id": "note_fractional",
            "pitch": 67,
            "startBeat": 0.501,
            "durationBeats": 0.167,
            "velocity": 77,
            "position": {"string": 1, "fret": 5, "locked": True},
        },
        {
            **project["notes"][2],
            "id": "note_out_of_range",
            "pitch": 0,
            "startBeat": 1.0,
            "durationBeats": 0.25,
            "velocity": 1,
            "position": None,
        },
    ]
    update_response = client.put(f"/api/projects/{project['id']}", json=same_tick_body)
    assert update_response.status_code == 200, update_response.text
    project = update_response.json()

    response = client.get(f"/api/projects/{project['id']}/export", params={"format": "mid"})

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("audio/midi")
    assert response.headers["content-disposition"] == ('attachment; filename="E minor riff.mid"')
    midi = mido.MidiFile(file=io.BytesIO(response.content))
    assert midi.type == 1
    assert midi.ticks_per_beat == 480
    assert len(midi.tracks) == 2

    conductor = midi.tracks[0]
    assert conductor[0].type == "track_name"
    assert conductor[0].name == "Conductor"
    tempos = [message for message in conductor if message.type == "set_tempo"]
    signatures = [message for message in conductor if message.type == "time_signature"]
    assert len(tempos) == 1
    assert round(mido.tempo2bpm(tempos[0].tempo), 3) == 108
    assert len(signatures) == 1
    assert signatures[0].numerator == 3
    assert signatures[0].denominator == 4
    assert conductor[-1].type == "end_of_track"

    guitar = midi.tracks[1]
    assert guitar[0].type == "track_name"
    assert guitar[0].name == "Guitar"
    programs = [message for message in guitar if message.type == "program_change"]
    assert len(programs) == 1
    assert programs[0].channel == 0
    assert programs[0].program == 30

    absolute_ticks = 0
    events: list[tuple[int, mido.Message]] = []
    for message in guitar:
        absolute_ticks += message.time
        if message.type in {"note_on", "note_off"}:
            events.append((absolute_ticks, message))

    note_events = [(tick, message.type, message.note, message.velocity) for tick, message in events]
    assert note_events == [
        (0, "note_on", 64, 100),
        (240, "note_off", 64, 0),
        (240, "note_on", 64, 127),
        (240, "note_on", 67, 77),
        (241, "note_off", 64, 0),
        (321, "note_off", 67, 0),
        (480, "note_on", 0, 1),
        (600, "note_off", 0, 0),
    ]


def test_midi_export_routes_string_channels_and_emits_bend_wheel_with_reset(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    project = _customize_project(client, upload_wav, transcriber)
    body = copy.deepcopy(project)
    body["notes"] = [
        {
            **project["notes"][0],
            "id": "note_bend_after",
            "pitch": 62,
            "startBeat": 1.0,
            "durationBeats": 0.25,
            "velocity": 70,
            "position": {"string": 1, "fret": 0, "locked": True},
            "bend": {
                "points": [
                    {"offsetBeats": 0, "semitones": 2},
                    {"offsetBeats": 0.125, "semitones": 2},
                    {"offsetBeats": 0.25, "semitones": 0},
                ]
            },
        },
        {
            **project["notes"][0],
            "id": "note_bend_a",
            "pitch": 64,
            "startBeat": 0.0,
            "durationBeats": 1.0,
            "velocity": 100,
            "position": {"string": 1, "fret": 2, "locked": True},
            "bend": {
                "points": [
                    {"offsetBeats": 0, "semitones": 0},
                    {"offsetBeats": 0.5, "semitones": 2},
                    {"offsetBeats": 1, "semitones": 0},
                ]
            },
        },
        {
            **project["notes"][0],
            "id": "note_overlap_same_string",
            "pitch": 67,
            "startBeat": 0.25,
            "durationBeats": 1.5,
            "velocity": 90,
            "position": {"string": 1, "fret": 5, "locked": True},
            "bend": None,
        },
        {
            **project["notes"][1],
            "id": "note_bend_b",
            "pitch": 54,
            "startBeat": 0.5,
            "durationBeats": 1.0,
            "velocity": 80,
            "position": {"string": 3, "fret": 0, "locked": True},
            "bend": {
                "points": [
                    {"offsetBeats": 0, "semitones": 0},
                    {"offsetBeats": 0.5, "semitones": 1},
                    {"offsetBeats": 1, "semitones": 1},
                ]
            },
        },
        {
            **project["notes"][2],
            "id": "note_unpositioned",
            "pitch": 0,
            "startBeat": 1.0,
            "durationBeats": 0.25,
            "velocity": 1,
            "position": None,
            "bend": None,
        },
    ]
    update_response = client.put(f"/api/projects/{project['id']}", json=body)
    assert update_response.status_code == 200, update_response.text

    response = client.get(f"/api/projects/{project['id']}/export", params={"format": "mid"})
    assert response.status_code == 200
    midi = mido.MidiFile(file=io.BytesIO(response.content))
    guitar = midi.tracks[1]

    programs = [
        (message.channel, message.program) for message in guitar if message.type == "program_change"
    ]
    assert programs == [(0, 30), (2, 30), (6, 30)]

    rpn_by_channel: dict[int, list[tuple[int, int]]] = {}
    for message in guitar:
        if message.type == "control_change":
            rpn_by_channel.setdefault(message.channel, []).append((message.control, message.value))
    assert rpn_by_channel == {
        0: [(101, 0), (100, 0), (6, 12), (38, 0)],
        2: [(101, 0), (100, 0), (6, 12), (38, 0)],
        6: [(101, 0), (100, 0), (6, 12), (38, 0)],
    }

    absolute_ticks = 0
    note_channels: dict[int, set[int]] = {}
    pitch_wheels: list[tuple[int, int, int]] = []
    for message in guitar:
        absolute_ticks += message.time
        if message.type in {"note_on", "note_off"}:
            note_channels.setdefault(message.note, set()).add(message.channel)
        elif message.type == "pitchwheel":
            pitch_wheels.append((absolute_ticks, message.channel, message.pitch))
    assert note_channels == {64: {0}, 67: {0}, 54: {2}, 0: {6}, 62: {0}}
    assert (0, 0, 0) in pitch_wheels
    assert (120, 0, 0) in pitch_wheels
    assert (240, 2, 0) in pitch_wheels
    assert (360, 2, 341) in pitch_wheels
    assert (480, 2, 683) in pitch_wheels
    assert [
        (tick, channel, pitch)
        for tick, channel, pitch in pitch_wheels
        if tick == 720 and channel == 2
    ] == [(720, 2, 0)]
    channel_zero_at_next_note = [
        pitch for tick, channel, pitch in pitch_wheels if tick == 480 and channel == 0
    ]
    assert channel_zero_at_next_note == [1365]


def test_export_rejects_unsupported_formats_and_missing_projects(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    project = _upload(upload_wav, transcriber)

    for params in (
        {},
        {"format": ""},
        {"format": "pdf"},
        {"format": "MIDI"},
        {"format": "XML"},
    ):
        response = client.get(f"/api/projects/{project['id']}/export", params=params)
        assert response.status_code == 422, (params, response.text)
        assert response.json() == {
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Invalid project settings.",
                "details": ["format: must be one of mid, musicxml, ascii, json."],
            }
        }

    missing = client.get("/api/projects/proj_missing/export", params={"format": "mid"})
    assert missing.status_code == 404
    assert missing.json() == {
        "error": {"code": "PROJECT_NOT_FOUND", "message": "Project not found."}
    }


def test_export_attachment_filenames_are_derived_safely_from_title(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    project = _upload(upload_wav, transcriber)
    titles = [
        ('../evil/"riff"\r\nX-Injected: 1', "evil riff X-Injected 1"),
        ("  Café / Étude?  ", "Cafe Etude"),
        ("***", "project"),
    ]
    for raw_title, expected_stem in titles:
        response = client.patch(
            f"/api/projects/{project['id']}",
            json={"title": raw_title},
        )
        assert response.status_code == 200, response.text

        export = client.get(
            f"/api/projects/{project['id']}/export",
            params={"format": "json"},
        )
        assert export.status_code == 200
        disposition = export.headers["content-disposition"]
        assert disposition == f'attachment; filename="{expected_stem}.json"'
        assert "\r" not in disposition
        assert "\n" not in disposition
        assert "/" not in disposition.split('filename="', 1)[1]


def test_export_exposes_content_disposition_to_browser_clients(
    client: TestClient,
    upload_wav: Any,
    transcriber: Any,
) -> None:
    project = _upload(upload_wav, transcriber)

    response = client.get(
        f"/api/projects/{project['id']}/export",
        params={"format": "mid"},
        headers={"Origin": "http://127.0.0.1:3123"},
    )

    assert response.status_code == 200
    assert response.headers["access-control-expose-headers"] == "Content-Disposition"
