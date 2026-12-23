# RiffTrace Data Model

Status: live v2 Practice Project contract. The legacy pitch-authoritative v1 Project model and its recalculation rules were retired by [ADR-0016](adr/0016-retire-auto-transcription-and-legacy-projects.md). Pydantic models in `backend/app/models/practice.py`, `guitar_pro.py`, and `shared.py` are the executable source of truth; frontend mirrors live in `frontend/app/lib/practice-schemas.ts`.

## Practice Project

A **Practice Project** is a `schemaVersion: 2` document stored as `project.json` in its bundle:

- `schemaVersion`: literal `2`.
- `id`, `name` (trimmed 1–80 chars), `createdAt`, `updatedAt`.
- `sourceAudio`: `SourceAudioMetadata`.
- `importedTab`: authoritative `ImportedTab`.
- `importReport`: provenance/warnings/losses/exclusions for that import.
- `alignment`: persisted manual Sync Map.
- `manifest`: hashes/sizes of the two binary bundle files.

Strict validation (`extra="forbid"`) rejects unknown fields and booleans where numbers are required.

## Rational timing

All musical timing is stored as reduced rational quarter-note **Beats**:

```json
{ "numerator": 3, "denominator": 2 }
```

- `denominator >= 1`; integers only; reduced by GCD; zero is `0/1`.
- Tempo map values (`bpm`) are positive rationals.
- Frontend arithmetic uses exact rational helpers; decimal/fixed-PPQ rounding is not stored.
- Source alignment seconds are finite non-negative numbers, independent of beats.

## Source Audio

`sourceAudio` describes the normalized playback asset:

- original filename/format/MIME, duration (finite seconds > 0)
- normalized `source.wav`: 44.1 kHz, mono, 16-bit PCM (`sampleRate: 44100`, `channels: 1`, `bitDepth: 16`, `storedFile: "source.wav"`)
- normalized size and original upload size

Audio content is normalized by FFmpeg from an uploaded audio file; it is never rewritten by alignment or playback practice controls.

## Imported Tab

`importedTab` preserves the authoritative score:

- provenance: `sourceFormat`, `parser`, `parserVersion`, `title`, `originalFilename`, `sourceSha256`, optional `encoding`
- `writtenTempoMap`: entries `{ beat, bpm }`, strictly increasing beats starting at 0
- `timeSignatureMap`: entries `{ beat, numerator, denominator }` with denominator in `{2,4,8,16}`, starting at 0
- `measures`: contiguous indexed measures from 0, each with `startBeat`, positive `durationBeats`, and time signature
- `tracks`: one or more six-string tracks with `id`, `name`, optional `sourceChannel`, `tuning`, and `notes`
- `activeTrackId`: must reference a track

Each `ImportedTab.notes` item has:

- unique `id`
- authoritative `position: { string: 1..6, fret: 0..24 }`
- exact `startBeat`, positive `durationBeats`
- `velocity: 1..127`
- optional preserved `notation`: duration/dynamics, tie role, tuplet, palm mute, let ring, hammer/pull, bend type/points, slide in/out, harmonic type/value, vibrato, staccato, dead, ghost, accent

Notes must end within the final measure. Sounding pitch is **derived** from the track tuning (`openPitch + fret`) and validated to MIDI 0–127; it is not stored as canonical note data. Tuning strings cover `1..6` low-to-high open pitches.

### MIDI Mapping

MIDI is pitch-only at import. The preview derives positions under a selected tuning as a **MIDI Mapping** preview (`MidiMappingPreview` with `mapping.notes`, `unmappedNoteIds`, `excludedNoteIds`, counts). Preview notes carry pitch, start/duration, velocity, delta-derived `position`, `soundingPitch`, and flags (`derived`, `locked=false`, `unmapped`, `excluded`). Unmapped notes can be excluded; committed notes must have authoritative positions. Committed `importReport.excludedNotes` lists excluded note IDs/pitches/reasons and never references stored notes.

### Guitar Pro draft

The browser converts GP3–GP8 files with alphaTab into a strict renderer-neutral `GuitarProDraft` (`schemaVersion: 1`): source format, parser/version, title, encoding, tempo map, source measures (with repeat metadata and relative tempo changes), tracks/notes with authoritative positions and notation, suggested active track, warnings, and losses. The backend validates draft/report consistency, unrolls repeats within documented limits, and produces the linear `ImportedTab` plus an `ImportReport`.

## Import Report

`importReport` records:

- source format, parser/version, original filename, SHA-256, active track, optional tuning ID
- `unrolledMeasureCount`, `sourceMeasureCount`, `repeatExpansionCount`, `repeatFallback`
- optional encoding
- structured `warnings` and `losses` (`code`, `message`, `count`, optional `trackId`, `noteIds`)
- `excludedNotes` and `mappingMode: "derived"`

It must match the Imported Tab provenance, active track, tuning, and measure count. Commit for GP requires the exact reviewed report; for MIDI and GP commits the uploaded tab hash must match the previewed `tabSha256`.

## Alignment (Sync Map)

Persisted `alignment`:

- `anchorRevision`: non-negative integer, incremented whenever alignment is replaced/reset; used for optimistic concurrency.
- `tempoScale`: finite positive rational used by the single-anchor affine form; must equal `1` when no manual anchor exists. For multi-anchor maps, scalar Tempo Scale is not authoritative per ADR-0013.
- `anchors`: strictly ordered by `scoreBeat` and `sourceSeconds`; each `{ scoreBeat, sourceSeconds, id? }` must lie inside the tab timeline and Source Audio duration.

Shipped Slice 1 validation allows at most one manual anchor. Planned Slice 2 extends the same stored shape and `schemaVersion` to multiple manual anchors per ADR-0013: unique sorted `scoreBeat` values, strictly increasing Source Time, valid in-bounds anchors, and positive segment slopes. Adding a second anchor drops the scalar Tempo Scale; multi-anchor interpolation uses written score time and derived segment slopes; collapsing back to one anchor derives Tempo Scale from the removed pair's slope. New/reset alignment remains provisional: revision, anchors `[]`, tempoScale `1`. Persisted alignment still stores only authoritative anchors.

## Anchor Proposals (session-only, planned Slice 2)

**Anchor Proposals** are candidate Sync Anchors produced by automatic BPM, beat-grid/tap-phase, or coarse chroma+onset DTW analysis. They are never stored in `project.json`, the manifest, or `PracticeProject`. A proposal set is tagged with the current `anchorRevision`; each candidate carries heuristic `low | medium | high` confidence (never a probability). The planned response shape is `{ anchorRevision, method: "bpm" | "beat-grid" | "dtw", proposals: [{ id, scoreBeat, sourceSeconds, confidence }], warnings: [{ code, message }] }`.

Proposals are session-only and never affect playback or persisted alignment. Accepting individual proposals merges only those anchors into the client's manual candidate map and saves through the normal revision-checked alignment update; replacing the whole manual alignment requires explicit confirmation. Manual anchors are never overwritten silently. Reloading the project, saving a newer Sync Map revision, or replacing Source Audio/tab discards unaccepted proposals.

Practice session state — Loop Region, Pre-roll, Playback Speed, Pocket EQ, open popovers, Inspector state, selection, and Anchor Proposals — is **not persisted** in `project.json`.

## Manifest and bundle

A v2 project directory contains:

```text
projects/<id>/
  project.json
  source.wav
  tab-source.<ext>   # .mid, .midi, .gp, .gp3, .gp4, .gp5, or .gpx
```

`manifest` has `schemaVersion: 2` and exactly two file entries, each `{ sha256, sizeBytes }`:

- `source.wav`
- `tab-source.<ext>` derived from `importedTab.originalFilename`; its SHA-256 must equal `importedTab.sourceSha256`

Loads verify manifest hashes/sizes and strict project validation. Writes use staging, per-project locking, manifest verification, atomic promotion, rollback, and recovery. `updatedAt` and `anchorRevision` are rechecked at promotion; stale operations return conflict errors.

## Schema and legacy rules

- A directory without a readable `schemaVersion: 2` project (including legacy v1 `project.json` and `analysis-diagnostics.json`) is skipped by listing and loads as not found.
- Legacy v1 directories and diagnostics are never modified, migrated, listed, deleted, or exported.
- A valid project declaring a newer schema returns `UNSUPPORTED_SCHEMA` and is not overwritten.
- Removed v1 API routes are unknown API paths and return `API_ROUTE_NOT_FOUND` without touching storage.

## Limits

Configured defaults (`PracticeLimits`): audio up to 60 seconds, 20 MB upload, 10 MB normalized WAV, 5 MB tab file, 40 MB bundle, 26 MB request, 5,000 measures, 100,000 notes, 64 tracks, 10,000 tempo changes/time signatures, and bounded JSON depth/items/keys/strings.
