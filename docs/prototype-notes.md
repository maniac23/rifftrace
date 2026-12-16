# RiffTrace Prototype Notes — Issue #8

Status: **validated with user and refined** (Dec 16 2026). Visual direction, flags, and flows approved; Inspector and Transcription settings made collapsible per feedback. Issue [#8](https://github.com/maniac23/rifftrace/issues/8) resolved. Design-system implementation record: [design-system.md §12–§14](design-system.md#12-prototype-implementation-record-8).

This is a **throwaway, clickable Nuxt 4 SPA prototype** with mock project data. It has no real audio pipeline, backend, database, authentication, or file downloads. The purpose is to validate the Verdigris Studio design system, component inventory, dense desktop editor workflow, and flag/state presentation before the MVP build.

## Run it

Requirements: Node `24.23.0` via nvm and pnpm `12.23.0` (the package manager is pinned in `frontend/package.json`).

```bash
source ~/.nvm/nvm.sh
nvm use 24.23.0
cd frontend
pnpm install
pnpm dev --host 127.0.0.1 --port 3000
```

Open [http://127.0.0.1:3000/](http://127.0.0.1:3000/). `pnpm install` is already complete in this workspace; `pnpm-workspace.yaml` allows the esbuild build script that pnpm otherwise blocks. Other scripts:

```bash
pnpm typecheck   # nuxt typecheck, TypeScript strict
pnpm build       # production SPA build
pnpm preview     # preview the production build
```

The prototype stores projects and edits in memory only; a browser refresh restores the three demo Projects. The only persisted value is the manual theme choice under `localStorage['rifftrace-theme']`.

## What is real vs. mocked

| Area | In the prototype |
|---|---|
| Project list and upload | Mock Projects and a simulated upload/analyzing pipeline. Dropping or choosing a file, or clicking **Try sample take**, progresses through uploading and analyzing and adds a fourth mock Project. |
| Waveform | Deterministic SVG mock waveform generated from a seed. No audio is loaded and `wavesurfer.js` is not wired yet. |
| Transport | Simulated Play/Pause/Stop, seek by clicking the waveform, keyboard Left/Right beat stepping, and loop region toggle using an interval timer. |
| Tablature | **Real** alphaTab `1.9.0` layout/rendering from alphaTex generated deterministically from the active Project. Tuning, tempo, time signature, note positions, and tie/rest engraving update live. Bravura fonts are served locally from `public/font/`. |
| Note model and solver | **Real** prototype implementation of `docs/data-model.md`: pitch/fret/string relationship, position locking, tie-breaking, open-string preference, out-of-range, overlap, and low-confidence flags, tempo preservation in beats, time-signature measure rebuild, and quantization preview/apply. |
| Exports | Mocked menu/loading/toast flow for the six product-spec formats: MIDI (`.mid`), MusicXML (`.musicxml`), ASCII tablature (`.txt`), Project JSON (`.json`), PDF (`.pdf`), Guitar Pro 7 (`.gp`). No file is written. |
| Theme | Manual dark/light toggle persisted locally and applied at the root `data-theme` before paint. alphaTab colors are re-read from semantic CSS variables on theme change. |

## How to drive the prototype

The floating **Prototype** bar at the bottom is the state switcher; it is not a product surface.

- **Library view:** `Ready`, `Loading`, `Empty`, `Error` switch the project list state. `Idle`, `Uploading`, `Analyzing`, `Failed` switch the Upload Dropzone state.
- **Editor view:** `Default`, `Low confidence`, `Out of range`, `String overlap` load the mock scenarios into the active Project. Changing scenario stops playback and resets prototype edits for that Project. `Design system` opens the live reference overlay.
- **Command Bar:** theme toggle (`Switch to light/dark theme`), keyboard-shortcuts popover, and **Design system**. In the editor it also carries the mocked **Export** menu and breadcrumb back to the Library.
- **Keyboard:** `Space` play/pause, `←`/`→` step one beat, `L` toggle loop, `Home` skip to start, `Esc` close Inspector drawer/dialogs. Shortcuts are ignored while typing or while a dialog is open.
- **Inspector (right):** ≥1280px docks the Inspector on the right. Use **Collapse Inspector** in its header to reclaim the full-width workspace; reopen it with the **Inspector** button beside the project title (expanded again when switching projects). At 1024–1279px it opens as a right-hand drawer from the header **Inspector** button; below 1024px a desktop-viewport notice is shown instead of a mobile editor.
- **Transcription settings:** below the score, click the section header to collapse or expand tuning, tempo, meter, quantization, and analysis controls. The header keeps a live summary (`Tuning · BPM · meter · Quantize grid`) visible while collapsed.

## Scenario map (mock data)

| Scenario | Seeded behavior | What to look for |
|---|---|---|
| `Default` | Clean Neon Tide performance data (79 notes, Standard E, 92 BPM, 4/4, 8 bars) | Dense editor layout, real engraved tablature, note list, Inspector, transport, settings |
| `Low confidence` | Notes at beats 10 and 26 detected at 56% confidence against the 70% threshold | Amber `Low confidence` badges (icon + label + color), two waveform markers, confidence meter with threshold tick, Inspector explanation |
| `Out of range` | Detected G6 (MIDI 91) at beat 12.5 has no playable string/fret ≤24 | Red `Out of range` badge, “1 unplayable note omitted from the tablature” warning above the score, note preserved in the Note List/Inspector with “No playable string position” |
| `String overlap` | Two locked notes collide on string 3 (frets 7 and 9 overlapping in time) | Violet `String overlap` flag on the later note, 2-voice alphaTex, overlap partner link in the Inspector, waveform marker |
| Mock timing drift | A few longer notes use 1.88 beats instead of 2.0 in mock data | Quantization preview shows real affected notes before applying `1/8` or `1/16` |

The three neat demo Projects are **Neon Tide — Hook Idea** (Standard E, 92 BPM, 4/4), **Glasshouse** (Drop D, 108 BPM, 4/4), and **Low Tide Riff** (DADGAD, 84 BPM, 3/4). Uploading adds **Neon Tide Take 4**.

## Validation record (Dec 16 2026)

### Automated checks

- `pnpm typecheck` — passed (`nuxt typecheck`, TypeScript strict, no errors).
- `pnpm build` — passed (Nuxt `4.7.1`, Nitro `2.14.0`, Vite `8.4.3`, Vue `3.5.47`). The only warnings are Vite's >500 kB chunk advisory (alphaTab is bundled in the SPA chunk) and Nuxt's deprecation warning for the dev-only `css.devSourcemap` option.
- In-app browser checks at `http://127.0.0.1:3000/` — zero console errors across the flows below.

### Scripted browser checks

- **Theme:** dark default renders; manual toggle switches to light and persists across reload without being overridden by hard-coded HTML attributes; score surface and ink follow the theme; toggled back to dark successfully.
- **Library states:** `Ready` shows three Project cards; `Error` shows the recoverable error banner; `Empty` shows “No projects yet” with sample/restore actions; `Loading` shows skeletons; `Restore demo projects`/`Ready` restores the cards.
- **Upload:** `Failed` shows the upload error banner with retry and choose-another actions; `Idle` resets; **Try sample take** advances through Uploading → Analyzing → adds `Neon Tide Take 4` with a success toast.
- **Editor scenarios:** all four mock scenarios load without overwriting the active Project id; low-confidence, out-of-range, and string-overlap presentations render as described above; alphaTab renders real SVG score output in each scenario with no fallback/canvas errors.
- **Transport:** Play/Pause advances and stops the simulated clock; waveform and loop controls are present and interactive; keyboard shortcuts are bound at the window level and suppressed while a note input or dialog is focused.
- **Inspector editing:** lock position toggles; changing fret `2 → 3` on a locked string-4 note raises pitch E3 → F3 and locks it; stepping pitch down re-derives an unlocked position; Add note creates a new user note at the snapped playhead; Delete opens a confirmation dialog and removes the note; note count and alphaTab re-render update.
- **Tuning:** Standard E → Drop D via the tuning popover preserves 79 notes and re-solves positions; Custom tuning dialog opens with six string editors, live low→high preview, built-in-match hint, reset, cancel, and apply. Changing String 6 from 40 (E2) to 38 (D2) previewed “Matches a built-in tuning: Drop D.” and applied as `Drop D copy` with the score header “Guitar Dropped D Tuning”.
- **Tempo and meter:** tempo input 92 → 120 updates BPM and seconds/beat while beat positions stay fixed; time signature 4/4 → 3/4 rebuilds measures from 8 to 11 and re-engraves with ties across bar lines.
- **Quantization:** grid select switches `1/16` ↔ `1/8`; preview reports affected starts/durations; **Quantize…** opens an AlertDialog with Cancel/Quantize notes; confirming updates quantization settings and the score; disabling is handled separately.
- **Export:** Export popover lists six entries — MIDI, MusicXML, ASCII tablature, Project JSON, PDF, Guitar Pro 7 — with matching extensions. Clicking **Export PDF (simulated)** shows the loading state then toast “PDF export prepared — neon-tide-hook-idea.pdf · simulated download — no file written in this prototype.” No console errors.

### Post-validation refinement (Dec 16 2026)

User validation response: visual direction **Ok**, flags **Ok**, flows **Ok**, with one requested change — make the Inspector and Transcription settings collapsible. Implemented and verified:

- **Inspector collapse:** desktop docked Inspector (`≥1280px`) has a **Collapse Inspector** button in its header. Collapsing hides the aside and changes the editor grid from `1200px + 360px` to a single `1576px` column (at the tested viewport); the **Inspector** button beside the project title reopens it, and the state resets expanded on project/library navigation. The 1024–1279px drawer close behavior is unchanged.
- **Transcription settings collapse:** the section header is now a disclosure button (`aria-expanded`, `aria-controls="transcription-settings-body"`) with a rotating chevron. Collapsing hides all settings controls while preserving the live summary `Standard E · 92 BPM · 4/4 · Quantize 1/16`; reopening restores the settings grid.
- **Checks:** browser-verified both collapse controls independently and together, including reopen; zero console errors. `pnpm typecheck` passed after the change; the final `pnpm build` also passed.

### Motion pass (follow-up)

- **Inspector:** collapsing/expanding animates the editor grid track and gap over `280ms cubic-bezier(0.77, 0, 0.175, 1)` while the card fades, slides `16px`, and blurs `2px` (`140–200ms` supporting transitions). The open/closed state uses `inert` + `aria-hidden`; focus hands off between **Collapse Inspector** and **Expand Inspector**.
- **Transcription settings:** height unfolds/folds over `350ms cubic-bezier(0.215, 0.61, 0.355, 1)` via `grid-template-rows: 1fr ↔ 0fr`; the body fades, slides `6px`, blurs `2px`, and the chevron rotates over `350ms` (individual `rotate` property so Tailwind v4 rotation transitions correctly). Collapsed content is `inert` + `aria-hidden`.
- **Implementation:** pure CSS utilities and motion tokens in `app/assets/css/main.css` (`.rt-collapse`, `.rt-collapse__inner`, `.rt-chevron`, `.rt-inspector-panel`, `.rt-inspector-inner`, `.rt-reveal`) plus the editor grid transition in `EditorView.vue`; **no animation library or motion dependency added**.
- **Reduced motion:** durations and delays are neutralized so both panels snap open/closed immediately.
- **Checks:** browser-verified intermediate computed values for grid columns/gap, height, opacity, transform, filter, and chevron rotation; final states and focus handoff correct. `pnpm typecheck` passed; `pnpm build` passed.

### Not yet checked in a browser

- The 1024–1279px Inspector drawer and the <1024px desktop-viewport notice are implemented in CSS/Reka dialog code and typecheck, but were not visually exercised during this run (browser session stayed at desktop width). Please spot-check when validating.
- Drag-and-drop from the OS file manager and a real file-picker selection were not exercised; the sample-take path and all forced upload states were.
- Production `pnpm preview` bundle was built but not browser-smoke-tested separately; the dev server is the validation target.

## Live validation outcome (Dec 16 2026)

1. **Visual direction:** Ok.
2. **Editor hierarchy:** requested Inspector and Transcription settings be collapsible — implemented (see above).
3. **Flags:** Ok.
4. **Flows:** ok.

Known prototype trade-offs are listed in [design-system.md §12.6](design-system.md#126-prototype-deviations-to-revisit-before-production): mock waveform/transport, mocked exports, direct Lucide icon sizing rather than the planned `Icon` wrapper, the prototype's hierarchy choice of transport strip + settings panel rather than all controls in the Command Bar, and prototype-level solver/quantization heuristics.

## Prototype screenshots

| | |
|---|---|
| ![Library dark](assets/prototype/library-dark.jpeg) **Library — dark default** | ![Library light](assets/prototype/library-light.jpeg) **Library — light theme** |
| ![Editor low confidence dark](assets/prototype/editor-low-confidence-dark.jpeg) **Editor — Low confidence scenario, dark** | ![Design system overlay dark](assets/prototype/styleguide-dark.jpeg) **Design System reference overlay, dark** |

![Editor — Inspector and Transcription settings collapsed, dark](assets/prototype/editor-collapsed-dark.jpeg)

**Editor — Inspector and Transcription settings collapsed, dark** (full-width workspace, compact settings summary retained).

## Implementation map

- `frontend/nuxt.config.ts` — SPA mode (`ssr: false`), Pinia, Tailwind v4 Vite plugin, theme pre-paint boot script.
- `frontend/app/assets/css/main.css` — complete two-layer primitive/semantic token contract, dark/light themes, Tailwind `@theme inline`, score-surface integration styles, reduced-motion rule.
- `frontend/app/types/project.ts` — Project/Note/Tuning/Flag/Scenario types and `FLAG_META` / `SCENARIO_META`.
- `frontend/app/lib/music.ts` — pitch naming, beat/time conversion, clock/beat formatting, seeded PRNG.
- `frontend/app/lib/fretboard.ts` — built-in tunings, candidate positions, deterministic solver/flags, quantize preview/apply, tuning/recalc helpers.
- `frontend/app/lib/alphatex.ts` — deterministic Project → alphaTex generation with voices, rests, ties, durations, tuning/tempo/meter headers, and omitted-note reporting.
- `frontend/app/data/mock.ts` — mock Projects, scenarios, uploaded mock Project builder, deterministic waveform generator.
- `frontend/app/stores/studio.ts` — Pinia setup store for Projects, selection, states, theme, transport timer, settings mutations, note edits, desktop Inspector collapse state, mock upload/export, toasts.
- `frontend/app/components/` — shell, library, editor, Inspector, musical controls, export, feedback, base controls, `PrototypeBar` and `StyleguideOverlay`.
- `frontend/app/app.vue` — `TooltipProvider`, state-driven Library/Editor switch, global keyboard shortcuts, desktop-viewport notice.
- `frontend/public/font/` — locally served Bravura font files copied from `@coderline/alphatab`.
- `docs/assets/prototype/` — screenshots captured from the running prototype.
