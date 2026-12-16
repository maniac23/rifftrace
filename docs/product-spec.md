# RiffTrace MVP Product Specification

## 1. Purpose

RiffTrace turns a recorded guitar riff into editable guitar tablature and MIDI. A user uploads a short audio clip, reviews an automatically generated transcription laid out on a fretboard, edits notes and positions, changes tuning, plays back source audio and synthesized tab, and exports the result.

The MVP is a local-first, single-user web application.

## 2. Scope

### In scope

- Audio input via file upload only: WAV, MP3, M4A, OGG, FLAC.
- Maximum input size: 60 seconds / 25 MB. Uploads are normalized to mono 44.1 kHz WAV through FFmpeg.
- Polyphonic transcription with Basic Pitch (chords and double-stops allowed, up to 6 simultaneous notes).
- 6-string guitar only; string `1` is the highest-pitched/thinnest string, string `6` is the lowest/thickest; frets `0–24`.
- Built-in tunings:
  - Standard E (`E2 A2 D3 G3 B3 E4`)
  - Drop D (`D2 A2 D3 G3 B3 E4`)
  - Half-step down (`Eb2 Ab2 Db3 Gb3 Bb3 Eb4`)
  - DADGAD (`D2 A2 D3 G3 A3 D4`)
  - Open G (`D2 G2 D3 G3 B3 D4`)
- Custom 6-string tuning editor.
- Auto-detected tempo with manual BPM override; default time signature `4/4` with manual override.
- Quantization to `1/8` or `1/16` grid (default `1/16`), enabled by default; can be toggled and re-applied.
- Editable notes: pitch, start, duration, position `(string, fret)`, position lock, add, delete.
- Per-note confidence and flags: `low-confidence`, `out-of-range`, `string-overlap`.
- Source audio playback through wavesurfer.js; tablature rendering and synthesized playback through alphaTab; shared seek and playhead sync.
- Six export formats:
  1. MIDI (`.mid`)
  2. MusicXML (`.musicxml`)
  3. ASCII tablature (`.txt`)
  4. Project JSON (`.json`)
  5. PDF (`.pdf`)
  6. Guitar Pro 7 (`.gp`)
- Local project list, open, rename, delete, and persistence across restarts.

### Out of scope (possible future expansion)

- 7-string guitar, bass, ukulele, and capo support.
- Triplet and tuplet quantization.
- Microphone recording.
- Monophonic-only transcription mode.
- Multi-user accounts, authentication, cloud sync, and database persistence.
- Real-time transcription while recording.

> Stage 4 implementation is a follow-up effort outside the current wayfinder map, but within the product MVP scope described here.

## 3. User journeys

### J1 — Create a project from a riff

1. User opens the app and selects a supported audio file (or drops it on the upload area).
2. Client validates size/type and posts it to `POST /api/projects`.
3. Backend normalizes audio with FFmpeg, detects tempo with librosa, transcribes with Basic Pitch, quantizes notes, assigns fretboard positions, and persists the project.
4. User lands in the editor showing waveform, tablature, measures, notes, and transport controls.

### J2 — Review and edit notes

1. User sees notes rendered on the tablature and in a note inspector.
2. Low-confidence notes and unplayable/overlap conditions are visibly flagged.
3. User selects a note and edits pitch, start, duration, or position.
4. User can add or delete notes; edits are persisted immediately and positions are recalculated per the rules in `docs/data-model.md`.

### J3 — Adjust analysis and tuning

1. User can adjust onset threshold, frame threshold, minimum note length, and low-confidence threshold, then re-run analysis (with confirmation that manual note edits will be replaced).
2. User can change BPM, time signature, quantization grid, and tuning from the toolbar.
3. Changing tuning keeps every note's MIDI pitch and timing, recalculates unlocked positions, clears invalid locks, and flags notes that become unplayable.

### J4 — Play back and inspect

1. User presses play: source audio plays through wavesurfer.js; tablature cursor and synthesized tab follow the shared transport.
2. User can seek by clicking the waveform or tablature; loop/region selection is handled through wavesurfer.js regions.
3. User can mute/unmute source audio or synthesized tab independently.

### J5 — Export

1. User opens the export menu and chooses one of the six formats.
2. Server-side formats (MIDI, MusicXML, ASCII tab, JSON) are downloaded from the export endpoint.
3. Client-side formats (PDF, Guitar Pro 7) are generated in the browser from the rendered alphaTab score.
4. Export reflects current edits, tuning, tempo, measures, and positions.

## 4. Functional requirements

### 4.1 Transcription and timing

- Tempo is auto-estimated; user override marks `tempo.source = "manual"`.
- Onsets are converted from seconds to beats using the project tempo, then snapped to the quantization grid when enabled.
- Same-pitch detections that overlap are de-duplicated.
- More than 6 simultaneous notes are trimmed to the 6 highest-confidence notes.
- Low-confidence notes remain in the project and carry `low-confidence`.

### 4.2 Fretboard assignment

- Positions are derived automatically from MIDI pitch, tuning, and max fret `24`.
- The assignment prefers open strings and low frets, avoids same-string overlaps, and keeps chord hand spans practical.
- Unlocked notes are recalculated when tuning, pitch, or other notes change; locked notes stay fixed.
- Notes that cannot be placed are flagged `out-of-range` with `position: null` and are never deleted automatically.
- Conflicts that cannot be avoided are flagged `string-overlap` and remain editable.

### 4.3 Validation and errors

- Unsupported or corrupted audio returns a clear `400` error with details.
- Audio over 60 seconds or 25 MB is rejected (`413` / `400`).
- Invalid tuning definitions, positions, or note timing return `422`.
- Missing projects or notes return `404`.

## 5. Non-functional requirements

- Desktop browser support: current Chrome, Firefox, and Safari.
- Single-user local deployment; no authentication.
- Atomic JSON writes so a crash does not corrupt a project file.
- Analysis runs without blocking the FastAPI event loop.
- API contracts are typed in backend Pydantic models and mirrored on the frontend with Zod.
- Backend tests use small audio fixtures; export tests validate each generated format.

## 6. Acceptance criteria

1. A valid riff upload creates a persisted project with normalized source audio, tempo, measures, notes, and positions.
2. A standard-tuning fixture produces notes whose positions are all within frets `0–24` or explicitly flagged `out-of-range`.
3. Changing tuning preserves note IDs, pitches, and beats; unlocked positions recalculate; invalid locks clear; unplayable notes remain with `position: null` and `out-of-range`.
4. Editing a position to a same-pitch `(string, fret)` updates only position and locks it; editing to a different pitch updates the note pitch and locks it; editing pitch re-derives position if unlocked.
5. All six exports produce a downloadable file: MIDI is parseable by mido, MusicXML is well-formed XML, JSON matches the documented schema, ASCII tab includes all measures/notes, PDF contains rendered tablature, and `.gp` is generated by alphaTab `Gp7Exporter`.
6. Source audio playback, synthesized tab playback, and shared seek work within the supported browsers.
7. Projects survive backend/frontend restart and appear in the project list.

## 7. Open validation items

- Stage 0 spike: verify Basic Pitch 0.4.0 runtime and pinned dependencies on Python 3.11 Apple Silicon; record fallback if needed.
- Research ticket: validate alphaTab `Gp7Exporter`, PDF route, and server-side MusicXML/ASCII/MIDI generation against fixtures.
- Stage 3 prototype: confirm visual direction, component inventory, and editor interaction details.
