# Repository map

Key code and test locations for implementation and review work.

## Contract map

- Vocabulary and domain language → `GLOSSARY.md`
- Imported Tab authority and Practice Project bundle → `docs/adr/0011-imported-tab-authority-and-practice-bundle.md`
- Source Audio practice transport → `docs/adr/0012-source-audio-practice-transport.md`
- Manual piecewise Sync Map → `docs/adr/0013-manual-piecewise-sync-map.md`
- Advisory measure verification findings → `docs/adr/0014-advisory-measure-verification-findings.md`
- Local browser delivery and Python backend → `docs/adr/0015-local-browser-delivery-and-python-backend.md`
- Retirement of automatic transcription and legacy v1 projects → `docs/adr/0016-retire-auto-transcription-and-legacy-projects.md`
- Live design tokens, accessibility, and active component inventory → `docs/design-system.md`
- Legacy v1 reference docs (`docs/api.md`, `docs/data-model.md`, `docs/architecture.md`, `docs/product-spec.md`) are historical, not live contracts.

## Backend

- `backend/app/main.py` — app setup, `RIFFTRACE_DATA_DIR` / OS app-data resolution, v2 router wiring, request-size middleware.
- `backend/app/api/practice_routes.py` — `/api/v2` project list/load/rename/delete, normalized Source Audio bytes, MIDI preview/validation, atomic project create.
- `backend/app/models/practice.py` — v2 Practice Project, rational `Beat`/`Bpm`, Imported Tab, ImportReport, Alignment, Manifest, and API response models.
- `backend/app/services/midi_import.py` — Standard MIDI type 0/1 parsing, channel/percussion handling, linear measures, tempo/meter maps, warnings and loss reporting.
- `backend/app/services/midi_mapping.py` — deterministic derived Positions, pitch-only preview, tuning/exclusion handling, commit validation.
- `backend/app/services/practice_limits.py` — configurable audio, request, measure/note, and JSON limits.
- `backend/app/storage/practice.py` — staged atomic v2 bundle storage under `${RIFFTRACE_DATA_DIR}/projects/<id>/`, manifest SHA-256 verification, legacy/invalid bundle skipping, newer-schema rejection.
- `backend/app/services/audio.py` — FFmpeg normalization/integrity checks and audio filename/MIME helpers.
- `backend/app/services/tunings.py` — built-in six-string tunings and Tuning model conversion.
- `backend/app/errors.py` — structured error envelope, status mapping, and v2 error codes.
- `backend/app/services/tempo.py` — retained shared tempo helper; no automatic transcription runtime belongs in v2.
- Legacy v1 modules (`api/routes.py`, `models/project.py`, `storage/projects.py`, analysis/transcription/quantization/export services, and related models) are retired under ADR-0016. Do not extend them; the v2 store must leave legacy project directories untouched and invisible.

## Frontend

- `frontend/app/app.vue` — Practice Project shell; renders Library or minimal Project landing and initializes theme/library loading.
- `frontend/app/stores/practice.ts` — v2 Library/project state, view/theme state, project mutations, and shared status/view constants.
- `frontend/app/lib/practice-api.ts` — typed `/api/v2` HTTP wrappers and error parsing.
- `frontend/app/lib/practice-schemas.ts` — Zod schemas/types mirroring the v2 document and preview contracts.
- `frontend/app/lib/practice.ts` — audio/MIDI upload validation, limits copy, rational/position formatting, and Practice Project search helpers.
- `frontend/app/lib/constants.ts` — shared API error codes, HTTP status constants, theme constants, and upload limits.
- `frontend/app/lib/tunings.ts` — built-in tuning display definitions and tuning helpers.
- `frontend/app/lib/format.ts` — shared duration, timestamp, pitch, and tuning formatting helpers.
- `frontend/app/lib/api.ts` — shared `ApiRequestError` and `formatApiError` helpers.
- `frontend/app/components/` — active v2 components are `AppShell`, `CommandBar`, `LibraryView`, `ProjectList`, `ProjectCard`, `ProjectImportDialog`, `ProjectLanding`, `RenameProjectDialog`, `DeleteProjectDialog`, `EmptyState`, `ErrorBanner`, and the shared `Icon` renderer. `RenameProjectDialog.vue` and `DeleteProjectDialog.vue` are the Reka UI dialog patterns. Legacy editor components remain in the tree only as retired code under ADR-0016.
- `frontend/app/components/base/` — reusable base controls (`Button`, `IconButton`, `NumberField`, `Tooltip`); compose these instead of hand-rolling inputs, buttons, or labels. Implemented and retired components are tracked in `docs/design-system.md` §7.
- `frontend/app/composables/` — `useActionError` and `useApiErrorMeta` for mutation error banners and API error formatting.
- `frontend/app/assets/css/main.css` — semantic tokens and theme styles.
- Legacy v1 editor stores/libs/components (`stores/studio.ts`, `stores/transport.ts`, `EditorView.vue`, analysis/quantization/export/inspector components, and legacy helpers) are retired under ADR-0016.

## Tests and fixtures

- `backend/tests/test_practice_api.py` — v2 API/bundle contract tests: preview/mapping/tuning/exclusions, MIDI type 0/1 and rejection/loss rules, atomic lifecycle, manifest hashes, limits, audio validation, legacy preservation, newer-schema rejection, path safety, and storage failure.
- `backend/tests/conftest.py` — temp data-root/client fixtures and WAV builders.
- `frontend/tests/unit/practice.test.ts` — v2 upload validation, rational/measure/position formatting, and search helpers.
- `frontend/tests/unit/` — other existing helper/schema/store tests retained during the ADR-0016 transition.
- `frontend/tests/e2e/support.ts` — `startBackend(dataDir)`, `stopBackend`, `waitForHealth`, `makeWavBuffer`, and `makeMidiBuffer`; specs should import these rather than copying setup.
- `frontend/tests/e2e/practice-projects.spec.ts` — Playwright coverage for Library create/preview/commit, reopen, rename, delete, cancel-without-partial, and unmapped-note exclusion.
- Legacy v1 e2e specs and fixture helpers were deleted under ADR-0016.

## Change-area pointers

- **MIDI import / Mapping**: start with ADR-0011 and `backend/app/services/midi_import.py` → `midi_mapping.py` → `api/practice_routes.py` → `models/practice.py`; tests in `backend/tests/test_practice_api.py`. Preview responses expose a flat `mapping.notes` list and top-level `importReport`.
- **Bundle storage / schema**: start with `backend/app/storage/practice.py`, `models/practice.py`, and `services/practice_limits.py`; check `project.json`, `source.wav`, `tab-source.<ext>`, and manifest verification. Legacy v1 directories must remain untouched.
- **Library / import UI**: start with `frontend/app/stores/practice.ts`, `lib/practice-api.ts`, `lib/practice-schemas.ts`, and `components/{LibraryView,ProjectList,ProjectCard,ProjectImportDialog,ProjectLanding,RenameProjectDialog,DeleteProjectDialog}.vue`; e2e in `frontend/tests/e2e/practice-projects.spec.ts`.
- **Design contract**: update `docs/design-system.md` §5/§7 and run `./scripts/check-design-contract` when adding or retiring components.
