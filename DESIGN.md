---
name: RiffTrace
description: Warm, notation-first studio instrument panel for turning recorded guitar riffs into editable tablature.
colors:
  surface-canvas: "#141311"
  surface-default: "#1b1916"
  surface-raised: "#24211d"
  surface-overlay: "#2d2924"
  surface-sunken: "#100f0e"
  border-subtle: "#2e2a24"
  border-default: "#403a32"
  border-strong: "#5c5448"
  text-primary: "#ede8df"
  text-secondary: "#c4bcae"
  text-muted: "#a39a8b"
  text-disabled: "#6f685d"
  accent: "#2fa39a"
  accent-hover: "#3cb5ac"
  accent-active: "#27877f"
  on-accent: "#0b1f1d"
  focus: "#6fd6ce"
  flag-low-base: "#e0a63a"
  flag-low-subtle: "#332a18"
  flag-low-text: "#e0a63a"
  flag-out-base: "#e5534b"
  flag-out-subtle: "#33201d"
  flag-out-text: "#f08a84"
  flag-overlap-base: "#9b7bff"
  flag-overlap-subtle: "#2a2440"
  flag-overlap-text: "#9b7bff"
  score-surface: "#191714"
  score-ink: "#ede8df"
  score-ink-muted: "#a39a8b"
  score-line: "#6f675b"
  score-cursor: "#2fa39a"
  score-selection-bg: "rgba(47, 163, 154, 0.22)"
typography:
  display:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "19px"
    fontWeight: 600
    lineHeight: "24px"
    letterSpacing: "-0.015em"
  numeric:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: "1"
    fontFeature: "tnum"
  body:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "1.45"
  control:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 500
  label:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "10.5px"
    fontWeight: 600
    letterSpacing: "0.14em"
  badge:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: "1"
  mono:
    fontFamily: "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace"
    fontSize: "10px"
    fontWeight: 400
rounded:
  sm: "4px"
  md: "6px"
  lg: "10px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "6": "24px"
  "8": "32px"
  "12": "48px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "32px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-primary-active:
    backgroundColor: "{colors.accent-active}"
  button-secondary:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.text-primary}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "32px"
  button-danger:
    backgroundColor: "{colors.flag-out-subtle}"
    textColor: "{colors.flag-out-text}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "32px"
  input-select:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.text-primary}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "0 28px 0 8px"
    height: "32px"
  input-number:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.text-primary}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    height: "32px"
  flag-low-badge:
    backgroundColor: "{colors.flag-low-subtle}"
    textColor: "{colors.flag-low-text}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    padding: "0 8px"
    height: "24px"
  flag-out-badge:
    backgroundColor: "{colors.flag-out-subtle}"
    textColor: "{colors.flag-out-text}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    padding: "0 8px"
    height: "24px"
  flag-overlap-badge:
    backgroundColor: "{colors.flag-overlap-subtle}"
    textColor: "{colors.flag-overlap-text}"
    typography: "{typography.badge}"
    rounded: "{rounded.sm}"
    padding: "0 8px"
    height: "24px"
  project-card:
    backgroundColor: "{colors.surface-default}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.lg}"
    padding: "12px"
    width: "100%"
  score-surface:
    backgroundColor: "{colors.score-surface}"
    textColor: "{colors.score-ink}"
    rounded: "{rounded.md}"
---

# Design System: RiffTrace

## Overview

**Creative North Star: "The Studio Instrument Panel"**

RiffTrace should read as warm utilitarian restraint: a compact piece of studio hardware built around engraved tablature. Matte charcoal and bone surfaces, tight controls, and a single cool verdigris signal make the working instrument feel precise and quiet rather than glossy or dashboard-like.

DAW transport clarity and engraved notation legibility anchor the hierarchy, while hardware-like controls stay compact and purposeful around the Score Surface. Chrome recedes so the tablature remains the primary read. It rejects consumer music-app "AI" gradients, neon or purple brand signatures, glassmorphism, and card-grid dashboard patterns; gradients are acceptable only as subtle functional depth, never as brand shorthand.

Dark is the default theme; light mirrors the same semantic roles on warm paper with dark charcoal ink. The theme switches on the root `data-theme` attribute, and the Score Surface follows the active theme through dedicated `score-*` tokens rather than hard-coded paper colors.

**Key Characteristics:**
- Warm charcoal and bone neutrals with a cool verdigris interactive signal and reserved amber, red, and violet flag hues.
- Dense desktop-first layout: 28–32px controls, 24–28px Inspector rows, 12–16px panel padding, 4px rhythm.
- Notational gravity: tablature is the visual anchor and keeps its own theme-bound surface.
- Warm-hardware restraint: matte tonal layers, 1px outlines, soft structural shadows, 4–10px radii, no glass or decorative gradients.
- Functional motion only: 120–160ms state feedback, 280ms Inspector collapse, 350ms settings disclosure, reduced-motion snaps.

## Colors

The palette pairs warm, low-chroma charcoal and bone neutrals with oxidized verdigris as the single interactive signal; amber, red, and violet exist only to identify Flags.

### Neutral surfaces and ink

- **Warm Charcoal** (`surface-canvas`, `surface-default`, `surface-raised`, `surface-overlay`, `surface-sunken`): the dark theme steps from `#141311` canvas and `#100f0e` sunken wells through `#1b1916` panels, `#24211d` raised controls, and `#2d2924` overlays. Borders climb `#2e2a24` → `#403a32` → `#5c5448` as state or framing strengthens.
- **Warm Paper** (`[data-theme='light']`): the light theme swaps the same roles to `#efe9df` canvas, `#f8f3ea` panels, `#fdfaf4` raised controls, `#fffdf8` overlays, `#e6dfd2` wells, and borders `#ded5c7` → `#c9bfb0` → `#a79d8d`.
- **Bone Ink** (`text-primary`, `text-secondary`, `text-muted`, `text-disabled`): dark-theme text climbs from disabled `#6f685d` through muted `#a39a8b` and secondary `#c4bcae` to bone `#ede8df`; light reverses to `#1b1916`, `#4a453c`, `#655e53`, and disabled-only `#8d8578`. Disabled values never carry active content.

### Verdigris signal

- **Verdigris** (`accent`): cool teal `#2fa39a` dark / `#1b6e68` light marks interactive emphasis, selection, active toggles, and playback cursor. `accent-hover` (`#3cb5ac` / `#155a54`) and `accent-active` (`#27877f` / `#124f4a`) carry pointer progression; `on-accent` (`#0b1f1d` / `#f8f3ea`) is the only text/icon color on accent fills. `focus` (`#6fd6ce` / `#1b6e68`) draws the 2px focus outline.

### Flag hues and score palette

- **Flag tokens** always arrive as base, subtle, and text triples. Dark defaults: amber **Low confidence** base/text `#e0a63a`, subtle `#332a18`; red **Out of range** base `#e5534b`, subtle `#33201d`, text `#f08a84`; violet **String overlap** base/text `#9b7bff`, subtle `#2a2440`. Light overrides: amber `#7a5200` on `#f4e7c9`; red `#a3281f` on `#f6ddd9`; violet `#5b3fbf` on `#eae3f8`; text matches the base hue. Dark red base is for graphics and borders; lighter red text holds contrast for labels.
- **Score tokens** are their own theme-bound family: surface `#191714` dark / `#fbf7ef` light, ink `#ede8df` / `#1b1916`, muted ink `#a39a8b` / `#655e53`, line `#6f675b` / `#8d8578`, cursor `#2fa39a` / `#1b6e68`, selection `rgba(47, 163, 154, 0.22)` / `rgba(27, 110, 104, 0.16)`.

**The Reserved Signal Rule.** Verdigris is for interaction and playback; amber, red, and violet are never brand decoration and appear only when a corresponding Flag exists.

**The Theme-Bound Score Rule.** Never use a fixed white tablature sheet inside dark chrome. The Score Surface consumes `score-*` tokens so ink, staff lines, cursor, and selection flip with the theme.

## Typography

**UI and body:** `ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`. The system stack keeps the product local, fast, and neutral. Tabular numerals (`font-variant-numeric: tabular-nums`) lock BPM, beats, fret/string positions, confidence, and clocks.

**Monospace keycaps:** `ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace` is reserved for shortcut keycaps (`.rt-kbd`, 11px in 20px-tall bordered chips).

**Notation:** alphaTab's bundled Bravura music font renders the Score Surface through locally served font files; it is never reused for interface labels.

### Hierarchy

- **Display** (19px/24px, weight 600, tracking -0.015em): editor project title and library heading; compact enough to sit inside dense desktop chrome.
- **Numeric readout** (20px/1, weight 600, tabular): the selected note's concert pitch in the Inspector; smaller numeric fields use 11–13px tabular type.
- **Body** (14px/1.45, weight 400): default application copy and empty-state descriptions.
- **Helper prose** (12px/1.55, weight 400, `text-helper` / `--rt-text-helper`): guidance sentences, warnings, settings notes, and other multi-line explanations. 11px is the floor for compact labels, metadata, keycaps, and button text—not long helper copy.
- **Control** (13px, weight 500): standard buttons and fields; compact size drops to 12px, large button to 14px.
- **Label** (11px, weight 600, uppercase, tracking 0.10–0.15em): section eyebrows and panel metadata; weight 500 is used for chips and badges at 11–12px.
- **Keycap** (mono 11px): `<kbd>` shortcut chips in tooltips and the shortcuts popover.

**The Tabular Digits Rule.** Any number that changes, measures, or aligns—BPM, beat/bar counters, clock times, fret/string, confidence, and keycaps—uses tabular numerals so values never jitter as they update.

## Layout

Desktop-first, built for a working editor at **≥1280px** and bounded to a **1680px** editor canvas; the library uses a **1480px** canvas. Views sit inside an `h-dvh` shell with a 48px Command Bar and an internal scroll region.

- **Library:** two-column layout at ≥1024px—flexible Project List plus a 340px side rail, widening to a 372px rail and 20px gap at ≥1280px. Project Cards form two columns from ≥768px.
- **Editor workspace:** at ≥1280px the main column and a docked Inspector (360px wide, max 880px tall, min 560px tall, sticky top offset of 12px within the remaining viewport) share a grid with a 12px gap and a 16px column gap. Collapsing the Inspector animates its track and gap to 0px so the workspace becomes a single full-width column; the reopen control sits beside the project title.
- **Workspace anatomy:** at `≥1280px` the single-row 48px Command Bar carries project title, compact transport, tempo, time signature, quantization menu, compact tuning picker, export, design-reference, shortcut, and theme controls. At `1024–1279px` musical controls wrap to a second row (about 85px total); full FlagSummary is hidden below 1536px and lives in the Inspector, and the brand wordmark hides at 1280–1359px. Below 1024px the bar keeps identity/export/utilities and the editor falls back to the transport strip plus below-score Transcription settings panel. A collapsible **Analysis settings** panel remains below the score at desktop widths; the duplicate metadata header is omitted in Command Bar mode (title tooltip/Inspector retain metadata).
- **Inspector drawer:** 1024–1279px uses a right-side drawer (up to 400px wide) opened from the header. Below 1024px—including 200% zoom at 720×450—the editor remains usable with a single-column layout and the same Inspector drawer; the compact Library is usable without a modal gate. Dense desktop remains the primary target.
- **Density:** 4px base grid; spacing steps 4, 8, 12, 16, 24, 32, 48px. Controls are 28–32px tall (28/32/36px buttons by size), Inspector rows stay 24–28px, panels use 12–16px padding, and chips sit 6–8px apart. The Prototype footer is a docked flow strip below the workspace, so content needs no overlay clearance.
- **Settings grid:** the below-score Analysis settings panel (desktop Command Bar mode) is a single left-aligned column up to `max-w-xl`. The `<1024px` fallback Transcription settings panel is single-column on compact widths and keeps the shared sticky-collapsible header; panel controls use the 32px height and compact bar controls use the 28px `sm` size.

Dense desktop is the default: breakpoints exist to protect the workspace by docking or collapsing the Inspector, not to invite a mobile layout. Spacing, heights, and component padding stay on the 4px scale; use tonal separation and borders before adding off-grid air.

## Elevation & Depth

Depth is tonal first, shadow second: surfaces step from sunken wells through default panels, raised headers, and overlay surfaces; 1px borders define most edges. Shadows appear only on structural or floating layers—docked Inspector, score/waveform/transport panels, dialogs, popovers, menus, and toasts—not as hover lift on cards.

**Shadow Vocabulary**
- **Panel** (`0 12px 32px rgba(0, 0, 0, 0.34)` dark; `0 12px 28px rgba(61, 51, 37, 0.12)` light): docked Inspector, score surface, waveform and transport strips, and compact floating panels.
- **Overlay** (`0 24px 64px rgba(0, 0, 0, 0.5)` dark; `0 24px 56px rgba(61, 51, 37, 0.2)` light): dialogs, popovers, shortcut sheets, and toasts.
- **Rim highlight** (`inset 0 1px 0 rgba(255, 255, 255, 0.18)`): reserved for the small verdigris brand tile in the Command Bar, not repeated as a glass effect.

**The Structural Shadow Rule.** If a surface is not structurally floating or docked above the canvas, use tonal contrast and a 1px border instead of a drop shadow. No hover lift, glossy bevels, or glassmorphism.

## Shapes

Corners are compact and hardware-like: 4px for small controls, chips, badges, keycaps, and inputs; 6px for standard buttons and small wells; 10px for panels, Project Cards, dialogs, and overlays. Pills (`999px`) are restricted to switches and numeric counters.

Borders are always 1px and semantic: subtle for internal dividers and panel edges, default for control outlines, strong for hover, emphasis, and drawer framing. Flag badges pair their subtle fill with a 1px flag-base outline. Clipping is structural—panels and dialogs use rounded overflow-hidden containers—not decorative cut corners.

Stay between 4px and 10px on rectangular surfaces. Reserve full rounding for switches and numeric counters so controls keep a compact studio-hardware silhouette.

## Components

### Buttons

**Character:** quiet tactile hardware; compact rectangles that answer on hover and press without lifting.

- **Primary (`Button variant="primary"`):** verdigris `accent` fill, `on-accent` label, 6px radius at md (4px at sm), height 28/32/36px for sm/md/lg, horizontal padding 10/12/16px, 12/13/14px control type. Hover `accent-hover`; pressed `accent-active`; disabled 45% opacity; loading sets `aria-busy`.
- **Secondary:** `surface-raised` fill, `text-primary` label, 1px `border-default`; hover moves to `surface-overlay` with `border-strong`.
- **Ghost:** transparent until hover, then `surface-raised` and `text-primary`; used in the Command Bar and toolbars.
- **Danger:** `flag-out-subtle` fill, `flag-out-base` border, `flag-out-text` label; hover fills `flag-out-base` with `surface-canvas` text. Reserved for destructive actions.
- **Accent outline:** `accent/10` fill with `accent` border and text; hover fills `accent` with `on-accent`. Toggled buttons use `surface-overlay`, `text-primary`, and `border-strong` with `aria-pressed`.
- **Icon buttons (`IconButton`):** 28px (sm) or 32px (md) square at 4px radius; ghost default, bordered secondary, accent primary, or flag-text danger. Every icon-only control needs an `aria-label` and tooltip where helpful.

### Inputs and controls

- **Select (`base/Select`):** 28px sm / 32px md height; `surface-sunken` fill, 1px `border-default`, 4px radius, 8px left padding, 28px right padding for the chevron; 12px sm / 13px md text. Hover strengthens the border; focus turns it `accent`; disabled uses 45% opacity.
- **Number input (`base/NumberInput`):** 32px tall (28px in `sm` compact bars) at 4px radius on `surface-sunken`; central 13px (12px in `sm`) tabular input with optional 24px-wide minus/plus steppers and 11px muted suffix. `focus-within` turns the border `accent`; disabled uses 45% opacity.
- **Switch (`base/Switch`):** pill track 32×18px md (28×16px sm) with a 12px (10px sm) sliding thumb; off is sunken with `border-default`, on is `accent` fill with `on-accent` thumb. The button hit area is 24px tall around the visual track. An accessible label is always required.
- **Slider (`base/Slider`):** `.rt-range` native range with a 24px hit area, 4px token-colored track fill, and a 16px thumb; disabled cuts opacity to 45%. Pair with an exact numeric field when values matter, as in Tempo and Analysis.

### Flags

- **Flag badges (`FlagBadge`):** 24px tall at both sizes, 4px radius, 1px flag-base border, flag-subtle fill, flag-text label; 11/12px weight 500 with 12px icon. Low-confidence uses amber + `TriangleAlert`; out-of-range uses red + `OctagonAlert`; string-overlap uses violet + `Layers`. The title carries the full description. Always color + icon + label; row aria-labels include the flag label.
- **Flag presentation beyond badges:** waveform markers and score flags repeat the flag's hue, type-specific Lucide icon, and accessible label, and add a distinct outline shape (low-confidence dashed pill, out-of-range solid square, string-overlap dotted rounded box). The selected marker always shows its short label; hover or keyboard focus reveals the label on inactive markers. The Inspector summary lists counts by flag, and selecting a flagged note reveals an inline explanation band using the matching subtle fill.

### Cards and workspace surfaces

- **Project Card:** `surface-default`, 1px `border-subtle`, 10px radius, 12px padding, no shadow; hover uses `border-strong` and `surface-raised`. The card uses `min-w-0`, a two-line clamped title with the full title in `title`, and a footer pinned with `mt-auto`; grid rows use `items-start` so flagged cards never stretch siblings. Contains an audio tile, 13.5px semibold title, 12px muted meta, mini-waveform strip, 24px metadata chips, and a footer with updated label, duration, and arrow turning `accent` on hover. Status lists type-aware flag badges with counts or shows an accent check + **Transcribed**.
- **Workspace panels:** Score Surface, Waveform, Transport, Transcription/Analysis settings use `surface-default`, a 1px subtle border, 10px radius, and panel shadow. Headers use raised or default strips with 1px subtle dividers and 12px horizontal padding. The Score Surface consumes only `score-*` tokens with a transparent alphaTab surface; the score host is auto-height (`min-h-[240px]`) and re-renders when its width changes, so notation is never clipped. Unplayable notes omitted from the engraving trigger a warning strip in `flag-out` tokens with singular/plural copy.
- **Inspector:** right-docked 360px card; raised header with a 24px icon tile, 12.5px semibold title, 11px tabular note summary, `Add note` secondary sm button, and ghost collapse/close controls. The Note List is capped at 38% of the pane and scrolls the active row into view; selected rows use `surface-overlay` plus a 2px accent ring. The lower Note Editor has one scroll region with the **Why this note needs review** explanation at the top, then **Pitch**, **Where to play it**, confidence, review status (`unreviewed`/`confirmed`, persisted through the API), `editedByUser` origin chip, and collapsed Technical details; the **Confirm note** / **Remove note** footer stays fixed. Escape and confirmation restore focus to the triggering card action.
- **Command Bar:** 48px single-row top bar on `surface-default` with a 1px subtle bottom divider at ≥1280px (two-row wrap at 1024–1279px; fallback strip below 1024px). Brand button: 28px accent tile with 16px waveform icon and 13px semibold wordmark hidden at 1280–1359px; small uppercase 11px badge in a sunken chip; breadcrumb/library text 12–13px; project title with metadata tooltip; compact transport (skip/play-pause/stop/loop, clock + bar/beat), tempo number input, time-signature select, quantization popover, compact tuning picker, and full FlagSummary (≥1536px only). Right side: Export, Undo/Redo, Design system ghost button, shortcuts popover trigger, and bordered theme toggle.
- **Feedback and overlays:** dialogs and popovers use `surface-overlay`, `border-default`, 10px radius, overlay shadow, and 12–16px padding over a translucent dimmed overlay with no backdrop blur. Toasts stack **bottom-right** at up to 360px wide, 6px radius, overlay fill and shadow, 12px padding, with status icon, title, message, and optional action. At most one action toast is kept; newer edits clear it and Delete/Confirm actions bind Undo to their own snapshot. The host measures the footer/Inspector/drawer for clearance; while the Design System overlay is open, external toasts are suppressed and its demo toast renders inline. Error banners use inline `flag-out-subtle` fills with a retry action; empty states pair a compact icon badge with a semibold title and muted explanation.

### Motion

- **State feedback:** color, border, and transform changes use 120ms `cubic-bezier(0.2, 0.8, 0.2, 1)`; panel reveals use 160ms. No decorative loops.
- **Collapse and disclosure:** Inspector grid track/gap move over 280ms `cubic-bezier(0.77, 0, 0.175, 1)` with a 16px slide and 2px blur; settings disclosure moves over 350ms `cubic-bezier(0.215, 0.61, 0.355, 1)` through `1fr ↔ 0fr` rows with a 6px slide and 2px blur; the chevron rotates 90° on the individual `rotate` property. Collapsed content is `inert` and `aria-hidden`, and focus hands off to the toggle.
- **Reduced motion:** durations and delays are neutralized so panels snap open or closed. Playhead and cursor movement remain functional transport state.

## Do's and Don'ts

### Do:

- **Do** consume semantic tokens and Tailwind semantic utilities in components; raw primitives exist only to feed semantic roles.
- **Do** keep dark as the default theme, apply light through the root `data-theme` attribute, and let the Score Surface re-theme through its dedicated `score-*` tokens.
- **Do** pair every Flag with color, icon, and label in badges, waveform markers, and Inspector summaries.
- **Do** keep controls at 28–32px, panel padding at 12–16px, and spacing on the 4px rhythm so the editor stays dense and scannable.
- **Do** use 1px semantic borders and structural shadows only on floating or docked layers.
- **Do** keep the 2px `focus` outline visible, give icon-only controls accessible labels, and honor `prefers-reduced-motion`.

### Don't:

- **Don't** hard-code palette values in components or use flag hues—amber, red, violet—as decorative accents.
- **Don't** place a fixed white score sheet inside dark chrome or let controls out-shout the tablature.
- **Don't** use glassmorphism, glossy bevels, neon "AI" gradients, oversized radii, or card-grid dashboard chrome.
- **Don't** rely on color alone to communicate state or hide labels behind icon-only controls without accessible names.
- **Don't** add an animation library for collapse/disclosure or animate non-essential chrome.
- **Don't** promise a full mobile editing suite; keep the compact single-column editor usable at narrow or zoomed desktop widths without a blocking gate.
