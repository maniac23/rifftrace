# RiffTrace MVP Product Specification

> **Status:** Legacy v1 contract retired by ADR-0016 (`docs/adr/0016-retire-auto-transcription-and-legacy-projects.md`). Automatic transcription, legacy Projects, and their editor/export surfaces are removed. Practice/verification contracts live in ADR-0011–0016 and `GLOSSARY.md`; the full v2 product-spec rewrite is deferred to the implementation-spec phase. Content below describes the retired legacy MVP and is historical.

## 1. Purpose

RiffTrace turns a recorded guitar riff into editable guitar tablature and MIDI. A user uploads a short audio clip, reviews an automatically generated transcription laid out on a fretboard, edits notes and positions, changes tuning, plays back source audio and synthesized tab, and exports the result.

The MVP is a local-first, single-user web application.

## 2. Scope

### In scope

- Audio input via file upload only: WAV, MP3, M4A, OGG, FLAC.
- Maximum input size: 60 seconds / 25 MB. Accepted audio is normalized by FFmpeg to PCM signed 16-bit little-endian, mono, 44.1 kHz WAV (`source.wav`).
- Polyphonic transcription with signal conditioning, Basic Pitch transcription on raw model-rate audio, percussive onset refinement, harmonic-phantom suppression, legato/vibrato merging, adaptive confidence gating, and pitch-bend capture (chords and double-stops allowed, up to 6 simultaneous notes; more than 6 are trimmed to the 6 highest-confidence notes).
- 6-string guitar only; string `1` is the highest-pitched/thinnest string, string `6` is the lowest/thickest; frets `0–24`.
- Built-in tunings:
  - Standard E (`E2 A2 D3 G3 B3 E4`)
  - Drop D (`D2 A2 D3 G3 B3 E4`)
  - Half-step down (`Eb2 Ab2 Db3 Gb3 Bb3 Eb4`)
  - DADGAD (`D2 A2 D3 G3 A3 D4`)
  - Open G (`D2 G2 D3 G3 B3 D4`)
- Custom 6-string tuning editor (six unique strings `1–6`; `openPitch` `0–127`; trimmed name `1–80` characters).
- Auto-detected tempo with manual BPM override; default time signature `4/4` with manual override. One beat is a quarter note.
- Quantization grids `1/8` (`0.5` beat), `1/16` (`0.25` beat), `1/8T` (`1/3` beat), and `1/16T` (`1/6` beat), default `1/16`, enabled by default. When quantization is enabled, analysis auto-selects the grid with the best penalized onset alignment and persists it in `quantization.grid`; changing settings via `PATCH` does not move notes; explicitly re-applying quantization with confirmation snaps stored note timing, while notation projection applies the active grid to otherwise unsnapped stored timing.
- Editable notes: pitch, start, duration, velocity, position `(string, fret)`, canonical position lock (`position.locked`), add, delete, and **Confirm note** review. Detected pitch-bend curves are stored on notes as read-only metadata and preserved through merges, solving, Undo/Redo, and exports.
- Per-note confidence, `reviewStatus` (`unreviewed`/`confirmed`), `editedByUser`, and flags `low-confidence`, `out-of-range`, `string-overlap`. Analysis keeps `low-confidence` notes, while weak bleed below the confidence gate is removed before solving.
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
- Tuplets other than `1/8T` and `1/16T` (for example quintuplets or sextuplets).
- Manual pitch-bend editing in the Inspector or note PATCH API; pitch bends are detector-derived, read-only metadata in this scope.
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
3. Backend validates size/duration, normalizes audio with FFmpeg to PCM s16le mono 44.1 kHz WAV, detects tempo with librosa, transcribes raw model-rate audio with percussive onset refinement and cleanup (harmonic-phantom suppression, legato/vibrato merging, adaptive confidence gating), auto-selects a rhythmic grid when quantization is enabled, solves fretboard positions with the Viterbi solver and canonical same-string **Note Trimming**, builds measures, writes an analysis diagnostics sidecar, and persists the project atomically.
4. New detected notes start with `source: "detected"`, `confidence` from Basic Pitch, `reviewStatus: "unreviewed"`, `editedByUser: false`, and optional read-only `bend` curve.
5. User lands in the editor showing waveform, tablature, measures, notes, and Command Bar transport controls. A missing title defaults to the original filename without extension, trimmed to `1–80` characters.

### J2 — Review and edit notes

1. User sees notes rendered on the tablature and in the note inspector; unplayable notes (`position: null`) are omitted from the tablature with a visible warning but remain listed and editable.
2. Low-confidence notes and unplayable/overlap conditions are visibly flagged.
3. User selects a note and edits pitch, start, duration, velocity, or position. Pitch edits invalidate the prior position/lock unless a new position is supplied; position edits to a different pitch update pitch and position; position edits sounding the same pitch update only position. User edits mark `editedByUser: true`.
4. User can add or delete notes; edits are persisted immediately and positions are recalculated with the Viterbi solver per the rules in `docs/data-model.md`. If a later attack lands on a string shared with an earlier note, that earlier note's duration is canonically trimmed without marking it `editedByUser`.
5. User can **Confirm note** on a detected note: `reviewStatus` becomes `confirmed`, suppressing derived `low-confidence` without changing pitch, timing, or position. Playability flags remain. Confirmation is not an edit and does not set `editedByUser`.
6. User can undo/redo edits within the editing session; history is bounded, in-memory, cleared on reload/project switch, and restored through validated `PUT /api/projects/{id}`. Stored bend curves travel with the restored Project.

### J3 — Adjust analysis and tuning

1. User can edit the four canonical analysis thresholds (`onsetThreshold`, `frameThreshold`, `minimumNoteLengthMs`, `lowConfidenceThreshold`) via `PATCH /api/projects/{id}`. Changing `lowConfidenceThreshold` re-evaluates derived low-confidence flags immediately; the other thresholds take effect on the next analysis run. Signal-conditioning, cleanup, grid-selection, weight, and tie-break parameters are server-side configuration reported in analysis diagnostics, not Project/API fields.
2. User can re-run analysis (`POST /api/projects/{id}/analyze`) with confirmation that existing notes and measures (including manual edits) will be replaced. Re-analysis resets `reviewStatus` to `unreviewed`, `editedByUser` to `false`, and `bend` to fresh detector output for new notes, preserves the project title, tuning, quantization `enabled` flag, analysis settings, time signature, and manual tempo override, re-selects `quantization.grid` when quantization is enabled (leaving it unchanged when disabled), replaces diagnostics, and is atomic: on failure the previous project state and diagnostics remain unchanged (`500 ANALYSIS_FAILED`).
3. User can change BPM, time signature, quantization settings/grid, and tuning from the Command Bar. Changing quantization settings alone does not move notes; explicitly re-applying quantization requires confirmation and snaps note starts/durations to the requested grid with a minimum one-grid-step duration. Explicit grid changes stand until the next analysis run re-selects when enabled.
4. Changing tuning keeps every note's ID, MIDI pitch, source, confidence, review status, edited flag, and bend curve; recalculates positions with the Viterbi solver, which may canonically trim earlier same-string note durations; clears locks that no longer sound the note's pitch; and flags notes that become unplayable (`out-of-range`, `position: null`).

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
5. Notation exports apply the active `quantization.grid` (straight or triplet) as true tuplets when quantization is enabled, and round to the nearest `1/16` beat when disabled; Project JSON preserves stored fractional performance beats and MIDI preserves them via 480 PPQN tick rounding. Pitch-bend curves are exported to compatible alphaTab/GP7/MusicXML notation and, when present, to MIDI via channel-per-string pitch bend.

## 4. Functional requirements

### 4.1 Audio validation, transcription, and analysis

- Uploads accept WAV, MP3, M4A, OGG, FLAC up to 60 seconds and 25 MB. Unsupported/corrupt/undecodable audio returns `400 INVALID_AUDIO`; >25 MB returns `413 AUDIO_TOO_LARGE`; >60 seconds returns `413 AUDIO_TOO_LONG`.
- Normalized audio is always PCM signed 16-bit little-endian, mono, 44.1 kHz WAV (`source.wav`).
- Tempo is auto-estimated; manual override sets `tempo.source = "manual"` and is preserved by re-analysis unless explicitly overridden in the re-analysis request.
- Analysis thresholds are the canonical Basic Pitch fields: `onsetThreshold` (0–1, default 0.5), `frameThreshold` (0–1, default 0.3), `minimumNoteLengthMs` (>0, default 75), `lowConfidenceThreshold` (0–1, default 0.5), and `modelVersion` (`"basic-pitch-0.4.0"`). The prototype's placeholder noise-gate, minimum-note, confidence-percent, and open-string-preference fields are not part of the MVP contract.
- Analysis pipeline order: load raw mono audio at the model rate for Basic Pitch (frequency bounds 60–5000 Hz; per-note onset and frame posterior evidence retained) while deriving percussive onset peaks through a zero-phase 4th-order Butterworth bandpass (`sosfiltfilt`, default 60–5000 Hz) and `librosa.effects.hpss` on the filtered audio → percussive onset refinement → harmonic-phantom suppression → same-pitch/±1-semitone merging → adaptive confidence gating → residual safety cleanup (`deduplicate_same_pitch`, cap 6 highest-confidence simultaneous notes) → seconds-to-beats conversion → grid selection when quantization is enabled → Viterbi position solving with Note Trimming → measures.
- Onset refinement snaps each detected note start (duration preserved) to the nearest percussive onset peak within a configurable default ±40 ms; unmatched notes stay unchanged.
- Harmonic-phantom suppression removes a detected note when it is `12`, `19`, `24`, `28`, `31`, `34`, or `36` semitones above a stronger detected note starting within ±75 ms or later while that stronger note is still sounding, and its confidence ratio is below `0.85`; strongest-first processing prevents chains from deleting a real parent, and dyads meeting the ratio survive.
- Merging combines same-pitch events that overlap or have a gap under 30 ms, or ±1-semitone events with that overlap/gap only when their starts differ, provided no onset peak lies strictly after the earlier start through the later start inclusive (an onset at the later start is a distinct attack; same-start same-pitch overlaps still merge). A merged cluster never spans more than `semitoneWindow` semitones. Merging preserves the longer event's target pitch (ties: higher confidence, then lower pitch), the earliest-start-to-latest-end span, maximum confidence, rebased/combined pitch-bend curves, and deterministic output ordering (start ascending, pitch descending, end ascending, confidence descending).
- Adaptive confidence gating drops detected unreviewed notes whose confidence is below `max(0.10, 0.70 × median detected confidence)`; if no notes exist or the median is zero, only the 0.10 absolute floor applies. User-added and confirmed notes are never cleaned up; cleanup runs only during analysis.
- Analysis Grid Selection evaluates `1/8`, `1/16`, `1/8T`, and `1/16T` over unique Onset Groups with `meanResidualBeats + 0.04 × log2(1 / stepBeats) + 0.015 × isTriplet`, ties broken straight before triplet then coarser step. When no Onset Groups survive, selection is skipped and the stored grid is kept. When quantization is disabled, selection is skipped and the stored grid is unchanged.
- Overlapping same-pitch detections are de-duplicated as a residual safety step, except distinct repeated attacks are preserved when spacing is 100–249 ms with a strong Basic Pitch onset posterior (`>= 0.65`) or at least 250 ms with an onset peak within 40 ms of the later start; more than 6 simultaneous notes are trimmed to the 6 highest-confidence notes.
- A note is flagged `low-confidence` when `source = "detected"`, `confidence < analysis.lowConfidenceThreshold`, and `reviewStatus != "confirmed"`. Surviving low-confidence notes remain in the project and are never silently dropped by threshold flagging; only confidence-gate cleanup removes weak detected notes during analysis.
- Re-analysis via `POST /api/projects/{id}/analyze` requires UI confirmation, replaces all notes, measures, and diagnostics atomically, resets new-note review metadata, and preserves project identity, audio, title, tuning, quantization `enabled`, analysis settings, time signature, and manual tempo. When quantization is enabled it re-selects `quantization.grid`; when disabled it leaves the stored grid unchanged.
- `GET /api/projects/{id}/analysis-diagnostics` returns the latest analysis run's effective pipeline/solver/grid config, stage counts, flags, and per-grid candidate scores from a sidecar artifact; later edits, Undo/Redo, `PUT`, and tuning changes do not rewrite it.

### 4.2 Fretboard assignment

- Positions are derived automatically from MIDI pitch, tuning, and candidate frets `0–24` (server-configurable solver cap, default `24`) under the current tuning. A note with no valid candidate is flagged `out-of-range` with `position: null` and is never deleted automatically.
- Notes are grouped into **Onset Groups** by performed start times within a short strum window (default 30 ms at project tempo). All position derivation — initial analysis, note edits, tuning switches, and `PUT` restore — uses one deterministic Viterbi/shortest-path solver over Onset Groups.
- Solver state at each group tracks assigned positions of all still-sounding notes (at most one note per string), the persistent hand anchor, and previous fretted motion direction. Locked notes are fixed anchors; ended notes leave the state.
- Costs include fret movement from the hand anchor (open strings cost zero and leave the anchor unchanged), string jumps, preferred-zone bias (frets 1–9 neutral; frets 10–24 cost `0.25` per fret above 9; fret 0 is neutral), a heavy linear soft Hand Span penalty of `12.0` per fret beyond four fretted frets, and zig-zag reversal penalty (`0.5` per direction reversal). Exact weights are server-side configuration and provisional until fixture tuning.
- Hand Span beyond four frets is never infeasible; it is strongly penalized rather than a hard constraint, and no new flag is added. Existing flags remain `low-confidence`, `out-of-range`, and `string-overlap`.
- During solving, **Note Trimming** canonically shortens any earlier note (including locked or user-edited notes) whose position shares the string of a later attack when `later.startBeat > earlier.startBeat`, setting its duration to the exact beat delta. Successful trims remove `string-overlap`; zero/non-positive trims (same-onset attacks) cannot be trimmed and leave the later-assigned note flagged `string-overlap`. Trimming never sets `editedByUser` and is idempotent.
- Locked notes keep their locked positions; simultaneous conflicting locked/assigned notes on one string remain locked and flagged `string-overlap` on the later note. Flags are derived and recomputed after every solve; they are not user-settable.
- Deterministic tie-breaking uses lowest `(total_cost, canonical position tuple)` in note order `(startBeat asc, pitch desc, id asc)`, with `(string, fret)` ascending.

### 4.3 Timing, meter, and quantization

- One beat is a quarter note. Grids are `1/8` = `0.5` beat, `1/16` = `0.25` beat, `1/8T` = `1/3` beat, and `1/16T` = `1/6` beat; default grid is `1/16`, enabled by default.
- Analysis stores detected **Performance Timing** as unsnapped beats converted from seconds using project tempo. Grid Selection runs during initial analysis and re-analysis when quantization is enabled, scoring unique Onset Groups against candidate grids with `meanResidualBeats + 0.04 × log2(1 / stepBeats) + 0.015 × isTriplet`, tie-breaking straight before triplet then coarser step, and persisting the chosen grid in `quantization.grid`. Disabled quantization skips selection and leaves the stored grid unchanged.
- Manual note additions/edits snap starts and durations to the active quantization grid when enabled, or to `1/16` (`0.25` beat) when quantization is off; minimum duration is one grid step.
- `PATCH /api/projects/{id}` changing `quantization` updates settings only and never moves notes. `POST /api/projects/{id}/quantize` re-applies snapping to all notes (minimum duration one grid step) when `enabled: true`; the UI confirms before calling. Setting `enabled: false` turns quantization off without changing note timing. Explicit user grid changes stand until the next analysis run when quantization is enabled.
- Measure duration in beats is `timeSignature.numerator * 4 / timeSignature.denominator`. Measures are full bars starting at beat `0`, indexed from `0`; count is `max(1, ceil(lastNoteEnd / measureBeats))`, where `lastNoteEnd` is the latest `startBeat + durationBeats` (or `0` when empty).
- Changing time signature rebuilds measures from beat `0` and preserves note beats. Changing tempo changes the beat/second mapping without moving note beats.
- Stored fractional/unsnapped Performance Timing is preserved in Project JSON and, via 480-PPQN tick rounding, in MIDI. Notation projection applies the active grid when quantization is enabled (true tuplets for `1/8T`/`1/16T`) and otherwise rounds starts/durations to the nearest `1/16` beat with minimum one `1/16` beat. Note Trimming uses exact beat deltas without grid rounding.

### 4.4 Playback, review loop, and project management

- alphaTab synthesized playback is the single master transport clock. wavesurfer.js source playback mirrors play/pause/seek/time at 1× (no time-stretch) with drift correction at about 80 ms; each has independent mute. Loop regions are session-only and are not stored in Project JSON.
- **Confirm note** sets `reviewStatus: "confirmed"` via `PATCH`; it suppresses derived `low-confidence` only, preserves playability flags, and does not alter pitch/timing/position or set `editedByUser`.
- `editedByUser` is set when a user adds a note or edits pitch, timing, velocity, or position; review confirmation alone does not set it. Both `reviewStatus` and `editedByUser` reset on re-analysis.
- Project metadata is lean (`title` only; no artist/key). Title is trimmed `1–80` characters, defaulting to the original filename without extension. Library search is client-side over title, original filename, tuning name, and format. Delete is permanent after confirmation (no Undo).

### 4.5 Exports and validation

- Server exports are pure deterministic functions of Project JSON: MIDI (SMF Type 1, 480 PPQN, mido), MusicXML 4.0 (XML), ASCII tab (six string lines with measure lanes and out-of-range footer), and Project JSON.
- Score/notation exports use a single-voice, tuplet-aware tie-split projection: omit `position: null` notes with a visible warning, snap starts/durations to the active `quantization.grid` (nearest line, minimum one grid step) when quantization is enabled or to `1/16` when disabled, split at note and measure boundaries, tie sustained notes, and emit true tuplets for `1/8T`/`1/16T` across editor alphaTex/score, PDF, GP7, MusicXML, and tuplet-aware ASCII spacing. This applies to both server exports and client-side PDF/GP7 generation, avoiding multi-voice packing and alphaTab/GPIF's 4-voice limit. ASCII remains column-formatted and lists unpositioned notes in a footer.
- MIDI preserves stored Performance Timing, includes all notes including `position: null`, and exports pitch bends via per-string channels (string `1` → channel `0` … string `6` → channel `5`, unpositioned notes → channel `6`, ±12-semitone RPN bend range on used channels) when any note has a bend; bend-free projects keep the existing single-channel layout. MusicXML/alphaTab/GP7 render bends and tuplets from the projection.
- Pitch-bend curves are compact beat-relative control points (`offsetBeats`, `semitones`) stored on detected notes, deadband-filtered at ±0.5 semitone, simplified with 0.25-semitone tolerance and max 16 points, preserved through merges/trimming/Undo/PUT, and never user-edited via PATCH.
- Analysis diagnostics are exposed at `GET /api/projects/{id}/analysis-diagnostics` as the latest run's sidecar artifact; metrics include raw/filtered/removed/merged/gated counts, trimmed/unpositioned counts, flags, effective config, and per-candidate grid residuals/penalties/scores.
- Explicit error contracts: `400 INVALID_AUDIO`, `413 AUDIO_TOO_LARGE`, `413 AUDIO_TOO_LONG`, `404 PROJECT_NOT_FOUND` / `NOTE_NOT_FOUND` / `DIAGNOSTICS_NOT_FOUND`, `422 VALIDATION_ERROR` (with field details), `500 ANALYSIS_FAILED` (atomic rollback, previous project intact).

## 5. Non-functional requirements

- Desktop browser support: current Chrome, Firefox, and Safari; PDF print/save-as-PDF flow manually checked across all three during Stage 4.
- Single-user local deployment; no authentication.
- Atomic JSON writes (temp file + rename) so a crash does not corrupt a project file; failed analysis leaves the previous project intact.
- Analysis runs without blocking the FastAPI event loop (worker thread), synchronously within the create/analyze request.
- API contracts are typed in backend Pydantic models and mirrored on the frontend with Zod.
- Design system meets WCAG 2.2 AA, dark default + light, color + icon + label flags.
- Backend tests use small synthetic audio fixtures plus a manifest-backed fixture area for short permissively/user-licensed real clean and high-gain distorted guitar riffs (`backend/tests/fixtures/guitar/`) recording attribution, license, expected grid, and ground-truth events (pitch, start/end seconds, string, fret); the report-only eval script reports precision/recall/F1, grid accuracy, and exact Position `(string, fret)` accuracy with optional diagnostics (onset tolerances, repeat buckets and missed-note raw evidence, harmonic/subharmonic/tail FP counts, deduplication/cap stage attribution, FN/FP taxonomy, Position oracle with playable-sequence alternatives, confidence calibration, macro averages, bootstrap intervals), and skips clearly when no real manifest/clips are present; export tests validate each generated format, tuplets, bends, and the single-voice projection.
- Diagnostics and evaluation must make accuracy changes objectively measurable; real clips under `backend/tests/fixtures/guitar/` must have attribution/license manifest notes (see that directory's `README.md`), which ships a small CC0 clean/distorted fixture set.

## 6. Acceptance criteria

1. A valid riff upload creates a persisted project with normalized PCM s16le mono 44.1 kHz `source.wav`, tempo, measures, notes, positions, review metadata, and flags.
2. A standard-tuning fixture produces notes whose positions are all within frets `0–24` or explicitly flagged `out-of-range`.
3. Changing tuning preserves note IDs, pitches, beats, source, confidence, reviewStatus, and editedByUser; unlocked positions recalculate; invalid locks clear; unplayable notes remain with `position: null` and `out-of-range`.
4. Editing a same-pitch `(string, fret)` position updates only position and locks it by default; editing to a different pitch updates pitch and position and locks it by default; unlocking re-derives; editing pitch without a new position clears position and lock and re-derives; edits set `editedByUser`.
5. **Confirm note** sets `reviewStatus = "confirmed"`, suppresses `low-confidence`; editing thresholds or re-analysis resets/updates correctly; re-analysis on failure leaves the previous project unchanged and returns `500 ANALYSIS_FAILED`.
6. `PATCH quantization` does not move notes; `POST /quantize` with confirmation snaps all notes to the requested straight or triplet grid with minimum one-step duration; analysis auto-selects the penalized best grid when quantization is enabled and leaves the stored grid unchanged when disabled; measure count is `max(1, ceil(lastNoteEnd/measureBeats))` with index `0`; JSON/MIDI preserve fractional beats while notation projection uses the active grid or the `1/16` fallback and emits true tuplets.
7. All six exports produce usable output: MIDI is parseable by mido and reflects stored Performance Timing, includes pitch bends on per-string channels when present, MusicXML is well-formed XML with tuplets/bends and omits `<technical>` for unpositioned notes, JSON matches the documented schema including read-only `bend`, ASCII includes all measures and notes with a tuplet-aware layout and unpositioned footer, PDF opens alphaTab's print-optimized view for browser save-as-PDF, and `.gp` is generated by `Gp7Exporter` and round-trips custom tunings/notes/tuplets/bends.
8. Single-voice tuplet-aware tie-split projection renders chords, sustained notes, and triplets deterministically across editor/PDF/GP7/MusicXML; out-of-range notes are omitted from those score surfaces with a visible warning but retained in MIDI/MusicXML/JSON/ASCII footer and the Note List/Inspector.
9. Playback uses alphaTab synth as master clock, mirrors wavesurfer at 1× with ~80 ms drift correction, supports independent mute, and keeps loop regions session-only.
10. Session Undo/Redo restores via `PUT /api/projects/{id}` including bend metadata; projects survive restart; library search matches title/original filename/tuning name/format; delete is permanent after confirmation.
11. Analysis cleanup removes harmonic phantoms, merges legato/vibrato fragments preserving bend curves, gates weak bleed relative to riff median confidence without touching user notes, Viterbi solving chooses playable paths with soft Hand Span and canonical same-string trimming, and `GET /analysis-diagnostics` reports counts, flags, effective config, and grid candidate scores from the latest run without changing on later edits.
12. An accuracy evaluation script over synthetic fixtures and any licensed real clean/high-gain fixtured riffs added under `backend/tests/fixtures/guitar/` reports note precision/recall/F1 (pitch exact, onset ±50 ms), grid-selection accuracy, and exact Position `(string, fret)` accuracy, skipping clearly when no real manifest/clips are present; tests cover suppression, merging, gating, Viterbi/trimming, grid selection, tuplets, bends, diagnostics atomicity, and eval metrics.

## 7. Validation record (closed)

- Stage 0 spike verified Basic Pitch 0.4.0 on Python 3.11.18 Apple Silicon via CoreML; `setuptools<81` required; no Python 3.10 fallback ([spike report](research/basic-pitch-python311-spike.md)).
- Research verified alphaTab 1.9.0 alphaTex rendering, custom tunings, `Gp7Exporter`, `print()` PDF path, and mido/MusicXML/ASCII route ([alphaTab research](research/alphatab-exports.md)).
- Stage 3 clickable prototype validated visual direction, flags, and flows; Inspector and Transcription settings made collapsible ([prototype notes](prototype-notes.md), [design system](design-system.md)).
- Issue #9 reviewed prototype outcome, research, and spike against these docs and resolved layout, playback, review metadata, timing/quantization, solver, analysis, error, and export edge cases. No open validation items remain; the planning package is ready for Stage 4 MVP implementation.
- Issue #27 manual PDF print validation (2026-12-17, macOS 27.3): Google Chrome 159.0.8154.108, Firefox 158.0, and Safari 27.3 each opened the print-optimized alphaTab preview from a direct **Print / Save as PDF** click on a DADGAD project (`Café Riff`, tempo 132, 4/4, one out-of-range note omitted) and saved readable A4 portrait PDFs. The 17-measure score produced 1 page in every browser; a 96-measure pagination fixture produced 2 pages in every browser with intact systems and no clipped content (Chrome broke after measure 60; Firefox and Safari broke after measure 54; default browser headers/footers remained). Print output used dark ink on white, the menu showed the omission warning, and Playwright covers popup handoff, blocked-popup/print-failure feedback, and GP7 browser re-import round-trip without automating native print dialogs.
