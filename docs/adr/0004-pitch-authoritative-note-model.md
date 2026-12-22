# Make notes pitch-authoritative with explicit position locks

> **Status:** Superseded by ADR-0016 (`docs/adr/0016-retire-auto-transcription-and-legacy-projects.md`). Legacy pitch-authoritative Projects are removed; Practice Projects are fret-authoritative under ADR-0011.

A Note's MIDI pitch and beat timing are canonical; its `(string, fret)` Position is derived from pitch and Tuning unless the user locks it. Tuning changes preserve pitches and timing, re-derive unlocked positions, clear invalid locks, and flag unplayable notes (`position: null`, `out-of-range`) instead of dropping them. Editing a position that sounds a different pitch is treated as a pitch edit and locks the result.

**Considered Options**: A fret-authoritative model (storing `(string, fret)` and deriving pitch from tuning) makes tuning changes transpose fingering rather than re-finger notes. We chose pitch-authoritative because transcription, MIDI export, and tuning changes are pitch-centric, and because silently dropping notes when they move out of range would lose user work. The domain rules live in `docs/data-model.md`.
