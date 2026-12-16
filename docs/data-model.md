# RiffTrace Data Model and Recalculation Rules

## 1. Entity overview

- **Project**: root document containing audio metadata, musical settings, measures, and notes.
- **Measure**: derived time span in beats.
- **Note**: canonical MIDI pitch + beat timing + optional position.
- **Tuning**: six open-string pitches, ordered by string number.
- **Position**: `(string, fret)` mapping derived from pitch + tuning unless locked.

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
| `tempo.bpm` | `> 0`; default detected or manual |
| `tempo.source` | `"detected"` or `"manual"` |
| `timeSignature.numerator` | `1..16`; default `4` |
| `timeSignature.denominator` | one of `2, 4, 8, 16`; default `4` |
| `tuning.strings` | exactly 6 entries with `string` values `1..6`, unique; `openPitch` MIDI `0..127`; stored ordered `6` down to `1` |
| `quantization.grid` | `"1/8"` or `"1/16"`; default `"1/16"` |
| `measures` | derived; contiguous starting at beat `0`; `index` from `0` |
| `notes[].pitch` | MIDI integer `0..127` |
| `notes[].startBeat` | `>= 0` |
| `notes[].durationBeats` | `> 0` |
| `notes[].velocity` | integer `1..127` |
| `notes[].confidence` | `0..1` or `null` for user-added notes |
| `notes[].source` | `"detected"` or `"user"` |
| `notes[].position` | `null` or object with `string` `1..6`, `fret` `0..24`, `locked` boolean |
| `notes[].flags` | subset of `"low-confidence"`, `"out-of-range"`, `"string-overlap"` |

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

## 4. Recalculation rules

### 4.1 Position candidates

For a note pitch `p` and tuning open pitch `open(s)`:

```text
fret = p - open(s)
candidate if 0 <= fret <= 24
```

If there are no candidates, the note gets `position: null` and flag `out-of-range`. Notes are never dropped.

### 4.2 Assignment algorithm (deterministic)

1. Locked notes keep their positions.
2. Unlocked notes are processed in stable order by `startBeat`, then `pitch` descending, then `id`.
3. For each note, evaluate valid candidates and prefer:
   - candidates that do not create same-string overlap with already-assigned overlapping notes;
   - open strings / lower fret numbers;
   - smaller hand span relative to other notes at the same onset (fretted positions within 4 frets preferred);
   - deterministic tie-break: lower string number (higher-pitched string), then lower fret.
4. If every candidate creates a same-string overlap, choose the lowest-cost candidate and add `string-overlap`.
5. If a locked position conflicts with another note, keep the lock and flag the conflicting note `string-overlap`.

Implementation should be pure and deterministic so the same project state always yields the same positions.

### 4.3 Position edits

- If the requested `(string, fret)` sounds the same pitch under the current tuning, update only `position` and set `locked: true` (unless explicitly set `false`).
- If it sounds a different pitch, update `pitch = openPitch(string) + fret` and set `position` with `locked: true` (unless explicitly `false`).
- Locked positions survive unrelated edits. Unlocking re-runs the assignment algorithm for that note.

### 4.4 Pitch edits

- Editing a note's `pitch` invalidates its existing position (including a lock, unless a new position is supplied in the same request) and re-derives position.
- If no position is playable, `position` becomes `null` and `out-of-range` is applied.

### 4.5 Tuning switch

Changing tuning:

1. Preserves every note's `id`, `pitch`, `startBeat`, `durationBeats`, `source`, and `confidence`.
2. Re-evaluates every position against the new tuning.
3. Clears a lock if the locked `(string, fret)` no longer sounds the note's pitch.
4. Recomputes unlocked positions using the assignment algorithm.
5. Flags unplayable notes `out-of-range` with `position: null`; never drops notes.

### 4.6 Timing, tempo, measures, and quantization

- Note times are stored in beats. `tempo.bpm` maps beats to seconds for audio playback and export.
- Changing BPM updates the beat/second mapping and leaves note beats unchanged.
- Changing time signature rebuilds measures from beat `0` using the new numerator/denominator; note beats are preserved.
- Quantization snaps `startBeat` and `durationBeats` to the selected grid when applied. Default grid is `1/16`. Applying quantization is confirmed by the user because it affects all notes.
- During initial transcription, onset/offset seconds are converted to beats with the active tempo, then snapped when quantization is enabled.

### 4.7 Re-analysis

`POST /api/projects/{id}/analyze` replaces `notes` and `measures` with a fresh transcription using current project settings and request overrides. Project ID, title, source audio, tuning, tempo/time-signature overrides, and export settings are preserved; user note edits are lost after UI confirmation.

## 5. Flags

| Flag | Meaning |
|---|---|
| `low-confidence` | Detected note confidence is below `analysis.lowConfidenceThreshold` |
| `out-of-range` | No valid `(string, fret)` exists for the note's pitch under the current tuning and fret range; `position` is `null` |
| `string-overlap` | Time-overlapping notes share a string and no overlap-free assignment was possible |
