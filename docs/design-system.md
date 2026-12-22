# RiffTrace Design System

Status: design tokens, themes, and base component patterns remain the live visual foundation. Legacy editor surfaces (Inspector, note editing, analysis settings, export menu, Undo/Redo, quantization/tuning controls) are retired by ADR-0016 (`docs/adr/0016-retire-auto-transcription-and-legacy-projects.md`); practice workspace UI is pending the #69 prototype and implementation-spec rewrite. Locked from [#7](https://github.com/maniac23/rifftrace/issues/7), prototyped in [#8](https://github.com/maniac23/rifftrace/issues/8), and finalized for the Stage 4 MVP after [#9](https://github.com/maniac23/rifftrace/issues/9). Prototype implementation history is in [prototype-design-record.md](prototype-design-record.md); run instructions, scenario data, and validation records are in [prototype-notes.md](prototype-notes.md).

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
- `<1024px`: compact single-column library and editor remain usable with the same drawer; the Command Bar keeps identity/export/utilities and the editor falls back to the transport strip + below-score Analysis settings panel. There is no blocking desktop-viewport gate.

**Current implementation status:** for Practice Project Slice 1, the shell renders the adapted v2 Library (`LibraryView`, `ProjectList`, `ProjectCard`, `ProjectImportDialog`) and a minimal `ProjectLanding` until the Studio Desk workspace is built; the legacy editor shell described below is not active. The legacy MVP shell previously rendered a simplified single-row Command Bar with project identity, `UndoRedoControls` (bounded session-only Undo History buttons with inline restore errors), `TransportControls` (play/pause, skip to start, stop, loop state, current time, bar/beat, and synthesized tab mute), the compact `TempoControl`, `TimeSignatureControl`, `QuantizationMenu`, `TuningPicker`, `ExportMenu` (Score & tablature MusicXML, ASCII tablature, **Print / Save as PDF**, and Guitar Pro 7 downloads plus Data & interchange MIDI and Project JSON downloads; PDF opens alphaTab's print-optimized preview directly from the click with actionable popup/print-failure feedback, GP7 downloads a `.gp` filename safely derived from the Project title, and score actions use the shared single-voice projection with busy, success, and error feedback plus a warning when out-of-range Notes are omitted from positioned tablature), a keyboard-shortcuts help popover (listing the shared shortcut definitions and documenting browser-conflict handling), `FlagSummary`, and theme toggle at all widths. The editor renders the real wavesurfer.js `WaveformPlayer` above the score with click/drag seeking, Flag markers aligned to Notes/Beats, an independent Source Audio mute control, and a session-only Loop Region overlay (draw/adjust/clear, playhead-seeded creation, enable/disable, keyboard-operable start/end handles) applied to both synthesized tab playback and mirrored Source Audio; both Source Audio and synthesized tab default to unmuted. Editor shortcuts (`Space`, `←`/`→`, `Home`, `L`, flagged-note `J`/`K` navigation, and `Cmd/Ctrl+Z`, `Shift+Cmd/Ctrl+Z`/`Ctrl+Y` Undo/Redo with polite announcements) are ignored in editable fields and open dialogs/popovers. The collapsible `AnalysisSettingsPanel` below the score is implemented. The below-score `<1024px` tuning fallback, the `1024–1279px` second-row musical-control wrap, the transport strip's compact mobile placement, and the responsive Inspector drawer remain planned shell work, not yet implemented. Issues touching those areas should state whether they implement or defer the responsive shell behavior; the manual musical controls in #19, the quantization menu in #20, the analysis settings panel in #21, and synchronized playback in #22 defer the responsive shell behavior.

## 6. Token architecture

Two-layer Tailwind v4 `@theme` contract:

1. **Primitives**: raw color ramps and raw values. Referenced only by semantic tokens.
2. **Semantic tokens**: names components consume — `surface`, `text`, `border`, `accent`, `flag`, `focus`, `score`, `radius`, `space`, `type`, `elevation`, plus motion tokens.

Rules:

- Components use semantic tokens exclusively, never raw palette values.
- The active theme is selected by root `data-theme`.
- Flag tokens always pair with icon and label, never color alone.

## 7. Component inventory

| Group | Implemented | Planned |
|---|---|---|
| App shell | `AppShell`, `CommandBar` | |
| Project landing | `LibraryView`, `ProjectList`, `ProjectCard`, `ProjectImportDialog`, `ProjectLanding`, `UploadDropzone`, `EmptyState` | |
| Editor | `TablatureViewport`, `WaveformPlayer`, `UndoRedoControls`, `TransportControls`, `InspectorPanel`, `NoteList`, `NoteRow`, `NoteEditor`, `PositionControl`, `FlagBadge`, `FlagSummary` | |
| Musical controls | `TempoControl`, `TimeSignatureControl`, `QuantizationControl`, `QuantizationMenu`, `TuningPicker`, `CustomTuningDialog`, `AnalysisSettingsPanel` | `CommandBarMusical` |
| Export | `ExportMenu` | |
| Feedback | `ErrorBanner`, `Tooltip` | `ConfirmDialog`, `Toast`, `Popover` |
| Base controls | `Button`, `IconButton`, `NumberField` | `Select`, `Switch`, `Slider` |

`TablatureViewport` renders alphaTab and owns the synthesized playback clock; `WaveformPlayer` wraps wavesurfer.js at 1× as a muted-corrected mirror with independent Source Audio mute. `TransportControls` drives the shared transport from the Command Bar and mirrors loop state, current time, and bar/beat. `UndoRedoControls` exposes the session-only Undo History, restores Project state through the validated full-Project PUT endpoint, and surfaces restore failures inline without changing the visible Project. `FlagSummary` renders per-type counts in the Inspector and the ≥1536px Command Bar; origin copy follows `docs/data-model.md` §4.7. Reka UI primitives are used where one fits. Base controls live under `frontend/app/components/base/`; see `docs/agents/repo-map.md` for file locations and dialog patterns.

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
  - **Analysis settings disclosure:** `350ms cubic-bezier(0.215, 0.61, 0.355, 1)` on `grid-template-rows` (`1fr ↔ 0fr`); content fades, slides `6px`, and blurs `2px`; the chevron rotates `90°` over `350ms` using the individual `rotate` property.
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
| `score.print-ink` | `#1B1916` | `#1B1916` | Print/Save as PDF glyphs and score info on white paper |
| `score.print-ink-muted` | `#4A453C` | `#4A453C` | Print/Save as PDF measure numbers and secondary notation |
| `score.print-line` | `#6F675B` | `#6F675B` | Print/Save as PDF staff lines, stems, and barlines |

## 11. Icons

- **Dependency**: `lucide-vue-next` `1.0.0` (ISC), tree-shakeable named icon imports only.
- **Single component**: every icon renders through a token-sized `Icon` component (`16px` / `20px` / `24px`; `2px` stroke by default).
- **One family for chrome**: transport, editing, feedback, and export glyphs come from Lucide. Any missing instrument/notation glyph is added as a local SVG drawn on the same 24px/2px-stroke grid, not from a second icon set.
- **Accessibility**: icon-only buttons require an accessible label; decorative icons are hidden from assistive technology (`aria-hidden`).
