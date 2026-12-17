# RiffTrace REST API Contracts

Base path: `/api`. All request and response bodies are JSON unless multipart/binary noted.

## Error envelope and status codes

```json
{
  "error": {
    "code": "INVALID_AUDIO",
    "message": "Human-readable error",
    "details": ["optional field-level details"]
  }
}
```

| HTTP | `error.code` | When |
|---|---|---|
| `400` | `INVALID_AUDIO` | Unsupported, corrupted, empty, or undecodable audio |
| `413` | `AUDIO_TOO_LARGE` | Upload exceeds 25 MB |
| `413` | `AUDIO_TOO_LONG` | Audio duration exceeds 60 seconds |
| `404` | `PROJECT_NOT_FOUND` | Project path ID does not exist |
| `404` | `NOTE_NOT_FOUND` | Note ID does not exist in the project |
| `422` | `VALIDATION_ERROR` | Schema/domain validation failure; `details` lists invalid fields/rules |
| `500` | `ANALYSIS_FAILED` | Basic Pitch/librosa/analysis failure; previous project state remains unchanged |
| `500` | `INTERNAL_ERROR` | Unexpected server error |

Corrupt, unsupported, empty, or undecodable uploads return `400 INVALID_AUDIO`. Unexpected failures during normalization, tempo detection, transcription, or another analysis stage return `500 ANALYSIS_FAILED` and leave no stored project or normalized audio behind.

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

Multipart upload. Validates audio type/size/duration, normalizes to PCM signed 16-bit little-endian mono 44.1 kHz WAV (`source.wav`), detects tempo, runs transcription, quantizes, assigns positions, builds measures, and persists atomically.

**Form fields:**
- `audio` (file, required): WAV, MP3, M4A, OGG, or FLAC; duration `<=60s`, size `<=25MB`.
- `title` (string, optional): trimmed `1–80` characters; defaults to original filename without extension (truncated to 80 characters if needed).
- `tuning` (JSON string, optional): custom tuning object or built-in tuning id object; defaults to built-in Standard E. Custom validation: exactly six unique strings `1–6`, `openPitch` integer `0–127`, trimmed `name` `1–80`.
- `tempo` (number or object, optional): manual BPM override (`bpm > 0`, stored with `source: "manual"`).
- `timeSignature` (JSON string, optional): `{ "numerator": 4, "denominator": 4 }`, numerator `1–16`, denominator `2|4|8|16`.
- `quantization` (JSON string, optional): `{ "enabled": true, "grid": "1/16" }` (`"1/8" | "1/16"`).
- `analysis` (JSON string, optional): canonical threshold overrides `onsetThreshold`, `frameThreshold`, `minimumNoteLengthMs`, `lowConfidenceThreshold` (model version is server-set).

**Response `201`:** full `Project` document (see `docs/data-model.md`), including derived `measures`, `flags`, `reviewStatus`, and `editedByUser`.

**Errors:** `400 INVALID_AUDIO`, `413 AUDIO_TOO_LARGE`, `413 AUDIO_TOO_LONG`, `422 VALIDATION_ERROR`, `500 ANALYSIS_FAILED`.

---

### `GET /api/projects`

Returns project summaries ordered by `updatedAt` descending. Search is performed client-side across each summary's `title`, `originalFilename`, `tuningName`, and `format`.

```json
[
  {
    "id": "proj_...",
    "title": "E minor riff",
    "createdAt": "2026-12-16T10:00:00Z",
    "updatedAt": "2026-12-16T10:05:00Z",
    "originalFilename": "riff.wav",
    "format": "wav",
    "durationSec": 12.4,
    "tempoBpm": 120,
    "tuningName": "Standard E",
    "noteCount": 42
  }
]
```

`format` is the lowercase original audio extension/container format (e.g. `wav`, `mp3`, `m4a`, `ogg`, `flac`).

---

### `GET /api/projects/{projectId}`

Returns the full `Project` document.

**Errors:** `404 PROJECT_NOT_FOUND`.

---

### `PATCH /api/projects/{projectId}`

Updates mutable project settings. Any subset of:

```json
{
  "title": "New title",
  "tempo": { "bpm": 128, "source": "manual" },
  "timeSignature": { "numerator": 3, "denominator": 4 },
  "quantization": { "enabled": true, "grid": "1/8" },
  "analysis": {
    "onsetThreshold": 0.55,
    "frameThreshold": 0.35,
    "minimumNoteLengthMs": 140,
    "lowConfidenceThreshold": 0.6
  }
}
```

- `title` must be trimmed `1–80` characters.
- Changing `tempo` updates the beat/second mapping and sets `source = "manual"` when a manual BPM is supplied; note beats do not move.
- Changing `timeSignature` rebuilds measures from beat `0`; note beats do not move.
- Changing `quantization` updates settings only and does **not** move existing notes.
- Changing `analysis` updates stored thresholds without re-running transcription. `lowConfidenceThreshold` immediately re-evaluates derived `low-confidence` flags; the other thresholds apply on the next `analyze` call.
- Tuning changes use `POST /tuning`; notes use the note routes or `PUT`.

Returns the updated full `Project`.

**Errors:** `404 PROJECT_NOT_FOUND`, `422 VALIDATION_ERROR`.

---

### `PUT /api/projects/{projectId}`

Validated full-project restore used by session Undo/Redo and full state replacement.

Body is a complete `Project` document with the same `id` as the path and the same immutable `createdAt` and `audio` metadata as the stored project. Mutable fields (`title`, `tempo`, `timeSignature`, `tuning`, `quantization`, `analysis`, `notes`) are replaced from the request. The server validates schema/domain rules, ignores and recomputes derived `measures` and `flags`, preserves note IDs and locks from the supplied notes, re-runs the deterministic solver for unlocked positions, and writes atomically.

```json
{
  "id": "proj_...",
  "title": "E minor riff",
  "createdAt": "2026-12-16T10:00:00Z",
  "updatedAt": "2026-12-16T10:05:00Z",
  "audio": { "originalFilename": "riff.wav", "mimeType": "audio/wav", "durationSec": 12.4, "sampleRate": 44100, "channels": 1, "storedFile": "source.wav" },
  "tempo": { "bpm": 120, "source": "detected", "confidence": 0.93 },
  "timeSignature": { "numerator": 4, "denominator": 4 },
  "tuning": { "id": "standard", "name": "Standard E", "strings": [{ "string": 6, "openPitch": 40 }, { "string": 5, "openPitch": 45 }, { "string": 4, "openPitch": 50 }, { "string": 3, "openPitch": 55 }, { "string": 2, "openPitch": 59 }, { "string": 1, "openPitch": 64 }] },
  "quantization": { "enabled": true, "grid": "1/16" },
  "analysis": { "onsetThreshold": 0.5, "frameThreshold": 0.3, "minimumNoteLengthMs": 125, "lowConfidenceThreshold": 0.5, "modelVersion": "basic-pitch-0.4.0" },
  "measures": [],
  "notes": []
}
```

Returns the updated full `Project` with server `updatedAt`. Undo/Redo history itself is session-only and is not stored in the Project.

**Errors:** `404 PROJECT_NOT_FOUND`, `422 VALIDATION_ERROR`.

---

### `DELETE /api/projects/{projectId}`

Permanently deletes the project directory and assets after client confirmation. Returns `204 No Content`. There is no server-side Undo or trash.

**Errors:** `404 PROJECT_NOT_FOUND`.

---

### `POST /api/projects/{projectId}/analyze`

Re-runs transcription explicitly after UI confirmation. Existing detected and user-edited notes and derived measures are replaced.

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

Both fields are optional; omitted analysis thresholds use current project settings. Preserves project `id`, `title`, `createdAt`, source audio, tuning, quantization settings, analysis settings (updated if overridden), time signature, and a manual tempo override unless explicitly supplied. A previously detected tempo may be re-estimated. New notes have fresh IDs, `source: "detected"`, `confidence` from Basic Pitch, `reviewStatus: "unreviewed"`, and `editedByUser: false`. Returns the updated full `Project`.

Atomic behavior: if transcription/solving fails, return `500 ANALYSIS_FAILED` and leave the stored Project, audio, and notes unchanged.

**Errors:** `404 PROJECT_NOT_FOUND`, `422 VALIDATION_ERROR`, `500 ANALYSIS_FAILED`.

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

- `pitch` `0–127`; `velocity` optional default `100` (`1–127`); `position` optional; `startBeat`/`durationBeats` are snapped to the active quantization grid when enabled or to `1/16` when off, with minimum one grid step.
- Created note fields: `source: "user"`, `confidence: null`, `reviewStatus: "unreviewed"`, `editedByUser: true`.
- Supplying a valid `position` follows the position rules below (locks by default unless `position.locked: false`).

Returns the updated full `Project` (including recalculated positions, flags, and measures).

**Errors:** `404 PROJECT_NOT_FOUND`, `422 VALIDATION_ERROR`.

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
  "reviewStatus": "confirmed"
}
```

Behavior:
- **Canonical lock shape:** the lock is `position.locked` only; there is no separate top-level `locked` field. A valid position is `string 1–6`, `fret 0–24`, and `openPitch(string) + fret` within MIDI `0–127`.
- **Position edit:** if the requested `(string, fret)` sounds the same pitch, only `position` changes and it locks by default unless `position.locked: false`. If it sounds a different pitch, `pitch` becomes `openPitch(string) + fret` and `position` updates, locking by default unless `position.locked: false`.
- **Pitch edit:** editing `pitch` without a new `position` clears the existing position and lock and re-derives position; supplying `position` in the same request applies the position rules.
- **Unlock:** sending the current position with `locked: false` unlocks it and re-derives via the solver.
- **Timing edits:** `startBeat`/`durationBeats` snap per the active edit grid (minimum one grid step); `velocity` `1–127`.
- **Review:** `reviewStatus` accepts `"confirmed"` or `"unreviewed"`. Confirming suppresses only derived `low-confidence` (playability flags remain) and does not change pitch/timing/position or set `editedByUser`; a reviewStatus-only patch does not mark `editedByUser`. An `"unreviewed"` note below the threshold shows `low-confidence` again.
- Any pitch/timing/velocity/position content edit sets `editedByUser: true`, preserves `reviewStatus`, and re-solves affected unlocked notes and flags.
- `source` and `confidence` are server-managed and cannot be patched. Invalid fields/positions/timing return `422 VALIDATION_ERROR`.

Returns the updated full `Project`.

**Errors:** `404 PROJECT_NOT_FOUND`, `404 NOTE_NOT_FOUND`, `422 VALIDATION_ERROR`.

---

### `DELETE /api/projects/{projectId}/notes/{noteId}`

Deletes a note and recalculates unlocked positions, flags, and measures. Returns the updated full `Project`.

**Errors:** `404 PROJECT_NOT_FOUND`, `404 NOTE_NOT_FOUND`.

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

Rules: exactly one of `tuningId` or `tuning`; built-in IDs are `standard`, `drop-d`, `half-step-down`, `dadgad`, `open-g`; custom tuning requires `id: "custom"`, trimmed `name` `1–80`, exactly six unique `string` values `1–6`, and `openPitch` integers `0–127`. Preserves note IDs, pitches, timing, source, confidence, review status, and edited flag; re-derives unlocked positions; clears locks that no longer sound the same pitch; flags out-of-range notes with `position: null`; never deletes notes. Returns the updated full `Project`.

**Errors:** `404 PROJECT_NOT_FOUND`, `422 VALIDATION_ERROR`.

---

### `POST /api/projects/{projectId}/quantize`

Re-applies quantization to all notes after UI confirmation.

```json
{
  "enabled": true,
  "grid": "1/16"
}
```

- With `enabled: true`, snaps every note's `startBeat` and `durationBeats` to the selected grid (`"1/8"` = `0.5` beat, `"1/16"` = `0.25` beat) with a minimum duration of one grid step, persists the settings, recalculates positions/flags/measures, and returns the updated full `Project`.
- With `enabled: false`, updates quantization settings to off without moving existing notes.
- To change grid/settings without snapping notes, use `PATCH /api/projects/{projectId}`.

**Errors:** `404 PROJECT_NOT_FOUND`, `422 VALIDATION_ERROR`.

---

## Audio and exports

### `GET /api/projects/{projectId}/audio`

Streams normalized `source.wav` as `audio/wav` (PCM signed 16-bit little-endian, mono, 44.1 kHz). Supports HTTP range requests for seeking in wavesurfer.js.

**Errors:** `404 PROJECT_NOT_FOUND`.

---

### `GET /api/projects/{projectId}/export?format=...`

Server-side exports; `format` is one of:

| `format` | Content-Type | Extension |
|---|---|---|
| `mid` | `audio/midi` | `.mid` |
| `musicxml` | `application/vnd.recordare.musicxml+xml` | `.musicxml` |
| `ascii` | `text/plain; charset=utf-8` | `.txt` |
| `json` | `application/json` | `.json` |

Current implementation supports `mid` and `json`; `musicxml` and `ascii` are reserved for follow-up work and currently return `422 VALIDATION_ERROR` with `format: must be one of mid, json.`.

Returns a file download with `Content-Disposition: attachment; filename="<title>.<ext>"`.

Format behavior:
- **MIDI:** SMF Type 1, `480` PPQN, conductor track (tempo/time signature) plus guitar track; includes all notes including `position: null`; fractional unquantized beats round to nearest tick; note-off before note-on on same tick; velocities `1–127`.
- **MusicXML:** MusicXML 4.0 `<score-partwise>`; six-string `<staff-tuning>` line 1 = project string 6; single-voice tie-split projection with notation timing rounded to nearest `1/16` beat; positioned notes carry `<technical><string>/<fret>`; `position: null` notes retain pitch but omit `<technical>`; all notes and measures present.
- **ASCII:** deterministic six-line tablature (string 1 top through string 6 bottom) with measure lanes; includes all measures and all positioned notes; appends an “Unpositioned / out of range notes” footer listing each `position: null` note's beat, pitch, and flag so no note is silently lost.
- **Project JSON:** canonical `Project` document preserving exact fractional beat values, review metadata, locks, and flags.

**Errors:** `404 PROJECT_NOT_FOUND`, `422 VALIDATION_ERROR` (invalid format).

### Client-side exports (not REST endpoints)

- **PDF (`.pdf`):** generated in the browser from alphaTab print-optimized rendering via `AlphaTabApi.print()`, labeled **Print / Save as PDF**. It is triggered directly by a user click; the browser print dialog is used to save as PDF. There is no server PDF endpoint and no PDF-bytes API in alphaTab 1.9.0. Handle popup-blocked/failed print windows with an actionable UI error. Out-of-range notes (`position: null`) are omitted from the rendered score with a visible warning and remain in the project/other exports.
- **Guitar Pro 7 (`.gp`):** generated in the browser with `alphaTab.exporter.Gp7Exporter().export(score, settings)`, downloading a `.gp` file. Uses the same single-voice tie-split projection as the editor/PDF (avoiding GPIF's 4-voice limit), preserves custom tunings/notes/ties/measures, and omits `position: null` notes with a visible warning.

---

## Frontend/backend validation alignment

- Backend Pydantic models are the source of truth for request/response shapes.
- Frontend Zod schemas mirror API `Project`, `Note`, `Measure`, `Position` (including canonical `locked`), `Tuning`, `AnalysisSettings`, `Flag`, and the error envelope.
- `reviewStatus` and `editedByUser` are included in both schemas; `source`/`confidence` are server-managed.
- `PUT /api/projects/{projectId}` is the validated restore path for session-only Undo/Redo.
- IDs are opaque strings; clients must not parse them.
- Timestamps are ISO-8601 UTC strings.
- All times are seconds only at the audio boundary; musical data uses beats (quarter-note beats; grids `0.5`/`0.25` beats).
- Error statuses/codes match the table at the top of this document.
