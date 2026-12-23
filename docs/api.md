# RiffTrace API

Status: live v2 Practice API. The legacy `/api/projects` transcription/editing/export API was removed by [ADR-0016](adr/0016-retire-auto-transcription-and-legacy-projects.md).

## Conventions

- Base path: same-origin. In the production launcher, every `/api/*` request requires the per-launch API token header injected into the SPA bootstrap, a loopback `Host`, and same-origin `Origin`.
- JSON request/response bodies use strict camelCase field names; unknown fields are rejected.
- Errors use one envelope:

```json
{
  "error": {
    "code": "ALIGNMENT_CONFLICT",
    "message": "The Sync Map changed elsewhere. Reload the project and try again.",
    "details": ["Expected anchorRevision 2, found 3."]
  }
}
```

`details` is omitted when empty.

### Error codes

| Code | HTTP | Meaning |
|---|---:|---|
| `INVALID_AUDIO` | 400 | Audio is empty/unsupported/corrupt/undecodable |
| `AUDIO_TOO_LARGE` | 413 | Upload exceeds audio byte limit |
| `AUDIO_TOO_LONG` | 413 | Audio exceeds duration limit |
| `PROJECT_NOT_FOUND` | 404 | Project missing or not a readable v2 bundle |
| `VALIDATION_ERROR` | 422 | Request/schema validation failed |
| `IMPORT_PARSE_ERROR` | 422 | MIDI/GP source could not be parsed |
| `IMPORT_LIMIT_EXCEEDED` | 422 | Import exceeds measure/note/track/tempo limits |
| `UNSUPPORTED_SCHEMA` | 422 | Project declares a newer schema version |
| `HASH_MISMATCH` | 409 | Uploaded tab does not match previewed SHA-256 |
| `ALIGNMENT_CONFLICT` | 409 | `expectedAnchorRevision` is stale |
| `CONFIRMATION_REQUIRED` | 409 | Import/replacement not explicitly confirmed |
| `REPORT_REQUIRED` | 409 | GP review report missing or stale |
| `ACTIVE_TRACK_REQUIRED` | 422 | No active guitar track selected |
| `REQUEST_TOO_LARGE` | 413 | Request/tab exceeds configured limit |
| `METHOD_NOT_ALLOWED` | 405 | Unsupported method on known route |
| `INVALID_HOST` | 400 | Non-loopback Host |
| `INVALID_ORIGIN` | 403 | Cross-origin request rejected |
| `AUTH_REQUIRED` | 401 | Missing API token (production) |
| `INVALID_API_TOKEN` | 403 | Wrong API token (production) |
| `API_ROUTE_NOT_FOUND` | 404 | Unknown `/api` path, including removed v1 routes |
| `ASSET_NOT_FOUND` | 404 | Missing built static asset |
| `FRONTEND_NOT_BUILT` | 503 | Static build unavailable |
| `STORAGE_ERROR` | 500 | Atomic bundle write failed |
| `INTERNAL_ERROR` | 500 | Unexpected failure |

## Health

### `GET /api/health`

Returns `{ "status": "ok", "ffmpeg": true, "version": "..." }`. There is no transcription runtime field.

## Practice Projects — `/api/v2`

All project data follows [data-model.md](data-model.md).

### `GET /api/v2/projects`

Lists `PracticeProjectSummary` objects. Legacy v1, invalid, and unreadable project directories are skipped; newer-schema projects are rejected when loaded directly, not silently rewritten.

### `POST /api/v2/projects`

`multipart/form-data`; returns `201` with the created `PracticeProject`.

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | Trimmed 1–80 chars |
| `audio` | yes | Uploaded audio file, normalized to `source.wav` |
| `tab` | yes | MIDI (`.mid`/`.midi`) or Guitar Pro (`.gp`, `.gp3`, `.gp4`, `.gp5`, `.gpx`) |
| `tabSha256` | yes | Previewed source hash; must match upload |
| `confirmed` | yes (`true`) | Explicit review confirmation; otherwise `CONFIRMATION_REQUIRED` |
| `tuningId` | MIDI yes | Built-in tuning (`standard`, `drop-d`, `half-step-down`, `dadgad`, `open-g`) |
| `excludedNoteIds` | no | JSON array string of MIDI preview note IDs to exclude |
| `activeTrackId` | no | Chosen track; required when a GP file has multiple candidates |
| `draft` | GP yes | JSON-encoded `GuitarProDraft` parsed by the browser |
| `report` | GP yes | JSON-encoded reviewed `ImportReport`; must equal computed report |
| `encoding` | no | GP source encoding override |

Creation validates the import, normalizes audio, builds the manifest, and atomically creates the bundle. No partial directory remains on failure.

### `GET /api/v2/projects/{id}`

Returns the full `PracticeProject`. Missing, legacy, or invalid bundles return `PROJECT_NOT_FOUND`; newer schema returns `UNSUPPORTED_SCHEMA`.

### `PATCH /api/v2/projects/{id}`

JSON body `{ "name": "..." }`, trimmed 1–80 chars. Returns the updated project.

### `DELETE /api/v2/projects/{id}`

Returns `204`. Refuses legacy/non-v2 directories and leaves them untouched.

### `PUT` or `PATCH /api/v2/projects/{id}/alignment`

JSON body:

```json
{
  "expectedAnchorRevision": 0,
  "alignment": {
    "anchorRevision": 1,
    "tempoScale": { "numerator": 1, "denominator": 1 },
    "anchors": [{ "scoreBeat": { "numerator": 8, "denominator": 1 }, "sourceSeconds": 4.2, "id": "anchor-1" }]
  }
}
```

Returns the updated `PracticeProject`. If `expectedAnchorRevision` does not match stored `anchorRevision`, fails with `ALIGNMENT_CONFLICT` and makes no change. Shipped Slice 1 validation enforces positive finite tempo scale, ordered anchors, bounds, and at most one manual anchor. Planned Slice 2 accepts multiple manual anchors in the same schema per ADR-0013 (unique sorted `scoreBeat`, strictly increasing Source Time, in-bounds anchors, positive segment slopes) with the revision contract unchanged and collapse-to-one Tempo Scale derivation.

### `POST /api/v2/projects/{id}/alignment/proposals` (planned Slice 2, not implemented)

Stateless, read-only computation of session-only **Anchor Proposals**. It never writes `project.json`, never changes alignment, and never affects playback.

JSON body:

```json
{
  "expectedAnchorRevision": 1,
  "method": "dtw"
}
```

`method` is `bpm`, `beat-grid`, or `dtw`. `bpm` and `beat-grid` use coarse beat/phase analysis; `dtw` uses coarse or windowed chroma+onset alignment. The endpoint returns:

```json
{
  "anchorRevision": 1,
  "method": "dtw",
  "proposals": [
    {
      "id": "proposal-1",
      "scoreBeat": { "numerator": 8, "denominator": 1 },
      "sourceSeconds": 4.18,
      "confidence": "medium"
    }
  ],
  "warnings": []
}
```

`confidence` is heuristic `low | medium | high`, never a probability; `warnings` entries are `{ code, message }`. Stale `expectedAnchorRevision` fails with `ALIGNMENT_CONFLICT`; missing/legacy projects return `PROJECT_NOT_FOUND`; invalid methods or payloads return `VALIDATION_ERROR`. Proposals are never persisted: the client may accept individual proposals into its manual alignment candidate and then commit with `PUT`/`PATCH .../alignment` and the same `expectedAnchorRevision`. Replacing the whole manual alignment requires explicit user confirmation.

### `GET /api/v2/projects/{id}/audio`

Streams normalized `source.wav` as `audio/wav`. Supports `Range` (`206` partial or `416` unsatisfiable with `Content-Range: bytes */size`); otherwise `200`. Read-only.

### `PUT /api/v2/projects/{id}/source-audio`

`multipart/form-data`: `audio` file, `expectedAnchorRevision`, and `confirmed=true`. Returns updated project. Requires confirmation because replacing audio resets alignment to provisional `{ anchorRevision: old+1, tempoScale: 1, anchors: [] }`; rebuilds manifest/audio metadata and checks revision/`updatedAt` conflicts at promotion.

### `PUT /api/v2/projects/{id}/tab`

`multipart/form-data`: `tab`, `tabSha256`, `expectedAnchorRevision`, `confirmed=true`, plus the MIDI/GP preview fields above. Returns updated project.

The server previews replacement compatibility: if the measure grid, Written Tempo Map, and existing anchor remain valid, alignment is preserved; otherwise alignment resets to provisional with incremented revision. Confirmation is always required. Stale revision fails `ALIGNMENT_CONFLICT`.

## Preview endpoints

These are stateless (no project write); they validate uploads and return SHA-256 and review data used by the subsequent confirmed commit.

### `POST /api/v2/midi/preview` and `POST /api/v2/midi/validate`

`multipart/form-data`: `tab` (MIDI), optional `tuningId`, `excludedNoteIds` (JSON array string), `activeTrackId`. Both return `MidiPreviewResponse`: `sourceSha256`, `originalFilename`, `title`, `sourceFormat`, `tracks`, `activeTrackId`, `writtenTempoMap`, `timeSignatureMap`, `measures`, `importReport`, plus optional `tuning`/`mapping` (`MidiMappingPreview`) and `requiresTuning`.

Without a valid tuning the response requests tuning selection; with a tuning it returns derived mapping preview notes/unmapped/excluded counts.

### `POST /api/v2/guitar-pro/preview`

`multipart/form-data`: `tab` (GP file), `draft` (JSON `GuitarProDraft`), optional `activeTrackId`, `encoding`. Returns `GuitarProPreviewResponse`: `sourceSha256`, provenance/encoding, `tracks`, `activeTrackId`, `tuning`, tempo/meter/measure data, counts/fallback flags, and computed `importReport`. The matching `importReport` and `tabSha256` must accompany commit.

## Static serving and removed routes

- The launcher serves the built Nuxt SPA at `/` with SPA fallback for non-API routes and immutable static assets.
- Unknown `/api` paths — including every removed `/api/projects` v1 route — return `API_ROUTE_NOT_FOUND` and never touch bundles.
- Missing assets return `ASSET_NOT_FOUND`; an unavailable production build returns `FRONTEND_NOT_BUILT`.
