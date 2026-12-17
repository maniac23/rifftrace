# RiffTrace Data Model and Recalculation Rules

## 1. Entity overview

- **Project**: root document containing audio metadata, musical settings, measures, and notes.
- **Measure**: derived time span in beats, starting at beat `0` and covering full bars.
- **Note**: canonical MIDI pitch + beat timing + confidence/review metadata + optional position.
- **Tuning**: six open-string pitches, ordered by string number.
- **Position**: `{ string, fret, locked }` mapping derived from pitch + tuning unless locked.
- **Flags**: derived conditions (`low-confidence`, `out-of-range`, `string-overlap`) recomputed by rules.

## 2. Schemas

### Project

```json
{
  "id": "proj_01J...",
  "title": "E minor riff",
  "createdAt": "2026-12-16T10:00:00Z",
  "updatedAt": "2026-12-16T10:05:00Z",
  "audio": {
    "originalFilename": "riff.wav",
    "mimeType": "audio/wav",
    "durationSec": 12.4,
    "sampleRate": 44100,
    "channels": 1,
    "storedFile": "source.wav"
  },
  "tempo": {
    "bpm": 120,
    "source": "detected",
    "confidence": 0.93
  },
  "timeSignature": {
    "numerator": 4,
    "denominator": 4
  },
  "tuning": {
    "id": "standard",
    "name": "Standard E",
    "strings": [
      { "string": 6, "openPitch": 40 },
      { "string": 5, "openPitch": 45 },
      { "string": 4, "openPitch": 50 },
      { "string": 3, "openPitch": 55 },
      { "string": 2, "openPitch": 59 },
      { "string": 1, "openPitch": 64 }
    ]
  },
  "quantization": {
    "enabled": true,
    "grid": "1/16"
  },
  "analysis": {
    "onsetThreshold": 0.5,
    "frameThreshold": 0.3,
    "minimumNoteLengthMs": 125,
    "lowConfidenceThreshold": 0.5,
    "modelVersion": "basic-pitch-0.4.0"
  },
  "measures": [
    { "index": 0, "startBeat": 0, "durationBeats": 4 }
  ],
  "notes": [
    {
      "id": "note_01J...",
      "pitch": 64,
      "startBeat": 0,
      "durationBeats": 0.25,
      "velocity": 100,
      "confidence": 0.91,
      "source": "detected",
      "reviewStatus": "unreviewed",
      "editedByUser": false,
      "position": { "string": 1, "fret": 0, "locked": false },
      "flags": []
    }
  ]
}
```

### Field rules

| Field | Rule |
|---|---|
| `id` | Opaque string, unique within its collection |
| `title` | Trimmed string `1–80` characters; create defaults to original filename without extension |
| `createdAt` / `updatedAt` | ISO-8601 UTC strings; server-managed |
| `audio.originalFilename` / `mimeType` / `durationSec` | Original upload metadata; normalized audio is PCM s16le mono `44100` Hz WAV stored as `source.wav`; `durationSec > 0` and `<= 60` |
| `audio.sampleRate` / `channels` / `storedFile` | `44100`, `1`, `"source.wav"` |
| `tempo.bpm` | `> 0`; default detected or manual |
| `tempo.source` | `"detected"` or `"manual"` |
| `timeSignature.numerator` | `1..16`; default `4` |
| `timeSignature.denominator` | one of `2, 4, 8, 16`; default `4` |
| `tuning.strings` | exactly 6 entries with `string` values `1..6`, unique; `openPitch` MIDI `0..127`; stored ordered `6` down to `1` |
| `tuning.name` | trimmed string `1–80` characters; built-in names fixed, custom editable |
| `quantization.enabled` | boolean; default `true` |
| `quantization.grid` | `"1/8"` (`0.5` beat) or `"1/16"` (`0.25` beat); default `"1/16"` |
| `analysis.onsetThreshold` / `frameThreshold` | number `0..1`; defaults `0.5` / `0.3` |
| `analysis.minimumNoteLengthMs` | number `> 0` (milliseconds); default `125` |
| `analysis.lowConfidenceThreshold` | number `0..1`; default `0.5` |
| `analysis.modelVersion` | fixed `"basic-pitch-0.4.0"` for the MVP |
| `measures` | derived; full bars contiguous from beat `0`; `index` from `0`; duration = `numerator * 4 / denominator` beats; count = `max(1, ceil(lastNoteEnd / measureBeats))` |
| `notes[].pitch` | MIDI integer `0..127` |
| `notes[].startBeat` | `>= 0` |
| `notes[].durationBeats` | `> 0` |
| `notes[].velocity` | integer `1..127` |
| `notes[].confidence` | `0..1` or `null` for user-added notes |
| `notes[].source` | `"detected"` or `"user"` |
| `notes[].reviewStatus` | `"unreviewed"` or `"confirmed"`; default `"unreviewed"`; reset on re-analysis |
| `notes[].editedByUser` | boolean; default `false` for detected notes and `true` for user-added notes; set `true` by user content edits |
| `notes[].position` | `null` or canonical object `{ "string": 1..6, "fret": 0..24, "locked": boolean }`; lock lives only inside `position` |
| `notes[].flags` | derived subset of `"low-confidence"`, `"out-of-range"`, `"string-overlap"` |

Notes:

- There are no `artist` or `key` fields in the MVP Project.
- `source`, `confidence`, `reviewStatus`, `editedByUser`, `position`, `flags`, and `measures` are all part of the canonical Project document; `flags` and `measures` are always re-derived by the server and ignored/recomputed if supplied to `PUT`.
- `reviewStatus` is independent of `editedByUser`: confirming a note is a review action, not a content edit.

## 3. Built-in tunings

| ID | Name | Strings 6 → 1 (open MIDI pitches) |
|---|---|---|
| `standard` | Standard E | `40, 45, 50, 55, 59, 64` |
| `drop-d` | Drop D | `38, 45, 50, 55, 59, 64` |
| `half-step-down` | Half-step down | `39, 44, 49, 54, 58, 63` |
| `dadgad` | DADGAD | `38, 45, 50, 55, 57, 62` |
| `open-g` | Open G | `38, 43, 50, 55, 59, 62` |
| `custom` | Custom | user-defined 6 open pitches |

String `1` is the thinnest/highest-pitched string; string `6` is the thickest/lowest-pitched string.

Custom tuning validation: `id` must be `"custom"`, `name` trimmed non-empty and `<= 80` characters, exactly six entries covering unique `string` values `1..6`, and each `openPitch` integer `0..127`.

## 4. Recalculation rules

### 4.1 Position candidates

For a note pitch `p` and tuning open pitch `open(s)`:

```text
fret = p - open(s)
candidate if 0 <= fret <= 24
```

If there are no candidates, the note gets `position: null` and flag `out-of-range`. Notes are never dropped.

### 4.2 Assignment algorithm (deterministic)

1. Locked notes keep their positions and are pre-assigned. Locked notes are checked in `(startBeat asc, pitch desc, id asc)` order; if two locked notes conflict, the later one keeps its lock and gains `string-overlap`.
2. Unlocked notes are processed in stable order by `startBeat asc`, then `pitch desc`, then `id asc`.
3. For each unlocked note, evaluate every valid candidate and minimize this lexicographic cost tuple against already-assigned notes:

   ```text
   (overlapCount, fret, handSpan, string)
   ```

   - `overlapCount`: number of already-assigned notes whose time span overlaps `[startBeat, startBeat + durationBeats)` on the same string (touching endpoints do not overlap).
   - `fret`: candidate fret (prefers open strings and lower fret numbers).
   - `handSpan`: maximum minus minimum fret among fretted positions (`fret > 0`) of the candidate and already-assigned notes whose time spans overlap the candidate; open strings are excluded; `0` if fewer than two fretted positions.
   - `string`: candidate string number (prefers lower string number, i.e. higher-pitched string).
4. Choose the minimum tuple. If the chosen candidate has `overlapCount > 0`, add `string-overlap` to the current (later) note. The note remains editable and positions are never silently changed on locked notes.
5. Derived flags (`low-confidence`, `out-of-range`, `string-overlap`) are rebuilt for every solve; a note that previously had a placement flag may lose it after changes.

Implementation must be pure and deterministic so the same project state always yields the same positions and flags.

### 4.3 Position edits

- `position` is the canonical `{ string, fret, locked }` object; there is no separate top-level lock field.
- Requested `string` must be `1..6` and `fret` `0..24`; the sounding pitch `openPitch(string) + fret` must be within MIDI `0..127` (otherwise `422 VALIDATION_ERROR`).
- If the requested `(string, fret)` sounds the same pitch as the note, update only `position` and set `locked: true` unless `position.locked` is explicitly `false`.
- If it sounds a different pitch, update `pitch = openPitch(string) + fret` and set `position`; set `locked: true` unless `position.locked` is explicitly `false`.
- Setting `position.locked: false` unlocks the note and re-runs the assignment algorithm for it.
- Position edits mark `editedByUser: true`.

### 4.4 Pitch and timing edits

- Editing a note's `pitch` without supplying a new `position` invalidates its existing position and lock, then re-derives the position via the solver.
- Editing `pitch` with a new `position` in the same request applies the position rules in §4.3.
- Editing `startBeat`, `durationBeats`, or `velocity` marks `editedByUser: true` and re-runs the solver for affected unlocked positions.
- If no position is playable, `position` becomes `null` and `out-of-range` is applied.

### 4.5 Tuning switch

Changing tuning:

1. Preserves every note's `id`, `pitch`, `startBeat`, `durationBeats`, `source`, `confidence`, `reviewStatus`, and `editedByUser`.
2. Re-evaluates every position against the new tuning.
3. Clears a lock if the locked `(string, fret)` no longer sounds the note's pitch.
4. Recomputes unlocked positions using the assignment algorithm.
5. Flags unplayable notes `out-of-range` with `position: null`; never drops notes.

### 4.6 Timing, tempo, measures, and quantization

- One **Beat** is a quarter note. Note times are stored in beats. `tempo.bpm` maps beats to seconds for audio playback and export.
- Changing BPM updates the beat/second mapping and leaves note beats unchanged.
- Changing time signature rebuilds full-bar measures from beat `0` using `measureBeats = numerator * 4 / denominator`; note beats are preserved.
- Measure count is `max(1, ceil(lastNoteEnd / measureBeats))`, where `lastNoteEnd` is the maximum `startBeat + durationBeats` over notes (or `0` when empty). Measures are contiguous full bars with `index` from `0`, `startBeat = index * measureBeats`.
- Grids: `1/8 = 0.5` beat, `1/16 = 0.25` beat; default is `enabled: true, grid: "1/16"`.
- Manual note additions/edits snap `startBeat` and `durationBeats` to the active grid when quantization is enabled, or to `1/16` (`0.25` beat) when quantization is off; minimum duration is one grid step.
- Changing quantization settings via `PATCH` updates `enabled`/`grid` only and does **not** move existing notes.
- `POST /quantize` with `enabled: true` snaps every note's `startBeat` and `durationBeats` to the requested grid (minimum duration one grid step) after UI confirmation. With `enabled: false` it only turns quantization off without moving notes.
- During initial transcription, onset/offset seconds are converted to beats with the active tempo, then snapped when quantization is enabled.
- Stored fractional/unquantized beats are preserved exactly in Project JSON and rounded to the nearest 480-PPQN tick in MIDI. Notation exports (editor alphaTex/score, MusicXML, PDF, GP7, ASCII) round each note's start and duration to the nearest `1/16` beat with a minimum one-step duration.

### 4.7 Review status and edited flag

- Detected notes start with `reviewStatus: "unreviewed"`, `editedByUser: false`, `source: "detected"`, and `confidence` from Basic Pitch.
- User-added notes start with `source: "user"`, `confidence: null`, `reviewStatus: "unreviewed"`, and `editedByUser: true`.
- **Confirm note** sets `reviewStatus: "confirmed"` via `PATCH /api/projects/{id}/notes/{noteId}`. It suppresses only derived `low-confidence`; `out-of-range` and `string-overlap` remain. Confirming alone does not mark `editedByUser`.
- Setting `reviewStatus: "unreviewed"` restores `low-confidence` if the note is still below `analysis.lowConfidenceThreshold`.
- Content edits (pitch, start, duration, velocity, position) mark `editedByUser: true` but preserve `reviewStatus`.
- Changing `analysis.lowConfidenceThreshold` immediately re-evaluates derived `low-confidence` flags for existing unreviewed detected notes without changing notes.
- Origin copy mapping: `source: "detected"` with `editedByUser: false` → “Detected”; `source: "detected"` with `editedByUser: true` → “Edited by you”; `source: "user"` → “Added by you”. User-added notes always start with `editedByUser: true`, so `source` takes precedence for origin copy and user-added notes remain “Added by you” after edits.

### 4.8 Re-analysis

`POST /api/projects/{id}/analyze` replaces all `notes` and derived `measures` with a fresh transcription using the current/project-supplied canonical analysis settings and optional manual tempo override. It preserves project `id`, `title`, `createdAt`, source audio, tuning, quantization, analysis settings (updated by request overrides if given), time signature, and a manual tempo override unless explicitly overridden. Detected notes from a previous run are replaced even if edited; new notes start with `source: "detected"`, `reviewStatus: "unreviewed"`, and `editedByUser: false`. The operation is atomic: analysis and solving complete before persistence, and a failure returns `500 ANALYSIS_FAILED` leaving the previous Project unchanged. The UI must confirm before calling because manual note edits are lost.

### 4.9 Single-voice notation projection and unpositioned notes

Notation exports share one deterministic projection from canonical Notes:

1. Omit notes with `position: null` from the notation score and show a visible warning; they remain in the canonical Project, Note List, and Inspector.
2. Round each remaining note's `startBeat` and `durationBeats` to nearest `1/16` beat (minimum `0.25`).
3. Split the timeline at every note start/end boundary and every measure boundary. Each interval is one sequential chord/rest in a single voice; held notes continuing across a split are emitted as tied segments (`tie`/`tied` in MusicXML, `{t}` in alphaTex/Score, GPIF ties in GP7).
4. This single-voice score projection is used by editor alphaTab rendering, PDF, GP7, and MusicXML. ASCII formatting uses measure/string columns over positioned notes plus an unpositioned-notes footer, and does not need tie projection.

## 5. Flags

| Flag | Meaning |
|---|---|
| `low-confidence` | Derived on a detected note with `confidence < analysis.lowConfidenceThreshold` and `reviewStatus != "confirmed"` |
| `out-of-range` | No valid `(string, fret)` exists for the note's pitch under the current tuning and fret range; `position` is `null` |
| `string-overlap` | Time-overlapping notes share a string and no overlap-free assignment was possible; applied to the later-assigned note; locked conflicts stay locked |

Flags are derived and never dropped with their notes. They are identified by icon and label in the UI as well as color (WCAG 2.2 AA).
