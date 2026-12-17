# Repository map

Key code and test locations for implementation and review work.

## Backend

- `backend/app/models/project.py` — canonical Project, Note, Flag, and review models.
- `backend/app/api/routes.py` — HTTP routes, including Note review/content updates.
- `backend/app/services/notes.py` — note update orchestration.
- `backend/app/services/derivation.py`, `backend/app/services/fretboard.py` — positions, measures, and derived Flags.
- `backend/app/storage/projects.py` — local JSON persistence at `${RIFFTRACE_DATA_DIR}/projects/<projectId>/project.json`.
- `backend/app/main.py` — app setup and `RIFFTRACE_DATA_DIR` resolution.

## Frontend

- `frontend/app/components/` — flat Vue component files (`InspectorPanel`, `NoteList`, `NoteRow`, `NoteEditor`, `FlagBadge`, `FlagSummary`, `CommandBar`, and others). Dialogs follow the Reka UI forms/error pattern in `RenameProjectDialog.vue` and `DeleteProjectDialog.vue`; `CustomTuningDialog.vue` is another example.
- `frontend/app/components/base/` — reusable base controls (`Button`, `IconButton`, `NumberField`, `Tooltip`); compose these instead of hand-rolling inputs, buttons, or labels. Currently implemented components are listed in `docs/design-system.md` §7.
- `frontend/app/composables/` — `useActionError` and `useApiErrorMeta` for mutation error banners and API error formatting.
- `frontend/app/lib/notes.ts` — Flag labels/styles/metadata, note counts, confidence, origin, and review copy.
- `frontend/app/lib/format.ts` — shared pitch and timing formatting (`midiToNoteName`).
- `frontend/app/lib/alphatex.ts` — deterministic Project-to-notation projection.
- `frontend/app/lib/tunings.ts` — built-in tuning display definitions and custom tuning validation/formatting helpers.
- `frontend/app/stores/studio.ts` — project/editor state and API mutations.
- `frontend/app/assets/css/main.css` — semantic tokens and score/flag styles.

## Tests and fixtures

- `frontend/tests/unit/` — helper, API, schema, and tuning validation unit tests.
- `frontend/tests/fixtures/projects.ts` — canonical Project/Note test factories.
- `frontend/tests/e2e/support.ts` — backend launch, shared e2e locator helpers, and shared score helpers (`waitForScoreRendered`, `scoreMarkup`, `expectScoreRefreshed`); specs should import these rather than copying score polling or hard-coding `.at-surface`. `startBackend(dataDir)` passes `dataDir` as `RIFFTRACE_DATA_DIR`.
- To seed an e2e project beyond the UI, write the canonical Project JSON to `${dataDir}/projects/<projectId>/project.json` and reload the editor.
