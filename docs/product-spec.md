# RiffTrace Product Spec

Status: live v2 Practice Project contract. Superseded v1 transcription behavior is recorded in historical ADRs and is not part of the product.

## Product

RiffTrace is a local, desktop-first **guitar practice** application. A user imports an existing recording (**Riff** / **Source Audio**) and an existing tablature score (**Imported Tab**, MIDI or Guitar Pro 3–8), aligns them on one shared **Source Time** timeline, and practices the result with looping and pitch-preserving playback speed. RiffTrace does not transcribe audio into tablature. The imported tab is authoritative.

The app runs entirely on the local machine. FastAPI serves the built Nuxt SPA and the `/api` boundary from one loopback origin. There is no account, cloud service, or telemetry.

Terminology follows [`GLOSSARY.md`](../GLOSSARY.md).

## Current scope (Slice 1 implemented)

### Library

- Lists saved **Practice Projects** with name, audio duration, tab format/title, measure/note counts, and tuning.
- Creates a Practice Project from a name, an audio file, and a MIDI or Guitar Pro file. Creation always goes through a preview/review step and an explicit confirmation before atomic commit.
- Opens a project in the Studio Desk, renames it, and deletes it with confirmation.
- Shows clear empty, loading, error, and unsupported-schema states.

### Import and review

- **Audio**: common formats are accepted up to the configured upload limit, normalized through FFmpeg to mono 44.1 kHz 16-bit PCM `source.wav`, and checked for duration, integrity, and size. Invalid, corrupt, oversized, or too-long audio is rejected without creating or replacing a project.
- **MIDI**: Standard MIDI type 0/1 files are parsed with `mido`. The review exposes tracks, written tempo/meter maps, measures, warnings/losses, a chosen six-string **Tuning**, and the import-time **MIDI Mapping** preview. Pitch-only notes receive derived `(string, fret)` positions only in preview; unmapped notes can be excluded by the user or block commit where required. Commit validates the previewed hash.
- **Guitar Pro 3–8**: the browser parses the file with alphaTab into a renderer-neutral draft. The backend validates the draft and source hash, unrolls repeats/alternate endings with explicit limits and fallback reporting, preserves notation, and returns a review report. Commit requires the reviewed report to match the computed report and requires an active guitar track.
- Import limits, warnings, and losses are explicit and structured; there is no silent approximation.

### Studio Desk (Slice 1)

- **Source Audio strip**: read-only Source Time waveform, readout, playhead, Loop Region band/handles, Pre-roll context band, Replace audio action, Sync Map marker/popover, and Inspector toggle.
- **Score Surface**: read-only normalized Imported Tab for the active track, including tuning, written tempo/meter, unrolled measures, measure navigation, selection/cursor highlight, loop range highlight, score loop handles, and Replace tab action. Notation editing is not present.
- **Transport Bar**: Play/Pause/Resume, Stop, Source Time and score-position readouts, Loop popover, Playback Speed popover, and Pocket EQ popover. Transport follows the shared Source Time clock.
- **Sync**: manual single-anchor alignment in Slice 1 with provisional/pinned state, Tempo Scale, offset nudge, validation, Save, confirmed Reset, revision conflict handling, and dirty-leave protection.
- **Practice controls**: Loop Region (Measure or rational free-beat bounds), one-time Pre-roll, session-only playback speed, and a three-band pocket equalizer with bypass/reset. These controls are session-only and never dirty or persist to the project.
- **Replacement**: Source Audio replacement requires confirmation and resets alignment; Imported Tab replacement preserves alignment only when the measure grid/Written Tempo Map remain compatible and the anchor stays valid, otherwise it requires confirmation and resets alignment.
- **Responsive behavior**: docked Inspector on wide viewports; modal overlay drawer below the desktop breakpoint. Keyboard operation, visible focus, screen-reader labels, and reduced-motion support are required.

The app intentionally contains no automatic transcription, pitch-authoritative note editing, quantization, analysis diagnostics, legacy exports, prototype chrome, or mock content. Verification findings, acknowledgements, annotations, tab-synth A/B listening, multi-anchor Sync Map editing, and automatic anchor proposals are Slice 2 planned features; their contracts live in accepted ADRs and must not appear as shipped controls until implemented.

### Planned Slice 2 scope (not yet implemented)

- **A/B Listening and Tab Synth**: Audio, Tab Synth, and Mix gain routing in the shared practice transport graph with per-track mute/solo, using the documented live alphaTab synth follower per ADR-0012; session-only.
- **Verification Findings and Acknowledgements**: advisory measure-level Drift, Missing Attack, and Extra Attack findings with neutral copy, evidence, acknowledgement persistence, and asynchronous recompute per ADR-0014.
- **Practice Annotations and Tags**: persisted per-measure/beat notes with built-in or custom Practice Tags.
- **Multi-anchor Sync Map editing**: users can add, move, nudge, and remove multiple manual Sync Anchors on the piecewise Sync Map per ADR-0013, with exact Beat snapping, per-segment local tempo display, validation, non-blocking warnings, revision-protected Save/Reset, and unchanged replacement compatibility rules. Manual anchors remain authoritative.
- **Automatic anchor proposals (BPM, beat-grid/tap-phase, and DTW alignment suggestions)**: user-triggered analysis may produce candidate anchors as **Anchor Proposals** marked `auto_suggested` with heuristic `low | medium | high` confidence. Proposals are session-only: they never affect playback, the authoritative Sync Map, or `project.json` until the user explicitly accepts them. Accepting individual proposals promotes only those anchors; replacing the whole manual alignment requires explicit confirmation; manual anchors are never silently overwritten. DTW uses coarse or windowed chroma+onset analysis, does not block editing or playback, and never runs synchronously on drags. Unaccepted proposals are discarded on reload, on audio/tab replacement, or whenever the persisted Sync Map revision changes. **Alignment Suggestions** from verification residuals remain a distinct non-finding advisory per ADR-0014.

## Domain rules

- **Practice Project** is `schemaVersion: 2` and owns Source Audio metadata, Imported Tab, Import Report, Alignment, and Manifest.
- **Imported Tab** is fret-authoritative: `(string, fret)`, rational start/duration, velocity, and preserved notation are stored; sounding pitch is derived from the tuning.
- All score timing is exact reduced rational quarter-note **Beats**; source alignment uses seconds on original **Source Audio**.
- **Source Audio** is normalized once and never time-stretched server-side.
- **Alignment** is a manual Sync Map. Slice 1 permits a provisional map or one manual anchor plus positive Tempo Scale and revision protection. Slice 2 adds multi-anchor editing and session-only automatic Anchor Proposals under the same never-auto-apply authority rules (ADR-0013).
- **Legacy v1 projects** are abandoned in place. They are never migrated, listed, modified, exported, or deleted by v2 operations.

## Data safety

- Writes are staged and promoted atomically per project with per-project locking, manifest SHA-256 verification, rollback, and recovery.
- Stale alignment writes fail with `ALIGNMENT_CONFLICT`; replacement commits re-check both `anchorRevision` and `updatedAt`.
- Removed legacy v1 routes return not found and leave legacy directories and diagnostics byte-for-byte untouched.
- Newer project schema versions fail explicitly with `UNSUPPORTED_SCHEMA` rather than being partially read or overwritten.

## Non-goals

No transcription, migration/read-only mode/export/deletion of v1 projects, score editing, cloud accounts/sync, desktop packaging in this slice, automatic alignment as authority or silently applied, calibrated probability labels for proposals, or features outside the planned Slice 2 scope.
