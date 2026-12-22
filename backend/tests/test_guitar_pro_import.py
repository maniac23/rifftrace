from __future__ import annotations

import copy
import hashlib
import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.main import create_app
from app.services.practice_limits import PracticeLimits
from tests.conftest import make_wav_bytes


def frac(numerator: int, denominator: int = 1) -> dict[str, int]:
    return {"numerator": numerator, "denominator": denominator}


STANDARD_TUNING = {
    "id": "standard",
    "name": "Standard E",
    "strings": [
        {"string": 6, "openPitch": 40},
        {"string": 5, "openPitch": 45},
        {"string": 4, "openPitch": 50},
        {"string": 3, "openPitch": 55},
        {"string": 2, "openPitch": 59},
        {"string": 1, "openPitch": 64},
    ],
}

DADGAD_TUNING = {
    "id": "dadgad",
    "name": "DADGAD",
    "strings": [
        {"string": 6, "openPitch": 38},
        {"string": 5, "openPitch": 45},
        {"string": 4, "openPitch": 50},
        {"string": 3, "openPitch": 55},
        {"string": 2, "openPitch": 57},
        {"string": 1, "openPitch": 62},
    ],
}

COMPLEX_NOTE_NOTATION = {
    "duration": "quarter",
    "dynamics": "mf",
    "tieRole": "origin",
    "tuplet": {"numerator": 3, "denominator": 2},
    "palmMute": True,
    "letRing": True,
    "hammerPull": "origin",
    "bendType": "bend",
    "bendPoints": [{"offset": 0, "value": 0}, {"offset": 15, "value": 4}],
    "slideOutType": "legato",
    "harmonicType": "natural",
    "harmonicValue": 12,
    "vibrato": "slight",
    "isAccentuated": True,
}


def gp_note(
    note_id: str,
    *,
    string: int,
    fret: int,
    start: int,
    duration: int = 1,
    velocity: int = 80,
    notation: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return {
        "id": note_id,
        "position": {"string": string, "fret": fret},
        "startBeat": frac(start),
        "durationBeats": frac(duration),
        "velocity": velocity,
        "notation": copy.deepcopy(notation) if notation is not None else {},
    }


def complex_draft() -> dict[str, Any]:
    lead_notes = [
        gp_note(
            "lead-b0",
            string=6,
            fret=0,
            start=0,
            notation={"tieRole": "origin", "palmMute": True, "letRing": True, "dynamics": "mf"},
        ),
        gp_note(
            "lead-b1",
            string=2,
            fret=3,
            start=1,
            notation=COMPLEX_NOTE_NOTATION,
        ),
        gp_note("lead-b1b", string=2, fret=2, start=2, notation={"hammerPull": "origin"}),
        gp_note("lead-b1c", string=3, fret=0, start=3),
        gp_note("lead-b1d", string=6, fret=0, start=4, notation={"tieRole": "destination"}),
        gp_note("lead-b2", string=2, fret=2, start=5, notation={"harmonicType": "natural"}),
        gp_note(
            "lead-b3",
            string=2,
            fret=4,
            start=10,
            notation={
                "bendType": "bend",
                "bendPoints": [{"offset": 0, "value": 0}, {"offset": 15, "value": 4}],
                "hammerPull": "origin",
            },
        ),
        gp_note(
            "lead-b3b",
            string=3,
            fret=5,
            start=11,
            notation={"tuplet": {"numerator": 3, "denominator": 2}},
        ),
        gp_note("lead-b4", string=4, fret=4, start=14),
    ]
    rhythm_notes = [
        gp_note("rhythm-b0", string=6, fret=0, start=0),
        gp_note("rhythm-b1", string=6, fret=0, start=1),
        gp_note("rhythm-b2", string=6, fret=0, start=5),
        gp_note("rhythm-b3", string=6, fret=0, start=9),
        gp_note("rhythm-b4", string=6, fret=0, start=13),
    ]
    return {
        "schemaVersion": 1,
        "sourceFormat": "gp8",
        "parser": "alphatab",
        "parserVersion": "1.9.0",
        "title": "Complex Fixture",
        "encoding": "utf-8",
        "writtenTempoMap": [
            {"beat": frac(0), "bpm": frac(120)},
            {"beat": frac(3), "bpm": frac(265, 2)},
        ],
        "measures": [
            {
                "index": 0,
                "startBeat": frac(0),
                "durationBeats": frac(1),
                "timeSignature": {"numerator": 4, "denominator": 4},
                "isAnacrusis": True,
                "tempoChanges": [],
            },
            {
                "index": 1,
                "startBeat": frac(1),
                "durationBeats": frac(4),
                "timeSignature": {"numerator": 4, "denominator": 4},
                "isRepeatStart": True,
                "tempoChanges": [{"beatOffset": frac(2), "bpm": frac(265, 2)}],
            },
            {
                "index": 2,
                "startBeat": frac(5),
                "durationBeats": frac(4),
                "timeSignature": {"numerator": 4, "denominator": 4},
                "isRepeatEnd": True,
                "repeatCount": 2,
                "alternateEndings": 1,
                "tempoChanges": [],
            },
            {
                "index": 3,
                "startBeat": frac(9),
                "durationBeats": frac(4),
                "timeSignature": {"numerator": 4, "denominator": 4},
                "alternateEndings": 2,
                "tempoChanges": [],
            },
            {
                "index": 4,
                "startBeat": frac(13),
                "durationBeats": frac(3),
                "timeSignature": {"numerator": 3, "denominator": 4},
                "tempoChanges": [],
            },
        ],
        "tracks": [
            {
                "id": "track-1",
                "name": "Lead Guitar",
                "sourceChannel": 1,
                "tuning": copy.deepcopy(STANDARD_TUNING),
                "notes": lead_notes,
            },
            {
                "id": "track-2",
                "name": "Rhythm Guitar",
                "sourceChannel": 2,
                "tuning": copy.deepcopy(DADGAD_TUNING),
                "notes": rhythm_notes,
            },
        ],
        "suggestedActiveTrackId": "track-1",
        "warnings": [
            {
                "code": "track-skipped",
                "message": (
                    'Skipped track "Bass": unsupported string count '
                    "(4; only six-string guitars are supported)."
                ),
                "count": 1,
                "trackId": "track-3",
                "noteIds": [],
            }
        ],
        "losses": [
            {
                "code": "whammy-bar",
                "message": "Beat-level whammy bar curves are approximated and not persisted.",
                "count": 1,
                "noteIds": [],
            }
        ],
    }


def single_track_draft(
    measures: list[dict[str, Any]],
    notes: list[dict[str, Any]],
    *,
    source_format: str = "gp7",
    encoding: str = "utf-8",
    title: str = "Simple Tab",
    written_tempo_map: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    return {
        "schemaVersion": 1,
        "sourceFormat": source_format,
        "parser": "alphatab",
        "parserVersion": "1.9.0",
        "title": title,
        "encoding": encoding,
        "writtenTempoMap": written_tempo_map or [{"beat": frac(0), "bpm": frac(120)}],
        "measures": measures,
        "tracks": [
            {
                "id": "track-1",
                "name": "Guitar",
                "sourceChannel": None,
                "tuning": copy.deepcopy(STANDARD_TUNING),
                "notes": notes,
            }
        ],
        "suggestedActiveTrackId": "track-1",
        "warnings": [],
        "losses": [],
    }


def gp_preview(
    client: TestClient,
    draft: dict[str, Any],
    *,
    tab_bytes: bytes = b"FICHIER GUITAR PRO v3.00 synthetic",
    filename: str = "complex.gp",
    active_track_id: str | None = None,
    encoding: str | None = None,
) -> Any:
    data: dict[str, str] = {"draft": json.dumps(draft)}
    if active_track_id is None:
        tracks = draft.get("tracks", [])
        active_track_id = draft.get("suggestedActiveTrackId") or (
            tracks[0]["id"] if tracks else None
        )
    if active_track_id is not None:
        data["activeTrackId"] = active_track_id
    if encoding is not None:
        data["encoding"] = encoding
    return client.post(
        "/api/v2/guitar-pro/preview",
        files={"tab": (filename, tab_bytes, "application/octet-stream")},
        data=data,
    )


def gp_create(
    client: TestClient,
    draft: dict[str, Any],
    *,
    tab_bytes: bytes = b"FICHIER GUITAR PRO v3.00 synthetic",
    filename: str = "complex.gp",
    name: str = "GP Practice",
    active_track_id: str | None = None,
    encoding: str | None = None,
    confirmed: bool = True,
    include_draft: bool = True,
    report: dict[str, Any] | None = None,
    include_report: bool = True,
    sha_override: str | None = None,
    extra_data: dict[str, str] | None = None,
) -> Any:
    data: dict[str, str] = {
        "name": name,
        "confirmed": "true" if confirmed else "false",
        "tabSha256": sha_override or hashlib.sha256(tab_bytes).hexdigest(),
    }
    if active_track_id is None:
        tracks = draft.get("tracks", [])
        active_track_id = draft.get("suggestedActiveTrackId") or (
            tracks[0]["id"] if tracks else None
        )
    if active_track_id is not None:
        data["activeTrackId"] = active_track_id
    if encoding is not None:
        data["encoding"] = encoding
    if include_draft:
        data["draft"] = json.dumps(draft)
        if include_report:
            if report is None:
                preview = gp_preview(
                    client,
                    draft,
                    tab_bytes=tab_bytes,
                    filename=filename,
                    active_track_id=active_track_id,
                    encoding=encoding,
                )
                report = (
                    preview.json().get("importReport", {}) if preview.status_code == 200 else {}
                )
            data["report"] = json.dumps(report)
    if extra_data:
        data.update(extra_data)
    return client.post(
        "/api/v2/projects",
        files={
            "audio": ("riff.wav", make_wav_bytes(1.0), "audio/wav"),
            "tab": (filename, tab_bytes, "application/octet-stream"),
        },
        data=data,
    )


def test_gp_preview_expands_repeats_preserves_tracks_and_reports_losses(
    client: TestClient,
) -> None:
    draft = complex_draft()
    response = gp_preview(client, draft)
    assert response.status_code == 200
    body = response.json()
    assert body["sourceFormat"] == "gp8"
    assert body["parser"] == "alphatab"
    assert body["parserVersion"] == "1.9.0"
    assert body["encoding"] == "utf-8"
    assert body["activeTrackId"] == "track-1"
    assert body["tuning"]["id"] == "standard"
    assert {track["id"] for track in body["tracks"]} == {"track-1", "track-2"}

    assert body["sourceMeasureCount"] == 5
    assert body["repeatExpansionCount"] == 1
    assert body["repeatFallback"] is False
    assert len(body["measures"]) == 6
    assert [measure["startBeat"] for measure in body["measures"]] == [
        frac(0),
        frac(1),
        frac(5),
        frac(9),
        frac(13),
        frac(17),
    ]
    assert body["measures"][0]["durationBeats"] == frac(1)
    assert body["measures"][0]["timeSignature"] == {"numerator": 4, "denominator": 4}
    assert body["measures"][5]["durationBeats"] == frac(3)
    assert body["measures"][5]["timeSignature"] == {"numerator": 3, "denominator": 4}

    assert body["writtenTempoMap"] == [
        {"beat": frac(0), "bpm": frac(120)},
        {"beat": frac(3), "bpm": frac(265, 2)},
        {"beat": frac(11), "bpm": frac(265, 2)},
    ]
    assert body["timeSignatureMap"] == [
        {"beat": frac(0), "numerator": 4, "denominator": 4},
        {"beat": frac(17), "numerator": 3, "denominator": 4},
    ]

    report = body["importReport"]
    assert report["unrolledMeasureCount"] == 6
    assert report["sourceMeasureCount"] == 5
    assert report["repeatExpansionCount"] == 1
    assert report["repeatFallback"] is False
    assert report["encoding"] == "utf-8"
    assert [warning["code"] for warning in report["warnings"]] == ["track-skipped"]
    assert [loss["code"] for loss in report["losses"]] == ["whammy-bar"]
    assert report["tuningId"] == "standard"
    assert report["activeTrackId"] == "track-1"

    # Active track selection keeps both supported guitar tracks in the project contract.
    selected = gp_preview(client, draft, active_track_id="track-2")
    assert selected.status_code == 200
    selected_body = selected.json()
    assert selected_body["activeTrackId"] == "track-2"
    assert selected_body["tuning"]["id"] == "dadgad"
    assert selected_body["importReport"]["activeTrackId"] == "track-2"
    assert selected_body["importReport"]["tuningId"] == "dadgad"
    assert len(selected_body["tracks"]) == 2
    assert {track["id"] for track in selected_body["tracks"]} == {"track-1", "track-2"}


def test_gp_commit_expands_notes_preserves_snapshot_and_reopens(
    client: TestClient, data_dir: Path
) -> None:
    draft = complex_draft()
    tab_bytes = b"FICHIER GUITAR PRO v3.00 complex snapshot bytes"
    created = gp_create(
        client,
        draft,
        tab_bytes=tab_bytes,
        name="Complex GP",
        active_track_id="track-2",
    )
    assert created.status_code == 201
    project = created.json()
    assert project["name"] == "Complex GP"
    assert project["schemaVersion"] == 2
    tab = project["importedTab"]
    assert tab["sourceFormat"] == "gp8"
    assert tab["parser"] == "alphatab"
    assert tab["parserVersion"] == "1.9.0"
    assert tab["encoding"] == "utf-8"
    assert tab["title"] == "Complex Fixture"
    assert tab["originalFilename"] == "complex.gp"
    assert tab["activeTrackId"] == "track-2"
    assert [track["id"] for track in tab["tracks"]] == ["track-1", "track-2"]
    assert len(tab["measures"]) == 6
    assert tab["writtenTempoMap"] == [
        {"beat": frac(0), "bpm": frac(120)},
        {"beat": frac(3), "bpm": frac(265, 2)},
        {"beat": frac(11), "bpm": frac(265, 2)},
    ]

    lead = next(track for track in tab["tracks"] if track["id"] == "track-1")
    rhythm = next(track for track in tab["tracks"] if track["id"] == "track-2")
    assert lead["tuning"]["id"] == "standard"
    assert rhythm["tuning"]["id"] == "dadgad"
    # Cross-bar tie is expanded on both repeat passes.
    lead_notes = {note["id"]: note for note in lead["notes"]}
    assert "track-1-m0-p1-lead-b0" in lead_notes
    assert "track-1-m1-p1-lead-b1" in lead_notes
    assert "track-1-m1-p2-lead-b1" in lead_notes
    assert "track-1-m2-p1-lead-b2" in lead_notes
    assert "track-1-m3-p2-lead-b3" in lead_notes
    assert "track-1-m3-p1-lead-b3" not in lead_notes
    first_note = lead_notes["track-1-m1-p1-lead-b1"]
    assert first_note["position"] == {"string": 2, "fret": 3}
    assert first_note["velocity"] == 80
    assert first_note["notation"]["duration"] == "quarter"
    assert first_note["notation"]["dynamics"] == "mf"
    assert first_note["notation"]["tuplet"] == {"numerator": 3, "denominator": 2}
    assert first_note["notation"]["palmMute"] is True
    assert first_note["notation"]["letRing"] is True
    assert first_note["notation"]["hammerPull"] == "origin"
    assert first_note["notation"]["bendType"] == "bend"
    assert first_note["notation"]["bendPoints"] == [
        {"offset": 0, "value": 0},
        {"offset": 15, "value": 4},
    ]
    assert first_note["notation"]["slideOutType"] == "legato"
    assert first_note["notation"]["harmonicType"] == "natural"
    assert first_note["notation"]["harmonicValue"] == 12
    assert first_note["notation"]["vibrato"] == "slight"
    assert first_note["notation"]["isAccentuated"] is True
    assert first_note["startBeat"] == frac(1)
    assert first_note["durationBeats"] == frac(1)
    assert len(rhythm["notes"]) == 6

    report = project["importReport"]
    assert report["sourceFormat"] == "gp8"
    assert report["unrolledMeasureCount"] == 6
    assert report["sourceMeasureCount"] == 5
    assert report["repeatExpansionCount"] == 1
    assert report["repeatFallback"] is False
    assert report["encoding"] == "utf-8"
    assert [warning["code"] for warning in report["warnings"]] == ["track-skipped"]
    assert [loss["code"] for loss in report["losses"]] == ["whammy-bar"]
    assert report["activeTrackId"] == "track-2"
    assert report["tuningId"] == "dadgad"

    expected_manifest = {
        "source.wav": project["manifest"]["files"]["source.wav"],
        "tab-source.gp": {
            "sha256": hashlib.sha256(tab_bytes).hexdigest(),
            "sizeBytes": len(tab_bytes),
        },
    }
    assert project["manifest"]["files"] == expected_manifest

    # Original GP bytes are retained as provenance, while normalized Imported Tab reopens.
    snapshot = next(
        data_dir.glob(f"projects/{project['id']}/tab-source.gp"),
    )
    assert snapshot.read_bytes() == tab_bytes

    reopened = client.get(f"/api/v2/projects/{project['id']}")
    assert reopened.status_code == 200
    reopened_project = reopened.json()
    assert reopened_project["importedTab"] == tab
    assert reopened_project["importReport"] == report


def test_gp_legacy_encoding_override_and_commit(client: TestClient) -> None:
    draft = single_track_draft(
        [
            {
                "index": 0,
                "startBeat": frac(0),
                "durationBeats": frac(4),
                "timeSignature": {"numerator": 4, "denominator": 4},
                "tempoChanges": [],
            }
        ],
        [gp_note("n1", string=6, fret=0, start=0)],
        source_format="gp5",
        encoding="windows-1252",
        title="Café GP5",
    )
    preview_response = gp_preview(
        client,
        draft,
        tab_bytes=b"FICHIER GUITAR PRO v5.10 legacy",
        filename="legacy.gp5",
        encoding="windows-1252",
    )
    assert preview_response.status_code == 200
    body = preview_response.json()
    assert body["encoding"] == "windows-1252"
    assert body["importReport"]["encoding"] == "windows-1252"
    assert body["title"] == "Café GP5"

    mismatch = gp_preview(
        client,
        draft,
        tab_bytes=b"FICHIER GUITAR PRO v5.10 legacy",
        filename="legacy.gp5",
        encoding="utf-8",
    )
    assert mismatch.status_code == 422
    assert mismatch.json()["error"]["code"] == "VALIDATION_ERROR"

    override_draft = {**draft, "encoding": "utf-8", "title": "CafÃ© GP5"}
    override = gp_preview(
        client,
        override_draft,
        tab_bytes=b"FICHIER GUITAR PRO v5.10 legacy",
        filename="legacy.gp5",
        encoding="utf-8",
    )
    assert override.status_code == 200
    override_body = override.json()
    assert override_body["encoding"] == "utf-8"
    assert override_body["importReport"]["encoding"] == "utf-8"
    assert override_body["title"] == "CafÃ© GP5"

    created = gp_create(
        client,
        override_draft,
        tab_bytes=b"FICHIER GUITAR PRO v5.10 legacy",
        filename="legacy.gp5",
        encoding="utf-8",
    )
    assert created.status_code == 201
    project = created.json()
    assert project["importedTab"]["encoding"] == "utf-8"
    assert project["importReport"]["encoding"] == "utf-8"
    assert "tab-source.gp5" in project["manifest"]["files"]


def test_gp_modern_formats_reject_legacy_encoding_override(client: TestClient) -> None:
    draft = complex_draft()
    response = gp_preview(client, draft, encoding="windows-1252")
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_gp_malformed_repeat_falls_back_to_source_order(client: TestClient) -> None:
    draft = single_track_draft(
        [
            {
                "index": 0,
                "startBeat": frac(0),
                "durationBeats": frac(4),
                "timeSignature": {"numerator": 4, "denominator": 4},
                "tempoChanges": [],
            },
            {
                "index": 1,
                "startBeat": frac(4),
                "durationBeats": frac(4),
                "timeSignature": {"numerator": 4, "denominator": 4},
                "isRepeatEnd": True,
                "repeatCount": 2,
                "tempoChanges": [],
            },
        ],
        [
            gp_note("n1", string=6, fret=0, start=0),
            gp_note("n2", string=5, fret=2, start=4),
        ],
    )
    response = gp_preview(client, draft, filename="malformed.gpx")
    assert response.status_code == 200
    body = response.json()
    assert body["repeatFallback"] is True
    assert body["sourceMeasureCount"] == 2
    assert body["repeatExpansionCount"] == 0
    assert len(body["measures"]) == 2
    assert body["noteCount"] == 2
    assert [warning["code"] for warning in body["importReport"]["warnings"]] == [
        "repeat-structure-invalid"
    ]
    assert body["importReport"]["repeatFallback"] is True

    created = gp_create(client, draft, filename="malformed.gpx")
    assert created.status_code == 201
    project = created.json()
    assert project["importReport"]["repeatFallback"] is True
    assert len(project["importedTab"]["measures"]) == 2
    assert [warning["code"] for warning in project["importReport"]["warnings"]] == [
        "repeat-structure-invalid"
    ]


def test_gp_expansion_limit_is_blocking_with_proposed_count(client: TestClient) -> None:
    measures = [
        {
            "index": index,
            "startBeat": frac(index),
            "durationBeats": frac(1),
            "timeSignature": {"numerator": 4, "denominator": 4},
            "isRepeatStart": index == 0,
            "isRepeatEnd": index == 9,
            "repeatCount": 600 if index == 9 else 1,
            "tempoChanges": [],
        }
        for index in range(10)
    ]
    draft = single_track_draft(
        measures,
        [gp_note("n1", string=6, fret=0, start=0, duration=1)],
    )
    response = gp_preview(client, draft)
    assert response.status_code == 422
    body = response.json()
    assert body["error"]["code"] == "IMPORT_LIMIT_EXCEEDED"
    assert "6000 expanded measures" in body["error"]["message"]
    assert "Proposed count: 6000" in body["error"]["details"]

    created = gp_create(client, draft)
    assert created.status_code == 422
    assert created.json()["error"]["code"] == "IMPORT_LIMIT_EXCEEDED"
    assert client.get("/api/v2/projects").json() == []


def test_gp_note_limit_is_blocking_with_proposed_count(tmp_path: Path) -> None:
    app = create_app(
        data_dir=tmp_path / "data",
        practice_limits=PracticeLimits(max_notes=1),
    )
    draft = single_track_draft(
        [
            {
                "index": 0,
                "startBeat": frac(0),
                "durationBeats": frac(4),
                "timeSignature": {"numerator": 4, "denominator": 4},
                "isRepeatStart": True,
                "tempoChanges": [],
            },
            {
                "index": 1,
                "startBeat": frac(4),
                "durationBeats": frac(4),
                "timeSignature": {"numerator": 4, "denominator": 4},
                "isRepeatEnd": True,
                "repeatCount": 2,
                "tempoChanges": [],
            },
        ],
        [
            gp_note("n1", string=6, fret=0, start=0),
            gp_note("n2", string=5, fret=2, start=1),
        ],
    )
    with TestClient(app) as limited_client:
        response = gp_preview(limited_client, draft)
        assert response.status_code == 422
        body = response.json()
        assert body["error"]["code"] == "IMPORT_LIMIT_EXCEEDED"
        assert "4 notes" in body["error"]["message"]
        assert "Proposed count: 4" in body["error"]["details"]
        assert limited_client.get("/api/v2/projects").json() == []


def test_gp_time_signature_map_limit_is_enforced(tmp_path: Path) -> None:
    app = create_app(
        data_dir=tmp_path / "data",
        practice_limits=PracticeLimits(max_time_signatures=1),
    )
    draft = single_track_draft(
        [
            {
                "index": 0,
                "startBeat": frac(0),
                "durationBeats": frac(4),
                "timeSignature": {"numerator": 4, "denominator": 4},
                "tempoChanges": [],
            },
            {
                "index": 1,
                "startBeat": frac(4),
                "durationBeats": frac(3),
                "timeSignature": {"numerator": 3, "denominator": 4},
                "tempoChanges": [],
            },
        ],
        [gp_note("n1", string=6, fret=0, start=0)],
    )
    with TestClient(app) as limited_client:
        response = gp_preview(limited_client, draft)
        assert response.status_code == 422
        body = response.json()
        assert body["error"]["code"] == "IMPORT_LIMIT_EXCEEDED"
        assert "Time signature map" in body["error"]["message"]


def test_gp_requires_explicit_active_track(client: TestClient) -> None:
    draft = complex_draft()
    missing_preview = gp_preview(client, draft, active_track_id="")
    assert missing_preview.status_code == 422
    assert missing_preview.json()["error"]["code"] == "ACTIVE_TRACK_REQUIRED"

    missing_commit = gp_create(client, draft, active_track_id="")
    assert missing_commit.status_code == 422
    assert missing_commit.json()["error"]["code"] == "ACTIVE_TRACK_REQUIRED"
    assert client.get("/api/v2/projects").json() == []


def test_gp_repeat_count_one_is_not_doubled(client: TestClient) -> None:
    draft = single_track_draft(
        [
            {
                "index": 0,
                "startBeat": frac(0),
                "durationBeats": frac(4),
                "timeSignature": {"numerator": 4, "denominator": 4},
                "isRepeatStart": True,
                "isRepeatEnd": True,
                "repeatCount": 1,
                "tempoChanges": [],
            }
        ],
        [gp_note("n1", string=6, fret=0, start=0)],
    )
    response = gp_preview(client, draft)
    assert response.status_code == 200
    body = response.json()
    assert len(body["measures"]) == 1
    assert body["sourceMeasureCount"] == 1
    assert body["repeatExpansionCount"] == 0


def test_gp_pickup_measure_preserves_mid_measure_tempo(client: TestClient) -> None:
    draft = single_track_draft(
        [
            {
                "index": 0,
                "startBeat": frac(0),
                "durationBeats": frac(2),
                "timeSignature": {"numerator": 4, "denominator": 4},
                "isAnacrusis": True,
                "tempoChanges": [{"beatOffset": frac(1), "bpm": frac(140)}],
            }
        ],
        [gp_note("n1", string=6, fret=0, start=0)],
        written_tempo_map=[
            {"beat": frac(0), "bpm": frac(120)},
            {"beat": frac(1), "bpm": frac(140)},
        ],
    )
    response = gp_preview(client, draft)
    assert response.status_code == 200
    body = response.json()
    assert body["measures"][0]["durationBeats"] == frac(2)
    assert body["writtenTempoMap"] == [
        {"beat": frac(0), "bpm": frac(120)},
        {"beat": frac(1), "bpm": frac(140)},
    ]


def test_gp_commit_requires_review_and_failed_commit_leaves_library_unchanged(
    client: TestClient,
) -> None:
    draft = complex_draft()
    tab_bytes = b"FICHIER GUITAR PRO v3.00 synthetic"

    missing_report = gp_create(client, draft, tab_bytes=tab_bytes, include_draft=False)
    assert missing_report.status_code == 409
    assert missing_report.json()["error"]["code"] == "REPORT_REQUIRED"

    missing_report_only = gp_create(
        client,
        draft,
        tab_bytes=tab_bytes,
        include_report=False,
    )
    assert missing_report_only.status_code == 409
    assert missing_report_only.json()["error"]["code"] == "REPORT_REQUIRED"

    preview = gp_preview(client, draft, tab_bytes=tab_bytes)
    stale_report = preview.json()["importReport"]
    stale_report["warnings"] = []
    stale = gp_create(client, draft, tab_bytes=tab_bytes, report=stale_report)
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "REPORT_REQUIRED"

    unconfirmed = gp_create(client, draft, tab_bytes=tab_bytes, confirmed=False)
    assert unconfirmed.status_code == 409
    assert unconfirmed.json()["error"]["code"] == "CONFIRMATION_REQUIRED"

    hash_mismatch = gp_create(
        client,
        draft,
        tab_bytes=tab_bytes,
        sha_override="0" * 64,
    )
    assert hash_mismatch.status_code == 409
    assert hash_mismatch.json()["error"]["code"] == "HASH_MISMATCH"

    bad_draft = complex_draft()
    bad_draft["tracks"][0]["tuning"] = {
        **bad_draft["tracks"][0]["tuning"],
        "strings": bad_draft["tracks"][0]["tuning"]["strings"][:5],
    }
    invalid = gp_create(client, bad_draft, tab_bytes=tab_bytes)
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "VALIDATION_ERROR"

    assert client.get("/api/v2/projects").json() == []


def test_gp_review_and_commit_accept_large_form_fields(client: TestClient) -> None:
    draft = complex_draft()
    tab_bytes = b"FICHIER GUITAR PRO v3.00 synthetic"
    large_padding = " " * (1024 * 1024 + 1)
    large_draft = json.dumps(draft) + large_padding

    preview = client.post(
        "/api/v2/guitar-pro/preview",
        files={"tab": ("complex.gp", tab_bytes, "application/octet-stream")},
        data={"draft": large_draft, "activeTrackId": "track-1"},
    )
    assert preview.status_code == 200
    report = preview.json()["importReport"]
    large_report = json.dumps(report) + large_padding

    created = client.post(
        "/api/v2/projects",
        files={
            "audio": ("riff.wav", make_wav_bytes(1.0), "audio/wav"),
            "tab": ("complex.gp", tab_bytes, "application/octet-stream"),
        },
        data={
            "name": "Large GP Import",
            "confirmed": "true",
            "tabSha256": hashlib.sha256(tab_bytes).hexdigest(),
            "activeTrackId": "track-1",
            "draft": large_draft,
            "report": large_report,
        },
    )
    assert created.status_code == 201
    assert created.json()["name"] == "Large GP Import"


def test_gp_commit_storage_failure_cleans_staging_and_leaves_library_unchanged(
    client: TestClient, monkeypatch: Any
) -> None:
    draft = complex_draft()
    tab_bytes = b"FICHIER GUITAR PRO v3.00 synthetic"

    def fail_rename(_source: Any, _destination: Any) -> None:
        raise OSError("simulated rename failure")

    monkeypatch.setattr("app.storage.practice.os.rename", fail_rename)
    failed = gp_create(client, draft, tab_bytes=tab_bytes)
    assert failed.status_code == 500
    assert failed.json()["error"]["code"] == "STORAGE_ERROR"
    assert client.get("/api/v2/projects").json() == []
    projects_dir = Path(client.app.state.practice_store.projects_dir)
    assert list(projects_dir.iterdir()) == []
