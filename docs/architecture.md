# RiffTrace Architecture

## 1. System overview

```text
Browser (Nuxt 4 SPA)
  ├─ Pinia editor/project stores, Zod schemas
  ├─ wavesurfer.js 8 (waveform, source audio, regions)
  ├─ alphaTab 1.9 (tablature rendering, cursor, synth playback, GP7/PDF export)
  └─ Reka UI + Tailwind v4 design tokens
        │ REST /api (JSON + multipart)
        ▼
FastAPI backend (Python 3.11, uv)
  ├─ Audio normalization (FFmpeg 9.1)
  ├─ Tempo/beat detection (librosa 0.11.0)
  ├─ Transcription (basic-pitch 0.4.0)
  ├─ Quantization + fretboard solver
  ├─ Exporters: MIDI (mido), MusicXML, ASCII tab, project JSON
  └─ Local JSON store: backend/data/projects/<uuid>/
```

## 2. Repository layout

```text
/
├── AGENTS.md
├── GLOSSARY.md
├── README.md
├── docs/
│   ├── agents/
│   ├── adr/
│   ├── product-spec.md
│   ├── architecture.md
│   ├── api.md
│   └── data-model.md
├── frontend/                 # Nuxt 4 SPA (created in Stage 3)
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
| Node | `24.23.0` via nvm | Already installed; satisfies Nuxt 4.7.1 engine `>=24.15.0` |
| Nuxt | `4.7.1` | Pinned; SPA mode (`ssr: false`) |
| Vue | `3.5.x` | Bundled with Nuxt |
| TypeScript | strict mode | |
| Pinia | `4.1.0` | Editor/project/transport state |
| Zod | `4.6.7` | API response/request validation |
| Tailwind CSS | `4.3.5` | Utility styling + custom token layer |
| Reka UI | `2.12.0` | Headless accessible primitives |
| wavesurfer.js | `8.1.2` | BSD-3-Clause; waveform, playback, regions |
| alphaTab | `1.9.0` | MPL-2.0; tab render, cursor, synth, exports |

### Backend

| Package / tool | Version | Notes |
|---|---|---|
| Python | `3.11.x` (`>=3.11,<3.12`) | Managed by `uv`; `uv` must be installed |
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

On Darwin, `basic-pitch==0.4.0` installs `coremltools` (not TensorFlow/ONNX), so Basic Pitch selects its CoreML `nmp.mlpackage` model. The early spike verified `predict` on a short WAV with these pins; see [spike report](research/basic-pitch-python311-spike.md).

## 4. Frontend architecture

- **SPA mode**: Nuxt with `ssr: false`; all audio/SVG/browser APIs run client-side only.
- **State**: Pinia stores for project data, editor selection/note editing, and transport state; API access through a typed `$fetch` client validated with Zod.
- **Waveform**: a `<WaveformPlayer>` wrapper around wavesurfer.js with the Regions plugin; emits time and region selection events.
- **Tablature**: alphaTab `AlphaTabApi` instantiated from a project → alphaTex conversion; held in `shallowRef` to avoid Vue proxy overhead. Note/tuning edits update project state, regenerate alphaTex, and re-render; cursor follows the shared transport.
- **Inspector**: note list/properties panel for pitch, timing, position lock, add/delete, flags, and confidence; notes are edited through the API and project state is refreshed.
- **Transport**: shared play/pause/seek state; source audio (wavesurfer) and tab synth (alphaTab) can be muted independently and stay aligned in time. Beat time maps to seconds via tempo.
- **Design system**: Tailwind v4 + CSS custom property tokens, Reka UI primitives, components documented in `docs/design-system.md` during Stage 3.
- **Exports**: PDF via alphaTab print rendering (`AlphaTabApi.print()`); Guitar Pro 7 via `alphaTab.exporter.Gp7Exporter`. Server-side exports are downloaded from the API.

## 5. Backend architecture

Suggested module layout:

```text
backend/app/
├── main.py                 # FastAPI app, CORS, router mounting
├── api/                    # Route handlers
├── models/                 # Pydantic domain + API models
├── services/
│   ├── audio.py            # FFmpeg normalize/probe
│   ├── tempo.py            # librosa tempo/beat detection
│   ├── transcription.py    # basic-pitch adapter -> NoteEvent list
│   ├── quantization.py     # beat conversion + grid snapping
│   ├── fretboard.py        # candidate generation + position assignment
│   └── export/             # MIDI, MusicXML, ASCII, project JSON
└── storage/                # atomic JSON project store
```

### Audio → tab pipeline

1. **Validate** upload type/size (<=60s, <=25MB).
2. **Normalize** with FFmpeg to mono 44.1 kHz WAV in the project directory.
3. **Detect tempo** with librosa; user can override BPM/time signature.
4. **Transcribe** with Basic Pitch; convert note events to notes with confidence, de-duplicate same-pitch overlaps, cap at 6 simultaneous notes by confidence.
5. **Quantize** onsets/durations from seconds to beats and snap to the configured grid when enabled.
6. **Assign positions** using the deterministic fretboard solver over the project tuning.
7. **Build measures** from time signature and note beats.
8. **Persist** `project.json` atomically.

CPU-bound work runs in a worker thread so FastAPI's event loop stays responsive. For MVP uploads (<=60s), analysis runs synchronously within the create/analyze request.

### Local storage layout

```text
backend/data/projects/<projectId>/
├── project.json       # Project document (schema in docs/data-model.md)
└── source.wav         # Normalized mono 44.1 kHz source audio
```

Project JSON is written to a temp file then renamed atomically.

## 6. Error handling and validation

- FastAPI/Pydantic validates request bodies; audio validation checks duration/size/content.
- Errors use a consistent JSON envelope (see `docs/api.md`).
- Frontend displays actionable messages for upload, analysis, export, and network errors; unsaved/editing conflicts are not applicable for single-user local mode.

## 7. Testing strategy (Stage 4)

- **Backend (pytest)**: fixture audio normalized and transcribed; quantization unit tests; fretboard solver tests (open string preference, chord span, out-of-range, string overlap, locks); tuning switch invariants; export validation with mido/XML parsers; API route tests with temporary data directory.
- **Frontend (Vitest + Playwright or equivalent)**: Zod schema tests, store unit tests, editor smoke tests with mocked API, playback/seek integration in supported browsers.
- **Stage 3 prototype**: mock data only; no backend or real audio pipeline required.

## 8. Risks and constraints

- **Basic Pitch on Apple Silicon + Python 3.11 (resolved by spike)**: Verified 2026-12-16 with `uv 0.13.16`, Python `3.11.18`, and the pinned dependencies; Basic Pitch selects CoreML (CPU-only) and `predict` succeeds on a short WAV. Include `setuptools<81` in `backend/pyproject.toml` because `resampy==0.4.2` imports `pkg_resources`; Python 3.10 fallback is not required. CoreML's `predict` prints per-window diagnostics to stdout, and `coremltools` warns about scikit-learn's conversion API (inference unaffected) — see [spike report](research/basic-pitch-python311-spike.md).
- **Dependency drift**: keep `numpy`, `scipy`, and `librosa` pinned; latest releases require Python 3.12/3.13.
- **alphaTab license**: MPL-2.0; use as an unmodified dependency and keep modifications to alphaTab files separate if ever needed.
- **PDF export**: `AlphaTabApi.print()` relies on browser print-to-PDF; research ticket validates whether a direct PDF file generator is needed.
- **Guitar Pro 7 export**: `Gp7Exporter` support for custom tunings and all score fields must be verified by the research ticket.
