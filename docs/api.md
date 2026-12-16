# RiffTrace REST API Contracts

Base path: `/api`. All bodies and responses are JSON unless noted.

## Error envelope

```json
{
  "error": {
    "code": "INVALID_AUDIO",
    "message": "Human-readable error",
    "details": ["optional field-level details"]
  }
}
```

Common status codes: `400` invalid audio/request, `404` missing project/note, `413` audio too large, `422` validation error, `500` unexpected server error.

---

## Health

### `GET /api/health`

Returns service and runtime readiness.

```json
{
  "status": "ok",
  "ffmpeg": true,
  "transcriptionRuntime": "coreml",
  "version": "0.1.0"
}
```

---

## Projects

### `POST /api/projects`

Multipart upload. Creates a project, normalizes audio, runs initial transcription, quantizes, assigns positions, and persists it.

**Form fields:**
- `audio` (file, required): WAV, MP3, M4A, OGG, or FLAC; <=60s and <=25MB
- `title` (string, optional): defaults to filename without extension
- `tuning` (JSON string, optional): custom tuning object; defaults to Standard E
- `tempo` (number, optional): manual BPM override
- `timeSignature` (JSON string, optional): `{ "numerator": 4, "denominator": 4 }`
- `quantization` (JSON string, optional): `{ "enabled": true, "grid": "1/16" }`
- `analysis` (JSON string, optional): analysis threshold overrides

**Response `201`:** full `Project` document (see `docs/data-model.md`).

---

### `GET /api/projects`

Returns project summaries ordered by `updatedAt` descending.

```json
[
  {
    "id": "proj_...",
    "title": "E minor riff",
    "createdAt": "2026-12-16T10:00:00Z",
    "updatedAt": "2026-12-16T10:05:00Z",
    "durationSec": 12.4,
    "tempoBpm": 120,
    "noteCount": 42
  }
]
```

---

### `GET /api/projects/{projectId}`

Returns the full `Project` document.

**Errors:** `404 PROJECT_NOT_FOUND`.

---

### `PATCH /api/projects/{projectId}`

Updates mutable project fields:

```json
{
  "title": "New title",
  "tempo": { "bpm": 128, "source": "manual" },
  "timeSignature": { "numerator": 3, "denominator": 4 },
  "quantization": { "enabled": true, "grid": "1/8" }
}
```

Changing tempo updates the beat/second mapping without moving note beats. Changing time signature rebuilds measures from beat `0`. Returns the updated full `Project`.

---

### `DELETE /api/projects/{projectId}`

Deletes the project directory and assets. Returns `204 No Content`.

---

### `POST /api/projects/{projectId}/analyze`

Re-runs transcription with optional overrides. Existing detected and user-edited notes are replaced; the UI must confirm before calling.

```json
{
  "analysis": {
    "onsetThreshold": 0.5,
    "frameThreshold": 0.3,
    "minimumNoteLengthMs": 125,
    "lowConfidenceThreshold": 0.5
  },
  "tempo": { "bpm": 120, "source": "manual" }
}
```

Returns the updated full `Project`.

---

## Notes

### `POST /api/projects/{projectId}/notes`

Adds a user note.

```json
{
  "pitch": 64,
  "startBeat": 1,
  "durationBeats": 0.5,
  "velocity": 100,
  "position": { "string": 1, "fret": 0, "locked": false }
}
```

Returns the updated full `Project` (including recalculated positions).

---

### `PATCH /api/projects/{projectId}/notes/{noteId}`

Edits a note. Any subset of:

```json
{
  "pitch": 66,
  "startBeat": 1.5,
  "durationBeats": 0.25,
  "velocity": 110,
  "position": { "string": 2, "fret": 5, "locked": true },
  "locked": false
}
```

Behavior:
- `pitch` edit invalidates the prior derived/locked position and re-derives it unless a new `position` is supplied in the same request.
- `position` edit to a `(string, fret)` sounding the same pitch only updates position and sets `locked: true` when `locked` is not explicitly provided.
- `position` edit sounding a different pitch updates `pitch` to `openPitch(string) + fret` and sets `locked: true` when `locked` is not explicitly provided.
- `locked: false` unlocks the position and re-derives it.
- Invalid songs/positions return `422`.

Returns the updated full `Project`.

---

### `DELETE /api/projects/{projectId}/notes/{noteId}`

Deletes a note and recalculates unlocked positions. Returns the updated full `Project`.

---

## Tuning and quantization

### `POST /api/projects/{projectId}/tuning`

Switches the project tuning to a built-in or custom 6-string tuning.

```json
{
  "tuningId": "drop-d"
}
```

or

```json
{
  "tuning": {
    "id": "custom",
    "name": "My Tuning",
    "strings": [
      { "string": 6, "openPitch": 38 },
      { "string": 5, "openPitch": 45 },
      { "string": 4, "openPitch": 50 },
      { "string": 3, "openPitch": 55 },
      { "string": 2, "openPitch": 59 },
      { "string": 1, "openPitch": 64 }
    ]
  }
}
```

Rules: preserves note IDs, pitches, timing, and source; re-derives unlocked positions; clears locks that no longer sound the same pitch; flags out-of-range notes with `position: null`; never deletes notes. Returns the updated full `Project`.

---

### `POST /api/projects/{projectId}/quantize`

Re-applies quantization to all notes with a confirmation in the UI.

```json
{
  "enabled": true,
  "grid": "1/16"
}
```

Returns the updated full `Project`.

---

## Audio and exports

### `GET /api/projects/{projectId}/audio`

Streams normalized `source.wav` (`audio/wav`). Supports HTTP range requests for seeking in wavesurfer.js.

---

### `GET /api/projects/{projectId}/export?format=...`

Server-side exports; `format` is one of:

| `format` | Content-Type | Extension |
|---|---|---|
| `mid` | `audio/midi` | `.mid` |
| `musicxml` | `application/vnd.recordare.musicxml+xml` | `.musicxml` |
| `ascii` | `text/plain; charset=utf-8` | `.txt` |
| `json` | `application/json` | `.json` |

Returns a file download with `Content-Disposition: attachment; filename="<title>.<ext>"`.

**Client-side exports (not REST endpoints):**
- PDF: generated in the browser from alphaTab print rendering (`AlphaTabApi.print()`) / browser save-as-PDF. Pending research-ticket validation for a direct `.pdf` download path.
- Guitar Pro 7: generated in the browser with `alphaTab.exporter.Gp7Exporter`, downloaded as `.gp`.

---

## Frontend/backend validation alignment

- Backend Pydantic models are the source of truth for request/response shapes.
- Frontend Zod schemas mirror API `Project`, `Note`, `Measure`, `Position`, `Tuning`, and error envelope.
- IDs are opaque strings; clients must not parse them.
- Timestamps are ISO-8601 UTC strings.
- All times are seconds only at the audio boundary; musical data uses beats.
