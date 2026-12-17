# RiffTrace MVP Product Specification

## 1. Purpose

RiffTrace turns a recorded guitar riff into editable guitar tablature and MIDI. A user uploads a short audio clip, reviews an automatically generated transcription laid out on a fretboard, edits notes and positions, changes tuning, plays back source audio and synthesized tab, and exports the result.

The MVP is a local-first, single-user web application.

## 2. Scope

### In scope

- Audio input via file upload only: WAV, MP3, M4A, OGG, FLAC.
- Maximum input size: 60 seconds / 25 MB. Accepted audio is normalized by FFmpeg to PCM signed 16-bit little-endian, mono, 44.1 kHz WAV (`source.wav`).
- Polyphonic transcription with Basic Pitch (chords and double-stops allowed, up to 6 simultaneous notes; more than 6 are trimmed to the 6 highest-confidence notes).
- 6-string guitar only; string `1` is the highest-pitched/thinnest string, string `6` is the lowest/thickest; frets `0–24`.
- Built-in tunings:
  - Standard E (`E2 A2 D3 G3 B3 E4`)
  - Drop D (`D2 A2 D3 G3 B3 E4`)
  - Half-step down (`Eb2 Ab2 Db3 Gb3 Bb3 Eb4`)
  - DADGAD (`D2 A2 D3 G3 A3 D4`)
  - Open G (`D2 G2 D3 G3 B3 D4`)
- Custom 6-string tuning editor (six unique strings `1–6`; `openPitch` `0–127`; trimmed name `1–80` characters).
- Auto-detected tempo with manual BPM override; default time signature `4/4` with manual override. One beat is a quarter note.
- Quantization to `1/8` (`0.5` beat) or `1/16` (`0.25` beat) grid (default `1/16`), enabled by default; settings can be changed without moving notes and re-applied to all notes with confirmation.
- Editable notes: pitch, start, duration, velocity, position `(string, fret)`, canonical position lock (`position.locked`), add, delete, and **Confirm note** review.
- Per-note confidence, `reviewStatus` (`unreviewed`/`confirmed`), `editedByUser`, and flags `low-confidence`, `out-of-range`, `string-overlap`.
- Source audio playback through wavesurfer.js (mirrored slave); tablature rendering, cursor, and synthesized playback through alphaTab (master transport clock). Source audio and synthesized tab have independent mute controls.
- Session-only bounded Undo/Redo backed by a validated full-project restore endpoint; loop regions are session-only.
- Six export formats:
  1. MIDI (`.mid`) — server
  2. MusicXML (`.musicxml`) — server
  3. ASCII tablature (`.txt`) — server
  4. Project JSON (`.json`) — server
  5. PDF (`.pdf`) — browser print / Save as PDF via alphaTab
  6. Guitar Pro 7 (`.gp`) — browser via alphaTab `Gp7Exporter`
- Local project list, open, rename, delete (permanent after confirmation), and persistence across restarts. Project metadata is lean: no artist or key fields; search covers title, original filename, tuning name, and format.

### Out of scope (possible future expansion)

- 7-string guitar, bass, ukulele, and capo support.
- Triplet and tuplet quantization.
- Microphone recording.
- Monophonic-only transcription mode.
- Source-audio time-stretch or tempo-following playback speed changes.
- Multi-user accounts, authentication, cloud sync, and database persistence.
- Real-time transcription while recording.

> Stage 4 implementation is a follow-up effort outside the current wayfinder map, but within the product MVP scope described here.

## 3. User journeys

### J1 — Create a project from a riff

1. User opens the app and selects a supported audio file (or drops it on the upload area).
2. Client validates size/type and posts it to `POST /api/projects`.
3. Backend validates size/duration, normalizes audio with FFmpeg to PCM s16le mono 44.1 kHz WAV, detects tempo with librosa, transcribes with Basic Pitch, quantizes notes, assigns fretboard positions, builds measures, and persists the project atomically.
4. New detected notes start with `source: "detected"`, `confidence` from Basic Pitch, `reviewStatus: "unreviewed"`, and `editedByUser: false`.
5. User lands in the editor showing waveform, tablature, measures, notes, and Command Bar transport controls. A missing title defaults to the original filename without extension, trimmed to `1–80` characters.

### J2 — Review and edit notes

1. User sees notes rendered on the tablature and in the note inspector; unplayable notes (`position: null`) are omitted from the tablature with a visible warning but remain listed and editable.
2. Low-confidence notes and unplayable/overlap conditions are visibly flagged.
3. User selects a note and edits pitch, start, duration, velocity, or position. Pitch edits invalidate the prior position/lock unless a new position is supplied; position edits to a different pitch update pitch and position; position edits sounding the same pitch update only position. User edits mark `editedByUser: true`.
4. User can add or delete notes; edits are persisted immediately and positions are recalculated per the rules in `docs/data-model.md`.
5. User can **Confirm note** on a detected note: `reviewStatus` becomes `confirmed`, suppressing derived `low-confidence` without changing pitch, timing, or position. Playability flags remain. Confirmation is not an edit and does not set `editedByUser`.
6. User can undo/redo edits within the editing session; history is bounded, in-memory, cleared on reload/project switch, and restored through validated `PUT /api/projects/{id}`.

### J3 — Adjust analysis and tuning

1. User can edit the four canonical analysis thresholds (`onsetThreshold`, `frameThreshold`, `minimumNoteLengthMs`, `lowConfidenceThreshold`) via `PATCH /api/projects/{id}`. Changing `lowConfidenceThreshold` re-evaluates derived low-confidence flags immediately; the other thresholds take effect on the next analysis run.
2. User can re-run analysis (`POST /api/projects/{id}/analyze`) with confirmation that existing notes and measures (including manual edits) will be replaced. Re-analysis resets `reviewStatus` to `unreviewed` and `editedByUser` to `false` for new notes, preserves the project title, tuning, quantization settings, analysis settings, time signature, and manual tempo override, and is atomic: on failure the previous project state remains unchanged (`500 ANALYSIS_FAILED`).
3. User can change BPM, time signature, quantization settings/grid, and tuning from the Command Bar. Changing quantization settings alone does not move notes; re-applying quantization requires confirmation and snaps note starts/durations to the grid with a minimum one-grid-step duration.
4. Changing tuning keeps every note's ID, MIDI pitch, timing, source, confidence, review status, and edited flag; recalculates unlocked positions, clears locks that no longer sound the note's pitch, and flags notes that become unplayable (`out-of-range`, `position: null`).

### J4 — Play back and inspect

1. User presses play: alphaTab's synthesized tab is the single transport master clock (`PlayerMode.EnabledSynthesizer`); wavesurfer.js source audio is mirrored as a slave at 1× speed (no time-stretch) with play/pause/seek mirrored both ways and drift correction when diverging by about 80 ms.
2. User can seek by clicking the waveform or tablature, and both renderers follow the shared transport.
3. User can mute/unmute source audio or synthesized tab independently.
4. User can select a loop region during the session; it is applied to the alphaTab transport range and is not stored in the Project.

### J5 — Export

1. User opens the export menu and chooses one of the six formats.
2. Server-side formats (MIDI, MusicXML, ASCII tab, Project JSON) are downloaded from the export endpoint.
3. Client-side formats: PDF is produced via `AlphaTabApi.print()` from a direct user click with the label **Print / Save as PDF** (the browser print dialog saves the PDF); Guitar Pro 7 is generated in the browser with `alphaTab.exporter.Gp7Exporter`. Both operate on the same single-voice, tie-split notation projection of the current project.
4. Out-of-range notes (`position: null`) are omitted from tablature rendering, PDF, and GP7 with a visible warning. They remain in the Note List, Inspector, Project JSON, MIDI, MusicXML (pitch without `<technical>`), and an unpositioned-notes footer in ASCII tab.
5. Notation exports round starts/durations to the nearest `1/16` beat for engraving; Project JSON preserves stored fractional beats and MIDI preserves them via 480 PPQN tick rounding.

## 4. Functional requirements

### 4.1 Audio validation, transcription, and analysis

- Uploads accept WAV, MP3, M4A, OGG, FLAC up to 60 seconds and 25 MB. Unsupported/corrupt/undecodable audio returns `400 INVALID_AUDIO`; >25 MB returns `413 AUDIO_TOO_LARGE`; >60 seconds returns `413 AUDIO_TOO_LONG`.
- Normalized audio is always PCM signed 16-bit little-endian, mono, 44.1 kHz WAV (`source.wav`).
- Tempo is auto-estimated; manual override sets `tempo.source = "manual"` and is preserved by re-analysis unless explicitly overridden in the re-analysis request.
- Analysis thresholds are the canonical Basic Pitch fields: `onsetThreshold` (0–1, default 0.5), `frameThreshold` (0–1, default 0.3), `minimumNoteLengthMs` (>0, default 125), `lowConfidenceThreshold` (0–1, default 0.5), and `modelVersion` (`"basic-pitch-0.4.0"`). The prototype's placeholder noise-gate, minimum-note, confidence-percent, and open-string-preference fields are not part of the MVP contract.
- Onsets are converted from seconds to beats using the project tempo, then snapped to the quantization grid when enabled.
- Same-pitch detections that overlap are de-duplicated.
- More than 6 simultaneous notes are trimmed to the 6 highest-confidence notes.
- A note is flagged `low-confidence` when `source = "detected"`, `confidence < analysis.lowConfidenceThreshold`, and `reviewStatus != "confirmed"`. Low-confidence notes remain in the project and are never silently dropped.
- Re-analysis via `POST /api/projects/{id}/analyze` requires UI confirmation, replaces all notes and derives measures atomically, resets new-note review metadata, and preserves project identity, audio, title, tuning, quantization, analysis settings, time signature, and manual tempo.

### 4.2 Fretboard assignment

- Positions are derived automatically from MIDI pitch, tuning, and frets `0–24` using candidate `fret = pitch - openPitch(string)` when `0 <= fret <= 24`.
- Assignment is deterministic and ordered by `(startBeat asc, pitch desc, id asc)` for unlocked notes after locked notes are placed. Candidate cost is the lexicographic tuple `(overlapCount, fret, handSpan, string)`: prefer no same-string overlap with time-overlapping assigned notes, then open strings/lower frets, then smaller hand span across fretted notes overlapping in time, then lower string number.
- Locked notes keep their positions; a conflicting later note is flagged `string-overlap` rather than moving the lock.
- Notes that cannot be placed are flagged `out-of-range` with `position: null` and are never deleted automatically.
- Unavoidable conflicts are flagged `string-overlap` on the later-assigned note and remain editable.
- Flags are derived and recomputed after edits; they are not user-settable.

### 4.3 Timing, meter, and quantization

- One beat is a quarter note. Grids are `1/8` = `0.5` beat and `1/16` = `0.25` beat; default grid is `1/16`, enabled by default.
- Manual note additions/edits snap starts and durations to the active quantization grid when enabled, or to `1/16` (`0.25` beat) when quantization is off; minimum duration is one grid step.
- `PATCH /api/projects/{id}` changing `quantization` updates settings only and never moves notes. `POST /api/projects/{id}/quantize` re-applies snapping to all notes (minimum duration one grid step) when `enabled: true`; the UI confirms before calling. Setting `enabled: false` turns quantization off without changing note timing.
- Measure duration in beats is `timeSignature.numerator * 4 / timeSignature.denominator`. Measures are full bars starting at beat `0`, indexed from `0`; count is `max(1, ceil(lastNoteEnd / measureBeats))`, where `lastNoteEnd` is the latest `startBeat + durationBeats` (or `0` when empty).
- Changing time signature rebuilds measures from beat `0` and preserves note beats. Changing tempo changes the beat/second mapping without moving note beats.
- Fractional unquantized beats are preserved in Project JSON and, via tick rounding, in MIDI. Notation exports (editor alphaTex/score, MusicXML, PDF, GP7, ASCII) round each note's start/duration to the nearest `1/16` beat with a minimum one-step duration.

### 4.4 Playback, review loop, and project management

- alphaTab synthesized playback is the single master transport clock. wavesurfer.js source playback mirrors play/pause/seek/time at 1× (no time-stretch) with drift correction at about 80 ms; each has independent mute. Loop regions are session-only and are not stored in Project JSON.
- **Confirm note** sets `reviewStatus: "confirmed"` via `PATCH`; it suppresses derived `low-confidence` only, preserves playability flags, and does not alter pitch/timing/position or set `editedByUser`.
- `editedByUser` is set when a user adds a note or edits pitch, timing, velocity, or position; review confirmation alone does not set it. Both `reviewStatus` and `editedByUser` reset on re-analysis.
- Project metadata is lean (`title` only; no artist/key). Title is trimmed `1–80` characters, defaulting to the original filename without extension. Library search is client-side over title, original filename, tuning name, and format. Delete is permanent after confirmation (no Undo).

### 4.5 Exports and validation

- Server exports are pure deterministic functions of Project JSON: MIDI (SMF Type 1, 480 PPQN, mido), MusicXML 4.0 (XML), ASCII tab (six string lines with measure lanes and out-of-range footer), and Project JSON.
- Score/notation exports use a single-voice tie-split projection: omit `position: null` notes with a visible warning, round timing to nearest `1/16` beat, split at note and measure boundaries, and tie sustained notes. This applies to editor alphaTex/score, PDF, GP7, and MusicXML, avoiding multi-voice packing and alphaTab/GPIF's 4-voice limit. ASCII remains column-formatted and lists unpositioned notes in a footer.
- Explicit error contracts: `400 INVALID_AUDIO`, `413 AUDIO_TOO_LARGE`, `413 AUDIO_TOO_LONG`, `404 PROJECT_NOT_FOUND` / `NOTE_NOT_FOUND`, `422 VALIDATION_ERROR` (with field details), `500 ANALYSIS_FAILED` (atomic rollback, previous project intact).

## 5. Non-functional requirements

- Desktop browser support: current Chrome, Firefox, and Safari; PDF print/save-as-PDF flow manually checked across all three during Stage 4.
- Single-user local deployment; no authentication.
- Atomic JSON writes (temp file + rename) so a crash does not corrupt a project file; failed analysis leaves the previous project intact.
- Analysis runs without blocking the FastAPI event loop (worker thread), synchronously within the create/analyze request.
- API contracts are typed in backend Pydantic models and mirrored on the frontend with Zod.
- Design system meets WCAG 2.2 AA, dark default + light, color + icon + label flags.
- Backend tests use small audio fixtures; export tests validate each generated format and the single-voice projection.

## 6. Acceptance criteria

1. A valid riff upload creates a persisted project with normalized PCM s16le mono 44.1 kHz `source.wav`, tempo, measures, notes, positions, review metadata, and flags.
2. A standard-tuning fixture produces notes whose positions are all within frets `0–24` or explicitly flagged `out-of-range`.
3. Changing tuning preserves note IDs, pitches, beats, source, confidence, reviewStatus, and editedByUser; unlocked positions recalculate; invalid locks clear; unplayable notes remain with `position: null` and `out-of-range`.
4. Editing a same-pitch `(string, fret)` position updates only position and locks it by default; editing to a different pitch updates pitch and position and locks it by default; unlocking re-derives; editing pitch without a new position clears position and lock and re-derives; edits set `editedByUser`.
5. **Confirm note** sets `reviewStatus = "confirmed"`, suppresses `low-confidence`; editing thresholds or re-analysis resets/updates correctly; re-analysis on failure leaves the previous project unchanged and returns `500 ANALYSIS_FAILED`.
6. `PATCH quantization` does not move notes; `POST /quantize` with confirmation snaps all notes to the requested grid with minimum one-step duration; measure count is `max(1, ceil(lastNoteEnd/measureBeats))` with index `0`; JSON/MIDI preserve fractional beats while notation rounds to `1/16`.
7. All six exports produce usable output: MIDI is parseable by mido, MusicXML is well-formed XML and omits `<technical>` for unpositioned notes, JSON matches the documented schema, ASCII includes all measures and notes with an unpositioned footer, PDF opens alphaTab's print-optimized view for browser save-as-PDF, and `.gp` is generated by `Gp7Exporter` and round-trips custom tunings/notes.
8. Single-voice tie-split projection renders chords and sustained notes deterministically across editor/PDF/GP7/MusicXML; out-of-range notes are omitted from those score surfaces with a visible warning but retained in MIDI/MusicXML/JSON/ASCII footer and the Note List/Inspector.
9. Playback uses alphaTab synth as master clock, mirrors wavesurfer at 1× with ~80 ms drift correction, supports independent mute, and keeps loop regions session-only.
10. Session Undo/Redo restores via `PUT /api/projects/{id}`; projects survive restart; library search matches title/original filename/tuning name/format; delete is permanent after confirmation.

## 7. Validation record (closed)

- Stage 0 spike verified Basic Pitch 0.4.0 on Python 3.11.18 Apple Silicon via CoreML; `setuptools<81` required; no Python 3.10 fallback ([spike report](research/basic-pitch-python311-spike.md)).
- Research verified alphaTab 1.9.0 alphaTex rendering, custom tunings, `Gp7Exporter`, `print()` PDF path, and mido/MusicXML/ASCII route ([alphaTab research](research/alphatab-exports.md)).
- Stage 3 clickable prototype validated visual direction, flags, and flows; Inspector and Transcription settings made collapsible ([prototype notes](prototype-notes.md), [design system](design-system.md)).
- Issue #9 reviewed prototype outcome, research, and spike against these docs and resolved layout, playback, review metadata, timing/quantization, solver, analysis, error, and export edge cases. No open validation items remain; the planning package is ready for Stage 4 MVP implementation.
- Issue #27 manual PDF print validation (2026-12-17, macOS 27.3): Google Chrome 159.0.8154.108, Firefox 158.0, and Safari 27.3 each opened the print-optimized alphaTab preview from a direct **Print / Save as PDF** click on a DADGAD project (`Café Riff`, tempo 132, 4/4, one out-of-range note omitted) and saved readable A4 portrait PDFs. The 17-measure score produced 1 page in every browser; a 96-measure pagination fixture produced 2 pages in every browser with intact systems and no clipped content (Chrome broke after measure 60; Firefox and Safari broke after measure 54; default browser headers/footers remained). Print output used dark ink on white, the menu showed the omission warning, and Playwright covers popup handoff, blocked-popup/print-failure feedback, and GP7 browser re-import round-trip without automating native print dialogs.
