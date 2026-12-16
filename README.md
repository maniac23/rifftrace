# RiffTrace

RiffTrace converts a short recorded guitar riff into editable guitar tablature and MIDI.

## Status

- **Stage 1 & 2 (complete):** tech stack confirmed, technical documentation and MVP spec written.
- **Stage 3 (in progress):** design system and clickable UI prototype with mock data — built and awaiting live validation ([prototype notes](docs/prototype-notes.md)).
- **Stage 4 (follow-up effort):** MVP implementation with the real audio and MIDI pipeline.

## Prototype

A throwaway, clickable Nuxt 4 SPA prototype lives in [`frontend/`](frontend/). It demonstrates the Verdigris Studio design system and core flows with mock project data and no real audio pipeline or backend.

```bash
source ~/.nvm/nvm.sh && nvm use 24.23.0
cd frontend
pnpm install
pnpm dev --host 127.0.0.1 --port 3000
```

Open `http://127.0.0.1:3000/`. The floating **Prototype** bar switches library/upload states and editor mock scenarios, and opens the live design-system reference overlay. In the editor, the docked **Inspector** and **Transcription settings** can each be collapsed and reopened. See [prototype notes](docs/prototype-notes.md) for flows, what is mocked, and validation status; token/component implementation is recorded in [design-system.md](docs/design-system.md).

## Stack

| Area | Choice |
|---|---|
| Frontend | Nuxt 4.7.1, Vue 3, TypeScript, SPA mode, Node 24.23.0 via nvm |
| Styling / UI | Tailwind CSS v4, Reka UI, custom design tokens |
| Audio waveform & playback | wavesurfer.js 8 |
| Tablature & synth playback | alphaTab 1.9.0 |
| Backend | Python 3.11, `uv`, FastAPI, Pydantic, Uvicorn |
| Transcription & DSP | basic-pitch 0.4.0, librosa 0.11.0, scipy 1.15.3, numpy 1.26.4 |
| MIDI / audio tooling | mido 1.3.3, FFmpeg 9.1 |
| Storage | local JSON project store, single-user |

## Documentation

- [Product spec](docs/product-spec.md)
- [Architecture](docs/architecture.md)
- [Design system](docs/design-system.md)
- [Prototype notes](docs/prototype-notes.md)
- [REST API contracts](docs/api.md)
- [Data model & recalculation rules](docs/data-model.md)
- [Domain glossary](GLOSSARY.md)
- [Decision records](docs/adr/)
- [Agent configuration](docs/agents/)
