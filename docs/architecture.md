# RiffTrace Architecture

Status: finalized for Stage 4 MVP implementation after issue #9 (planning package complete). See `docs/product-spec.md`, `docs/data-model.md`, `docs/api.md`, and `docs/adr/`.

## 1. System overview

```text
Browser (Nuxt 4 SPA)
  ├─ Pinia stores: projects, editor/selection, session Undo/Redo, transport
  ├─ Zod schemas mirroring Pydantic contracts
  ├─ wavesurfer.js 8 (mirrored source audio, waveform, session loop-region selection)
  ├─ alphaTab 1.9 (single-voice tie-split tablature render, cursor, synth master clock, GP7/PDF)
  └─ Reka UI + Tailwind v4 design tokens
        │ REST /api (JSON + multipart, validated PUT restore)
        ▼
FastAPI backend (Python 3.11, uv)
  ├─ Audio normalization (FFmpeg 9.1 -> PCM s16le mono 44.1 kHz WAV)
  ├─ Tempo/beat detection (librosa 0.11.0)
  ├─ Transcription (basic-pitch 0.4.0)
  ├─ Quantization + deterministic fretboard solver + review/flag derivation
  ├─ Single-voice tie-split notation projection
  ├─ Exporters: MIDI (mido), MusicXML 4.0, ASCII tab, Project JSON
  └─ Local JSON store: backend/data/projects/<uuid>/
```

## 2. Repository layout

```text
/
├── AGENTS.md
├── GLOSSARY.md
├── PRODUCT.md                # historical seed; live spec is docs/product-spec.md
├── DESIGN.md                 # historical seed; live contract is docs/design-system.md
├── README.md
├── docs/
│   ├── agents/
│   ├── adr/
│   ├── research/
│   ├── product-spec.md
│   ├── architecture.md
│   ├── api.md
│   ├── data-model.md
│   ├── design-system.md
│   ├── prototype-notes.md
│   └── assets/prototype/
├── frontend/                 # Nuxt 4 SPA (Stage 3 prototype exists; Stage 4 production work)
│   ├── .nvmrc                # 24.23.0
│   ├── app/
│   ├── public/
│   └── package.json
└── backend/                  # FastAPI service (created in Stage 4)
    ├── .python-version       # 3.11
    ├── pyproject.toml
    ├── uv.lock
    └── data/projects/
```

## 3. Confirmed stack and versions

### Frontend

| Package / tool | Version | Notes |
|---|---|---|
| Node | `24.23.0` via nvm | Satisfies Nuxt 4.7.1 engine `>=24.15.0` |
| Nuxt | `4.7.1` | Pinned; SPA mode (`ssr: false`) |
| Vue | `3.5.x` | Bundled with Nuxt |
| TypeScript | strict mode | |
| Pinia | `4.1.0` | Editor/project/transport state |
| Zod | `4.6.7` | API response/request validation |
| Tailwind CSS | `4.3.5` | Utility styling + custom token layer |
| Reka UI | `2.12.0` | Headless accessible primitives |
| wavesurfer.js | `8.1.2` | BSD-3-Clause; waveform, source playback, regions |
| alphaTab | `1.9.0` | MPL-2.0; tab render, cursor, synth, exports |
| lucide-vue-next | `1.0.0` | Icons through the shared `Icon` wrapper |

### Backend

| Package / tool | Version | Notes |
|---|---|---|
| Python | `3.11.x` (`>=3.11,<3.12`) | Managed by `uv` |
| uv | current stable | Lockfile-managed dependencies |
| FastAPI | `0.168.1` | Requires Python `>=3.11` |
| Uvicorn | `0.57.0` | Requires Python `>=3.11` |
| Pydantic | `2.14.4` | API/data schemas |
| basic-pitch | `0.4.0` | Verified on Python 3.11.18 Apple Silicon using CoreML (`nmp.mlpackage`, CPU-only); no TensorFlow/ONNX/TFLite installed |
| librosa | `0.11.0` | Latest 1.1.0 requires Python `>=3.13`, so pinned |
| scipy | `1.15.3` | Latest 1.18.1 requires Python `>=3.12`, so pinned |
| numpy | `1.26.4` | Keeps TF `<2.15.1` and Basic Pitch constraints satisfied |
| mido | `1.3.3` | Standard MIDI File read/write |
| FFmpeg | `9.1` | System dependency for decode/normalize |
| setuptools | `<81` (`80.10.2` verified) | Required at runtime because `resampy==0.4.2` imports `pkg_resources`; uv venvs do not seed it |

On Darwin, `basic-pitch==0.4.0` installs `coremltools` (not TensorFlow/ONNX), so Basic Pitch selects its CoreML `nmp.mlpackage` model. The Stage 0 spike verified `predict` on a short WAV; see [spike report](research/basic-pitch-python311-spike.md).

## 4. Frontend architecture

- **SPA mode**: Nuxt with `ssr: false`; all audio/SVG/browser APIs run client-side only.
- **State**: Pinia stores for project data, editor selection/note editing, session Undo/Redo snapshots, and transport state. API access uses a typed `$fetch` client validated with Zod; backend Pydantic shapes are canonical.
- **Editor chrome / Command Bar**: at `≥1280px` a single 48px Command Bar holds project title, transport, tempo, time signature, quantization menu, compact tuning picker, and export; at `1024–1279px` musical controls wrap to a second row (about 85px total). Brand wordmark hides at `1280–1359px`; full FlagSummary is shown in the bar only at `≥1536px` while the Inspector carries flag detail at desktop widths. A collapsible **Analysis settings** panel sits below the score. Below `1024px`, the Command Bar keeps identity/export/utilities and the editor falls back to the validated transport strip + collapsible below-score **Analysis settings** panel. The duplicate project metadata header is omitted at desktop Command Bar layout; project metadata is available through title tooltip and Inspector.
- **Waveform**: `WaveformPlayer` wraps wavesurfer.js with a session-only loop-region overlay and keyboard-operable start/end handles; supports click/drag seek and loop-region selection without persisting loop state. Source audio streams from `GET /api/projects/{id}/audio` with range requests.
- **Tablature**: alphaTab `AlphaTabApi` instantiated from Project JSON → deterministic single-voice tie-split alphaTex generated by a computed projection and applied with `api.tex(tex)`. Notes with `position: null` are omitted with a visible warning stating how many were omitted, but remain in the Note List/Inspector. Re-renders pause/debounce edits while playing and restore position via `api.timePosition` after `scoreLoaded`.
- **Inspector**: note list/properties panel for pitch, timing, velocity, position `(string, fret)`, canonical `position.locked`, add/delete, flags, confidence, `reviewStatus`, and `editedByUser`. **Confirm note** sets `reviewStatus: "confirmed"` and suppresses `low-confidence` without editing content. Edits go through the API and refresh project state.
- **Transport / playback sync**: alphaTab synthesized playback (`PlayerMode.EnabledSynthesizer`) is the single master clock. wavesurfer.js mirrors play/pause/seek/time at `1×` (no time-stretch) with drift correction when wavesurfer diverges from alphaTab time by about `80ms`; each audio source has independent mute. Seeking from waveform or score updates `api.timePosition`; alphaTab's cursor/playhead events drive UI state. A loop region is session-only and applied to alphaTab `playbackRange`/`isLooping`; it is not stored in Project JSON. See ADR-0006.
- **Session Undo/Redo**: bounded in-memory snapshot stack (cleared on reload/project switch; not persisted in Project JSON/localStorage). Restoring a snapshot sends the full validated Project via `PUT /api/projects/{id}`; coalesce rapid edits and restore selection/loop/playhead UI state as appropriate.
- **Design system**: WCAG 2.2 AA, dark default + light through `data-theme`, semantic tokens, flags always icon + label + color, shared `Icon` wrapper (16/20/24px) in production.
- **Exports (client)**: PDF via `AlphaTabApi.print()` ("Print / Save as PDF", direct click, handle popup block/failure); Guitar Pro 7 via `new alphaTab.exporter.Gp7Exporter().export(score, settings)` on the same generated Score. Both use the single-voice tie-split projection and omit `position: null` with a visible warning. Server exports are downloaded from the API.

## 5. Backend architecture

Suggested module layout:

```text
backend/app/
├── main.py                 # FastAPI app, CORS, router mounting
├── api/                    # Route handlers
├── models/                 # Pydantic domain + API models
├── services/
│   ├── audio.py            # FFmpeg normalize/probe -> PCM s16le mono 44.1 kHz WAV
│   ├── tempo.py            # librosa tempo/beat detection
│   ├── transcription.py    # basic-pitch adapter -> NoteEvent list
│   ├── quantization.py     # beat conversion, snapping semantics, measure derivation
│   ├── fretboard.py        # deterministic solver, flags, review metadata derivation
│   ├── projection.py       # single-voice tie-split notation projection + 1/16 rounding
│   └── export/             # MIDI, MusicXML 4.0, ASCII, Project JSON
└── storage/                # atomic JSON project store
```

### Audio → tab pipeline

1. **Validate** upload type/size (`<=25MB`, `<=60s`) and decode check; return exact error codes (`400 INVALID_AUDIO`, `413 AUDIO_TOO_LARGE`, `413 AUDIO_TOO_LONG`).
2. **Normalize** with FFmpeg to PCM signed 16-bit little-endian, mono, 44.1 kHz `source.wav` in the project directory.
3. **Detect tempo** with librosa; user can override BPM/time signature via `PATCH`.
4. **Transcribe** with Basic Pitch using canonical analysis settings (`onsetThreshold`, `frameThreshold`, `minimumNoteLengthMs`, `lowConfidenceThreshold`, `modelVersion`); convert note events to notes with confidence, de-duplicate same-pitch overlaps, cap at 6 simultaneous notes by confidence; initialize `reviewStatus: "unreviewed"`, `editedByUser: false`.
5. **Quantize** onsets/durations from seconds to beats and snap to the configured grid when enabled (`1/8` = 0.5 beat, `1/16` = 0.25 beat; quarter-note beats).
6. **Assign positions** using the deterministic fretboard solver (`(overlapCount, fret, handSpan, string)` cost; locked notes pre-assigned; later conflicting note gets `string-overlap`; unplayable notes `position: null` + `out-of-range`).
7. **Build measures** as full bars from beat `0`: duration `numerator * 4 / denominator`, count `max(1, ceil(lastNoteEnd / measureBeats))`, `index` from `0`.
8. **Persist** `project.json` atomically. `POST /analyze` performs the full re-run on a copy and only atomically swaps on success; failure returns `500 ANALYSIS_FAILED` with the previous state intact.

CPU-bound work runs in a worker thread so FastAPI's event loop stays responsive. For MVP uploads (`<=60s`), analysis runs synchronously within the create/analyze request.

### Local storage layout

```text
backend/data/projects/<projectId>/
├── project.json       # Project document (schema in docs/data-model.md)
└── source.wav         # Normalized PCM s16le mono 44.1 kHz source audio
```

Project JSON is written to a temp file then renamed atomically.

## 6. Error handling and validation

- FastAPI/Pydantic validates request bodies; domain validation (title, tuning, positions, timing, quantization, analysis thresholds) returns `422 VALIDATION_ERROR` with field details.
- Audio validation returns `400 INVALID_AUDIO`, `413 AUDIO_TOO_LARGE`, `413 AUDIO_TOO_LONG`; missing projects/notes return `404 PROJECT_NOT_FOUND` / `NOTE_NOT_FOUND`; analysis failures return `500 ANALYSIS_FAILED` with atomic rollback.
- Errors use a consistent JSON envelope (see `docs/api.md`).
- Frontend displays actionable messages for upload, analysis, export, print-popup-blocked, and network errors. Single-user local mode has no auth or multi-user conflict handling.

## 7. Testing strategy (Stage 4)

- **Backend (pytest)**: fixture audio normalized and transcribed; canonical analysis threshold validation; quantization unit tests (`PATCH` no-move vs `POST /quantize` snap, minimum one-step, fractional beat preservation); deterministic fretboard solver tests (cost tuple ordering, open-string/lower-fret preference, hand span, out-of-range, string overlap ownership, locks, tuning switch invariants); measure count formula; review metadata (`Confirm note`, low-confidence suppression, reset on re-analysis); `PUT` full-project restore; analyze failure atomic rollback; export validation with mido/XML parsers and single-voice tie-split fixture matrix (custom tunings, chords, ties, out-of-range notes); API route tests with temporary data directory and exact error codes.
- **Frontend (Vitest + Playwright or equivalent)**: Zod schema tests including `reviewStatus`/`editedByUser` and canonical `position.locked`; store unit tests (session Undo/Redo, coalescing, project switch/reload clears); solver/quantization mirrored tests; Command Bar responsive layout checks at 1280/1024/390; alphaTab rendering and single-voice tie-split projection; playback transport integration (alphaTab master clock, wavesurfer mirror/drift ~80ms, independent mute, session loop); PDF print popup flow cross-browser manual checklist and GP7 export round-trip.
- **Stage 3 prototype**: throwaway validated mock UI; no backend or real audio pipeline. Its mock schema/placeholder analysis controls are not the production contract.

## 8. Risks and constraints

- **Basic Pitch on Apple Silicon + Python 3.11 (resolved by spike)**: Verified 2026-12-16 with `uv 0.13.16`, Python `3.11.18`, and pinned dependencies; Basic Pitch selects CoreML (CPU-only) and `predict` succeeds on a short WAV. Include `setuptools<81` in `backend/pyproject.toml` because `resampy==0.4.2` imports `pkg_resources`; Python 3.10 fallback not required. CoreML's `predict` prints per-window diagnostics to stdout, and `coremltools` warns about scikit-learn's conversion API (inference unaffected) — see [spike report](research/basic-pitch-python311-spike.md).
- **Dependency drift**: keep `numpy`, `scipy`, and `librosa` pinned; latest releases require Python 3.12/3.13.
- **alphaTab license**: MPL-2.0; use as an unmodified dependency and keep modifications to alphaTab files separate if ever needed.
- **PDF export (bounded risk)**: `AlphaTabApi.print()` uses a popup plus browser print-to-PDF; no PDF-bytes API exists in alphaTab 1.9.0. Trigger from a user click, handle popup blockers, and manually test print pagination/Save as PDF across Chromium, Firefox, and Safari in Stage 4. A one-click `.pdf` generator remains deferred.
- **Guitar Pro 7 export (resolved research)**: `Gp7Exporter` round-trips custom tunings, notes, measures, ties, tempo/meter; single-voice tie-split projection avoids the GPIF 4-voice ceiling. Omit `position: null` notes with a warning.
- **Source audio 1× / no time-stretch**: manual BPM changes update synth playback/cursor mapping but do not time-stretch wavesurfer source audio; mirrored playback uses ~80ms drift correction. This is an accepted MVP trade-off (ADR-0006).
- **BASS/other instruments, triplets, multi-user/auth**: out of scope for MVP.
