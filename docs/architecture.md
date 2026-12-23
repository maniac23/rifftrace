# RiffTrace Architecture

Status: live v2 Practice architecture. Automatic transcription and legacy v1 backend/editor architecture were retired by [ADR-0016](adr/0016-retire-auto-transcription-and-legacy-projects.md); superseded ADRs remain decision records.

## System overview

RiffTrace is a single-user local application with two cooperating parts:

1. A **Nuxt 4 SPA** (Vue 3, TypeScript, Tailwind CSS v4, Reka UI, alphaTab, Signalsmith/SoundTouch/Web Audio) for Library and Studio Desk interaction, score rendering, waveform rendering, and the browser practice transport.
2. A **FastAPI/Python 3.11 backend** for audio normalization, MIDI/Guitar Pro import validation, atomic v2 bundle storage, `/api/v2` operations, health, security middleware, and static SPA serving.

The production path (`scripts/rifftrace` → `backend/app/launcher.py`) generates the static SPA, starts Uvicorn on `127.0.0.1` with an OS-assigned port, uses one app-managed data directory, injects a per-launch API token into the SPA bootstrap, and opens the browser. The same-origin backend serves assets and `/api`. The two-server dev/e2e setup uses a frontend dev server and an explicit `NUXT_PUBLIC_API_BASE` override.

Python owns parsing/validation, normalization, and persistence because those operations require deterministic server-side libraries and atomic bundle writes. Playback timing, time-stretching, looping, and Pocket EQ remain client-side against original Source Time; the backend never time-stretches production audio.

## Backend boundaries

Retained backend modules:

- `app/main.py` — app factory, middleware/security selection, error handlers, health and `/api/v2` routers, static fallback.
- `app/api/health_routes.py` — `GET /api/health` (`status`, `ffmpeg`, `version`); no transcription runtime status.
- `app/api/practice_routes.py` — all `/api/v2` endpoints: list/load/rename/delete, alignment save with revision checks, Range-capable audio streaming, Source Audio/tab replacement, MIDI preview/validation, Guitar Pro preview, atomic create.
- `app/models/practice.py` — Practice Project, rational timing, Imported Tab/notation, ImportReport, Alignment, Manifest, API response/preview models.
- `app/models/guitar_pro.py` — renderer-neutral GP3–GP8 draft contract and source encodings/formats.
- `app/models/shared.py` — shared `Tuning`, `TuningString`, `TimeSignature`, `Tempo`, and health models.
- `app/services/midi_import.py` and `midi_mapping.py` — MIDI parsing, channel/percusssion handling, tempo/meter maps, deterministic MIDI Mapping preview, exclusions, commit validation.
- `app/services/guitar_pro_import.py` — GP report validation, repeat unrolling/fallback, limits, notation preservation, active-track/tuning validation.
- `app/services/audio.py` — FFmpeg availability, filename/MIME helpers, integrity/duration checks, normalization to mono 44.1 kHz 16-bit PCM.
- `app/services/tempo.py` and `app/services/tunings.py` — retained generic tempo and tuning helpers.
- `app/services/practice_limits.py` — configurable upload, measure/note/track, JSON, and request limits.
- `app/storage/practice.py` — staged atomic v2 bundle store, locking, manifest verification, rollback/recovery, alignment/replacement conflict checks, legacy/newer-schema handling.
- `app/errors.py` — structured error envelope and status/code mapping.
- `app/local_serving.py` — strict loopback Host/Origin and API-token middleware, static SPA/assets with token injection, deterministic local-serving errors.
- `app/data_dir.py` and `app/launcher.py` — OS data directory, single-instance lock, token, health wait, lifecycle.

There are no Basic Pitch, Viterbi, quantization, note-editing, analysis-diagnostics, or legacy-export modules, routes, scripts, or dependencies.

## Request and data flow

### Create/import

1. Browser validates basic audio/tab selection and parses GP files with alphaTab into a neutral draft.
2. Browser calls `/api/v2/midi/preview` (or `/midi/validate`) or `/api/v2/guitar-pro/preview` for structured review data and report.
3. On confirmation, browser submits multipart `POST /api/v2/projects` with the previewed hash, review data, tuning/track choices, and `confirmed=true`.
4. Backend re-validates source and report, normalizes audio with FFmpeg, builds manifest hashes, and atomically promotes `project.json`, `source.wav`, and `tab-source.<ext>`.

### Load/edit/replace

- `GET /api/v2/projects` skips legacy/invalid directories; `GET /api/v2/projects/{id}` loads and verifies a v2 bundle.
- Alignment saves (`PUT`/`PATCH /alignment`) check `expectedAnchorRevision` under a project lock and write atomically.
- Replacements require `expectedAnchorRevision` and `confirmed=true`; commits re-check `updatedAt`/revision at promotion and rebuild the manifest. Tab replacement resets alignment only when grid/tempo/anchor compatibility cannot be preserved.
- Audio streams from `source.wav` with HTTP Range support and no store mutation.

### Storage

Each v2 project lives under `${RIFFTRACE_DATA_DIR}/projects/<id>/` with `project.json`, normalized `source.wav`, and `tab-source.<ext>`. Writes stage to a temporary directory, verify manifest hashes, lock per project, and promote/rollback safely. Unknown newer schema versions are rejected with `UNSUPPORTED_SCHEMA`. Legacy v1 directories are ignored and never mutated. Details: [data-model.md](data-model.md).

## Slice 2 planned architecture (not implemented)

These boundaries are planned and must not appear as shipped routes, controls, or modules until Slice 2 implementation.

- **Multi-anchor Sync Map**: extend the frontend Sync Map candidate/validation to place, move, nudge, and remove multiple manual anchors against exact score Beats and written score time; backend alignment validation lifts the Slice 1 single-anchor limit while keeping the same `Alignment` shape, strict ordering/bounds/positive-segment checks, revision conflict handling, and collapse-to-one Tempo Scale derivation per ADR-0013. No `schemaVersion` bump is required.
- **Automatic Anchor Proposals**: add the stateless `POST /api/v2/projects/{id}/alignment/proposals` route for user-triggered `bpm`, `beat-grid`, and coarse/windowed `dtw` analysis against original `source.wav`, the active Imported Tab, and the current Sync Map. Service code reuses backend tempo/onset feature helpers; DTW runs at coarse hop or windowed scope off the UI interaction path and never on drags. Responses are revision-tagged, session-only **Anchor Proposals** with heuristic confidence and warnings; nothing is written to the bundle. Frontend proposal state lives in the session store, is discarded on reload/alignment change/audio or tab replacement, and acceptance merges only chosen proposals into the manual candidate before the normal revision-checked alignment Save. Manual anchors remain authoritative and whole-map replacement requires explicit confirmation.
- **Planned UI**: `StudioSyncControls` gains multi-anchor editing, and `StudioSyncProposals` (planned) reviews suggested anchors and lets the user accept individuals, discard, or explicitly confirm replacing the manual map. Proposal and multi-anchor state never changes Source Time, playback, or verification semantics until saved.
- **Other Slice 2 work**: Tab Synth live follower and A/B Listening per ADR-0012, verification findings/acknowledgements per ADR-0014, and Practice Annotations per ADR-0011.

## Local serving and security

- Bind loopback only; validate loopback `Host` and same-origin `Origin`.
- Production launcher generates a per-launch token injected into the same-origin SPA bootstrap; every `/api` request requires the matching token header. Missing/invalid tokens return structured 401/403 errors.
- Request-size middleware enforces configured request bounds.
- Static fallback serves SPA routes and built assets; missing `/api` routes return `API_ROUTE_NOT_FOUND` without touching data. Missing assets return `ASSET_NOT_FOUND`, and a missing production build returns `FRONTEND_NOT_BUILT`.
- Dev/e2e mode uses explicit CORS/dev configuration without a production token.

## Frontend architecture

- `app.vue` owns Library vs Studio Desk view state, theme, library loading, and dirty-leave/reset confirmation plus `beforeunload`.
- `stores/practice.ts` holds library/project state, session Inspector/Sync/Loop/Speed/EQ transport state, dirty/save/conflict/reset behavior, and project mutations.
- `lib/practice-api.ts` and `lib/local-api.ts` implement typed `/api/v2` calls and same-origin token headers.
- `lib/practice-schemas.ts`, `practice-rational.ts`, `sync-alignment.ts`, `practice-replacement.ts`, and `practice-score.ts` mirror v2 validation, exact rational math, Sync Map behavior, replacement compatibility, and read-only AlphaTex score serialization.
- `lib/audio/` implements the source-time practice transport: Signalsmith default stretch engine, SoundTouch/media-element compatibility fallbacks, PCM WAV decoding, safe scheduler, stretch-time tracker, and Pocket EQ.
- Components follow the active inventory in [design-system.md](design-system.md). AlphaTab renders the read-only score and follows Source Time; nodes/DOM controls provide accessible equivalents.

## Verification architecture

- Backend tests cover v2 API/bundle contracts, MIDI/GP import, replacement/conflict behavior, legacy preservation/omission, unsupported schema, helper seams, security/static serving, and production launcher.
- Frontend unit tests cover rational/sync/loop/speed/EQ/audio timing/import helpers and stores.
- Playwright E2E covers Library, Studio Desk, Sync, Loop, Pocket EQ, replacement, and the full Slice 1 acceptance journey including accessibility, responsive/theme, and absence checks. Planned Slice 2 coverage adds multi-anchor Sync Map editing, Anchor Proposal accept/discard/no-persistence/never-auto-apply checks, A/B Listening, verification findings, annotations, and their accessibility/responsive absence checks.
- Checks: `./scripts/check` (design/e2e-helper contracts, backend lint/format/vulture/pytest, frontend lint/typecheck/unit), `./scripts/check-e2e` (dev E2E then production smoke), `./scripts/check-prod` (static build + launcher + production Playwright smoke).
