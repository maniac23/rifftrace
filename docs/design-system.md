# RiffTrace Design System

Status: requirements locked from [#7](https://github.com/maniac23/rifftrace/issues/7); implemented in the clickable Nuxt 4 prototype for [#8](https://github.com/maniac23/rifftrace/issues/8) — see §12–§14 and [prototype-notes.md](prototype-notes.md).

## 1. Visual direction

RiffTrace presents itself as a **studio instrument panel, not a SaaS dashboard**: dense, utilitarian, tablature-first, with restrained tactile/warm-hardware character and chrome that stays out of the score's way.

**Anchors**

- DAW transport/timeline clarity: waveform, playhead, region selection, and transport state.
- Engraved tablature legibility: notation is the primary content.
- Hardware-control restraint: compact controls, clear state, minimal ornament.

**Anti-references**

- Consumer music-app "AI" gradient branding, neon/purple signatures, glassmorphism, and card-grid dashboards.
- Gradients are not banned outright: subtle functional use for depth or state is acceptable; they are not a brand shorthand or decorative chrome.

## 2. Theme model

- Light and dark themes ship together from one token contract.
- Dark is the default theme; a manual toggle in the Command Bar switches themes and persists locally.
- Theme is applied via a root `data-theme` attribute (`dark` | `light`).
- Both themes expose the same semantic token names; components never branch on theme directly.
- The **Score Surface** follows the active theme through dedicated `score.*` tokens (light ink on a dark surface in dark mode; dark ink on warm paper in light mode). Never place an always-white sheet inside dark chrome.

## 3. Typography

- UI and body: **system sans stack** with **tabular numerals** for BPM, beats, confidence, string/fret, and numeric fields.
- Notation: alphaTab's bundled music font.
- No new webfont dependency in the MVP.
- Define font-family and type-scale tokens so a display/UI face can be swapped later without touching components.

## 4. Spacing and density

- **4px base grid**.
- Spacing scale: `4, 8, 12, 16, 24, 32, 48`.
- Compact desktop density:
  - controls: `28–32px`
  - Inspector rows: `24–28px`
  - panel padding: `12–16px`

## 5. Layout and desktop/responsive expectations

Desktop-first. Supported browsers: current Chrome, Firefox, and Safari.

**Project landing view**

- **Project List** + **Upload Dropzone**, separate from the Editor.

**Editor workspace**

- **Command Bar** (top): project title, transport, tempo, time signature, quantization, tuning, export.
- **Main column**: Waveform Player strip above the Tablature Viewport.
- **Right side**: collapsible Inspector (note list, note editor, position control, flags).

**Viewport behavior**

- `≥1280px`: full layout with the Inspector docked.
- `1024–1279px`: Inspector collapses to a drawer.
- `<1024px`: explicit "desktop viewport required" state; no mobile editing commitment.

## 6. Token architecture

Two-layer Tailwind v4 `@theme` contract:

1. **Primitives**: raw color ramps and raw values. Referenced only by semantic tokens.
2. **Semantic tokens**: names components consume — `surface`, `text`, `border`, `accent`, `flag`, `focus`, `score`, `radius`, `space`, `type`, `elevation`, plus motion tokens.

Rules:

- Components use semantic tokens exclusively, never raw palette values.
- The active theme is selected by root `data-theme`.
- Flag tokens always pair with icon and label, never color alone.

## 7. Component inventory

| Group | Components | Notes |
|---|---|---|
| App shell | `AppShell`, `CommandBar` | Persistent chrome and top actions |
| Project landing | `ProjectList`, `ProjectCard`, `UploadDropzone` | Separate landing view |
| Editor | `WaveformPlayer`, `TablatureViewport`, `TransportControls`, `InspectorPanel`, `NoteList`, `NoteRow`, `NoteEditor`, `PositionControl`, `FlagBadge` | `WaveformPlayer` wraps wavesurfer.js; `TablatureViewport` renders alphaTab |
| Musical controls | `TuningPicker`, `CustomTuningDialog`, `TempoControl`, `TimeSignatureControl`, `QuantizationControl`, `AnalysisSettingsPanel` | Reka UI primitives where one fits |
| Export | `ExportMenu` | Six export formats |
| Feedback | `ConfirmDialog`, `Toast` / `ErrorBanner`, `Tooltip`, `Popover` | |
| Base controls | `Button`, `IconButton`, `Select`, `NumberInput`, `Switch`, `Slider` | Reka UI primitives where one fits |

## 8. Accessibility baseline

**WCAG 2.2 AA**:

- Body text contrast `≥ 4.5:1`.
- Full keyboard operation with a visible, tokenized focus ring.
- Every control has an accessible label.
- Flags are never color-only: color + icon + label.
- Pointer targets at least `24px`.
- Respect `prefers-reduced-motion`.
- The DOM Note List / Inspector is the accessible equivalent for alphaTab and wavesurfer rendered content.

## 9. Motion

- Functional motion only.
- Panel/dialog transitions: `120–160ms`.
- Collapsible surfaces use purposeful, interruptible CSS transitions with no animation library:
  - **Inspector collapse/expand:** `280ms cubic-bezier(0.77, 0, 0.175, 1)` on editor `grid-template-columns`/`column-gap`; the card fades, slides `16px`, and blurs `2px` as its track narrows to `0px`.
  - **Transcription settings disclosure:** `350ms cubic-bezier(0.215, 0.61, 0.355, 1)` on `grid-template-rows` (`1fr ↔ 0fr`); content fades, slides `6px`, and blurs `2px`; the chevron rotates `90°` over `350ms` using the individual `rotate` property.
- Playhead and score cursor are driven by real transport state, not decorative animation.
- `prefers-reduced-motion` makes collapses instant (durations and delays neutralized) and disables non-essential transitions.

## 10. Palette — Verdigris Studio

Warm charcoal/bone neutrals, a cool verdigris accent for interactive and selection states, and flag hues reserved exclusively for Flags. The semantic values below are the reference palette for both themes; primitives are derived from them.

### Theme surfaces and text

| Semantic token | Dark (default) | Light | Use |
|---|---|---|---|
| `surface.canvas` | `#141311` | `#EFE9DF` | App background |
| `surface.default` | `#1B1916` | `#F8F3EA` | Panels and main columns |
| `surface.raised` | `#24211D` | `#FDFAF4` | Cards, docked controls |
| `surface.overlay` | `#2D2924` | `#FFFDF8` | Dialogs, menus, popovers |
| `surface.sunken` | `#100F0E` | `#E6DFD2` | Wells, inputs, inactive tracks |
| `border.subtle` | `#2E2A24` | `#DED5C7` | Dividers |
| `border.default` | `#403A32` | `#C9BFB0` | Control outlines |
| `border.strong` | `#5C5448` | `#A79D8D` | Hover/emphasis outlines |
| `text.primary` | `#EDE8DF` | `#1B1916` | Body and headings (`14.4:1` dark, `15.9:1` light on `surface.default`) |
| `text.secondary` | `#C4BCAE` | `#4A453C` | Supporting labels (`9.3:1` / `8.6:1`) |
| `text.muted` | `#A39A8B` | `#655E53` | Metadata (`6.3:1` / `5.8:1`) |
| `text.disabled` | `#6F685D` | `#8D8578` | Disabled controls only; never active text |
| `accent` | `#2FA39A` | `#1B6E68` | Selection, active state, interactive emphasis (`5.7:1` / `5.5:1`) |
| `accent.hover` | `#3CB5AC` | `#155A54` | Accent hover |
| `accent.active` | `#27877F` | `#124F4A` | Accent pressed |
| `on-accent` | `#0B1F1D` | `#F8F3EA` | Text/icon on accent fill (`5.6:1` / `5.5:1`) |
| `focus` | `#6FD6CE` | `#1B6E68` | Focus ring (`10.2:1` / `5.5:1`) |

### Flag tokens

Each Flag uses its base hue for icon/border/fill, its subtle tint for badge backgrounds, and its text hue for labels. Every flag always pairs color with an icon and label.

| Flag | Token prefix | Dark base / subtle / text | Light base / subtle / text |
|---|---|---|---|
| `low-confidence` | `flag.low` | `#E0A63A` / `#332A18` / `#E0A63A` | `#7A5200` / `#F4E7C9` / `#7A5200` |
| `out-of-range` | `flag.out` | `#E5534B` / `#33201D` / `#F08A84` | `#A3281F` / `#F6DDD9` / `#A3281F` |
| `string-overlap` | `flag.overlap` | `#9B7BFF` / `#2A2440` / `#9B7BFF` | `#5B3FBF` / `#EAE3F8` / `#5B3FBF` |

Dark base red is for graphics/non-text use (`≥3:1`); the lighter `text` hue carries labels at `≥4.5:1`. All badge text pairs meet `≥4.5:1`.

### Score tokens

Dedicated tokens for the theme-bound Score Surface (alphaTab notation); semantic alert colors reuse the flag tokens.

| Token | Dark | Light | Use |
|---|---|---|---|
| `score.surface` | `#191714` | `#FBF7EF` | Tablature background (dark ink or warm paper) |
| `score.ink` | `#EDE8DF` | `#1B1916` | Fret numbers and glyphs |
| `score.ink-muted` | `#A39A8B` | `#655E53` | Measure numbers, secondary notation |
| `score.line` | `#6F675B` | `#8D8578` | Staff lines, stems, barlines (`≥3:1` on `score.surface`) |
| `score.cursor` | `#2FA39A` | `#1B6E68` | Playback cursor and beat highlight |
| `score.selection-bg` | `rgba(47, 163, 154, 0.22)` | `rgba(27, 110, 104, 0.16)` | Selected note/measure background |

## 11. Icons

- **Dependency**: `lucide-vue-next` `1.0.0` (ISC), tree-shakeable named icon imports only.
- **Single component**: every icon renders through a token-sized `Icon` component (`16px` / `20px` / `24px`; `2px` stroke by default).
- **One family for chrome**: transport, editing, feedback, and export glyphs come from Lucide. Any missing instrument/notation glyph is added as a local SVG drawn on the same 24px/2px-stroke grid, not from a second icon set.
- **Accessibility**: icon-only buttons require an accessible label; decorative icons are hidden from assistive technology (`aria-hidden`).

## 12. Prototype implementation record (#8)

The requirements above are realized in the clickable Nuxt 4 SPA prototype under `frontend/` (SPA mode, mock data, no audio pipeline or backend). Run instructions, scripted flows, and validation records are in [prototype-notes.md](prototype-notes.md).

### 12.1 Token and theme implementation

- `frontend/app/assets/css/main.css` is the single token source. Primitive `--rt-p-*` values feed semantic `--rt-*` tokens for surfaces, borders, text, accent, flags, score, radii, elevation, and motion. Light values override the same semantic names under `[data-theme='light']`; dark is the default and also applies on `[data-theme='dark']`.
- `@theme inline` in that file maps the semantic tokens to Tailwind v4 utilities (`bg-surface-*`, `text-*`, `border-*`, `bg-flag-*`, `text-flag-*-text`, `text-score-*`, etc.). Components consume these semantic utilities or semantic CSS variables, not raw palette values.
- `frontend/nuxt.config.ts` carries a small pre-paint boot script that reads the locally persisted `rifftrace-theme` key and sets the root `data-theme` before hydration, preventing a theme flash. The Command Bar toggle updates the root attribute, re-themes the score, and persists the choice. Dark remains the fallback without a stored preference.
- Typography uses the system sans stack (`--rt-font-sans`) with `.rt-numeric` for tabular numerals. alphaTab's Bravura font files are vendored under `frontend/public/font/` and loaded locally through `core.fontDirectory: '/font/'`; no new webfont dependency was added.
- Tailwind `@import 'tailwindcss';` and the `@tailwindcss/vite` plugin are wired in `nuxt.config.ts`; the production build and dev server both load the generated utilities.

### 12.2 Score Surface (alphaTab) theming

- `TablatureViewport.vue` converts the active Project to deterministic alphaTex through `app/lib/alphatex.ts` and renders it with `@coderline/alphatab` `1.9.0` via `api.tex(...)`.
- On initialization and again when the theme changes, the component reads `--rt-score-surface`, `--rt-score-ink`, `--rt-score-ink-muted`, `--rt-score-line`, `--rt-score-cursor`, and `--rt-score-selection-bg` from computed root styles and supplies them to alphaTab's `display.resources` color settings. The Score Surface follows the active theme in both directions (dark surface with bone ink in dark mode; warm paper with dark ink in light mode) and was visually checked in both themes.
- `.rt-score-surface` CSS enforces transparent alphaTab canvas/surface backgrounds and tokenized cursor and selection fills. The Tablature Viewport uses a single tab staff (`\staff {tabs}`) with real engraved notes, rests, ties across bar lines, tempo, time signature, and tuning header.
- Notes whose `position` is `null` (for example `out-of-range`) cannot be engraved on a fretted staff. They are excluded from alphaTex, counted, and disclosed in an explicit warning above the score; they stay present in the Note List, Inspector, and Project data.

### 12.3 Component map

| Group | Prototype files (`frontend/app/components/`) | Notes |
|---|---|---|
| App shell | `AppShell.vue`, `CommandBar.vue` | Persistent chrome, breadcrumb/title, flag badge, export menu, design-system trigger, shortcuts help, theme toggle |
| Project landing | `LibraryView.vue`, `ProjectList.vue`, `ProjectCard.vue`, `UploadDropzone.vue` | Ready, loading skeleton, empty, and error library states; idle, uploading, analyzing, and failed upload states |
| Editor | `EditorView.vue`, `WaveformPlayer.vue`, `TransportControls.vue`, `TablatureViewport.vue`, `InspectorPanel.vue`, `InspectorBody.vue`, `NoteList.vue`, `NoteRow.vue`, `NoteEditor.vue`, `PositionControl.vue`, `FlagBadge.vue` | Docked Inspector ≥1280px, Reka drawer 1024–1279px; simulated transport; DOM Note List is the accessible equivalent of the rendered score |
| Musical controls | `TuningPicker.vue`, `CustomTuningDialog.vue`, `TempoControl.vue`, `TimeSignatureControl.vue`, `QuantizationControl.vue`, `AnalysisSettingsPanel.vue` | Tuning popover + custom-tuning dialog; tempo number/slider; time-signature selects; quantize confirmation; analysis sliders/switch |
| Export | `ExportMenu.vue` | Six mocked formats aligned with `docs/product-spec.md`: MIDI, MusicXML, ASCII tablature, Project JSON, PDF, Guitar Pro 7 |
| Feedback | `ConfirmDialog.vue`, `ToastHost.vue`, `ErrorBanner.vue`, `EmptyState.vue`, `base/Tooltip.vue` | Reka AlertDialog for destructive and quantize confirmations; toasts; inline error banners; tooltips via a root `TooltipProvider` |
| Base controls | `base/Button.vue`, `base/IconButton.vue`, `base/Select.vue`, `base/NumberInput.vue`, `base/Switch.vue`, `base/Slider.vue` | Tokenized props/states, focus-visible ring, accessible labels |
| Prototype reference only | `PrototypeBar.vue`, `StyleguideOverlay.vue` | Floating state switcher and live token/component reference; not production surfaces |

### 12.4 States and flag presentation

- Flags always pair **color + icon + label**: `FlagBadge.vue` uses `FLAG_META` plus the Lucide icon per flag; waveform markers reuse the tone and expose an accessible label; the Inspector lists active flags and the per-note explanation. `low-confidence` uses the amber `flag-low` tokens, `out-of-range` the red `flag-out` tokens, and `string-overlap` the violet `flag-overlap` tokens.
- Semantic feedback uses the same restrained hardware language: inline `ErrorBanner` with actions where recovery is possible, `ConfirmDialog` before quantizing/deleting, and bottom-right toasts for completed mock uploads and mock exports.
- Loading and empty states are shown in-context: Project List skeletons during library loading, `EmptyState` for zero projects/notes/flagged notes, an error banner with retry for library/upload failure, and an inline alphaTab error overlay with retry on render failure.

### 12.5 Layout, density, motion, and accessibility

- Desktop shell is `h-dvh` with an internal scroll region; editor content uses bottom padding so the floating prototype bar never covers the last settings row. At `≥1280px` the Inspector docks on the right and can be collapsed from its header button to a single-column full-width workspace (reopened from the **Inspector** button beside the project title; reset expanded when switching projects). At `1024–1279px` it switches to a Reka drawer; below `1024px` an explicit `role="alertdialog"` desktop-viewport notice appears.
- **Transcription settings** is a disclosure panel in the main column: its header is a button with `aria-expanded`/`aria-controls` that toggles the settings body and rotating chevron, while a compact live summary (`Tuning · BPM · meter · Quantize grid`) stays visible when collapsed.
- Collapsing the Inspector animates the grid track and card, and collapsing Transcription settings animates its grid row; both mark hidden content `inert` and `aria-hidden`, and focus moves between **Collapse Inspector** and **Expand Inspector** in the same update. Full timings/easings are in §9.
- Density follows §4: 28–32px controls, compact note rows, 12–16px panel padding, 4px spacing. Routine transitions stay in the 120–160ms range; the collapsible surfaces use the dedicated collapse/disclosure tokens in §9, and `prefers-reduced-motion` makes them immediate.
- Keyboard shortcuts are implemented in `app/app.vue`: Space play/pause, Left/Right step one beat, L loop, Home skip to start, Escape closes the Inspector drawer or overlays. Shortcuts ignore typing targets and open Reka dialogs. Focus rings use the `focus` token; dialogs/popovers/drawers use Reka UI focus management.

### 12.6 Prototype deviations to revisit before production

- **Mock waveform and transport:** `WaveformPlayer.vue` draws a deterministic SVG waveform from `generateWaveform(seed)` and the transport is a page-timer simulation; `wavesurfer.js` is not wired in this prototype because there is no real audio pipeline yet.
- **Mocked exports:** all six Export menu entries validate the menu, loading spinner, filename, and toast flow only; no file is written. Real alphaTex generation exists for rendering, but MusicXML/ASCII/MIDI/PDF/GP7/JSON export generators are out of scope for the prototype.
- **Layout hierarchy:** the §5 sketch groups project title, transport, tempo, time signature, quantization, tuning, and export in the top Command Bar. The prototype keeps identity/export/theme/help in the Command Bar and uses a dedicated transport strip plus a settings panel below the score for tuning, tempo, meter, quantization, and analysis. This is an intentional legibility choice to validate live; if §5 is strict, those controls move into the Command Bar.
- **Icons:** the prototype imports Lucide icons directly and sizes them compactly (mostly 10–18px with stroke widths around 1.9–2.2) rather than routing every icon through a single 16/20/24px `Icon` wrapper. A production pass should either add that wrapper or amend §11 to allow compact chrome sizes.
- **Solver/quantization heuristics:** position solving and quantization implement the documented rules in `app/lib/fretboard.ts` for prototype feedback; final edge-case behavior is subject to review in [#9](https://github.com/maniac23/rifftrace/issues/9). Mock timing deliberately includes a few non-grid note durations so quantization has visible work to preview.

## 13. Prototype visual reference

Screenshots captured from the running prototype (Dec 16 2026, 1680×1045 desktop viewport):

- [Library — dark default](assets/prototype/library-dark.jpeg)
- [Library — light theme](assets/prototype/library-light.jpeg)
- [Editor — low-confidence scenario, dark](assets/prototype/editor-low-confidence-dark.jpeg)
- [Editor — Inspector and Transcription settings collapsed, dark](assets/prototype/editor-collapsed-dark.jpeg)
- [Design System reference overlay, dark](assets/prototype/styleguide-dark.jpeg)

The floating **Prototype** bar switches library states (`Ready`, `Loading`, `Empty`, `Error`), upload states (`Idle`, `Uploading`, `Analyzing`, `Failed`), editor mock scenarios (`Default`, `Low confidence`, `Out of range`, `String overlap`), and opens the live **Design System** overlay.

## 14. Live validation status

Live validation was completed with the user on Dec 16 2026:

- **Visual direction/palette/density:** approved.
- **Flags:** approved.
- **Mock flows and export menu:** approved.
- **Requested refinement:** make the Inspector and Transcription settings collapsible. Implemented and browser-verified — see §12.5 and the post-validation entry in [prototype-notes.md](prototype-notes.md#validation-record-dec-16-2026).

Issue #8 is resolved with the validated prototype as the visual baseline. Further production hardening items remain documented in §12.6 for the MVP effort.
