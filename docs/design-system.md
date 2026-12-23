# RiffTrace Design System

Status: live design contract for the Practice-only RiffTrace app. Design tokens, themes, accessibility, motion, palette, icons, and the component inventory below are current requirements. The Practice Project Slice 1 Library and Studio Desk are implemented from normalized Imported Tab and Source Time contracts; automatic transcription and legacy editor surfaces were retired by ADR-0016 (`docs/adr/0016-retire-auto-transcription-and-legacy-projects.md`). Slice 2 features (verification findings, annotations, tab synth, A/B listening, multi-anchor Sync Map editing, and Anchor Proposal review) are planned but not shipped controls; planned UI is marked Planned in §5/§7 and is not part of the current implementation. Historical prototype context is archived in [prototype-design-record.md](prototype-design-record.md) and [prototype-notes.md](prototype-notes.md) and is not a current requirement.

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

- UI and body: **system sans stack** with **tabular numerals** for BPM, exact beats, Source Time, string/fret, and numeric fields.
- Notation: alphaTab's bundled music font.
- No new webfont dependency in the current product.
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

**Library view**

- **Library** with the **Practice Project** list and **ProjectImportDialog** for audio + MIDI or Guitar Pro 3–8 creation (with browser-parsed GP review, encoding override, and import report), separate from the Studio Desk workspace.

**Studio Desk workspace (Practice Project Slice 1)**

- **Command Bar** (top): project identity and file actions (back to Library, Rename project, Delete project). Theme switching remains available in the Library Command Bar and the Studio Inspector.
- **Main column**: a compact **Source Audio** strip directly below the Command Bar carries the read-only Source Time waveform, Source Time readout, playhead, Loop Region band and draggable/keyboard-adjustable start/end loop handles (shared session state with the Loop popover and Score Surface handles; Measure-mode waveform drags snap to whole-Measure boundaries), Pre-roll context band, Replace audio action, Sync Map marker with its shared Sync popover, and Inspector action. Below it, the **Score Surface** holds the read-only normalized Imported Tab score: active track tuning, written tempo, meter, unrolled measures, measure navigation, Loop Region range highlight and draggable/keyboard-adjustable score loop handles, Replace tab action, and the shared selection cursor/highlight. A bottom-centred floating **Transport Bar** is the sole playback control surface: Play/Pause/Resume, Stop, current Source Time, and score-position readouts follow the same Source Time transport clock. It also hosts the Loop popover (`StudioLoopControls`: loop on/off, Measure vs Free mode with roving radio keyboard support, Measure range or exact 1/960-snapped rational free Beat `NumberField` bounds plus buttons to pick a free start/end Beat directly from the score without moving the playhead, one-time Pre-roll toggle, and neutral non-blocking notices for invalid regions), the Playback Speed popover, and the Pocket EQ popover (`StudioPocketEqControls`: low-cut, mid focus, and high-cut sliders with visible values/units and non-visual value text, bypass switch, and Reset), plus non-blocking Loop notices. Loop, Speed, Sync, and EQ transport popovers share `activeTransportPopover` in the session store so only one is open at a time. Loop Region, Pre-roll, loop handles, Pocket EQ values/bypass, and `activeTransportPopover` are session-only, reset to defaults on open/reopen, never dirty or persist to the project, and map Loop Region beats through the current Sync Map to clamped Source Time bounds. Pocket EQ filters only the audible post-stretch practice output and never feeds back into alignment, Loop Region resolution, waveform decoding, or verification data. Loop markers show their labels while selected and on hover/focus when unselected; waveform clicks still seek Source Time even while looping.
- **Right side**: collapsible **Inspector** exposing the manual Sync Map controls through `StudioSyncControls`: provisional/pinned state, Sync mode, pin and nudge actions, Tempo Scale, derived performed tempo, non-blocking warnings, validation/save errors, Save, and confirmed Reset. The same session state is rendered in the floating Sync popover from the Sync Map marker. Synthesis, verification findings, checks/notes tabs, annotations, synth controls, mute/solo, and score editing controls do not ship in this slice.

**Studio Desk workspace — planned Slice 2 additions (not shipped)**

- **Multi-anchor Sync Map editing** extends `StudioSyncControls` to list, add, move, nudge, and remove multiple manual anchors with exact Beat snapping, per-segment derived tempo, and the existing validation/warning/save/conflict/reset semantics. The provisional/pinned distinction and manual-anchor authority remain unchanged.
- **Anchor Proposal review** (`StudioSyncProposals`, planned) is available from Sync controls for user-triggered `bpm`, `beat-grid`, and coarse `dtw` analysis. Suggested anchors use distinct “Suggested” icons/labels, heuristic confidence text (not probabilities), and never look like authoritative anchors. Users can preview, accept individual proposals, discard them, or explicitly confirm replacing the manual map; nothing is ever auto-applied. Pending/error/empty states are non-blocking, and proposals are session-only.
- Existing Slice 2 scope also includes A/B Listening/Tab Synth, verification findings and acknowledgements, and Practice Annotations; none are shipped in Slice 1.

**Viewport behavior**

- `≥1280px`: Studio Desk docked layout with a 48px Command Bar, Source Audio strip, Score Surface, and a 360px Inspector open by default. The Inspector can be collapsed to return that width to the score.
- `<1280px`: the Inspector is closed by default and opens as a modal overlay drawer with Escape dismissal and focus return to its toggle. The Library and Studio Desk remain usable without a blocking desktop-viewport gate.
- Inspector open/collapsed state is session-only: it survives navigation while the app remains open and resets to the viewport default on reload.

**Current implementation status:** for Practice Project Slice 1, the shell renders the adapted v2 Library (`LibraryView`, `ProjectList`, `ProjectCard`, `ProjectImportDialog`, `RenameProjectDialog`, `DeleteProjectDialog`, `EmptyState`) and the Studio Desk (`StudioDesk`, `StudioSourceAudio`, `StudioScoreSurface`, `StudioTransportBar`, `StudioInspector`, `StudioSyncControls`, `ReplaceProjectFileDialog`) with a minimal `CommandBar` built from `Button`, `IconButton`, and `Tooltip` plus `RenameProjectDialog` and `DeleteProjectDialog` for project file actions. `StudioTransportBar` includes session-only pitch-preserving Playback Speed choices (50%, 65%, 80%, 100%) in a `Popover` and an explicit compatibility-mode notice when fallback playback is active. `StudioLoopControls` renders the Loop popover (`Loop` trigger on `StudioTransportBar`), sharing session-only Loop Region and Pre-roll state in `usePracticeStore` with draggable/keyboard loop handles and labels on the waveform (`StudioSourceAudio`) and score (`StudioScoreSurface`). `StudioPocketEqControls` renders the compact Pocket EQ popover (`EQ` trigger on `StudioTransportBar`) with three labelled range controls (low-cut 0–200 Hz, mid focus −6 to +6 dB, high-cut 2.5–12 kHz), a bypass switch that preserves values, and Reset to the default active curve, all session-only and applied after the stretch stage before source gain in every transport engine. `StudioSyncControls` implements manual single-anchor Sync Map editing in the Inspector and the floating Sync popover, with dirty-state save/conflict recovery and confirmed leave/reset dialogs from `ConfirmDialog`. Source Audio and Score Surface headers open `ReplaceProjectFileDialog` through `StudioDesk`, guarded by a save/discard/cancel `AlertDialog` for dirty Sync Map edits and `ConfirmDialog` when a replacement resets alignment. The shipped frontend contains only the Practice Library and Studio Desk above; no automatic-transcription, legacy-editor, prototype, or mock surfaces are present. Planned Slice 2 capabilities—including Checks/Notes tabs, verification findings, Tab Synth, mute/solo, annotations, multi-anchor Sync Map editing, and session-only Anchor Proposal review—are intentionally absent from the current workspace, as is score editing.

## 6. Token architecture

Two-layer Tailwind v4 `@theme` contract:

1. **Primitives**: raw color ramps and raw values. Referenced only by semantic tokens.
2. **Semantic tokens**: names components consume — `surface`, `text`, `border`, `accent`, `flag`, `focus`, `score`, `radius`, `space`, `type`, `elevation`, plus motion tokens.

Rules:

- Components use semantic tokens exclusively, never raw palette values. `local/no-raw-palette` enforces this mechanically for active `app/**/*.{ts,vue}` code; token definitions in `app/assets/css/main.css` are the exception.
- The active theme is selected by root `data-theme`.
- Flag tokens always pair with icon and label, never color alone.

## 7. Component inventory

| Group | Implemented | Planned |
|---|---|---|
| App shell | `AppShell`, `CommandBar` | |
| Library | `LibraryView`, `ProjectList`, `ProjectCard`, `ProjectImportDialog`, `RenameProjectDialog`, `DeleteProjectDialog`, `EmptyState` | |
| Studio Desk | `StudioDesk`, `StudioSourceAudio`, `StudioScoreSurface`, `StudioTransportBar`, `StudioInspector`, `StudioSyncControls`, `StudioLoopControls`, `StudioPocketEqControls`, `ReplaceProjectFileDialog` | `StudioSyncProposals` (planned Slice 2) |
| Feedback | `ConfirmDialog`, `ErrorBanner`, `Popover` | |
| Base controls | `Button`, `IconButton`, `NumberField`, `Tooltip`, `Icon` | |

`LibraryView` hosts `ProjectList` and `ProjectImportDialog`; `ProjectCard` renders Practice Project summaries and `RenameProjectDialog`/`DeleteProjectDialog` handle management. `StudioDesk` composes `StudioSourceAudio`, `StudioScoreSurface`, `StudioTransportBar`, and `StudioInspector` from normalized v2 Practice Project data. `StudioSourceAudio` renders selected Sync anchor markers with hover/focus labels and hosts the floating Sync popover; `StudioInspector` and the popover both render `StudioSyncControls` against the single shared session store. Planned Slice 2 extends `StudioSyncControls` to multi-anchor editing and adds `StudioSyncProposals` to review session-only BPM/beat-grid/DTW Anchor Proposals; accepted proposals merge into the manual candidate and save through the existing Sync Map contract, while discarded or unaccepted proposals never affect playback or `project.json`. `StudioTransportBar` offers Playback Speed selection through `Popover`, hosts `StudioLoopControls` and `StudioPocketEqControls` in shared single-open `Popover`s alongside Speed and Sync, and surfaces compatibility playback and non-blocking Loop notices without changing Source Time or score landmarks. `ConfirmDialog` handles destructive confirmations for leaving dirty Sync edits and resetting alignment. `ReplaceProjectFileDialog` handles Source Audio and Imported Tab replacement review (MIDI tuning/mapping/exclusions or Guitar Pro encoding/track/repeat/loss report), previews whether the Sync Map is preserved or resets with confirmation, and commits through `/api/v2` replacement routes. `Icon` is the shared icon renderer. Reka UI primitives are used where one fits. Base controls live under `frontend/app/components/base/`; see `docs/agents/repo-map.md` for file locations and dialog patterns.

## 8. Accessibility baseline

**WCAG 2.2 AA**:

- Body text contrast `≥ 4.5:1`.
- Full keyboard operation with a visible, tokenized focus ring. Never suppress it with `focus:outline-none` or `focus-visible:outline-none`; `local/no-focus-outline-suppression` enforces this.
- Every control has an accessible label.
- Flags are never color-only: color + icon + label.
- Pointer targets at least `24px`; native range inputs use at least `h-6` (`local/pointer-target-size` enforces range-input height).
- Respect `prefers-reduced-motion`.
- The DOM transport/readout controls, Score Surface status and loop-handle controls, and Inspector are the accessible equivalent for alphaTab- and waveform-rendered content.

## 9. Motion

- Functional motion only.
- Panel/dialog transitions: `120–160ms`.
- Collapsible surfaces use purposeful, interruptible CSS transitions with no animation library:
  - **Inspector collapse/expand:** `280ms cubic-bezier(0.77, 0, 0.175, 1)` (`--rt-motion-collapse`, `--rt-ease-collapse`) on the Studio Inspector dock width; at narrow viewports the Inspector is a modal overlay drawer instead of a docked column. The inner panel fades, slides `16px`, and blurs `2px` as its track narrows to `0px`.
- The playhead and score cursor reflect the shared Source Time selection (or real transport state in later slices), not decorative animation.
- `prefers-reduced-motion` makes collapses instant (durations and delays neutralized) and disables non-essential transitions.

## 10. Palette — Verdigris Studio

Warm charcoal/bone neutrals, a cool verdigris accent for interactive and selection states, and flag hues reserved for semantic alert/destructive feedback and future verification markers. Flag tokens are not generic status or chrome colors: use neutral surface/text/border tokens for badges such as Dirty/Unsaved or non-blocking Sync warnings unless the element is a semantic alert component such as `ErrorBanner`. Every flag-marked element pairs color with an icon and label. `local/no-flag-token-misuse` enforces the allowlist of semantic alert and marker components; add new components to that allowlist only when they meet one of those roles. The semantic values below are the reference palette for both themes; primitives are derived from them.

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

These tokens remain the reserved flag palette; Slice 1 does not ship legacy analysis flags. Each flag marker uses its base hue for icon/border/fill, its subtle tint for badge backgrounds, and its text hue for labels. Every flag always pairs color with an icon and label.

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
- **Single component**: every icon renders through a token-sized `Icon` component (`16px` / `20px` / `24px`; `2px` stroke by default). `local/icon-token-size` rejects class-based size overrides and any `size` prop value outside `16` / `20` / `24`.
- **One family for chrome**: transport, library, alignment, loop, EQ, and feedback glyphs come from Lucide. Any missing instrument/notation glyph is added as a local SVG drawn on the same 24px/2px-stroke grid, not from a second icon set.
- **Accessibility**: icon-only buttons require an accessible label; decorative icons are hidden from assistive technology (`aria-hidden`).
