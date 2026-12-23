# RiffTrace

RiffTrace is a local, desktop-first guitar practice instrument: import a recording and an existing tablature score, align them on one timeline, and practice passages with looping, pre-roll, and pitch-preserving playback speed.

## Status

- **Practice-only app (Slice 1 implemented):** the Library and Studio Desk operate on versioned v2 Practice Projects with imported-tab authority, manual Sync Map alignment, Source Audio playback, Loop/Pre-roll, Speed, and Pocket EQ.
- **Planned for Slice 2 (not yet implemented):** A/B Listening with Tab Synth and track mute/solo; Verification Findings, Acknowledgements, and Alignment Suggestions; Practice Annotations and Tags; multi-anchor Sync Map editing; and session-only automatic Anchor Proposals from BPM, beat-grid/tap-phase, and coarse DTW analysis.
- **Legacy transcription retired:** [ADR-0016](docs/adr/0016-retire-auto-transcription-and-legacy-projects.md) removes automatic transcription, Basic Pitch, the legacy v1 backend routes/editor/exports, and legacy tests/scripts. Legacy v1 project directories and diagnostics are abandoned in place, skipped by v2 listing, and left byte-for-byte untouched.
- **Not in Slice 1:** verification findings, annotations, tab-synth A/B listening, multi-anchor editing, automatic anchor proposals, score editing, desktop packaging, and any v1 migration/read-only/export/deletion flow.

## Frontend

The production Nuxt 4 SPA lives in [`frontend/`](frontend/). Historical prototype context is archived in [`docs/prototype-notes.md`](docs/prototype-notes.md) and is not part of the production UI. Active component inventory, tokens, and accessibility rules are in [`docs/design-system.md`](docs/design-system.md).

## Stack

| Area | Choice |
|---|---|
| Frontend | Nuxt 4.7.1, Vue 3, TypeScript, SPA mode, Node 24.23.0 via nvm |
| Styling / UI | Tailwind CSS v4, Reka UI, custom semantic design tokens |
| Audio waveform & playback | custom PCM waveform/peaks; Signalsmith Stretch default Web Audio engine with SoundTouch and MediaElement compatibility fallbacks; Pocket EQ |
| Tablature rendering | alphaTab 1.9.0 (read-only normalized Imported Tab; GP3–GP8 browser parsing) |
| Backend | Python 3.11, `uv`, FastAPI, Pydantic, Uvicorn |
| DSP / tooling | librosa 0.11.0, scipy 1.15.3, numpy 1.26.4, mido 1.3.3, FFmpeg 9.1 |
| Storage | atomic local v2 Practice Project bundles, single-user |

## Checks

Run the fast backend and frontend checks with:

```bash
./scripts/check
```

This runs the design-contract and E2E-helper checks, backend `Any`/bare-`noqa` greps, backend ruff check/format, vulture, pytest, and frontend lint/typecheck/unit tests.

Browser and production checks run separately with:

```bash
./scripts/check-e2e
```

`./scripts/check-e2e` runs the two-server Playwright E2E suite and then `./scripts/check-prod`, which builds the static SPA (`pnpm generate`) and runs the token-guarded production smoke test against `scripts/rifftrace`. The full Slice 1 acceptance journey, MIDI/Guitar Pro import, replacement, dirty-save, accessibility, and absence checks run through these suites.

Enable the Git hooks once per clone:

```bash
git config core.hooksPath .githooks
```

The pre-commit hook runs `./scripts/check` and `./scripts/check-e2e`.

## Local app

Run the local Practice app with the launcher:

```bash
./scripts/rifftrace
```

The launcher builds the static Nuxt bundle with `pnpm generate` (skip with `--no-build`), starts FastAPI serving the app and `/api` from one same-origin loopback address on an OS-assigned port, waits for health, and opens the default browser. Use `--no-browser` to skip opening the browser and `--data-dir <path>` (or `RIFFTRACE_DATA_DIR`) to choose the practice data directory. A per-data-directory lock records the running URL; launching again for the same data directory opens the existing instance, and Ctrl-C stops the server cleanly.

The launcher generates a per-launch API token injected only into the same-origin app bootstrap. Every `/api` request must include that token header, and requests must use a strict loopback Host/Origin. The existing two-server dev loop and Playwright tests run without a token (dev/e2e mode); set `NUXT_PUBLIC_API_BASE` only for that dev override.

## Fixtures

The four tracked CC0 real-guitar WAV files in [`backend/tests/fixtures/guitar/`](backend/tests/fixtures/guitar/README.md) are retained with their attribution as a neutral audio/DSP/verification fixture corpus. There is no accuracy harness or Basic Pitch dependency.

## Documentation

- [Product spec](docs/product-spec.md)
- [Architecture](docs/architecture.md)
- [Design system](docs/design-system.md)
- [REST API contracts](docs/api.md)
- [Data model](docs/data-model.md)
- [Domain glossary](GLOSSARY.md)
- [Decision records](docs/adr/)
- [Guitar fixture corpus and attribution](backend/tests/fixtures/guitar/README.md)
- [Coding standards](CODING_STANDARDS.md)
- [Agent configuration](docs/agents/)
