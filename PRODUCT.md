# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are guitarists transcribing existing recordings on a desktop browser. They use RiffTrace to turn a recorded guitar part into editable guitar tablature and MIDI so they can document, learn, or work with that part.

The MVP is local-first and single-user. No secondary audience or multi-user role has been confirmed.

## Product Purpose

RiffTrace turns a short recorded guitar riff into editable guitar tablature and MIDI. A user uploads a recorded clip, reviews an automatically generated transcription laid out on a fretboard, edits notes and positions, changes tuning, plays back source audio and synthesized tab, and exports the result.

Success means the user can move from a short recording to a reviewed, playable transcription and download it in the format their next tool needs.

## Positioning

One editable transcription of a riff can be exported in six formats: MIDI, MusicXML, ASCII tablature, Project JSON, PDF, and Guitar Pro 7. The exports all reflect the current edits, tuning, tempo, measures, and note positions.

## Operating Context

- Desktop web application for current Chrome, Firefox, and Safari.
- Single-user, local-first operation: no accounts, authentication, cloud sync, or database.
- Input is a WAV, MP3, M4A, OGG, or FLAC file up to 60 seconds and 25 MB.
- Projects, edits, and settings are stored locally and survive restarts; source audio is normalized to mono 44.1 kHz WAV for analysis and playback.
- Core flow: upload a riff → review the transcription and flags → edit notes, positions, tuning, tempo, meter, or quantization → preview playback → export.
- Musical timing is stored in beats and remains fixed when tempo changes.
- Canonical product terminology is in `GLOSSARY.md`; implementation decisions live in `docs/product-spec.md`, `docs/architecture.md`, `docs/data-model.md`, and `docs/api.md`.

## Capabilities and Constraints

- **Input and transcription:** polyphonic transcription of 6-string guitar, allowing chords and double-stops up to 6 simultaneous notes. More than 6 simultaneous notes are trimmed to the 6 highest-confidence notes.
- **Instrument scope:** 6-string guitar only; strings are numbered 1 (highest-pitched/thinnest) through 6 (lowest-pitched/thickest), with frets 0–24 inclusive.
- **Tunings:** built-in Standard E, Drop D, Half-step down, DADGAD, and Open G, plus a custom 6-string tuning editor. Changing tuning preserves note IDs, pitches, and timing, recalculates unlocked positions, clears invalid locks, and flags notes that become unplayable.
- **Editable note model:** every note has a MIDI pitch, start beat, duration in beats, confidence, position, and flags. Notes can be edited, added, or deleted. Pitch edits re-derive an unlocked position; position edits lock the chosen string/fret, and editing a same-pitch position changes only the position.
- **Flags:** `low-confidence`, `out-of-range`, and `string-overlap`. Flagged notes remain in the project and are never automatically deleted. Unplayable notes keep `position: null`.
- **Timing:** automatic tempo detection with manual BPM override; default 4/4 time signature with manual override; quantization to `1/8` or `1/16` grid (default `1/16`), enabled by default and toggleable/re-applicable.
- **Playback:** source audio and synthesized tab share transport, seek, and playhead position; source audio and tab can be muted independently.
- **Exports:** MIDI, MusicXML, ASCII tablature, Project JSON, PDF, and Guitar Pro 7. Server-generated formats are MIDI, MusicXML, ASCII, and JSON; PDF and Guitar Pro 7 are generated client-side from the rendered score.
- **Project library:** local project list with open, rename, delete, and persistence across restarts.
- **Out of scope for the MVP:** 7-string guitar, bass, ukulele, capo support, triplet/tuplet quantization, microphone recording, monophonic-only mode, accounts, authentication, cloud sync, database persistence, and real-time transcription while recording.
- **Current repository state:** the validated Stage 3 prototype in `frontend/` is throwaway UI validation with mock data and no real audio pipeline or backend. The production MVP backend and real audio pipeline are a follow-up effort.

## Brand Commitments

- Product name: **RiffTrace**.
- Voice: plain, concise, musician-first language. Prefer concrete playing terms over generic software jargon.
- Use the domain vocabulary in `GLOSSARY.md` consistently in the interface and documentation.
- Binding visual reference is recorded separately in `docs/design-system.md`; it is not restated or redefined here.

## Evidence on Hand

- `docs/product-spec.md` — MVP scope, journeys, functional requirements, acceptance criteria.
- `docs/architecture.md` and `docs/adr/` — confirmed stack, system boundaries, and architecture decisions.
- `docs/data-model.md` and `docs/api.md` — note/project model, recalculation rules, and REST contracts.
- `GLOSSARY.md` — canonical domain language.
- `docs/design-system.md` — Verdigris Studio tokens, component contract, and prototype implementation record.
- `docs/prototype-notes.md` and `docs/assets/prototype/` — validated clickable prototype flows and screenshots.
- `docs/research/basic-pitch-python311-spike.md` and `docs/research/alphatab-exports.md` — technical spike findings.
- `frontend/` — the throwaway Nuxt 4 SPA prototype used for design validation; not a production build.

There is no production backend, real audio pipeline, customer research, testimonials, or production audio corpus in the repository yet.

## Product Principles

1. **Transcription is a draft to edit, not a final answer.** Keep notes and timing editable, and flag problems instead of silently dropping content.
2. **Pitch and beats are authoritative; fret positions must answer to the guitar.** Keep MIDI pitch and beat timing canonical while making placement guitar-aware through tuning, locks, and clear flags.
3. **One riff should travel.** Preserve a single source of truth whose current state feeds every export format.
4. **Stay local and private by default.** The single-user workflow should work without accounts, cloud services, or network dependence for storage.
5. **Speak to musicians and stay accessible.** Use plain domain language, keep every flag identifiable without relying on color alone, and meet WCAG 2.1 AA for the desktop editor UI.

## Accessibility & Inclusion

- Target **WCAG 2.1 AA** for the desktop editor UI.
- Flags must always communicate through icon and label as well as color.
- Use plain musician-first language and the glossary's canonical terms.

## Open Decisions

- No secondary audience has been defined.
- No measurable transcription-accuracy target or benchmark has been set.
- Distribution and packaging beyond running the local web application are not yet documented.
