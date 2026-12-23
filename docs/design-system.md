# RiffTrace Design System

Status: live design contract for the Practice-only RiffTrace app. Field Desk is the adopted production visual system (ADR-0017); the prototype studies in `library-variants/` on `prototype/field-desk-design` are the visual reference, not production code. Design tokens, themes, accessibility, motion, palette, icons, and the component inventory below are current requirements. The Practice Project Slice 1 Library and Studio Desk are implemented from normalized Imported Tab and Source Time contracts; automatic transcription and legacy editor surfaces were retired by ADR-0016 (`docs/adr/0016-retire-auto-transcription-and-legacy-projects.md`). Slice 2 features (verification findings, annotations, tab synth, A/B listening, multi-anchor Sync Map editing, and Anchor Proposal review) are planned but not shipped controls; planned UI is marked Planned in §5/§7 and is not part of the current implementation. Historical prototype context is archived in [prototype-design-record.md](prototype-design-record.md) and [prototype-notes.md](prototype-notes.md) and is not a current requirement.

## 1. Visual direction

RiffTrace presents itself as a **Field Desk studio instrument panel, not a SaaS dashboard**: warm bone paper, black ink, one signal-orange key, dark hardware panels, dense utilitarian controls, and tablature-first chrome that stays out of the score's way. Field Desk combines editorial Swiss display hierarchy with the restraint of a physical studio desk: paper for the workspace, dark hardware for the Inspector, Transport, and import module, and mono readouts only where the interface is measuring something.

**Anchors**

- DAW transport/timeline clarity: waveform, playhead, region selection, and transport state.
- Engraved tablature legibility: notation is the primary content.
- Hardware-control restraint: compact controls, clear state, minimal ornament.
- Field Desk material contrast: bone paper workspace, black ink, signal-orange action/fill, dark hardware control surfaces.

**Anti-references**

- Consumer music-app "AI" gradient branding, neon/purple signatures, glassmorphism, and card-grid dashboards.
- Gradients are not banned outright: subtle functional use for depth or state is acceptable; they are not a brand shorthand or decorative chrome.
- Preview-only prototype chrome — variant dock, state switcher, parameter knobs, mock data, fake playback/import/replace/sync, and preview toasts — is not part of the product.

## 2. Theme model

- Light and dark themes ship together from one token contract.
- **Light is the default theme** for users with no saved preference. An explicit saved `light` or `dark` preference always wins; the existing storage key and toggle behavior are preserved.
- A manual toggle in the Library Command Bar and the Studio Inspector switches themes and persists locally.
- Theme is applied via a root `data-theme` attribute (`dark` | `light`).
- The saved preference is applied pre-paint by the boot script with a light fallback, and `color-scheme` follows the active theme (`light` or `dark`).
- Both themes expose the same semantic token names; components never branch on theme directly.
- Field Desk's dark hardware panels appear in both themes through dedicated semantic hardware tokens; components consume those tokens rather than hardcoding inverse colors.
- The **Score Surface** follows the active theme through dedicated `score.*` tokens (light ink on a dark surface in dark mode; dark ink on warm paper in light mode). Never place an always-white sheet inside dark chrome.

## 3. Typography

- Display, UI, and body: Field Desk's prototype stack — `"Helvetica Neue", Helvetica, Arial, sans-serif`.
- Technical readouts, keycaps, and measurement labels: Field Desk's prototype mono stack — `"SF Mono", ui-monospace, "Cascadia Mono", Menlo, monospace`.
- Mono is reserved for technical readouts, keycaps, and measurement labels, not prose.
- Use **tabular numerals** for BPM, exact beats, Source Time, string/fret, counts, and numeric fields.
- Notation: alphaTab's bundled music font.
- No new webfont dependency; the prototype stacks rely on locally available fonts and their fallbacks.
- Define font-family and type-scale tokens so the display/UI and mono faces can be swapped later without touching components. `local/no-arbitrary-type-size` rejects arbitrary `text-[<length>]` utilities in favor of the type-scale classes (`text-micro`, `text-small`, `text-helper`, `text-ui`, `text-body`, `text-title`, `text-display`). Studio Desk prototype micro/macro labels and readouts use the additional semantic `--rt-text-*` tokens in scoped component CSS: `nano` (8.5px), `tiny` (9px), `compact` (9.5px), `meta` (10.5px), `label` (11.5px), `subtitle` (15px), `readout` (23px), `metric` (25px), and `score-title` (27px), alongside the base scale. These are explicit, theme-independent prototype sizes and must not be replaced with raw `font-size` literals.

## 4. Spacing and density

- **4px base grid** for general layout rhythm; Studio Desk reproduces the prototype's compact control interiors and label gaps with scoped component CSS (including half-step values such as 3, 5, 7, 9, 14, and 22px margins/padding), while layout-level toolbar, panel, and page spacing stays on the 4px rhythm.
- Spacing scale: `4, 8, 12, 16, 24, 32, 48`.
- Compact desktop density:
  - controls: `28–32px`
  - Inspector rows: `24–28px`
  - panel padding: `12–16px`
- Field Desk radii are tight: inputs `2px`, controls `3–4px`, panels and floating popovers `5px`.

## 5. Layout and desktop/responsive expectations

Desktop-first. Supported browsers: current Chrome, Firefox, and Safari.

**Library view**

- Field Desk Library uses a large editorial display header with the saved-project count and **New project** action, a two-column list and dark hardware **Audio + MIDI import** panel, and channel-numbered project rows that invert on hover/focus.
- **Library** with the **Practice Project** list and **ProjectImportDialog** for audio + MIDI or Guitar Pro 3–8 creation (with browser-parsed GP review, encoding override, and import report), separate from the Studio Desk workspace.
- Search, loading, empty, error, no-match, rename, delete, and import behavior and copy remain the existing production contracts.

**Studio Desk workspace (Practice Project Slice 1)**

- **Command Bar** (top): project identity and file actions (back to Library, Rename project, Delete project). Field Desk uses a taller editorial Command Bar (`62px` in Library, `58px` in Studio Desk) than the previous chrome. Theme switching remains available in the Library Command Bar and the Studio Inspector.
- **Main column**: a compact **Source Audio** strip directly below the Command Bar carries the read-only Source Time waveform, Source Time readout, playhead, Loop Region band and draggable/keyboard-adjustable start/end loop handles (shared session state with the Loop popover and Score Surface handles; Measure-mode waveform drags snap to whole-Measure boundaries), Pre-roll context band, Replace audio action, Sync Map marker with its shared Sync popover, and Inspector action. Below it, the **Score Surface** holds the read-only normalized Imported Tab score: active track tuning, written tempo, meter, unrolled measures, measure navigation, Loop Region range highlight and draggable/keyboard-adjustable score loop handles, Replace tab action, and the shared selection cursor/highlight. Field Desk tablature fills the available Score Surface width with natural string spacing and scrolls in both axes for larger tablatures; the shared selection cursor uses the Field Desk square cap in the active theme's score accent. A bottom-centred floating **Transport Bar** is the sole playback control surface: Play/Pause/Resume, Stop, current Source Time, and score-position readouts follow the same Source Time transport clock. It also hosts the Loop popover (`StudioLoopControls`: loop on/off, Measure vs Free mode with roving radio keyboard support, Measure range or exact 1/960-snapped rational free Beat `NumberField` bounds plus buttons to pick a free start/end Beat directly from the score without moving the playhead, one-time Pre-roll toggle, and neutral non-blocking notices for invalid regions), the Playback Speed popover, and the Pocket EQ popover (`StudioPocketEqControls`: low-cut, mid focus, and high-cut sliders with visible values/units and non-visual value text, bypass switch, and Reset), plus non-blocking Loop notices. Loop, Speed, Sync, and EQ transport popovers share `activeTransportPopover` in the session store so only one is open at a time. Loop Region, Pre-roll, loop handles, Pocket EQ values/bypass, and `activeTransportPopover` are session-only, reset to defaults on open/reopen, never dirty or persist to the project, and map Loop Region beats through the current Sync Map to clamped Source Time bounds. Pocket EQ filters only the audible post-stretch practice output and never feeds back into alignment, Loop Region resolution, waveform decoding, or verification data. Loop markers show their labels while selected and on hover/focus when unselected; waveform clicks still seek Source Time even while looping.
- **Right side**: collapsible **Inspector** exposing the manual Sync Map controls through `StudioSyncControls`: provisional/pinned state, Sync mode, pin and nudge actions, Tempo Scale, derived performed tempo, non-blocking warnings, validation/save errors, Save, and confirmed Reset. In Field Desk the Inspector and Transport are dark hardware panels in both themes. The same session state is rendered in the floating Sync popover from the Sync Map marker. Synthesis, verification findings, checks/notes tabs, annotations, synth controls, mute/solo, and score editing controls do not ship in this slice.

**Studio Desk workspace — planned Slice 2 additions (not shipped)**

- **Multi-anchor Sync Map editing** extends `StudioSyncControls` to list, add, move, nudge, and remove multiple manual anchors with exact Beat snapping, per-segment derived tempo, and the existing validation/warning/save/conflict/reset semantics. The provisional/pinned distinction and manual-anchor authority remain unchanged.
- **Anchor Proposal review** (`StudioSyncProposals`, planned) is available from Sync controls for user-triggered `bpm`, `beat-grid`, and coarse `dtw` analysis. Suggested anchors use distinct “Suggested” icons/labels, heuristic confidence text (not probabilities), and never look like authoritative anchors. Users can preview, accept individual proposals, discard them, or explicitly confirm replacing the manual map; nothing is ever auto-applied. Pending/error/empty states are non-blocking, and proposals are session-only.
- Existing Slice 2 scope also includes A/B Listening/Tab Synth, verification findings and acknowledgements, and Practice Annotations; none are shipped in Slice 1.

**Viewport behavior**

- `≥1280px`: Studio Desk docked layout with the Field Desk Command Bar, Source Audio strip, Score Surface, and a 340px Inspector open by default. The Inspector can be collapsed to return that width to the score.
- `<1280px`: the Inspector is closed by default and opens as a modal overlay drawer with Escape dismissal and focus return to its toggle. The Library and Studio Desk remain usable without a blocking desktop-viewport gate.
- Inspector open/collapsed state is session-only: it survives navigation while the app remains open and resets to the viewport default on reload.

**Current implementation status:** the Field Desk foundation and shared chrome are implemented per ADR-0017: light-default semantic tokens with dark hardware, split accent, surface-aware focus, score and flag roles; pre-paint theme application with matching `color-scheme`; Field Desk base controls (`Button`, `IconButton`, `NumberField`, `Tooltip`, `Popover`), dialogs, feedback (`ConfirmDialog`, `ErrorBanner`, `EmptyState`), `AppShell`, and the taller `CommandBar` (`62px` Library / `58px` Studio Desk) built from `Button`, `IconButton`, and `Tooltip` plus `RenameProjectDialog` and `DeleteProjectDialog` for project file actions. For Practice Project Slice 1, the shell renders the adapted Library (`LibraryView`, `ProjectList`, `ProjectCard`, `ProjectImportDialog`, `RenameProjectDialog`, `DeleteProjectDialog`, `EmptyState`) and the Studio Desk (`StudioDesk`, `StudioSourceAudio`, `StudioScoreSurface`, `StudioTransportBar`, `StudioInspector`, `StudioSyncControls`, `ReplaceProjectFileDialog`). The Library is implemented in Field Desk: editorial saved-project header with **New project** action, decorative tab-strip/playhead and level meters, dark hardware **Audio + MIDI import** panel, channel-numbered inverting project rows, Field Desk loading/empty/error/no-match states and search, responsive single-column narrow layout without horizontal overflow, and Field Desk dialogs. Studio Desk workspace—including the Command Bar, Source Audio strip, tablature-first Score Surface, dark-hardware Transport and Inspector, and hardware Loop/EQ/Speed/Sync popovers—is implemented in Field Desk across both themes. `StudioTransportBar` includes session-only pitch-preserving Playback Speed choices (50%, 65%, 80%, 100%) in a `Popover` and an explicit compatibility-mode notice when fallback playback is active. `StudioLoopControls` renders the Loop popover (`Loop` trigger on `StudioTransportBar`), sharing session-only Loop Region and Pre-roll state in `usePracticeStore` with draggable/keyboard loop handles and labels on the waveform (`StudioSourceAudio`) and score (`StudioScoreSurface`). `StudioPocketEqControls` renders the compact Pocket EQ popover (`EQ` trigger on `StudioTransportBar`) with three labelled range controls (low-cut 0–200 Hz, mid focus −6 to +6 dB, high-cut 2.5–12 kHz), a bypass switch that preserves values, and Reset to the default active curve, all session-only and applied after the stretch stage before source gain in every transport engine. `StudioSyncControls` implements manual single-anchor Sync Map editing in the Inspector and the floating Sync popover, with dirty-state save/conflict recovery and confirmed leave/reset dialogs from `ConfirmDialog`. Source Audio and Score Surface headers open `ReplaceProjectFileDialog` through `StudioDesk`, guarded by a save/discard/cancel `AlertDialog` for dirty Sync Map edits and `ConfirmDialog` when a replacement resets alignment. The shipped frontend contains only the Practice Library and Studio Desk above; no automatic-transcription, legacy-editor, prototype, or mock surfaces are present. Planned Slice 2 capabilities—including Checks/Notes tabs, verification findings, Tab Synth, mute/solo, annotations, multi-anchor Sync Map editing, and session-only Anchor Proposal review—are intentionally absent from the current workspace, as is score editing.

## 6. Token architecture

Two-layer Tailwind v4 `@theme` contract:

1. **Primitives**: raw color ramps and raw values. Referenced only by semantic tokens.
2. **Semantic tokens**: names components consume — `surface`, `text`, `border`, `accent`, `flag`, `focus`, `score`, `radius`, `space`, `type`, `elevation`, plus motion tokens.

Field Desk adds semantic roles for its material split:

- **Hardware surfaces**: `surface.hardware`, `surface.hardware-raised`, `surface.hardware-overlay`, `border.hardware`, `border.hardware-subtle`, `text.on-hardware`, `text.on-hardware-muted`, and `focus.on-hardware` represent the dark Inspector, Transport, import module, and popovers in both themes.
- **Accent roles**: `accent` is the accessible text/icon/selection orange; `accent.fill` is the bright signal-orange fill used with `on-accent` dark ink; `accent.fill-hover` is its hover state. Never use `accent.fill` for small text on paper.
- **Focus roles**: `focus` is visible on paper surfaces; `focus.on-hardware` is visible on dark hardware surfaces. Both must meet the focus-ring contrast requirement in §8.
- **Inverse row treatment**: Library channel rows invert on hover/focus by using `text.primary` as the background and `surface.canvas` as the foreground in both themes; focus rings and row controls follow that foreground so contrast holds in both themes.
- **Score roles**: `score.*` remains theme-bound and is never replaced by a fixed paper sheet in dark mode.

Rules:

- Components use semantic tokens exclusively, never raw palette values. `local/no-raw-palette` enforces this mechanically for active `app/**/*.{ts,vue}` code; token definitions in `app/assets/css/main.css` are the exception.
- `scripts/check-design-contract` parses the §10 palette tables and verifies exact light/dark parity with `app/assets/css/main.css`, plus WCAG contrast for text roles (`≥4.5:1`), control outlines (`border.default ≥3:1` on paper surfaces), and focus rings (`≥3:1` on their respective paper/hardware surfaces). Update the §10 tables and tokens together.
- The active theme is selected by root `data-theme`.
- Flag tokens always pair with icon and label, never color alone. Field Desk accent orange is not a flag token.

### Base-control anatomy

| Surface / control | Contract |
|---|---|
| Form fields (`NumberField`, dialog inputs/selects, Library search) | Background `surface.default`, border `border.default`, radius `--rt-radius-xs` (2px), `text-ui` text. Focus retains the global `focus` ring and changes the border to `accent`; validation/error text uses `danger.text`. |
| Field labels (`.rt-field-label`) | Mono `--rt-font-mono`, `--rt-text-small` (11px), weight 600, line-height 1.3, tracking `0.01em`, normal case (`text-transform: none`), secondary text color. |
| Buttons | Primary/accent use `accent.fill` + `on-accent` with `accent.fill-hover` on hover; secondary uses `surface.raised` + `text.primary` + `border.default` with `border.strong`/`surface.sunken` hover; ghost uses `text.secondary` with `surface.raised` hover; danger uses `danger` + `on-danger` with `danger.hover`. On dark hardware surfaces, outline action buttons use `text.on-hardware` with `border.hardware`, filling with `accent.fill` + `on-accent` on hover while keeping the same heights and radii. Heights are `28px` (`sm`) / `32px` (`md`) in dense chrome (`36px` for `lg`); radii are 3px (`sm`) / 4px (`md`). Focus uses the surface-appropriate `focus` token. |
| Icon buttons, tooltips, and popovers | Icon buttons use `28px`/`32px` squares and the button token mappings. Tooltips and paper popovers use `surface.overlay`, `border.default`, `--rt-radius-lg` (5px), and `shadow.panel`; hardware popovers pass hardware surface tokens through `Popover`’s `contentClass`. Tooltip keycaps use `.rt-kbd` (mono, tabular). |
| Dialogs | Shared classes `.rt-dialog-overlay`, `.rt-dialog-frame`, `.rt-dialog-surface`, `.rt-dialog-header`, `.rt-dialog-title`, `.rt-dialog-description`, `.rt-dialog-body`, and `.rt-dialog-footer`. Confirm, rename, delete, and dirty-replacement guards use `min(calc(100vw - 2rem), 440px)`; import and replace dialogs use `min(calc(100vw - 2rem), 760px)`. Header/footer are `surface.raised` bands separated by `border.subtle` with `space.4` padding (`space.3`/`space.4` in the footer); title is `text-title` (17px, 600, `-0.02em`); description is `text-helper` (12px, muted); dialog surface radius is `--rt-radius-lg` (5px) with the hardware scrim overlay. |
| Technical readouts | `.rt-numeric` enforces tabular numerals on times, counts, BPM, beats, and numeric fields; `.rt-kbd` uses mono/tabular keycaps. Mono is reserved for technical readouts, keycaps, and measurement labels. |

## 7. Component inventory

| Group | Implemented | Planned |
|---|---|---|
| App shell | `AppShell`, `CommandBar` | |
| Library | `LibraryView`, `ProjectList`, `ProjectCard`, `ProjectImportDialog`, `RenameProjectDialog`, `DeleteProjectDialog`, `EmptyState` | |
| Studio Desk | `StudioDesk`, `StudioSourceAudio`, `StudioScoreSurface`, `StudioTransportBar`, `StudioInspector`, `StudioSyncControls`, `StudioLoopControls`, `StudioPocketEqControls`, `ReplaceProjectFileDialog` | `StudioSyncProposals` (planned Slice 2) |
| Feedback | `ConfirmDialog`, `ErrorBanner`, `Popover` | |
| Base controls | `Button`, `IconButton`, `NumberField`, `Tooltip`, `Icon` | |

`LibraryView` hosts `ProjectList` and `ProjectImportDialog`; `ProjectCard` renders Practice Project summaries and `RenameProjectDialog`/`DeleteProjectDialog` handle management. `StudioDesk` composes `StudioSourceAudio`, `StudioScoreSurface`, `StudioTransportBar`, and `StudioInspector` from normalized v2 Practice Project data. `StudioSourceAudio` renders selected Sync anchor markers with hover/focus labels and hosts the floating Sync popover; `StudioInspector` and the popover both render `StudioSyncControls` against the single shared session store. Planned Slice 2 extends `StudioSyncControls` to multi-anchor editing and adds `StudioSyncProposals` to review session-only BPM/beat-grid/DTW Anchor Proposals; accepted proposals merge into the manual candidate and save through the existing Sync Map contract, while discarded or unaccepted proposals never affect playback or `project.json`. `StudioTransportBar` offers Playback Speed selection through `Popover`, hosts `StudioLoopControls` and `StudioPocketEqControls` in shared single-open `Popover`s alongside Speed and Sync, and surfaces compatibility playback and non-blocking Loop notices without changing Source Time or score landmarks. `ConfirmDialog` handles destructive confirmations for leaving dirty Sync edits and resetting alignment. `ReplaceProjectFileDialog` handles Source Audio and Imported Tab replacement review (MIDI tuning/mapping/exclusions or Guitar Pro encoding/track/repeat/loss report), previews whether the Sync Map is preserved or resets with confirmation, and commits through `/api/v2` replacement routes. `Icon` is the shared icon renderer. Reka UI primitives are used where one fits. Base controls live under `frontend/app/components/base/`; see `docs/agents/repo-map.md` for file locations and dialog patterns.

Field Desk’s presentational motifs — the Library six-string tab strip/playhead and level meters — stay small local components unless reused; if they become shared components, add them to this inventory. They are decorative (`aria-hidden`) and never replace real controls or data.

## 8. Accessibility baseline

**WCAG 2.2 AA**:

- Body text contrast `≥ 4.5:1`; control-boundary outlines (`border.default`) and focus rings (`focus` on paper, `focus.on-hardware` on hardware) `≥ 3:1`, validated by `scripts/check-design-contract`.
- Full keyboard operation with a visible, tokenized focus ring. Never suppress it with `focus:outline-none`, `focus-visible:outline-none`, or plain `outline-none` on native interactive elements (`input`, `select`, `textarea`, `button`, `a`); `local/no-focus-outline-suppression` enforces both. Non-interactive dialog/popover containers may keep `outline-none` only while their focusable children retain visible focus rings. Focus rings must remain visible on both paper and dark hardware surfaces (`focus` / `focus.on-hardware`).
- Every control has an accessible label.
- Flags are never color-only: color + icon + label.
- Pointer targets at least `24px`; native range inputs use at least `h-6` (`local/pointer-target-size` enforces range-input height).
- Respect `prefers-reduced-motion`.
- The DOM transport/readout controls, Score Surface status and loop-handle controls, and Inspector are the accessible equivalent for alphaTab- and waveform-rendered content.
- Decorative Field Desk motifs are hidden from assistive technology and never convey information by motion or color alone.

## 9. Motion

- Functional motion plus restrained Field Desk ambient chrome motion.
- **Library chrome** may use continuous ambient loops: the six-string tab strip/playhead motif, level meters, and skeleton shimmer, plus hover/focus/entry transitions and row inversion feedback. Ambient motifs are decorative and `aria-hidden` where appropriate.
- **Studio Desk** motion is state-driven: selection/playback cursor, loop/transport state, and popover/dialog transitions. No decorative looping animation inside the score or transport.
- Panel/dialog transitions: `120–160ms`.
- Collapsible surfaces use purposeful, interruptible CSS transitions with no animation library:
  - **Inspector collapse/expand:** `280ms cubic-bezier(0.77, 0, 0.175, 1)` (`--rt-motion-collapse`, `--rt-ease-collapse`) on the Studio Inspector dock width; at narrow viewports the Inspector is a modal overlay drawer instead of a docked column. The inner panel fades, slides `16px`, and blurs `2px` as its track narrows to `0px`.
- The playhead and score cursor reflect the shared Source Time selection (or real transport state in later slices), not decorative animation.
- `prefers-reduced-motion` and the existing motion-off mechanism (the root `data-motion="off"` attribute) make collapses instant (durations and delays neutralized), stop ambient loops, and disable non-essential transitions.

## 10. Palette — Field Desk

Warm bone paper, black ink, signal orange, and dark hardware. The prototype palette is the source of truth; values below are adjusted only where WCAG 2.2 AA requires a separate text, control-boundary, or focus role. Flag tokens remain the reserved semantic alert palette and are not replaced by Field Desk accent orange.

### Theme surfaces and text

| Semantic token | Light (default) | Dark | Use |
|---|---|---|---|
| `surface.canvas` | `#ECE8DF` | `#141311` | App background / paper |
| `surface.default` | `#F4F0E8` | `#26221E` | Panels, main columns, and form fields |
| `surface.raised` | `#F8F4EC` | `#302B25` | Raised paper / score-adjacent surfaces |
| `surface.overlay` | `#F8F4EC` | `#2B2721` | Dialogs, menus, popovers on paper |
| `surface.sunken` | `#E4DED4` | `#141311` | Wells, inactive tracks, and recessed surfaces |
| `border.subtle` | `#D2CABD` | `#2B2722` | Dividers |
| `border.field` | `#B8B0A2` | `#3C3731` | Field Desk paper and tool outlines |
| `border.default` | `#857D70` | `#7F776B` | Control outlines |
| `border.strong` | `#171614` | `#5A5247` | Hover/emphasis outlines |
| `text.primary` | `#171614` | `#F1ECE2` | Body and headings |
| `text.secondary` | `#5F5A50` | `#B2AA9D` | Supporting labels |
| `text.muted` | `#686156` | `#999287` | Metadata |
| `text.disabled` | `#8D8578` | `#6F685D` | Disabled controls only; never active text |
| `accent` | `#933310` | `#FF9870` | Accessible text, icons, selection emphasis |
| `accent.fill` | `#F05A24` | `#FF6B2F` | Signal-orange fills and primary actions |
| `accent.fill-hover` | `#FF6F3B` | `#FF834E` | Fill hover |
| `on-accent` | `#17130F` | `#17130F` | Text/icon on accent fill |
| `focus` | `#171614` | `#FFB694` | Focus ring on paper surfaces |
| `focus.on-hardware` | `#FFB48F` | `#FFB694` | Focus ring on dark hardware surfaces |
| `danger` | `#A4231B` | `#FF7A6E` | Destructive action base |
| `danger.hover` | `#871A13` | `#FF958B` | Destructive hover |
| `danger.surface` | `#F3DDD7` | `#2B1614` | Destructive subtle surface |
| `danger.text` | `#7C1912` | `#FFA097` | Destructive label |
| `on-danger` | `#FFF8F2` | `#1B0B09` | Text/icon on danger fill |

### Hardware surfaces

| Semantic token | Light | Dark | Use |
|---|---|---|---|
| `surface.hardware` | `#171614` | `#201D1A` | Inspector, Transport, import module |
| `surface.hardware-raised` | `#26231F` | `#2B2721` | Raised hardware controls |
| `surface.hardware-overlay` | `#34302A` | `#38322B` | Hardware popovers and nested panels |
| `border.hardware` | `#3A342D` | `#403931` | Hardware control outlines |
| `border.hardware-subtle` | `#2B2722` | `#322C26` | Hardware dividers |
| `text.on-hardware` | `#F2EEE5` | `#F1ECE2` | Primary text on hardware |
| `text.on-hardware-muted` | `#ADA598` | `#ABA295` | Secondary text on hardware |
| `text.on-hardware-accent` | `#FFB48F` | `#FFB694` | Accessible accent labels and active states on hardware |
| `text.on-hardware-error` | `#F08A84` | `#F08A84` | Error text on hardware |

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

| Token | Light | Dark | Use |
|---|---|---|---|
| `score.surface` | `#F8F4EC` | `#2B2721` | Tablature background (warm paper in light, dark hardware paper in dark) |
| `score.ink` | `#171614` | `#F1ECE2` | Fret numbers and glyphs |
| `score.ink-muted` | `#5F5A50` | `#ABA295` | Measure numbers, secondary notation |
| `score.line` | `#8F8779` | `#4A443B` | Staff lines, stems, barlines |
| `score.line-soft` | `#D2CABD` | `#38322B` | Score dividers and tablature edge rules |
| `score.accent` | `#C23D12` | `#FF6B2F` | Score accent labels, active measure outlines, and hover emphasis |
| `score.cursor` | `#C23D12` | `#FF6B2F` | Playback cursor and beat highlight |
| `score.selection-bg` | `rgba(240, 90, 36, 0.14)` | `rgba(255, 107, 47, 0.16)` | Selected note/measure background |
| `score.loop-bg` | `rgba(240, 90, 36, 0.12)` | `rgba(255, 107, 47, 0.12)` | Loop Region range highlight |
| `wave.idle` | `#171614` | `#ABA295` | Idle Source Audio waveform bars |

## 11. Icons

- **Dependency**: `lucide-vue-next` `1.0.0` (ISC), tree-shakeable named icon imports only.
- **Single component**: every icon renders through a token-sized `Icon` component (`16px` / `20px` / `24px`; `2px` stroke by default). `local/icon-token-size` rejects class-based size overrides and any `size` prop value outside `16` / `20` / `24`.
- **One family for chrome**: transport, library, alignment, loop, EQ, and feedback glyphs come from Lucide. Any missing instrument/notation glyph is added as a local SVG drawn on the same 24px/2px-stroke grid, not from a second icon set. The Field Desk prototype's authored SVG sprite is not adopted as a second production icon family.
- **Accessibility**: icon-only buttons require an accessible label; decorative icons and Field Desk motifs are hidden from assistive technology (`aria-hidden`).
