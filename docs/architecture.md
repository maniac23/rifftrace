# RiffTrace Architecture

Status: legacy v1 architecture retired by ADR-0016 (`docs/adr/0016-retire-auto-transcription-and-legacy-projects.md`); the practice architecture is locked in ADR-0011–0016 and `GLOSSARY.md`. Sections below describing the transcription pipeline, Viterbi solver, legacy editor, or unversioned `/api` v1 are historical and not live contracts; practice sections remain in force pending the implementation-spec rewrite. See `docs/product-spec.md`, `docs/data-model.md`, `docs/api.md`, and `docs/adr/`.

## 1. System overview

```text
Browser (Nuxt 4 SPA)
  ├─ Pinia stores: projects, editor/selection, session Undo/Redo, transport
  ├─ Zod schemas mirroring Pydantic contracts
  ├─ wavesurfer.js 8 (mirrored source audio, waveform, session loop-region selection)
  ├─ alphaTab 1.9 (single-voice tuplet-aware tie-split tablature render, bends, cursor, synth master clock, GP7/PDF)
  └─ Reka UI + Tailwind v4 design tokens
        │ REST /api (JSON + multipart, validated PUT restore)
        ▼
FastAPI backend (Python 3.11, uv)
  ├─ Audio normalization (FFmpeg 9.1 -> PCM s16le mono 44.1 kHz WAV)
  ├─ Tempo/beat detection (librosa 0.11.0)
  ├─ Conditioning + HPSS + Basic Pitch transcription (librosa/scipy 0.11.0/1.15.3, basic-pitch 0.4.0)
  ├─ Onset refinement, cleanup, confidence gating, legato/bend merging
  ├─ Rhythmic grid auto-selection + Performance Timing storage
  ├─ Viterbi fretboard solver + canonical Note Trimming + review/flag derivation
  ├─ Single-voice tuplet-aware tie-split notation projection
  ├─ Exporters: MIDI (mido, channel-per-string bends), MusicXML 4.0, ASCII tab, Project JSON
  ├─ Analysis diagnostics sidecar (API-only)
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
- **Tablature**: alphaTab `AlphaTabApi` instantiated from Project JSON → deterministic single-voice, tuplet-aware tie-split alphaTex generated by a computed projection and applied with `api.tex(tex)`. When quantization is enabled, projection snaps to `quantization.grid` (including `1/8T`/`1/16T` as native tuplets) with minimum one grid step; when disabled it falls back to nearest `1/16` beat. Notes with `position: null` are omitted with a visible warning stating how many were omitted, but remain in the Note List/Inspector. Detected `bend` curves render as native bends. Re-renders pause/debounce edits while playing and restore position via `api.timePosition` after `scoreLoaded`.
- **Inspector**: note list/properties panel for pitch, timing, velocity, position `(string, fret)`, canonical `position.locked`, add/delete, flags, confidence, `reviewStatus`, `editedByUser`, and read-only bend information when present. Analysis diagnostics are not part of the MVP editor UI. **Confirm note** sets `reviewStatus: "confirmed"` and suppresses `low-confidence` without editing content. Edits go through the API and refresh project state.
- **Transport / playback sync (legacy MVP, retired by ADR-0016)**: alphaTab synthesized playback (`PlayerMode.EnabledSynthesizer`) is the single master clock. wavesurfer.js mirrors play/pause/seek/time at `1×` (no time-stretch) with drift correction when wavesurfer diverges from alphaTab time by about `80ms`; each audio source has independent mute. Seeking from waveform or score updates `api.timePosition`; alphaTab's cursor/playhead events drive UI state. A loop region is session-only and applied to alphaTab `playbackRange`/`isLooping`; it is not stored in Project JSON. See ADR-0006.
- **Practice transport (practice pivot, ADR-0012)**: a single browser-side Web Audio practice transport is the master clock and signal graph, anchored to original Source Time seconds. It owns decoded Source Audio, the real-time AudioWorklet stretch stage (`signalsmith-stretch@1.3.2` default locked by #75 after the #77/#78/#79/#80 acceptance work; safe scheduler protocol, transparent safety limiter, lean direct-PCM worklet path, with SoundTouchJS/FFmpeg-`atempo` fallback chain), three-band Pocket EQ after stretch, loop/pre-roll scheduling, and Audio/Tab Synth/Mix gains. A dedicated practice transport engine and session store/controller replace the legacy `stores/transport.ts` model; `WaveformPlayer.vue`'s waveform/markers/loop overlay become a source-time renderer with no playback authority, and `TablatureViewport.vue`'s alphaTab rendering/cursor/scroll/beat bounds follow the transport via external-media handler or explicit cursor updates. Loop Regions remain score-beat spans mapped to source-second bounds; Playback Speed converts only at the engine boundary; Practice Projects persist audio/tab/alignment while loop, pre-roll, speed, Pocket EQ, and A/B controls stay session-only. Tab Synth uses a live alphaTab synth follower slaved to the source master via position/rate correction (practice-grade sync, not sample-accurate Mix; the #76 low-level `AlphaSynth` + `ISynthOutput` bridge spiked worse on transitions), and track mute/solo follows alphaTab MIDI-channel limits.
- **Session Undo/Redo**: bounded in-memory snapshot stack (cleared on reload/project switch; not persisted in Project JSON/localStorage). Restoring a snapshot sends the full validated Project via `PUT /api/projects/{id}`; coalesce rapid edits and restore selection/loop/playhead UI state as appropriate.
- **Design system**: WCAG 2.2 AA, dark default + light through `data-theme`, semantic tokens, flags always icon + label + color, shared `Icon` wrapper (16/20/24px) in production.
- **Exports (client)**: PDF via `AlphaTabApi.print()` ("Print / Save as PDF", direct click, handle popup block/failure); Guitar Pro 7 via `new alphaTab.exporter.Gp7Exporter().export(score, settings)` on the same generated Score. Both use the single-voice tuplet-aware tie-split projection, render bends, and omit `position: null` with a visible warning. Server exports are downloaded from the API.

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
│   ├── transcription.py    # conditioning, HPSS, Basic Pitch, onset refinement, cleanup, merging, gating, bend contour
│   ├── analysis_pipeline.py# typed config + ordered stage orchestration and diagnostics counts
│   ├── grid_selection.py   # rhythmic-grid candidate scoring and selection
│   ├── quantization.py     # beat conversion, snapping semantics, measure derivation
│   ├── fretboard.py        # Viterbi/shortest-path solver + canonical Note Trimming, flags, review metadata
│   ├── projection.py       # single-voice tuplet-aware tie-split projection (12 units/beat) + active-grid snapping
│   └── export/             # MIDI, MusicXML 4.0, ASCII, Project JSON
└── storage/                # atomic JSON project + diagnostics sidecar store
```

### Audio → tab pipeline

1. **Validate** upload type/size (`<=25MB`, `<=60s`) and decode check; return exact error codes (`400 INVALID_AUDIO`, `413 AUDIO_TOO_LARGE`, `413 AUDIO_TOO_LONG`).
2. **Normalize** with FFmpeg to PCM signed 16-bit little-endian, mono, 44.1 kHz `source.wav` in the project directory.
3. **Detect tempo** with librosa; user can override BPM/time signature via `PATCH`.
4. **Condition & separate**: load mono audio at the model rate; the raw signal feeds Basic Pitch, while zero-phase 4th-order Butterworth bandpass `sosfiltfilt` over `60–5000 Hz` plus `librosa.effects.hpss` (`margin=1.0`, `kernel_size=31`) derive harmonic and percussive signals for onset and harmonic analysis.
5. **Transcribe**: Basic Pitch on the raw model-rate signal with canonical `AnalysisSettings` (`onsetThreshold` 0.5, `frameThreshold` 0.3, `minimumNoteLengthMs` 75, `lowConfidenceThreshold` 0.5, `modelVersion`) and server frequency bounds `60–5000 Hz`; per-note amplitude becomes `confidence` (clamped `0..1`), onset/frame posterior evidence is retained, and pitch-bend contours are simplified to optional `bend` control points (deadband `0.5` semitone, tolerance `0.25` semitone, max 16).
6. **Refine onsets**: align detected note starts to percussive/transient onset peaks within `±40 ms`; start moves, duration preserved.
7. **Cleanup**: strongest-first harmonic phantom suppression (`±75 ms` or during the parent's sounding tail, `+12/+19/+24/+28/+31/+34/+36` semitones, confidence ratio `< 0.85`); merge same-pitch legato/vibrato fragments (including same-start overlaps) or ±1-semitone fragments with different starts when overlap/gap `< 30 ms` and no intervening onset (preserving/rebasing bend curves); confidence gate below `max(0.10, 0.70 × median confidence)`; onset-aware same-pitch de-duplication that preserves distinct repeated attacks using a Basic Pitch onset posterior (`>= 0.65` for `100–249 ms` spacing) or a nearby percussive onset peak (`>= 250 ms` spacing), 6-note cap, and safety cleanup (`limit_simultaneous_notes(max 6)` with `string-overlap` preserved).
8. **Convert & select grid**: convert seconds to stored Performance Timing beats via tempo. If quantization is enabled, evaluate aligned candidate grids (`1/8`, `1/16`, `1/8T`, `1/16T`) over surviving Onset Groups with `mean residual + 0.04 × log2(1/stepBeats) + 0.015 × isTriplet`; persist selected `quantization.grid`. Stored beats are never snapped during transcription.
9. **Assign positions**: deterministic Viterbi/shortest-path solver over fretboard `(string, fret)` states with chord/onset groups, constraints (one note per string at a time, out-of-range `position: null` + `out-of-range`), soft hand-span penalty beyond 4 frets, costs for fret movement, string jumps, high-fret zone bias, and zig-zag reversal; locked notes are fixed anchors; deterministic tie-break. Canonical Note Trimming shortens earlier same-string notes strictly positive at the new start, may alter locked/user notes, clears resolved `string-overlap`, preserves `editedByUser`, and is idempotent. Later same-onset conflicts remain flagged. Other flags (`low-confidence`, existing flag semantics) derive from final state.
10. **Build measures** as full bars from beat `0`: duration `numerator * 4 / denominator`, count `max(1, ceil(lastNoteEnd / measureBeats))`, `index` from `0`.
11. **Persist** `project.json` and `analysis-diagnostics.json` atomically. `POST /analyze` performs the full re-run on a copy and only atomically swaps Project + diagnostics on success; failure returns `500 ANALYSIS_FAILED` with the previous state intact.

The pipeline, cleanup, grid-selection, and solver thresholds are typed server-side config injected into the pipeline and reported in diagnostics; they are not persisted in Project JSON or editable through `AnalysisSettings`. Notation projection (editor, MusicXML, PDF, GP7, ASCII) snaps stored Performance Timing to the active grid at projection time; MIDI and Project JSON preserve stored beats. CPU-bound work runs in a worker thread so FastAPI's event loop stays responsive. For MVP uploads (`<=60s`), analysis runs synchronously within the create/analyze request.

### Local storage layout

```text
backend/data/projects/<projectId>/
├── project.json               # Project document (schema in docs/data-model.md)
├── analysis-diagnostics.json  # Latest analysis diagnostics sidecar (API-only)
└── source.wav                 # Normalized PCM s16le mono 44.1 kHz source audio
```

Project and diagnostics JSON are written to temp files then renamed atomically. Diagnostics sidecar is derived metadata: written only by successful analysis, served by `GET /api/projects/{id}/analysis-diagnostics`, never included in Project JSON or used by notation/exports, and not rewritten by edits, Undo/Redo, PUT restore, tuning or quantization changes.

## 6. Error handling and validation

- FastAPI/Pydantic validates request bodies; domain validation (title, tuning, positions, timing, quantization, analysis thresholds) returns `422 VALIDATION_ERROR` with field details.
- Audio validation returns `400 INVALID_AUDIO`, `413 AUDIO_TOO_LARGE`, `413 AUDIO_TOO_LONG`; missing projects/notes return `404 PROJECT_NOT_FOUND` / `NOTE_NOT_FOUND`; missing diagnostics sidecar returns `404 DIAGNOSTICS_NOT_FOUND`; analysis failures return `500 ANALYSIS_FAILED` with atomic rollback.
- Errors use a consistent JSON envelope (see `docs/api.md`).
- Frontend displays actionable messages for upload, analysis, export, print-popup-blocked, and network errors. Single-user local mode has no auth or multi-user conflict handling.

## 7. Testing strategy (Stage 4)

- **Backend (pytest)**: unit and fixture tests for conditioning/HPSS/onset refinement, phantom suppression, legato/vibrato merging with bend preservation, adaptive confidence gating, bend point simplification, rhythmic grid scoring and selection, Viterbi solver costs/constraints/locks/trimming/idempotence, quantization/triplet timing semantics (`PATCH` no-move vs `POST /quantize` snap, minimum one-step, fractional beat preservation), measure count, review metadata, diagnostics sidecar lifecycle and API endpoint, `PUT` full-project restore with bends, analyze atomic rollback, MIDI channel-per-string bend/wheel output and reset, and single-voice tuplet-aware projection/export fixture matrix. Synthetic WAV fixtures cover deterministic signal cases. A manifest-backed fixture area (`backend/tests/fixtures/guitar/`, 4 clips target: clean/distorted WAV files with attribution/license, expected grid, and note/Position ground truth) supports adding permissively licensed real-guitar riffs without code changes and backs the standalone report-only accuracy script (`backend/scripts/evaluate_accuracy.py`) that outputs precision/recall/F1, exact Position `(string, fret)` accuracy, and grid accuracy with optional per-clip diagnostics (onset tolerance, repeat buckets and raw evidence, harmonic/subharmonic/tail FP counts, deduplication/cap stage attribution, FN/FP taxonomy, Position oracle with playable-sequence alternatives, confidence calibration, macro averages, and clip bootstrap intervals); the report stays out of default unit tests, four CC0 real clips are bundled in the manifest, and missing manifest/clips skip clearly. Research-only tooling adds `--allow-long-audio` for recordings beyond 8 seconds and a standalone Basic Pitch posterior cache (`backend/scripts/posterior_cache.py`) for decoder/conditioning/onset sweeps and full post-processing replay. Fixture schema and licensing rules live in `backend/tests/fixtures/guitar/README.md`. API route tests with temporary data directory cover exact error codes.
- **Frontend (Vitest + Playwright or equivalent)**: Zod schema tests including `reviewStatus`/`editedByUser`, nullable read-only `bend`, tuplet grid union, and canonical `position.locked`; store unit tests (session Undo/Redo, coalescing, project switch/reload clears); solver/projection/quantization mirrored tests including true tuplet alphaTex; Command Bar responsive layout checks at 1280/1024/390; alphaTab rendering and single-voice tuplet-aware tie-split projection with bends; playback transport integration (alphaTab master clock, wavesurfer mirror/drift ~80ms, independent mute, session loop); PDF print popup flow cross-browser manual checklist and GP7 export round-trip.
- **Stage 3 prototype**: throwaway validated mock UI; no backend or real audio pipeline. Its mock schema/placeholder analysis controls are not the production contract.

## 8. Risks and constraints

- **Basic Pitch on Apple Silicon + Python 3.11 (resolved by spike)**: Verified 2026-12-16 with `uv 0.13.16`, Python `3.11.18`, and pinned dependencies; Basic Pitch selects CoreML (CPU-only) and `predict` succeeds on a short WAV. Include `setuptools<81` in `backend/pyproject.toml` because `resampy==0.4.2` imports `pkg_resources`; Python 3.10 fallback not required. CoreML's `predict` prints per-window diagnostics to stdout, and `coremltools` warns about scikit-learn's conversion API (inference unaffected) — see [spike report](research/basic-pitch-python311-spike.md).
- **Dependency drift**: keep `numpy`, `scipy`, and `librosa` pinned; latest releases require Python 3.12/3.13.
- **alphaTab license**: MPL-2.0; use as an unmodified dependency and keep modifications to alphaTab files separate if ever needed.
- **PDF export (bounded risk)**: `AlphaTabApi.print()` uses a popup plus browser print-to-PDF; no PDF-bytes API exists in alphaTab 1.9.0. Trigger from a user click, handle popup blockers, and manually test print pagination/Save as PDF across Chromium, Firefox, and Safari in Stage 4. A one-click `.pdf` generator remains deferred.
- **Guitar Pro 7 export (resolved research)**: `Gp7Exporter` round-trips custom tunings, notes, measures, ties, tempo/meter; single-voice tie-split projection avoids the GPIF 4-voice ceiling. Omit `position: null` notes with a warning.
- **Source audio 1× / no time-stretch (legacy MVP; superseded for practice by ADR-0012)**: manual BPM changes update synth playback/cursor mapping but do not time-stretch wavesurfer source audio; mirrored playback uses ~80ms drift correction. This is an accepted legacy MVP trade-off (ADR-0006), retired by ADR-0016; practice playback uses the source-audio Web Audio transport instead.
- **Accuracy and evaluation**: real-guitar labelled fixtures are intentionally small and cannot guarantee generalization across amps, pickups, and playing styles; the eval script is an objective regression signal, not a production SLA. Basic Pitch bend contour resolution is coarse (`1/3`-semitone bins) and bend metadata is read-only in this scope.
- **MIDI bend limitations**: mido pitchwheel is channel-wide, so bend exports use one channel per string; same-string overlapping notes flagged `string-overlap` share a channel and cannot bend independently. Bend-free projects keep the single-channel layout.
- **Canonical Note Trimming and global solver**: solving after edits/restores/tuning changes can alter other notes' derived positions/durations (always idempotent and deterministic; does not mark notes edited). Viterbi soft span penalties avoid infeasibility, so positions always exist when set is nonempty and solver remains bounded.
- **Diagnostics lifecycle**: `analysis-diagnostics.json` is an API/debug sidecar, not persisted in Project JSON and not surfaced in the editor; it reflects the latest analysis run and is absent for legacy projects or deleted projects.
- **BASS/other instruments, multi-user/auth**: out of scope for MVP.
