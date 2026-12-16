# RiffTrace Design System

Status: requirements locked from [#7](https://github.com/maniac23/rifftrace/issues/7), implemented in the clickable Nuxt 4 prototype for [#8](https://github.com/maniac23/rifftrace/issues/8), and finalized for Stage 4 MVP implementation after [#9](https://github.com/maniac23/rifftrace/issues/9) — see §12–§14 and [prototype-notes.md](prototype-notes.md).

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

- **Command Bar** (top): project title, transport, tempo, time signature, quantization menu, compact tuning picker, and export. The project metadata header is omitted in desktop Command Bar mode (metadata is in the project-title tooltip and Inspector). A collapsible **Analysis settings** panel remains below the score; full flag summary stays in the bar until 1536px and in the Inspector at desktop widths.
- **Main column**: Waveform Player strip above the Tablature Viewport.
- **Right side**: collapsible Inspector (note list, note editor, position control, flags, review status).

**Viewport behavior**

- `≥1280px`: full layout with the Inspector docked and a single-row 48px Command Bar (`≥1536px` also shows the full FlagSummary in the bar; `1280–1359px` hides the brand wordmark so all controls fit).
- `1024–1279px`: musical controls wrap into a second row of the Command Bar (about 85px total); Inspector collapses to a right-side drawer.
- `<1024px`: compact single-column library and editor remain usable with the same drawer; the Command Bar keeps identity/export/utilities and the editor falls back to the transport strip + below-score Transcription settings panel. The Prototype footer hides while the drawer is open. There is no blocking desktop-viewport gate.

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
| Musical controls | `TuningPicker`, `CustomTuningDialog`, `TempoControl`, `TimeSignatureControl`, `QuantizationControl`, `QuantizationMenu`, `CommandBarMusical`, `AnalysisSettingsPanel` | Reka UI primitives where one fits |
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
| Prototype reference only | `PrototypeBar.vue`, `StyleguideOverlay.vue` | Docked prototype footer state switcher and live token/component reference; not production surfaces |

### 12.4 States and flag presentation

- Flags always pair **color + icon + label**: `FlagBadge.vue` uses `FLAG_META` plus the Lucide icon per flag; waveform and score markers use the flag's hue, its type-specific Lucide icon (`TriangleAlert` / `OctagonAlert` / `Layers`), and a distinct outline shape — dashed pill for `low-confidence`, solid 3px-radius square for `out-of-range`, dotted 6px-radius box for `string-overlap`. The selected marker always shows its short label and `aria-pressed`; inactive markers reveal the label on hover or keyboard focus and keep a descriptive `aria-label`. The score annotation layer sits above the alphaTab SVG canvas so marker buttons receive pointer and keyboard input. The Inspector lists active flags and the per-note explanation. `low-confidence` uses the amber `flag-low` tokens, `out-of-range` the red `flag-out` tokens, and `string-overlap` the violet `flag-overlap` tokens.
- Aggregate status is type-aware: `FlagSummary.vue` (Command Bar) and `ProjectCard.vue` list each flag type with its own badge and count instead of collapsing mixed flags into an amber total. A Project with no flags reads **Transcribed** with an accent check icon and no flag color.
- Low-confidence notes can be resolved directly in the Inspector with **Confirm note**. In the production contract, confirming persists `reviewStatus: "confirmed"` through `PATCH /api/notes/{noteId}` and suppresses the derived `low-confidence` flag (without clearing other flags or changing the note's content); the prototype records `reviewStatus` and clears the flag, updating counts and score/waveform marks, advancing selection to the next flagged note, and offering **Undo** via session history. `editedByUser` and `reviewStatus` are preserved by every recalculation.
- Semantic feedback uses the same restrained hardware language: inline `ErrorBanner` with actions where recovery is possible, `ConfirmDialog` before quantizing/removing notes, and toasts anchored **bottom-right** at up to 360px wide, stacked upward with an optional action such as **Undo**. The host measures the Prototype bar, docked Inspector, and open drawer so toasts sit 12px clear of them instead of covering the title, waveform, or editing controls. At most one action toast is kept, and snapshot-bound Undo actions clear when a newer edit arrives. While the Design System overlay is open, external toasts are suppressed and its demo toast renders inline.
- Loading and empty states are shown in-context: Project List skeletons during library loading, `EmptyState` for zero projects/notes/flagged notes, an error banner with retry for library/upload failure, and an inline alphaTab error overlay with retry on render failure. Empty Library states point to the one primary upload/sample action in the New transcription panel and demote **Restore demo projects** to a secondary action.

### 12.5 Layout, density, motion, and accessibility

- Desktop shell is `h-dvh` with an internal scroll region and a **docked Prototype footer** in normal flow below the workspace (opaque `surface-default`, 1px top border, no blur or floating shadow). Because the footer takes its own layout space, workspace content and the compact Library never sit behind it and need only a modest bottom padding (`pb-6`). At `≥1280px` the Inspector docks on the right and can be collapsed from its header button to a single-column full-width workspace (reopened from the **Inspector** button beside the project title; reset expanded when switching projects). Its height reserves the 48px Command Bar, 47px footer, and 12px top/bottom offsets. At `1024–1279px` it switches to a Reka drawer and the footer hides with `visibility: hidden` while the drawer is open. Below `1024px` the Library and editor remain usable in a compact single-column layout with the same Inspector drawer; there is no blocking viewport gate. In the compact Library, Projects lead and the upload/notes rail follows, preserving DOM and reading order, with every card constrained to the available width.
- **Editor workspace clearance:** the docked Inspector (`360px`, bottom 12px above the Prototype footer) and the settings section end inside the scrolling main region, whose bottom edge meets the footer top exactly. At 1440×900 the footer occupies y=853–900, the main scroll viewport ends at 853, the Inspector sits at y=60–844, and the settings section at maximum scroll ends at y=829.3. The footer can collapse to a 44px flow strip; its wrapping height on narrow screens shrinks the main region instead of covering content.
- **Settings layout:** controls flow in two balanced columns from `lg` using a 24px column gap and 20px vertical spacing (`break-inside-avoid`, so there are no row-aligned whitespace holes); the transcription header is sticky within the editor scroll region and uses the same opaque `surface-default` surface.
- The docked Inspector caps the Note List at 38% of its pane (132px minimum) and gives the selected-note editor the remaining height. Inside the editor's single scroll region, **Why this note needs review** (flag rationale and any overlap partner link) sits at the top, followed by **Pitch** and timing, then **Where to play it** (String, Fret, Lock, alternative positions), a compact confidence meter with threshold, and Technical details. The footer's **Confirm note** / **Remove note** action row remains fixed and visible. Note rows scroll themselves into view when selection moves from the waveform, score, keyboard review shortcuts (`J`/`K`), or confirmation; J/K also move focus to the selected row and announce it through a polite status region.
- **Transcription settings** is a disclosure panel in the main column: its header is a button with `aria-expanded`/`aria-controls` that toggles the settings body and rotating chevron, while a compact live summary (`Tuning · BPM · meter · Quantize grid`) stays visible when collapsed.
- Collapsing the Inspector animates the grid track and card, and collapsing Transcription settings animates its grid row; both mark hidden content `inert` and `aria-hidden`, and focus moves between **Collapse Inspector** and **Expand Inspector** in the same update. Full timings/easings are in §9.
- Density follows §4: 28–32px controls, compact note rows, 12–16px panel padding, 4px spacing. Routine transitions stay in the 120–160ms range; the collapsible surfaces use the dedicated collapse/disclosure tokens in §9, and `prefers-reduced-motion` makes them immediate.
- Typography and targets meet the accessibility baseline: visible functional text is at least 11px, with multi-line guidance using the 12px/1.55 `text-helper` token (`--rt-text-helper`, `--rt-leading-helper`) and 11px reserved for compact labels, metadata, badges, keycaps, and button text. Active labels do not use the disabled text token; range inputs have a 24px hit area with a token-colored thumb and track fill (`.rt-range`), Switches have a 24px hit area around the compact visual track, and waveform/score flag buttons are at least 24px. Sliders and analysis fields pair each range with an exact `NumberInput`.
- Keyboard shortcuts are defined once in `app/lib/shortcuts.ts` and documented in the Command Bar help popover: `Space` play/pause, `←`/`→` one beat, `Home` start, `L` loop, `J`/`K` next/previous flagged note, `Cmd/Ctrl+Z` undo, `Shift+Cmd/Ctrl+Z` (or `Ctrl+Y`) redo, and `Escape` closes the drawer/dialogs. Local waveform arrows nudge ±0.5s without double-stepping; focused native sliders keep their own arrow behavior; buttons and switches keep native `Space`; shortcuts ignore typing targets, open dialogs, and already-handled events. Focus rings use the `focus` token; dialogs/popovers/drawers use Reka UI focus management.

### 12.6 Prototype deviations to revisit before production

- **Mock waveform, transport, and exports (still prototype-only):** `WaveformPlayer.vue` draws a deterministic SVG waveform from `generateWaveform(seed)` and the transport is a page-timer simulation; `wavesurfer.js` is not wired in this prototype because there is no real audio pipeline yet. All six Export menu entries validate the menu, loading spinner, filename, and toast flow only; real generators are Stage 4 work.
- **Layout hierarchy and shared-note metadata (resolved in #9):** the validated prototype's panel layout remains the `<1024px` fallback; `≥1024px` uses the §5 Command Bar reviewed in §12.11 (single row ≥1280px, two-row wrap at 1024–1279px). The prototype schema fields `artist`/`key`/placeholder analysis settings are mock-only and do not belong to the production contract; `reviewStatus` is canonical.
- **Icons (Stage 4 requirement):** the prototype imports Lucide icons directly and sizes them compactly (mostly 10–18px with stroke widths around 1.9–2.2) rather than routing every icon through a single 16/20/24px `Icon` wrapper. Production must add the `Icon` wrapper or amend §11 deliberately; prototype compact chrome is not the production sizing rule.
- **Solver/quantization heuristics (resolved in #9):** the prototype implements the intent, but production uses the canonical rules in `docs/data-model.md` §4: cost tuple `(overlapCount, fret, handSpan, string)`, later-note `string-overlap` flagging, canonical analysis thresholds, `PATCH` vs `POST /quantize`, review metadata, and single-voice tie-split projection. Mock timing deliberately includes non-grid durations so quantization has visible work to preview.

### 12.7 Critique follow-up (Dec 16 2026)

A dual-agent design critique scored the prototype 25/40 and logged 24 findings. The user chose to fix all 24 while keeping the Verdigris Studio / Studio Instrument Panel direction and making the tablature the active review surface. Implemented in the same prototype (mock data, no new dependencies):

- **Review loop:** `NoteEditor` offers **Confirm note** for low-confidence notes; confirmation clears that flag, re-solves, updates counters, selects the next flagged note, and exposes **Undo**. Jargon-heavy inspector fields (ID, MIDI number, velocity) moved into a collapsed **Technical details** disclosure; origin is shown honestly as **Detected**, **Added by you**, or **Edited by you**.
- **Synchronization:** `TablatureViewport` overlays a store-synced playhead line, selected-note highlight, and per-beat flag buttons positioned from alphaTab `boundsLookup`; `WaveformPlayer` markers are type-aware and cluster when spaced closely instead of truncating at 10; the Note List defaults to flagged notes when flags exist and scrolls the selected row into view; programmatic selection seeks the transport.
- **Undo/redo:** `useStudioStore` keeps bounded project snapshots (project, selection, loop range, playhead) with coalesced rapid edits, Undo/Redo Command Bar buttons, `Cmd/Ctrl+Z` / `Shift+Cmd/Ctrl+Z` / `Ctrl+Y`, and **Undo** actions in edit toasts.
- **Accessibility and inputs:** 24px hit areas for sliders, switches, and score/waveform markers; styled `.rt-range` sliders; paired exact `NumberInput`s for every analysis slider; minimum 11px functional text; active labels use secondary/muted text instead of the disabled token; shared shortcut map and conflict-free local/global keyboard handling; focus-trapped desktop-viewport gate with compact Library fallback; waveform and score markers are real buttons with descriptive labels.
- **Overlays and layout:** toasts are anchored bottom-right (≤360px) and stack upward, dynamically offset above the Prototype footer and to the left of the docked Inspector or open drawer; the Prototype controls collapse to a low-profile toggle and hide while the drawer is open. The footer later moved into normal flow (§12.9), removing overlay clearance needs; the Inspector's note editor and fixed action row no longer clip under nested scrolling.
- **Copy and exports:** plain playing language replaces solver/re-solve/unlocked wording across controls, dialogs, and callouts; shared upload constants include OGG and the 60s/25MB limit; empty-library actions are deduplicated; one error/flag presentation per context; Export groups formats into **Score & tablature** and **Data & interchange** with a live manifest showing title, tempo, meter, tuning, note/flag/edited counts, and omitted out-of-range notes.
- **Flag markers beyond hue:** `WaveformPlayer` and `TablatureViewport` use `app/lib/flags.ts` (`FLAG_ICONS`) for the same type-specific Lucide icons as `FlagBadge`; waveform markers add shape classes (dashed pill / solid square / dotted box) and score flags use matching `[data-flag]` border styles. Active markers show the short label plus `aria-pressed="true"` / `data-active="true"`; hover and focus-visible reveal the short label on inactive markers. The `.rt-score-annotations` layer uses `z-index: 2` so score marker buttons are interactive above the alphaTab SVG. Computed checks confirmed the three shapes, icons, labels, and contrast (dark icon/label 4.83–8.25:1; light 6.48:1) in both themes.
- **Verification:** `pnpm typecheck` and `pnpm build` pass; in-app browser checks at 1826×1190 covered dark/light themes, all four editor scenarios, score markers/cursor/selection, confirmation + toast Undo (including playhead restore), edit-origin chip, export manifest, Prototype bar collapse, and a no-sub-11px / text-contrast scan of the dark editor and light library with zero console errors. Headless Chrome CDP also exercised exact viewports: `1280×800` docked Inspector, `1100×800` dark/light drawer with focus trap, Escape focus return, hidden Prototype bar, and scrolled editor above the fixed action row, `1024×800` desktop editor boundary, and `1023×800`, `768×900`, `390×844` modal gate plus compact Library fallback with no horizontal overflow. See [prototype-notes.md](prototype-notes.md#breakpoint-validation-and-remaining-checks).

### 12.8 Hardening follow-up (Dec 16 2026)

A second critique's hardening batch (F6, F7, F9) added workspace persistence and safer project/note operations without changing the visual direction or dependencies:

- **Selected-note visibility:** adding or selecting an unflagged note automatically switches the Note List from **Flagged** to **All** so the selected note is not hidden by the review filter.
- **Workspace persistence and management:** the Pinia store mirrors the Project collection to `localStorage['rifftrace-workspace-v1']` with schema validation and restores it on reload. Library cards expose **Rename** (Reka dialog, non-empty 80-character limit, inline error) and **Delete** (confirmation dialog with toast **Undo**) as separate controls from the overlay open action; the Library adds title/artist/tuning search with clear and no-match empty states, and empty states offer **Restore demo projects**.
- **Feedback layering:** external toasts (`ToastHost`, `z-95`) are suppressed while the Styleguide modal is open, so they can never sit above the dialog backdrop; the Design System demo renders its own inline toast with Undo inside the dialog. Dialogs and drawers remove backdrop blur.
- **Verification:** `pnpm typecheck` passed. Browser checks covered Add note switching to All (`n-user-01` visible and persisted), rename/search/delete/Undo, reload persistence, no-match + Clear, Restore demo projects, and the inline Design System toast demo with zero console errors.

### 12.9 Second critique — colorize, layout, and polish batches

- **Colorize + audit (F16):** alphaTab's `scoreInfoColor` now maps to the primary score ink token instead of muted ink. The engraved score label (`Guitar Standard Tuning`) measured **14.66:1 in dark** and **16.41:1 in light** against the theme-bound score surface (up from the reported 3.21:1 / 3.41:1). The static detector scan returned `[]`; no new contrast or console errors appeared in either theme.
- **Distill / adapt / layout (F8, F11, F12):** the Prototype bar moved from a fixed translucent overlay into an opaque flow footer below `<main>` (`AppShell` footer slot), removing backdrop blur, floating shadow, and content overlap; it still collapses, hides for the open Inspector drawer, and toasts measure its rect. Compact Library DOM/visual order now puts Projects before the upload/notes rail. The transcription settings use balanced multi-column flow with sticky header and internal 20px rhythm, removing grid holes; the tuning trigger matches the 32px control height.
- **Extract + clarify (F10, F13, F14, F17):** `.rt-kbd` uses the documented monospace keycap family at 11px; clean status uses **Transcribed** consistently in `FlagSummary` and `ProjectCard`; the jargon `alphaTex` header chip was removed; the J/K shortcut hint only appears when flags exist; the quantization helper copy was shortened to avoid an orphaned final word.
- **Verification:** `pnpm typecheck` passed; CDP geometry at 1440×900, 1100×800, and 390×844 plus in-app browser checks confirmed footer flow boundaries, Inspector clearance, compact ordering, sticky settings header, monospace keycaps, 32px tuning trigger, conditional J/K hint, and zero console errors.

### 12.10 Second critique implementation — all 20 findings (Dec 16 2026)

Implemented and browser-verified with headless Chrome CDP at 1440×900, 720×450, and 390×844 (dark and light), with zero console errors:

- **Containment and layout (F1, F10, F18, F20):**
  - Compact Library and editor no longer use a blocking gate; the single-column Project grid uses `grid-cols-1 items-start`, cards use `min-w-0` with a two-line clamped title plus full `title`, and footers pin with `mt-auto`. At 390×844 cards measure x=16–374 (358px wide) with 28×28 Rename/Delete buttons inside the card, even after renaming to a 64-character title with emoji; flagged and plain siblings top-align without stretching.
  - The Upload Dropzone is `relative overflow-hidden`, containing its visually hidden file input so the document no longer gains a 52px root scroll. Document `scrollWidth`/`scrollHeight` equal the 390×844 viewport in both themes.
  - The Score host (`min-h-[240px]`, no fixed height or overflow clipping) automatically sizes to alphaTab's rendered surface; default result measured `.tab-host` and `.at-surface` both at 353px with zero clipping. A debounced `ResizeObserver` re-initializes the renderer when the host width changes.
- **Review loop and feedback (F2, F3, F4, F5):**
  - `NoteEditor` opens with **Why this note needs review** directly beneath the selected-note header; each flag shows its type-specific icon, label, plain-language rationale, and — for string overlap — a partner link button (`D4 · beat 6.5`). At 1440×900 Low confidence guidance sits at y=388–481 with editor `scrollTop=0`, ahead of **Where to play it** at y=625. The redundant guidance/partner blocks were removed from the confidence block and `PositionControl`.
  - Export popover is controlled: selecting a format keeps it open with the selected row disabled/spinning, the inline status reading “Preparing PDF export…”, and all six format actions locked until the 720ms simulation completes and the success toast appears.
  - Toasts keep at most one action toast; a second Confirm clears the prior action toast, and Undo binds to its snapshot id (`undoSnapshot`); stale actions announce they are no longer latest. Confirming the second of two Low confidence notes leaves one `Note confirmed` toast with one Undo button; clicking Undo restores the flag marker. Undo restores playhead, selection, and project state.
  - `ToastHost` is suppressed while the Styleguide modal is open; the Styleguide renders its own inline demo toast with Undo inside the dialog, so no external toast can overlap a modal.
- **Accessibility and semantics (F7, F8, F9, F17, F19):**
  - `NoteRow` aria-labels include each flag's full label (“Flags: Low confidence”), position text, origin, and duration; visible unplayable-position text is **No position** rather than a lone dash.
  - `J`/`K` now move keyboard focus to the selected `[data-note-id]` row, open the Inspector drawer below 1280px when needed, and announce the result via a polite live region (“Selected C4 at beat 26, flagged low-confidence.”). J/K hints and their shortcut entries appear only when flags exist.
  - The blocking desktop-viewport gate is removed. At 720×450 the editor remains usable, the score renders after scrolling it into view with 3 SVGs, no horizontal overflow, and the Inspector opens as a 400px drawer at x=320–720. At 390×844 there is no overflow and the editor/score remain usable.
  - All four dialog/drawer overlays use plain dimmed overlays with no `backdrop-filter`. Delete confirmation Escape returns focus to the triggering **Delete project** button; `ConfirmDialog` captures and restores focus generally.
- **Copy, type, and export orchestration (F6, F11, F12, F13, F14, F15, F16):**
  - Removed the misleading “confirmation toast” phrase; copy now points to the **Undo** action in the message after deleting or the Command Bar Undo.
  - Added the `text-helper` typography token (`--rt-text-helper: 12px`, `--rt-leading-helper: 1.55`, Tailwind `text-helper`) and applied it to long guidance in dropzone/prototype notes, settings/analysis/tuning/custom-tuning/dialog copy, waveform/score footers, export hints/manifest intro, Project List error guidance, Editor/Inspector/NoteEditor guidance, and toast messages; 11px remains for labels, badges, keycaps, and metadata.
  - Omitted-note warning is computed with singular/plural agreement: “1 note cannot be shown in the tablature. It has no playable string and fret in this tuning. It is still kept…”
  - `formatBeats` centralizes `beat`/`beats`; rows and editor show `1 beat` and never `1 beats`.
  - Removed the uppercase “Transcription workspace” eyebrow.
  - Search placeholder is **Search projects…** with a visible hint that search matches title, artist, key, tuning, audio filename, or format. Verified a `Drop D` search returns the matching card.
- **Verification:** `pnpm typecheck` and `pnpm build` pass; data and screenshot-detail checks are recorded in [prototype-notes.md](prototype-notes.md#second-critique-implementation-dec-16-2026). Uncommitted in the working tree.

### 12.11 Command Bar prototype review (issue #9, Dec 16 2026)

After the panel layout was validated in #8, #9 asked whether the §5 Command Bar could hold the musical controls. A prototype-only toggle (**Chrome → Docs Command Bar**) was added to the Prototype footer; the panel layout remains unchanged for comparison and the `<1024px` fallback.

- **Outcome:** accepted for production at `≥1024px`. The Command Bar holds title, compact transport, tempo, time signature, quantization popover, compact tuning picker, and export; desktop project metadata header and transport strip/duplicate settings controls are hidden, leaving a collapsible **Analysis settings** panel below the score.
- **Measured behavior:** single 48px row at 1440/1360/1280 (left/musical/right = 227–310/589/290px); at 1280 the brand wordmark is hidden; at 1024–1279 musical controls wrap to a second row (about 85px tall); at 390px the bar grows to 155px across three rows and is rejected in favor of the `<1024px` fallback. Full FlagSummary cannot fit beside the controls below 1536px, so it is hidden there (outer wrapper controls visibility) and remains available in the Inspector; at 1536px both flag badges fit.
- **Accepted trade-offs:** compact 28px `sm` controls; tempo slider/helper, separate meter selects, tuning helper/sequence preview, full transport clock/bar labels, and the project metadata header are not shown in the bar (metadata via tooltip/Inspector; Meter/tempo can be adjusted in place; analysis settings stay below the score). Quantization preview/confirmation moves into a popover but keeps the same control and dialog.
- **Implementation:** prototype files `CommandBar.vue`, `CommandBarMusical.vue`, `QuantizationMenu.vue`, compact mode in `TuningPicker.vue`, `sm` size in `base/NumberInput.vue`, and `commandBarPrototype` in `stores/studio.ts`. `pnpm typecheck` passed; CDP review screenshots were temporary and are not committed. Production Stage 4 implements the same layout with real API/transport/export behavior and the shared `Icon` wrapper.

## 13. Prototype visual reference

Screenshots captured from the running prototype (Dec 16 2026, 1680×1045 desktop viewport):

- [Library — dark default](assets/prototype/library-dark.jpeg)
- [Library — light theme](assets/prototype/library-light.jpeg)
- [Editor — low-confidence scenario, dark](assets/prototype/editor-low-confidence-dark.jpeg)
- [Editor — Inspector and Transcription settings collapsed, dark](assets/prototype/editor-collapsed-dark.jpeg)
- [Design System reference overlay, dark](assets/prototype/styleguide-dark.jpeg)

The docked **Prototype** footer switches library states (`Ready`, `Loading`, `Empty`, `Error`), upload states (`Idle`, `Uploading`, `Analyzing`, `Failed`), editor mock scenarios (`Default`, `Low confidence`, `Out of range`, `String overlap`), and opens the live **Design System** overlay.

## 14. Live validation status

Live validation was completed with the user on Dec 16 2026:

- **Visual direction/palette/density:** approved.
- **Flags:** approved.
- **Mock flows and export menu:** approved.
- **Requested refinement:** make the Inspector and Transcription settings collapsible. Implemented and browser-verified — see §12.5 and the post-validation entry in [prototype-notes.md](prototype-notes.md#validation-record-dec-16-2026).

Issue #8 is resolved with the validated prototype as the visual baseline. Issue #9 finalized the production planning package and reviewed the desktop Command Bar prototype (§12.11); §12.6 remains the Stage 4 production checklist.
