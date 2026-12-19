# Repository map

Key code and test locations for implementation and review work.

## Contract map

- Pipeline order and stage rules → `docs/data-model.md` §4.10
- Product-facing analysis behavior → `docs/product-spec.md` §4.1
- Server pipeline configuration and diagnostics → `docs/api.md`
- Analysis architecture and storage flow → `docs/architecture.md` §5–§6
- Arrangement derivation triggers and shared inputs (solver config, tempo) → `backend/tests/test_projects.py::test_configured_solver_reaches_every_rebuild_flow` and `backend/tests/test_projects.py::test_configured_onset_window_reaches_grid_selection`; route triggers live in `backend/app/api/routes.py` (upload, analyze, tempo PATCH, tuning, quantize, note edits, `PUT` restore), with grid selection in `backend/app/services/analysis.py` → `quantization.py`

## Backend

- `backend/app/models/project.py` — canonical Project, Note, Flag, and review models.
- `backend/app/api/routes.py` — HTTP routes, including Note review/content updates, analysis, and explicit quantization.
- `backend/app/errors.py` — canonical error envelope and status mapping.
- `backend/app/services/analysis.py`, `backend/app/services/transcription.py` — current analysis orchestration, audio conditioning, cleanup, and seconds-to-unsnapped-beats conversion.
- `backend/app/services/analysis_pipeline.py` — typed server-side analysis pipeline configuration (filter, HPSS, Basic Pitch bounds, onset refinement, Harmonic Phantom suppression, legato/vibrato merging, Confidence Gate, solver weights) injected into analysis. Current analysis implements conditioning, percussive onset refinement, phantom suppression, same-pitch/±1-semitone merging, confidence gating, seconds-to-unsnapped-beats conversion, grid selection, and arrangement derivation with the Viterbi solver and canonical Note Trimming; the diagnostics sidecar remains an unimplemented target.
- `backend/app/services/note_order.py` — canonical Note ordering `(startBeat asc, pitch desc, id asc)`.
- `backend/app/services/notes.py` — note update orchestration and edit-grid timing snapping.
- `backend/app/services/quantization.py` — single source for grid-step definitions, beat conversion, rhythmic grid selection, and edit-grid snapping.
- `backend/app/services/projection.py` — single-voice tie-split notation projection with active-grid snapping; shared 12-units-per-beat timeline and tuplet-group helpers for all exporters.
- `backend/app/services/export/` — MIDI, MusicXML, ASCII, and Project JSON exporters (not `backend/app/export/`).
- `backend/app/services/derivation.py`, `backend/app/services/fretboard.py` — positions, measures, and derived Flags.
- `backend/app/storage/projects.py` — local JSON persistence at `${RIFFTRACE_DATA_DIR}/projects/<projectId>/project.json`.
- `backend/app/main.py` — app setup and `RIFFTRACE_DATA_DIR` resolution.
- `backend/scripts/accuracy.py` — accuracy fixture manifest/WAV validation, one-to-one note matching, metric calculation, and real-pipeline evaluation runner.
- `backend/scripts/evaluate_accuracy.py` — standalone report-only accuracy CLI (not part of default checks or pytest).
- `backend/scripts/posterior_cache.py` — standalone research helper for caching Basic Pitch posterior arrays, sweeping decoder/conditioning/onset options, and replaying cached outputs through full post-processing without rerunning the model.

## Frontend

- `frontend/app/components/` — flat Vue component files (`InspectorPanel`, `NoteList`, `NoteRow`, `NoteEditor`, `FlagBadge`, `FlagSummary`, `CommandBar`, and others). Dialogs follow the Reka UI forms/error pattern in `RenameProjectDialog.vue` and `DeleteProjectDialog.vue`; `CustomTuningDialog.vue` is another example. `TuningPicker.vue` is the compact Command Bar mutation-control pattern (`useActionError` banner, revert on failure). For new Reka UI primitives, consult Context7's `reka-ui` docs and existing Dialog/AlertDialog patterns before writing markup.
- `frontend/app/components/base/` — reusable base controls (`Button`, `IconButton`, `NumberField`, `Tooltip`); compose these instead of hand-rolling inputs, buttons, or labels. Currently implemented components are listed in `docs/design-system.md` §7.
- `frontend/app/composables/` — `useActionError` and `useApiErrorMeta` for mutation error banners and API error formatting; `useSettingControl` for settings-control draft, validation, and save lifecycle.
- `frontend/app/lib/api.ts` — typed HTTP wrappers and response parsing.
- `frontend/app/lib/schemas.ts` — Zod schemas/types mirroring backend contracts; shared enums and constants.
- `frontend/app/lib/notes.ts` — Flag labels/styles/metadata, note counts, confidence, origin, and review copy.
- `frontend/app/lib/quantization.ts` — single source for quantization grid steps, preview counts, and status/formatting copy.
- `frontend/app/lib/format.ts` — shared pitch and timing formatting (`midiToNoteName`).
- `frontend/app/lib/alphatex.ts` — deterministic Project-to-notation projection and alphaTab playback-range mapping. Before changing alphaTex/PDF/GP7 notation or inspecting alphaTab internals, read `docs/research/alphatab-exports.md` §1 (verified alphaTex mapping, tuplets, durations, and ties).
- `frontend/app/lib/client-exports.ts` — client-side PDF and GP7 export path built on `projectToAlphaTex`.
- `frontend/app/lib/transport.ts` — pure transport helpers and timing constants (loop normalization/clamping, ms/beat conversion, bar/beat display, seek echo tolerances).
- `frontend/app/lib/shortcuts.ts` — shared shortcut definitions, target/overlay suppression, and keyboard event resolution.
- `frontend/app/lib/tunings.ts` — built-in tuning display definitions and custom tuning validation/formatting helpers.
- `frontend/app/stores/studio.ts` — project/editor state and API mutations.
- `frontend/app/stores/transport.ts` — session-only playback state (play/pause/loop, Loop Region, mute, synth/waveform synchronization).
- `frontend/app/components/WaveformPlayer.vue`, `frontend/app/components/TablatureViewport.vue` — waveform loop-region UI/mirror and alphaTab score/synth adapter.
- `frontend/app/assets/css/main.css` — semantic tokens and score/flag styles.
- Before playback or transport work, read ADR-0006 and `docs/research/alphatab-exports.md` §1.4 (including the runtime-verified alphaTab 1.9 pause/seek echo caveats).

## Tests and fixtures

- `backend/tests/test_analysis_pipeline.py` — component and pipeline-stage contracts.
- `backend/tests/test_analysis.py` — end-to-end note timing and cleanup expectations; update when analysis-stage semantics change.
- `backend/tests/test_accuracy.py` — synthetic accuracy fixtures covering manifest/WAV validation, matching/metric edge cases, grid/Position/aggregate reports, skip behavior, diagnostics attribution/calibration/oracle/bootstrap, and CLI output.
- `backend/tests/test_posterior_experiments.py` — synthetic tests for posterior cache keys, round-trip/rejection, cache reuse, decoder/onset sweeps, conditioning modes, evidence preservation, and cached-posterior pipeline replay.
- `backend/tests/fixtures/guitar/README.md` — real-guitar accuracy fixture schema, licensing/attribution rules, metric definitions, report instructions, and the bundled CC0 clip table; `manifest.json` and its WAVs are the real fixture set (missing fixtures still skip cleanly).
- `frontend/tests/unit/` — helper, API, schema, and validation unit tests.
- `frontend/tests/fixtures/projects.ts` — canonical Project/Note test factories.
- `frontend/tests/e2e/support.ts` — backend launch/preflight, shared e2e project fixturing (`uploadFixture`, `writePatchedProject`, `openProjectFromLibrary`, `replaceProjectNotes`), locator helpers, and shared score helpers (`waitForScoreRendered`, `scoreMarkup`, `expectScoreRefreshed`, `expectScoreUnchanged`); specs should import these rather than copying setup or markup polling and hard-coding `.at-surface`. `startBackend(dataDir)` checks the backend port is free and passes `dataDir` as `RIFFTRACE_DATA_DIR`.
- To seed an e2e project beyond the UI, write the canonical Project JSON to `${dataDir}/projects/<projectId>/project.json` and reload the editor.

## Change-area pointers

- **Audio analysis / cleanup**: start with the analysis entries in **Contract map** above. Cross-stack path: backend `transcription.py` → `analysis_pipeline.py` → `analysis.py` → `quantization.py` → `derivation.py`. Related tests: the analysis entries under **Tests and fixtures**. Contract rules for cleanup (protected Notes, median/floor gating, no-median and missing-confidence edges) are authoritative over shorter issue paraphrases.
- **Timing / quantization / notation projection**: start with `docs/adr/0008-performance-timing-and-notation-quantization.md`, `docs/data-model.md` §4.6 and §4.9, `docs/architecture.md` §4 and "Audio → tab pipeline", and the `PATCH /projects/{projectId}`, `/analyze`, `/quantize`, and client-side export sections of `docs/api.md`. Cross-stack path: backend `transcription.py` → `analysis.py` → `quantization.py` → `projection.py` → `export/` → frontend `alphatex.ts` → `quantization.ts` → `client-exports.ts` / `TablatureViewport.vue`. Related tests: `backend/tests/test_analysis*.py`, `test_quantization.py`, `test_notation_exports.py`, `test_exports.py`, `frontend/tests/unit/alphatex.test.ts`, and `frontend/tests/e2e/quantization.spec.ts`.
