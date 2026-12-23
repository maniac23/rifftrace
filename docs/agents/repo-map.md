# Repository map

Key code and test locations for implementation and review work.

## Contract map

- Vocabulary and domain language → `GLOSSARY.md`
- Imported Tab authority and Practice Project bundle → `docs/adr/0011-imported-tab-authority-and-practice-bundle.md`
- Source Audio practice transport → `docs/adr/0012-source-audio-practice-transport.md`
- Signalsmith worklet timing and transport latency → `docs/agents/signalsmith-timing.md`
- Manual piecewise Sync Map → `docs/adr/0013-manual-piecewise-sync-map.md`
- Advisory measure verification findings → `docs/adr/0014-advisory-measure-verification-findings.md`
- Local browser delivery and Python backend → `docs/adr/0015-local-browser-delivery-and-python-backend.md`
- Retirement of automatic transcription and legacy v1 projects → `docs/adr/0016-retire-auto-transcription-and-legacy-projects.md`
- Live design tokens, accessibility, and active component inventory → `docs/design-system.md`
- Live v2 contract docs → `docs/product-spec.md`, `docs/architecture.md`, `docs/data-model.md`, `docs/api.md`, `docs/design-system.md`.

## Backend

- `backend/app/main.py` — app setup, `RIFFTRACE_DATA_DIR` / static bundle / token environment wiring, v2 router installation, request-size middleware, local security or dev CORS selection, static frontend serving.
- `backend/app/data_dir.py` — OS default data-directory resolution (`~/Library/Application Support/RiffTrace` on macOS, `%APPDATA%\RiffTrace` on Windows, `$XDG_DATA_HOME/rifftrace` on Linux).
- `backend/app/local_serving.py` — static SPA serving and fallback assets, bootstrap token injection, strict loopback Host/Origin and API token middleware, deterministic local-serving errors.
- `backend/app/launcher.py` — stdlib instance lock, static build/start/health/browser lifecycle, per-launch API token, and clean shutdown for `scripts/rifftrace`.
- `backend/app/api/practice_routes.py` — `/api/v2` project list/load/rename/delete, alignment update with revision conflict handling, Source Audio and Imported Tab replacement (`PUT /projects/{id}/source-audio`, `PUT /projects/{id}/tab`) requiring `expectedAnchorRevision` and confirmation (`CONFIRMATION_REQUIRED` / `ALIGNMENT_CONFLICT` on stale revision), normalized Source Audio bytes, MIDI preview/validation, Guitar Pro review/commit, atomic project create.
- `backend/app/models/practice.py` — v2 Practice Project, rational `Beat`/`Bpm`, Imported Tab/notation, ImportReport, Alignment, Manifest, and API response models.
- `backend/app/models/guitar_pro.py` — renderer-neutral browser Guitar Pro draft models, source formats, encodings, and draft validation.
- `backend/app/services/midi_import.py` — Standard MIDI type 0/1 parsing, channel/percussion handling, linear measures, tempo/meter maps, warnings and loss reporting.
- `backend/app/services/midi_mapping.py` — deterministic derived Positions, pitch-only preview, tuning/exclusion handling, commit validation.
- `backend/app/services/guitar_pro_import.py` — Guitar Pro report validation, repeat/alternate-ending unrolling and fallback, expansion limits, exact rational timeline/tempo/meter maps, notation preservation, and active-track/tuning validation.
- `backend/app/services/practice_limits.py` — configurable audio, request, measure/note, and JSON limits.
- `backend/app/api/health_routes.py` — `GET /api/health` returning `{status, ffmpeg, version}` with no transcription runtime status.
- `backend/app/models/shared.py` — retained shared strict models (`ApiModel`, `Tuning`, `TuningString`, `TimeSignature`, `Tempo`).
- `backend/app/models/health.py` — `GET /api/health` response model (`{status, ffmpeg, version}`).
- `backend/app/storage/practice.py` — staged atomic v2 bundle storage under `${RIFFTRACE_DATA_DIR}/projects/<id>/`, per-project locking around read/mutate/swap, staged bundle promotion for create and replace with `expectedAnchorRevision`/`updatedAt` re-check at promotion, rollback and orphaned-backup recovery, manifest SHA-256 verification, alignment save/revision conflict handling, legacy/invalid bundle skipping, newer-schema rejection.
- `backend/app/services/audio.py` — FFmpeg normalization/integrity checks and audio filename/MIME helpers.
- `backend/app/services/tunings.py` — built-in six-string tunings and Tuning model conversion.
- `backend/app/errors.py` — structured error envelope, status mapping, and v2/local-serving error codes.
- `backend/app/services/tempo.py`, `audio.py`, and `tunings.py` — retained generic tempo, FFmpeg/audio validation, and built-in tuning helpers.
- Legacy v1 backend modules (`api/routes.py`, `models/project.py`, `models/diagnostics.py`, `storage/projects.py`, analysis/transcription/quantization/export services) and `backend/scripts/` were deleted under ADR-0016. Do not reintroduce Basic Pitch or legacy routes; the v2 store must leave legacy project directories untouched and invisible and removed API routes return 404 without touching bundles.

## Frontend

- `.nvmrc` / `frontend/.nvmrc` — Node `24.23.0`; run `nvm use` before direct `pnpm` commands in non-interactive shells.
- `frontend/app/app.vue` — Practice Project shell; renders the adapted Library or the Studio Desk, initializes theme/library loading, and owns global dirty-leave/reset confirmations and the `beforeunload` guard.
- `frontend/app/stores/practice.ts` — v2 Library/project state, view/theme state, session-only Studio Inspector/Sync state, alignment candidate/draft dirty/save/conflict/reset/leave actions, project mutations, and shared status/view constants.
- `frontend/app/lib/practice-api.ts` — typed `/api/v2` HTTP wrappers (create, replace audio/tab, alignment, preview) and error parsing.
- `frontend/app/lib/local-api.ts` — reads the same-origin bootstrap API token and adds it only to same-origin API/audio fetches; no-op in dev/e2e and Node tests.
- `frontend/app/lib/practice-replacement.ts` — client mirror of tab replacement Sync Map preservation rules (measure grid, Written Tempo Map, anchor bounds).
- `frontend/app/lib/practice-schemas.ts` — Zod schemas/types mirroring the v2 document and preview contracts.
- `frontend/app/lib/practice-rational.ts` — exact reduced-rational arithmetic helpers used by Sync math and schemas.
- `frontend/app/lib/practice.ts` — audio/MIDI upload validation, limits copy, rational/position formatting, and Practice Project search helpers.
- `frontend/app/lib/practice-score.ts` — normalized Imported Tab to read-only AlphaTex serializer for the active track and unrolled measures.
- `frontend/app/lib/studio-timeline.ts` — shared Source Time/score selection, written-tempo integration/inversion, and provisional/single-anchor/multi-anchor mapping; see ADR-0013.
- `frontend/app/lib/sync-alignment.ts` — single-anchor pinning/snapping, offset and Tempo Scale nudges, candidate validation, derived performed BPM, and non-blocking warnings.
- `frontend/app/lib/guitar-pro-import.ts` — browser-only Guitar Pro 3–8 parser using pinned alphaTab 1.9.0 `ScoreLoader`, format/encoding detection, decoding-buffer caps, string/tuning conversion, notation/loss extraction, and neutral draft construction.
- `frontend/app/lib/constants.ts` — shared API error codes, HTTP status constants, theme constants, and the Studio Inspector dock query.
- `frontend/app/lib/tunings.ts` — built-in tuning display definitions.
- `frontend/app/lib/format.ts` — shared duration, timestamp, pitch, tempo, and decimal formatting helpers.
- `frontend/app/lib/schemas.ts` — shared tuning and error-envelope schemas/types.
- `frontend/app/lib/project.ts` — shared project title validation.
- `frontend/app/lib/api.ts` — shared `ApiRequestError` and `formatApiError` helpers.
- `frontend/app/components/` — active component files. The canonical implemented/planned inventory is `docs/design-system.md` §7; `RenameProjectDialog.vue` and `DeleteProjectDialog.vue` show the Reka UI dialog patterns.
- `frontend/app/components/base/` — reusable base primitives live here; compose these instead of hand-rolling inputs, buttons, or labels. See `docs/design-system.md` §7–§8 for the inventory, accessibility baseline, and enforced lint rules.
- `frontend/app/composables/` — `useActionError`, `useApiErrorMeta`, and `useDialogFocusReturn` for mutation error banners, API error formatting, and returning focus to dialog openers.
- `frontend/app/assets/css/main.css` — semantic Field Desk tokens, light/dark theme blocks, base control/dialog/feedback utilities, focus and reduced-motion rules.
- `frontend/nuxt.config.ts` — Nuxt SPA config and pre-paint theme boot script (saved light/dark wins; light fallback) with matching `color-scheme` metadata.
- `frontend/app/lib/practice-transport.ts` — Web Audio practice transport state machine, audible Source Time reporting, native/fallback Loop Region wrap with one-time Pre-roll, and engine boundary.
- `frontend/app/lib/practice-loop.ts` and `frontend/app/lib/loop-source-time.ts` — session-only Loop Region and Pre-roll bounds, 1/960 UI snap to exact rational Beats, Sync Map resolution and validation, non-blocking notices, loop play/pause/wrap rules, and shared minimum-span/wrap source-time helpers.
- `frontend/app/lib/audio/` — normalized mono 16-bit WAV PCM decoding and waveform peaks (`pcm-wav.ts`), the `signalsmith-stretch@1.3.2` engine with source gain `0.85` (`signalsmith-engine.ts`), audible report normalization (`stretch-time-tracker.ts`), the single-pending-segment `SafeStretchScheduler` (#79), the session-only three-band Pocket EQ chain (`pocket-eq.ts`) inserted after stretch and before source gain in `signalsmith-engine.ts`, `soundtouch-engine.ts`, and `media-element-engine.ts`, and compatibility fallback selection (`compatibility-engine.ts`).
- `frontend/public/worklets/safety-limiter.js` — lookahead safety limiter worklet after source gain (`0.98` ceiling, `5 ms` lookahead, `20 ms` release).
- Legacy v1 editor stores, libs, and components were removed under ADR-0016; the retained frontend surface is the Practice Library and Studio Desk above.

## Tests and fixtures

- `backend/tests/test_practice_api.py` — v2 API/bundle contract tests: preview/mapping/tuning/exclusions, MIDI type 0/1 and rejection/loss rules, atomic lifecycle, manifest hashes, limits, audio validation, alignment validation/revision conflicts/round-trip, legacy preservation, newer-schema rejection, path safety, and storage failure.
- `backend/tests/test_guitar_pro_import.py` — Guitar Pro draft/preview/commit/reopen contracts: unrolling, alternate endings/fallback, pickup/mid-measure tempo, active tracks, encoding overrides, notation/losses, limits, report binding, snapshot bytes, and failed commit leaving Library unchanged.
- `backend/tests/test_practice_replace.py` — `/api/v2` Source Audio and Imported Tab replacement contracts: required `expectedAnchorRevision` and stale/interleaved-revision conflicts, confirmation/hash/report/tuning/exclusion/limits validation, preserved vs reset alignment, snapshot extension cleanup, staged-write/promotion/rollback atomicity and interrupted-backup recovery, legacy/newer-schema protection, and reopen.
- `backend/tests/test_health.py` — exact health payload without transcription runtime fields.
- `backend/tests/test_audio.py`, `test_tempo.py`, `test_tunings.py` — retained generic helper seams.
- `backend/tests/test_fixtures.py` — four CC0 guitar WAV format and attribution checks, and absence of the retired accuracy manifest.
- `backend/tests/conftest.py` — temp data-root/client fixtures and WAV builders.
- `backend/tests/test_local_serving.py` — static bundle serving, bootstrap token injection/leak guards, deterministic auth/Host/Origin/asset error responses, and dev CORS opt-out.
- `backend/tests/test_launcher.py` — launcher lock/URL validation, static build environment, real `scripts/rifftrace` startup, token health check, second-launch reuse, and interrupt/stale-lock cleanup.
- `frontend/tests/unit/practice.test.ts` — v2 upload validation, rational/measure/position formatting, and search helpers.
- `frontend/tests/unit/guitar-pro-import.test.ts` — browser GP3–GP8 parsing, format/encoding detection, repeat metadata, tuning/string conversion, notation/loss reporting, decoding caps, and fixture coverage.
- `frontend/tests/unit/practice-score.test.ts` — normalized Imported Tab to read-only AlphaTex serialization, active-track selection, unrolled measures, tuning, timing, and notation effects.
- `frontend/tests/unit/studio-timeline.test.ts` — written-tempo integration, Source Time/score inversion, clamping, provisional/single-anchor/multi-anchor alignment, and shared selection formatting.
- `frontend/tests/unit/sync-alignment.test.ts` — rational arithmetic, pinning/snapping, offset/Tempo Scale nudges, validation, performed BPM/warnings, and revision transitions.
- `frontend/tests/unit/practice-replacement.test.ts` — client preview of whether Imported Tab replacement preserves or resets alignment from measure grid, Written Tempo Map, and anchor bounds.
- `frontend/tests/unit/practice-store.test.ts` — alignment draft/dirty/save/conflict/reset, leave confirmation, session restoration, and replacement state/dirty guard state.
- `frontend/tests/unit/practice-loop.test.ts` and `frontend/tests/unit/practice-loop-store.test.ts` — Loop Region/Pre-roll pure bounds, 1/960 snap, Sync Map clamping, start/entry/wrap rules, invalid-region revalidation, and session store defaults/isolation.
- `frontend/tests/fixtures/guitar-pro/` — curated GP3/GP4/GP5/GPX/GP7/GP8 fixtures plus `README.md`, generation scripts, and exact regeneration commands; `practice-journey-audio.wav` and `practice-journey-gp8.gp` are the ~20 s offset/tempo-mismatch pair for the Slice 1 acceptance journey.
- `frontend/tests/unit/local-api.test.ts` — same-origin token header behavior and original fetch-call preservation without a bootstrap token.
- `frontend/tests/unit/` — shared format/tuning helpers and the remaining retained engine, transport, and store tests.
- `frontend/tests/unit/stretch-time-tracker.test.ts` and `frontend/tests/unit/signalsmith-engine.test.ts` — worklet report normalization, stale rejection, latency-corrected Source Time, and setup cleanup.
- `frontend/tests/unit/pocket-eq.test.ts` — Pocket EQ parameter validation/ranges/steps, filter node semantics and stage routing/bypass, defaults, and session-only store state.
- `frontend/tests/e2e/support.ts` — shared Playwright backend lifecycle and UI/import/readout helpers; its exports are the canonical helper list (`rg '^export' frontend/tests/e2e/support.ts`). Specs import these rather than copying setup.
- `frontend/tests/e2e/practice-projects.spec.ts` — Library create/preview/commit, reopen, rename, delete, cancel-without-partial, MIDI unmapped-note exclusion, and Guitar Pro review/commit/fallback/encoding/cap-failure coverage.
- `frontend/tests/e2e/field-desk.spec.ts` — Field Desk theme default/persistence, pre-paint theme and `color-scheme`, tokens/typography, visible focus on paper and hardware surfaces, Library layout/row inversion/ambient motion/responsive behavior, Studio Desk Command Bar/Source Audio strip/Score Surface layout, hardware Transport/Inspector surfaces and popovers, Inspector wide collapse/narrow drawer/focus return, reduction of non-essential motion for reduced-motion and motion-off, Replace Source Audio/Tab and dirty-Sync-Map dialog surfaces in both themes, tablature width fill/scroll/cursor, narrow-width overflow, and absence of preview-only chrome.
- `frontend/tests/e2e/studio-desk.spec.ts` — Studio Desk score/Source Time selection, Inspector drawer, transport playback, Playback Speed, compatibility, and unavailable-audio coverage.
- `frontend/tests/e2e/studio-sync.spec.ts` — Sync-map pinning/nudging, dirty leave, save/conflict recovery, reset, and reopen restoration coverage.
- `frontend/tests/e2e/studio-loop.spec.ts` — Loop popover Measure/Free modes, waveform/score loop handles, one-time Pre-roll and repeated wraps, pause/resume, speed invariance, single-open popovers, alignment re-resolution, and session-only reopen defaults coverage.
- `frontend/tests/e2e/studio-eq.spec.ts` — Pocket EQ popover controls, keyboard/accessibility behaviour, bypass/reset, single-open transport popovers, session-only project isolation, and reopen/project-switch defaults coverage.
- `frontend/tests/e2e/practice-replace.spec.ts` — Source Audio replacement reset/confirmation/cancel/reopen, MIDI Imported Tab replacement preserved vs reset alignment/reopen, dirty alignment guard, and Guitar Pro replacement encoding/track/warnings review coverage.
- `frontend/tests/e2e/slice-one-acceptance.spec.ts` — full Slice 1 journey against the checked-in guitar pair (warnings/active track, anchor alignment, Pre-roll loop, live speed changes, Pocket EQ, save/reopen) plus responsive/theme/accessibility and deferred-surface audit.
- `frontend/playwright.prod.config.ts` and `frontend/tests/e2e-prod/prod-smoke.spec.ts` — no-dev-server production smoke against the launcher's token-guarded same-origin app.
- `scripts/check-prod` — static build plus launcher/Playwright production smoke; invoked after the dev E2E suite by `scripts/check-e2e` while `scripts/check` stays browser-free.
- Legacy v1 backend tests and e2e specs were deleted under ADR-0016; `test_practice_api.py` covers removed-v1-route 404s leaving legacy bundles untouched.

## Change-area pointers

- **MIDI import / Mapping**: start with ADR-0011 and `backend/app/services/midi_import.py` → `midi_mapping.py` → `api/practice_routes.py` → `models/practice.py`; tests in `backend/tests/test_practice_api.py`. Preview responses expose a flat `mapping.notes` list and top-level `importReport`.
- **Guitar Pro import / alphaTab**: browser parsing starts in `frontend/app/lib/guitar-pro-import.ts`, which uses pinned `@coderline/alphatab` 1.9.0 (`ScoreLoader`); its packed model/parser source is in `frontend/node_modules/@coderline/alphatab/dist/alphaTab.d.ts` and `dist/alphaTab.core.mjs`. The neutral draft contract is `backend/app/models/guitar_pro.py`, then `services/guitar_pro_import.py` → `/api/v2/guitar-pro/preview` → `/api/v2/projects` in `api/practice_routes.py`. Fixtures, generators, regeneration commands, and alphaTab export caveats are in `frontend/tests/fixtures/guitar-pro/README.md`; tests are `backend/tests/test_guitar_pro_import.py` and `frontend/tests/unit/guitar-pro-import.test.ts`.
- **Bundle storage / schema**: start with `backend/app/storage/practice.py`, `models/practice.py`, and `services/practice_limits.py`; check `project.json`, `source.wav`, `tab-source.<ext>`, and manifest verification. Legacy v1 directories must remain untouched.
- **Library / Studio Desk UI**: start with `frontend/app/stores/practice.ts`, `lib/practice-api.ts`, `lib/practice-schemas.ts`, `lib/practice-rational.ts`, `lib/sync-alignment.ts`, `lib/guitar-pro-import.ts`, `lib/practice-score.ts`, `lib/studio-timeline.ts`, `lib/practice-transport.ts`, `lib/audio/{pcm-wav,pocket-eq,safe-stretch-scheduler,signalsmith-engine,soundtouch-engine,media-element-engine,compatibility-engine,stretch-time-tracker}.ts`, and the component inventory in `docs/design-system.md` §7 (including `StudioPocketEqControls.vue`); limiter worklet in `frontend/public/worklets/safety-limiter.js`; timing contract in `docs/agents/signalsmith-timing.md`; e2e in `frontend/tests/e2e/{practice-projects,studio-desk,studio-sync,studio-loop,studio-eq,slice-one-acceptance,field-desk}.spec.ts`.
- **Local delivery / launcher**: contract in `docs/adr/0015-local-browser-delivery-and-python-backend.md`; entry point `scripts/rifftrace` → `backend/app/launcher.py` → `scripts/check-prod` → `frontend/playwright.prod.config.ts`; static/token/Host/Origin handling lives in `backend/app/local_serving.py`; token-aware browser fetches start in `frontend/app/lib/local-api.ts`.
- **Design contract**: update `docs/design-system.md` §5/§6/§7/§10 and run `./scripts/check-design-contract` when adding or retiring components or changing base controls, tokens, palette values, or contrast roles.
