# Repository map

Key code and test locations for implementation and review work.

## Backend

- `backend/app/models/project.py` — canonical Project, Note, Flag, and review models.
- `backend/app/api/routes.py` — HTTP routes, including Note review/content updates.
- `backend/app/errors.py` — canonical error envelope and status mapping.
- `backend/app/services/notes.py` — note update orchestration.
- `backend/app/services/derivation.py`, `backend/app/services/fretboard.py` — positions, measures, and derived Flags.
- `backend/app/storage/projects.py` — local JSON persistence at `${RIFFTRACE_DATA_DIR}/projects/<projectId>/project.json`.
- `backend/app/main.py` — app setup and `RIFFTRACE_DATA_DIR` resolution.

## Frontend

- `frontend/app/components/` — flat Vue component files (`InspectorPanel`, `NoteList`, `NoteRow`, `NoteEditor`, `FlagBadge`, `FlagSummary`, `CommandBar`, and others). Dialogs follow the Reka UI forms/error pattern in `RenameProjectDialog.vue` and `DeleteProjectDialog.vue`; `CustomTuningDialog.vue` is another example. `TuningPicker.vue` is the compact Command Bar mutation-control pattern (`useActionError` banner, revert on failure). For new Reka UI primitives, consult Context7's `reka-ui` docs and existing Dialog/AlertDialog patterns before writing markup.
- `frontend/app/components/base/` — reusable base controls (`Button`, `IconButton`, `NumberField`, `Tooltip`); compose these instead of hand-rolling inputs, buttons, or labels. Currently implemented components are listed in `docs/design-system.md` §7.
- `frontend/app/composables/` — `useActionError` and `useApiErrorMeta` for mutation error banners and API error formatting; `useSettingControl` for settings-control draft, validation, and save lifecycle.
- `frontend/app/lib/api.ts` — typed HTTP wrappers and response parsing.
- `frontend/app/lib/schemas.ts` — Zod schemas/types mirroring backend contracts; shared enums and constants.
- `frontend/app/lib/notes.ts` — Flag labels/styles/metadata, note counts, confidence, origin, and review copy.
- `frontend/app/lib/quantization.ts` — single source for quantization grid steps, preview counts, and status/formatting copy.
- `frontend/app/lib/format.ts` — shared pitch and timing formatting (`midiToNoteName`).
- `frontend/app/lib/alphatex.ts` — deterministic Project-to-notation projection.
- `frontend/app/lib/tunings.ts` — built-in tuning display definitions and custom tuning validation/formatting helpers.
- `frontend/app/stores/studio.ts` — project/editor state and API mutations.
- `frontend/app/assets/css/main.css` — semantic tokens and score/flag styles.

## Tests and fixtures

- `frontend/tests/unit/` — helper, API, schema, and validation unit tests.
- `frontend/tests/fixtures/projects.ts` — canonical Project/Note test factories.
- `frontend/tests/e2e/support.ts` — backend launch, shared e2e locator helpers, note seeding (`replaceProjectNotes`), and shared score helpers (`waitForScoreRendered`, `scoreMarkup`, `expectScoreRefreshed`); specs should import these rather than copying setup or markup polling and hard-coding `.at-surface`. `startBackend(dataDir)` passes `dataDir` as `RIFFTRACE_DATA_DIR`.
- To seed an e2e project beyond the UI, write the canonical Project JSON to `${dataDir}/projects/<projectId>/project.json` and reload the editor.
