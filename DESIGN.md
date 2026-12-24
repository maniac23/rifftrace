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

<!-- impeccable:design-map -->
Name: RiffTrace
Colors: primary: accent #2fa39a; tertiary: flag-overlap-base #9b7bff; neutral: surface-canvas #141311; warning: flag-low-base #e0a63a; danger: flag-out-base #e5534b; neutral: surface-default #1b1916 (+2 more in the sidecar)
Fonts: ui-sans-serif (display, numeric, body, control, label, badge); ui-monospace (mono)
Type sizes: display 19px, numeric 20px, body 14px, control 13px, label 10.5px, badge 11px, mono 10px
Spacing: 1 4px, 2 8px, 3 12px, 4 16px, 6 24px, 8 32px, 12 48px
Radius: sm 4px, md 6px, lg 10px, pill 999px
North Star: "The Studio Instrument Panel"
Rules:
- The Reserved Signal Rule. Verdigris is for interaction and playback; amber, red, and violet are never brand decoration and appear only when a corresponding Flag exists.
- The Theme-Bound Score Rule. Never use a fixed white tablature sheet inside dark chrome.
- The Tabular Digits Rule. Any number that changes, measures, or aligns—BPM, beat/bar counters, clock times, fret/string, confidence, and keycaps—uses tabular numerals so values never jitter as they update.
- The Structural Shadow Rule. If a surface is not structurally floating or docked above the canvas, use tonal contrast and a 1px border instead of a drop shadow.
Elevation:
- Panel: 0 12px 32px rgba(0, 0, 0, 0.34)
- Overlay: 0 24px 64px rgba(0, 0, 0, 0.5)
- Rim highlight: inset 0 1px 0 rgba(255, 255, 255, 0.18)
Don't:
- Don't hard-code palette values in components or use flag hues—amber, red, violet—as decorative accents.
- Don't place a fixed white score sheet inside dark chrome or let controls out-shout the tablature.
- Don't use glassmorphism, glossy bevels, neon "AI" gradients, oversized radii, or card-grid dashboard chrome.
- Don't rely on color alone to communicate state or hide labels behind icon-only controls without accessible names.
- Don't add an animation library for collapse/disclosure or animate non-essential chrome.
- Don't promise a full mobile editing suite; keep the compact single-column editor usable at narrow or zoomed desktop widths without a blocking gate.
Do:
- Do consume semantic tokens and Tailwind semantic utilities in components; raw primitives exist only to feed semantic roles.
- Do keep dark as the default theme, apply light through the root `data-theme` attribute, and let the Score Surface re-theme through its dedicated `score-*` tokens.
- Do pair every Flag with color, icon, and label in badges, waveform markers, and Inspector summaries.
- (+3 more)
Components (14): Buttons, Inputs and controls, Flags, Motion, Primary Button, Secondary Button, Danger Button, Select Field, Number Input, Switch, Flag Badges, Project Card, Command Bar, Score Surface
Full: .impeccable/design-full.md (read a section when you need its detail)
