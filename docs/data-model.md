# RiffTrace Data Model and Recalculation Rules

> **Status:** Legacy v1 data model retired by ADR-0016 (`docs/adr/0016-retire-auto-transcription-and-legacy-projects.md`). The Practice Project (`schemaVersion: 2`) is defined by ADR-0011 and `GLOSSARY.md`; the full v2 data-model rewrite is deferred to the implementation-spec phase. Content below describes the retired pitch-authoritative Project and is historical.

## 1. Entity overview

- **Project**: root document containing audio metadata, musical settings, measures, and notes.
- **Measure**: derived time span in beats, starting at beat `0` and covering full bars.
- **Note**: canonical MIDI pitch + **Performance Timing** in beats + confidence/review metadata + read-only pitch-bend curve + optional position.
- **Tuning**: six open-string pitches, ordered by string number.
- **Position**: `{ string, fret, locked }` mapping derived by the deterministic Viterbi solver unless locked.
- **Flags**: derived conditions (`low-confidence`, `out-of-range`, `string-overlap`) recomputed by rules.
- **Analysis Diagnostics**: sidecar metrics artifact from the latest analysis run, outside the editable Project document.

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
    "minimumNoteLengthMs": 75,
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
      "bend": null,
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
| `quantization.grid` | one of `"1/8"` (`0.5` beat), `"1/16"` (`0.25` beat), `"1/8T"` (`1/3` beat), `"1/16T"` (`1/6` beat); default `"1/16"`; auto-selected by analysis when enabled, explicit user choices stand until next analysis |
| `analysis.onsetThreshold` / `frameThreshold` | number `0..1`; defaults `0.5` / `0.3` |
| `analysis.minimumNoteLengthMs` | number `> 0` (milliseconds); default `75` |
| `analysis.lowConfidenceThreshold` | number `0..1`; default `0.5` |
| `analysis.modelVersion` | fixed `"basic-pitch-0.4.0"` for the MVP |
| `measures` | derived; full bars contiguous from beat `0`; `index` from `0`; duration = `numerator * 4 / denominator` beats; count = `max(1, ceil(lastNoteEnd / measureBeats))` |
| `notes[].pitch` | MIDI integer `0..127` |
| `notes[].startBeat` | `>= 0`; **Performance Timing**, stored unsnapped from analysis |
| `notes[].durationBeats` | `> 0`; **Performance Timing**, may be canonically trimmed by solver |
| `notes[].velocity` | integer `1..127`; export-only, never used as strength for analysis cleanup |
| `notes[].confidence` | `0..1` or `null` for user-added notes; Basic Pitch amplitude is the sole strength signal for ranking/suppression/gating |
| `notes[].source` | `"detected"` or `"user"` |
| `notes[].reviewStatus` | `"unreviewed"` or `"confirmed"`; default `"unreviewed"`; reset on re-analysis |
| `notes[].editedByUser` | boolean; default `false` for detected notes and `true` for user-added notes; set `true` by user content edits, not by Note Trimming |
| `notes[].position` | `null` or canonical object `{ "string": 1..6, "fret": 0..24, "locked": boolean }`; lock lives only inside `position` |
| `notes[].bend` | `null` or `{ "points": [ { "offsetBeats": number, "semitones": number }, ... ] }`; read-only detected **Pitch Bend** curve; `offsetBeats` strictly increasing in `0..durationBeats`, first `0`, last `durationBeats`; `semitones` finite in `-12..12`; `null` when contour deadband ≤0.5 semitone; legacy Projects missing the field load as `null`; `NoteUpdate`/`NoteCreate` do not accept it |
| `notes[].flags` | derived subset of `"low-confidence"`, `"out-of-range"`, `"string-overlap"` |

Notes:

- There are no `artist` or `key` fields in the MVP Project.
- `source`, `confidence`, `reviewStatus`, `editedByUser`, `position`, `bend`, `flags`, and `measures` are all part of the canonical Project document. `flags` and `measures` are always re-derived by the server and ignored/recomputed if supplied to `PUT`; `bend` is validated and preserved on `PUT`.
- `reviewStatus` is independent of `editedByUser`: confirming a note is a review action, not a content edit.
- Pipeline, cleanup, grid-selection, and solver parameters (filter/HPSS settings, frequency bounds, onset tolerance, phantom/merge/gate thresholds, grid penalties, cost weights) are server-side typed configuration and are reported in **Analysis Diagnostics**, not stored in Project JSON or exposed by `AnalysisSettings`. `AnalysisSettings` remains the four canonical Basic Pitch thresholds plus `modelVersion`.
- `bend` normalization: detected contours are converted from Basic Pitch's per-frame 1/3-semitone deviations into semitone control points; deviation within ±0.5 semitone yields `null`; otherwise simplified to 0.25-semitone tolerance with at most 16 points, including note-start and note-end points. Start-beat edits move the curve unchanged; extending `durationBeats` extends the final bend value to the new end; shortening or Note Trimming truncates/interpolates at the new end; quantization never modifies the stored bend curve.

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

The public fret contract remains `0..24`; the solver uses a server-configurable maximum fret (default `24`). If there are no candidates, the note gets `position: null` and flag `out-of-range`. Notes are never dropped.

### 4.2 Assignment algorithm (deterministic Viterbi solver)

All position derivation (initial analysis, note edits, tuning switches, `PUT` restore) runs one pure deterministic shortest-path/Viterbi solver over **Onset Groups**. An Onset Group starts at the earliest remaining note's `startBeat` and includes subsequent notes while `note.startBeat - group.startBeat <= onsetWindowMs × tempo_bpm / 60000` (inclusive). Notes are canonically ordered by `(startBeat asc, pitch desc, id asc)`.

1. **State at each Onset Group**: the assigned `(string, fret)` positions of all still-sounding notes (notes whose `startBeat + durationBeats > current group startBeat`), plus the persistent hand anchor and previous fretted motion direction. Ended notes leave the state. Locked notes restrict their own candidate to their locked position and remain fixed anchors.
2. **Candidates**: for each group note, every valid `(string, fret)` for its pitch under the current tuning and fret cap. The solver minimizes unresolved same-string conflicts before monetary cost; locked conflicts remain locked and leave `string-overlap` on the later-assigned note. Conflicts are never resolved by dropping notes.
3. **Trim during assignment (Note Trimming)**: when a note is assigned to a string shared by an earlier note, if `later.startBeat > earlier.startBeat` the earlier note's canonical `durationBeats` is trimmed to the exact delta `later.startBeat - earlier.startBeat`. Trimming applies even to locked or user-edited earlier notes, never sets `editedByUser`, removes `string-overlap` once resolved, and is idempotent. Same-onset conflicts (delta `<= 0`) are not trimmed and leave `string-overlap` on the later-assigned note.
4. **Cost terms and transition recurrence** (server-side typed weights; provisional defaults):
   - **Hand anchor**: for the positions assigned in the current Onset Group, the anchor is the fretted candidate (`fret > 0`) with the smallest `(fret, -string)` key — the lowest fretted position, preferring the larger string number on a fret tie. A group with only open/unpositioned notes has no anchor and inherits the previous anchor.
   - **Fret movement and string change**: when both the previous and current groups have an anchor, transition cost is `|current.fret - previous.fret| × 1.0 + |current.string - previous.string| × 0.5`. Only the group anchor drives movement/string cost; other chord notes contribute preferred-zone and Hand Span costs.
   - **Pitch-direction smoothness**: a nonzero change in anchor fret sets movement direction (`+1` up, `-1` down); changing from the previous nonzero direction adds `0.5` zig-zag penalty. Equal frets keep the previous direction. The first fretted anchor has no movement, string, or reversal cost.
   - **Open strings**: fret `0` costs no movement or preferred-zone cost, does not change the hand anchor, and is excluded from Hand Span.
   - **Preferred fret zone**: summed over fretted notes assigned in the current group only: `max(0, fret - 9) × 0.25`. Frets `0` and `1–9` cost `0`; frets `10–24` cost `0.25` per fret above `9`.
   - **Hand Span**: at each Onset Group, form the current sounding fretted set from notes carried as still-sounding from earlier groups plus all fretted notes assigned in the current group. If its spread `max(fret) - min(fret)` exceeds `4`, add `(spread - 4) × 12.0`. This is a heavy linear soft penalty, never infeasible, adds no flag type, and is charged at every Onset Group while a wide shape continues sounding.
   - **Worked example**: moving from anchor `(5, 3)` to a group containing fretted `(3, 2)` and an open string chooses `(3, 2)` as the new anchor, so movement costs `|2 - 3| × 1.0 + |3 - 5| × 0.5 = 2.0`; the open string contributes no anchor or movement cost, and Hand Span uses the fretted notes currently sounding.
5. **Deterministic tie-break**: minimize `(unresolved_conflict_count, total_cost, canonical position tuple)` lexicographically, where the position tuple lists each note's `(string, fret)` in canonical note order and compares ascending.
6. **Flags**: derived `out-of-range` when no candidate exists (`position: null`), `string-overlap` only for unresolved same-string conflicts such as same-onset attacks, and `low-confidence` by §4.7. All flags are rebuilt for every solve; a note may lose a placement flag after edits.

Implementation must be pure and deterministic so the same project state and configuration always yields the same positions, trims, and flags.

### 4.3 Position edits

- `position` is the canonical `{ string, fret, locked }` object; there is no separate top-level lock field.
- Requested `string` must be `1..6` and `fret` `0..24`; the sounding pitch `openPitch(string) + fret` must be within MIDI `0..127` (otherwise `422 VALIDATION_ERROR`).
- If the requested `(string, fret)` sounds the same pitch as the note, update only `position` and set `locked: true` unless `position.locked` is explicitly `false`.
- If it sounds a different pitch, update `pitch = openPitch(string) + fret` and set `position`; set `locked: true` unless `position.locked` is explicitly `false`.
- Setting `position.locked: false` unlocks the note and re-runs the Viterbi solver.
- Position edits mark `editedByUser: true`; the solver may canonically trim other notes (not marking them `editedByUser`).

### 4.4 Pitch and timing edits

- Editing a note's `pitch` without supplying a new `position` invalidates its existing position and lock, then re-derives positions via the Viterbi solver.
- Editing `pitch` with a new `position` in the same request applies the position rules in §4.3.
- Editing `startBeat`, `durationBeats`, or `velocity` marks the edited note `editedByUser: true` and re-runs the global solver; canonical Note Trimming can also shorten earlier same-string notes without marking them edited.
- Timing edit snapping: `startBeat`/`durationBeats` snap to the active grid when quantization is enabled or to `1/16` when disabled, minimum one grid step. Start changes shift the stored bend curve unchanged; extending duration extends the final bend value to the new end; shortening truncates/interpolates at the new end.
- If no position is playable, `position` becomes `null` and `out-of-range` is applied.

### 4.5 Tuning switch

Changing tuning:

1. Preserves every note's `id`, `pitch`, `source`, `confidence`, `reviewStatus`, `editedByUser`, and stored bend curve (except bend truncation if trimming shortens duration).
2. Preserves stored beat timing except canonical Note Trimming produced by the new solver path.
3. Re-evaluates every position against the new tuning.
4. Clears a lock if the locked `(string, fret)` no longer sounds the note's pitch.
5. Re-runs the deterministic Viterbi solver and trimming rules.
6. Flags unplayable notes `out-of-range` with `position: null`; never drops notes because of range.

### 4.6 Timing, tempo, measures, and quantization

- One **Beat** is a quarter note. Note times are stored in beats as **Performance Timing**; analysis converts detected seconds to unsnapped beats using `tempo.bpm` and never snaps stored timing during transcription. `tempo.bpm` maps beats to seconds for audio playback and export.
- Changing BPM updates the beat/second mapping and leaves note beats unchanged.
- Changing time signature rebuilds full-bar measures from beat `0` using `measureBeats = numerator * 4 / denominator`; note beats are preserved.
- Measure count is `max(1, ceil(lastNoteEnd / measureBeats))`, where `lastNoteEnd` is the maximum `startBeat + durationBeats` over notes (or `0` when empty). Measures are contiguous full bars with `index` from `0`, `startBeat = index * measureBeats`.
- Grids: `1/8 = 0.5` beat, `1/16 = 0.25` beat, `1/8T = 1/3` beat, `1/16T = 1/6` beat; default is `enabled: true, grid: "1/16"`.
- **Grid Selection**: on initial analysis and re-analysis, when quantization is enabled, evaluate `1/8`, `1/16`, `1/8T`, and `1/16T` over unique surviving Onset Groups. For grid `g` with step `s` beats, `score(g) = meanResidualBeats(g) + 0.04 × log2(1 / s) + 0.015 × isTriplet(g)`. Residual is the mean absolute distance from each Onset Group's performed onset beat to the nearest grid line, unweighted across groups. Minimize score; ties break straight before triplet, then coarser step. Persist the chosen grid in `quantization.grid`. If no Onset Groups survive, or quantization is disabled, skip selection and leave the existing grid unchanged.
- Manual note additions/edits snap `startBeat` and `durationBeats` to the active grid when quantization is enabled, or to `1/16` (`0.25` beat) when quantization is off; minimum duration is one grid step.
- Changing quantization settings via `PATCH` updates `enabled`/`grid` only and does **not** move existing notes. Explicit user grid choices via `PATCH` or `POST /quantize` stand until the next analysis run re-selects when enabled.
- `POST /quantize` with `enabled: true` snaps every note's `startBeat` and `durationBeats` to the requested grid (minimum duration one grid step) after UI confirmation and bakes that timing into stored Performance Timing. With `enabled: false` it only turns quantization off without moving notes.
- Note Trimming always uses exact beat deltas, never grid rounding.
- Stored fractional/unsnapped beats are preserved in Project JSON and rounded to the nearest 480-PPQN tick in MIDI. Notation projection applies the active `quantization.grid` when quantization is enabled (nearest grid line, minimum one grid step; true tuplets for triplet grids), or rounds to the nearest `1/16` beat with minimum `1/16` beat when disabled (§4.9); stored timing is untouched by projection.

### 4.7 Review status and edited flag

- Detected notes start with `reviewStatus: "unreviewed"`, `editedByUser: false`, `source: "detected"`, `confidence` from Basic Pitch's per-note amplitude, and optional `bend` curve from its contour.
- Analysis cleanup runs only on newly detected events: signal conditioning/onset refinement, harmonic suppression, merges, adaptive confidence gate, safety dedupe/cap, then grid selection. Cleanup never runs on user-added or confirmed notes during later edits.
- User-added notes start with `source: "user"`, `confidence: null`, `reviewStatus: "unreviewed"`, `editedByUser: true`, and `bend: null`.
- **Confirm note** sets `reviewStatus: "confirmed"` via `PATCH /api/projects/{id}/notes/{noteId}`. It suppresses only derived `low-confidence`; `out-of-range` and `string-overlap` remain. Confirming alone does not mark `editedByUser`.
- Setting `reviewStatus: "unreviewed"` restores `low-confidence` if the note is still below `analysis.lowConfidenceThreshold`.
- Content edits (pitch, start, duration, velocity, position) mark `editedByUser: true` but preserve `reviewStatus`; solver trimming does not mark `editedByUser`.
- Changing `analysis.lowConfidenceThreshold` immediately re-evaluates derived `low-confidence` flags for existing unreviewed detected notes without changing notes.
- Origin copy mapping: `source: "detected"` with `editedByUser: false` → “Detected”; `source: "detected"` with `editedByUser: true` → “Edited by you”; `source: "user"` → “Added by you”. User-added notes always start with `editedByUser: true`, so `source` takes precedence for origin copy and user-added notes remain “Added by you” after edits.

### 4.8 Re-analysis

`POST /api/projects/{id}/analyze` replaces all `notes`, derived `measures`, and the analysis diagnostics sidecar with a fresh run using the current/project-supplied canonical analysis settings and optional manual tempo override. It preserves project `id`, `title`, `createdAt`, source audio, tuning, quantization `enabled`, analysis settings (updated by request overrides if given), time signature, and a manual tempo override unless explicitly overridden. When quantization is enabled it re-runs Grid Selection and updates `quantization.grid`; when disabled it preserves the stored grid. Detected notes from a previous run are replaced even if edited; new notes start with `source: "detected"`, `reviewStatus: "unreviewed"`, `editedByUser: false`, and fresh `bend`. The operation is atomic: analysis, solving, and diagnostics writing complete before persistence, and a failure returns `500 ANALYSIS_FAILED` leaving the previous Project, audio, and diagnostics unchanged. The UI must confirm before calling because manual note edits are lost.

### 4.9 Single-voice notation projection and unpositioned notes

Notation exports share one deterministic, tuplet-aware projection from canonical Notes:

1. Omit notes with `position: null` from the notation score and show a visible warning; they remain in the canonical Project, Note List, and Inspector.
2. Quantize each remaining note's projected `startBeat` and `durationBeats`: when quantization is enabled, round to the nearest line of the active `quantization.grid` with minimum duration one grid step; when disabled, round to the nearest `1/16` beat with minimum `0.25` beat. Stored Performance Timing is untouched.
3. Use a rational tuplet-aware timeline (12 units per beat covers both binary `1/16`-beat and triplet `1/6`-beat positions), grouping triplet spans as true **Tuplets** (`3` in the time of `2`).
4. Split the timeline at every projected note start/end boundary and every measure boundary. Each interval is one sequential chord/rest in a single voice; held notes continuing across a split are emitted as tied segments (`tie`/`tied` in MusicXML, `{t}` in alphaTex/Score, GPIF ties in GP7); tuplets emit native tuplet metadata (`<time-modification>`/`<tuplet>` in MusicXML, alphaTex/GPIF tuplets).
5. Bend curves map to native bend articulations on positioned notes (alphaTab/GP7 bend points, MusicXML `<bend>`), with offsets scaled from stored Performance Timing into the projected note span.
6. This single-voice score projection is used by editor alphaTab rendering, PDF, GP7, and MusicXML. ASCII formats measures/string columns in tuplet-aware slots with a legend, listing unpositioned notes in the footer.

### 4.10 Analysis pipeline and diagnostics

Analysis stages run in this order on newly detected audio:

1. Zero-phase 4th-order Butterworth bandpass (`sosfiltfilt`, default 60–5000 Hz).
2. `librosa.effects.hpss` (default `margin=1.0`, `kernel_size=31`) on the filtered audio derives harmonic and percussive components; percussive feeds percussive onset detection.
3. Basic Pitch on raw model-rate audio using `AnalysisSettings` for onset/frame/minimum-length thresholds and server config for frequency bounds (default 60–5000 Hz); per-note onset and frame posterior evidence is retained.
4. **Onset Refinement**: snap each detected note start (duration preserved) to the nearest percussive onset peak within ±40 ms; leave notes without a peak in range unchanged; never shift before beat `0`.
5. **Harmonic phantom suppression**: with notes processed strongest-first by confidence, remove a detected candidate when a remaining stronger detected note at `pitch - 12`, `- 19`, `- 24`, `- 28`, `- 31`, `- 34`, or `- 36` starts within ±75 ms or later while that parent is still sounding, and `candidate.confidence / parent.confidence < 0.85`.
6. **Legato/vibrato merging**: merge same-pitch events (including same-start overlaps) or ±1-semitone events with different starts when they overlap or have a gap `< 30 ms` and no intervening onset attack exists. An intervening onset peak is strictly after the earlier event's start through the later event's start inclusive, so an onset at the later start remains a distinct attack; same-start ±1-semitone events stay separate. Same-pitch repeated attacks are preserved without merging when `_is_distinct_reattack` holds: spacing from `100 ms` to under `250 ms` requires a strong Basic Pitch onset posterior (`onset_strength >= 0.65`), and spacing of at least `250 ms` requires a percussive onset peak within `40 ms` of the later start. A merged cluster's pitch span never exceeds `semitoneWindow` semitones. Target pitch is the longer event (ties: higher confidence, then lower pitch); span is earliest start to latest end; confidence is max; bend curves are time-shifted and rebased by `targetPitch - sourcePitch` before combining; output is ordered deterministically by start ascending, pitch descending, end ascending, confidence descending. Merged events stay `source: "detected"`, `reviewStatus: "unreviewed"`, `editedByUser: false`.
7. **Confidence Gate**: compute median `confidence` of remaining detected notes; drop notes with `confidence < max(0.10, 0.70 × median)`; if no notes or median `0`, apply only the `0.10` floor. Only detected unreviewed notes can be gated.
8. Residual safety cleanup: onset-aware `deduplicate_same_pitch` collapses overlapping same-pitch clusters unless the same distinct-reattack rule applies (strong Basic Pitch onset posterior for `100–249 ms` spacing, or an onset peak within `40 ms` of the later note for spacing of at least `250 ms`); then cap simultaneous notes at 6 highest-confidence notes.
9. Convert seconds to unsnapped beats using tempo; run Grid Selection if enabled (§4.6).
10. Viterbi position solving + Note Trimming (§4.2); derive measures.
11. Persist Project and diagnostics sidecar atomically.

`analysis-diagnostics.json` is a server-side sidecar under the project directory, not part of Project JSON. It contains `generatedAt`, effective pipeline/grid/solver `config`, stage `counts` (`rawDetected`, `afterOnsetRefinement`, `harmonicsSuppressed`, `mergedNotes`, `gateRemoved`, `finalDetectedNotes`, `trimmedNotes`, `unpositionedNotes`, `flagCounts`), and `gridSelection` (`enabled`, `selectedGrid` or `null`, `candidates[]` with `grid`, `meanResidualBeats`, `densityPenalty`, `tripletBias`, `totalScore`, `selected`). It is written on create/analyze, unaffected by later edits/`PUT`/Undo/tuning, and removed with the project. Missing sidecar for an existing project returns `404 DIAGNOSTICS_NOT_FOUND`.

## 5. Flags

| Flag | Meaning |
|---|---|
| `low-confidence` | Derived on a detected note with `confidence < analysis.lowConfidenceThreshold` and `reviewStatus != "confirmed"` |
| `out-of-range` | No valid `(string, fret)` exists for the note's pitch under the current tuning and fret range; `position` is `null` |
| `string-overlap` | Time-overlapping notes share a string and no overlap-free assignment was possible; applied to the later-assigned note; locked conflicts stay locked |

Flags are derived and never dropped with their notes. They are identified by icon and label in the UI as well as color (WCAG 2.2 AA).
