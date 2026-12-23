# RiffTrace

RiffTrace is a local, desktop-first guitar practice and verification instrument: import a recording and an existing tablature score, align them on one timeline, and practice passages efficiently.

## Status

- **Practice pivot (planning):** [ADR-0016](docs/adr/0016-retire-auto-transcription-and-legacy-projects.md) retires automatic transcription, legacy v1 Projects, and their editor/export surfaces. The current implementation is still the legacy v1 app pending the implementation-spec phase; legacy data is abandoned in place.
- **Stage 1, 2 & 3 (complete):** tech stack confirmed, technical documentation and MVP spec written; design system and clickable UI prototype built, validated, refined, and reviewed for the desktop Command Bar ([prototype notes](docs/prototype-notes.md)).
- **Planning finalized (issue [#9](https://github.com/maniac23/rifftrace/issues/9), complete):** remaining UX and contract edge cases resolved; product spec, data model, API, architecture, ADRs, glossary, and design docs updated and ready for Stage 4 MVP implementation.
- **Stage 4 (complete):** MVP implemented with the real audio and MIDI pipeline; all Stage 4 work (#12–#27) is complete and verified with `./scripts/check` and `./scripts/check-e2e`, including cross-browser PDF print validation.

## Frontend

The production Nuxt 4 SPA lives in [`frontend/`](frontend/). The earlier throwaway prototype is archived at commit `bfc5221` and its source files are not part of `HEAD`; inspect any archived prototype file with `git show bfc5221:<path>` (for example `git show bfc5221:frontend/app/lib/alphatex.ts`). See [prototype notes](docs/prototype-notes.md) for the archived file map, flows, and validation record; token/component implementation is recorded in [design-system.md](docs/design-system.md).

## Stack

| Area | Choice |
|---|---|
| Frontend | Nuxt 4.7.1, Vue 3, TypeScript, SPA mode, Node 24.23.0 via nvm |
| Styling / UI | Tailwind CSS v4, Reka UI, custom design tokens |
| Audio waveform & playback | wavesurfer.js 8 |
| Tablature & synth playback | alphaTab 1.9.0 |
| Backend | Python 3.11, `uv`, FastAPI, Pydantic, Uvicorn |
| Transcription & DSP (legacy) | basic-pitch 0.4.0 retired by ADR-0016; removal pending implementation. Practice DSP: librosa 0.11.0, scipy 1.15.3, numpy 1.26.4 |
| MIDI / audio tooling | mido 1.3.3, FFmpeg 9.1 |
| Storage | local JSON project store, single-user |

## Checks

Run the backend and frontend checks with:

```bash
./scripts/check
```

Playwright E2E runs separately with `./scripts/check-e2e` or `cd frontend && pnpm test:e2e`.
`./scripts/check-e2e` runs the dev two-server suite and then `./scripts/check-prod`, which
builds the static SPA and runs a production-serving smoke test against the launcher.

## Local app

Run the local Practice app with the launcher:

```bash
./scripts/rifftrace
```

The launcher builds the static Nuxt bundle with `pnpm generate` (skip with `--no-build`),
starts FastAPI serving the app and `/api` from one same-origin loopback address on an
OS-assigned port, waits for health, and opens the default browser. Use `--no-browser` to
skip opening the browser and `--data-dir <path>` (or `RIFFTRACE_DATA_DIR`) to choose the
practice data directory. A per-data-directory lock records the running URL; launching
again for the same data directory opens the existing instance, and Ctrl-C stops the server
cleanly.

The launcher generates a per-launch API token injected only into the same-origin app
bootstrap. Every `/api` request must include that token header, and requests must use a
strict loopback Host/Origin. The existing two-server dev loop and Playwright tests run
without a token (dev/e2e mode); set `NUXT_PUBLIC_API_BASE` only for that dev override.

Enable the Git hooks once per clone:

```bash
git config core.hooksPath .githooks
```

The pre-commit hook runs `./scripts/check` and `./scripts/check-e2e`.

### Accuracy evaluation report (legacy, retired)

Retired by ADR-0016: the Basic Pitch accuracy harness, scripts, and legacy manifest
framing are removed during implementation. The four tracked CC0 real-guitar WAVs and
attribution notes in [`backend/tests/fixtures/guitar/`](backend/tests/fixtures/guitar/README.md)
are retained as a neutral audio/DSP/verification fixture corpus. The legacy report still
exists only in the current legacy implementation pending removal; it is not part of
`./scripts/check` or `./scripts/check-e2e`.

## Documentation

- [Product spec](docs/product-spec.md)
- [Architecture](docs/architecture.md)
- [Design system](docs/design-system.md)
- [Prototype notes](docs/prototype-notes.md)
- [REST API contracts](docs/api.md)
- [Data model & recalculation rules](docs/data-model.md)
- [Domain glossary](GLOSSARY.md)
- [Decision records](docs/adr/)
- [Accuracy fixture format and report](backend/tests/fixtures/guitar/README.md)
- [Coding standards](CODING_STANDARDS.md)
- [Agent configuration](docs/agents/)
