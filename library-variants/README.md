# RiffTrace — Library + Project design studies

Five standalone, overdriven art directions for both the **Library** page and the **Studio Desk / Project** page. Each study keeps the existing RiffTrace feature set and copy, then wraps it in its own layout, typography, materials, and motion.

Nothing here is production code. Open either file directly; there is no build step, dependency, font download, or server.

```
open library-variants/index.html
open library-variants/project.html
```

The preview docks link to each other: **Project studies** from the Library dock, **Library studies** from the Project dock.

## The five studies

| # | Study | Default | Direction |
| --- | --- | --- | --- |
| 01 | **Field Desk** | Light | Bone paper, black ink, signal orange. Huge Swiss display heading, a six-string tab strip with a sweeping playhead, pulsing level meters, channel-numbered rows that invert on hover, and a dark hardware inspector/transport. |
| 02 | **Night Tape** | Dark | Warm analog studio after dark: black tolex, amber lamp glow, spinning tape reels, paper take sheets / paper score, and a serif-led session log. |
| 03 | **Patchbay** | Light | Aluminum modular rack: screws, tactile keys, rotary project knobs, and SVG patch cables that draw themselves between modules. |
| 04 | **Rack Teal** | Dark | Hardware-brutalist rack with a full teal action slab, tick ruler + sweeping playhead, and equalizer / VU motifs. |
| 05 | **Gig Poster** | Light | Riso-print setlist energy: newsprint cream, deep ink, teal and acid lime. Oversized condensed masthead, full-width billed project rows, a stamped saved-project seal, and a full-bleed dark-teal inspector/transport band. |

Every study also ships an alternate light/dark palette. Use the theme button in the preview dock; in the project preview the Inspector header also carries the theme toggle.

## Preview dock (meta only)

The floating bar at the bottom is **not part of any design**. It exists to drive the studies:

- **01–05 tabs** or `←` / `→` — switch studies. Number keys `1`–`5` also jump directly; `T` toggles the current study's theme.
- **Theme** — toggles the active study between its default and alternate palette.
- **State** — Library previews `Ready`, `Loading`, `Empty`, and `Error`. Project previews `Ready`, `Loading`, and `Error`. `Retry` returns to Ready where offered.
- **Motion** — switches interface motion off/on for the active study. OS `prefers-reduced-motion` is also respected.
- **Study knobs** — two per study:
  - Field Desk: Display/Lead size, Row density
  - Night Tape: Lamp glow, Take density
  - Patchbay: Cable sag, Hardware detail (screws/LED)
  - Rack Teal: Teal tint/glow, Rack density
  - Gig Poster: Lime wash, Rule weight (bold or hairline)

## Library preview — what is live

All five studies run the same Library logic against an in-memory list seeded with five realistic Practice Project summaries:

- Search across project name, audio filename, tab title, tab format, and tuning; exact no-match state with **Clear search**.
- **New project** and **Create Practice Project** open the full import dialog: name, tuning selector, audio + tab file inputs, MIDI preview or Guitar Pro report, confirmation checkbox, and commit button. Choose files in the dialog and commit adds the project to the browser list.
- Rename with title validation; delete with confirmation; both update the list and count immediately.
- Open project shows a preview-only toast noting that Studio Desk is previewed separately via the **Project studies** link in the dock.
- Loading skeletons, Empty state, Error + Retry state, and the search no-results state.
- Toast notifications are preview-only feedback. **Nothing is written to disk, localStorage, or the RiffTrace backend.** Reloading restores the seed list.

## Project preview — what is live

Each study renders a mock Studio Desk for **Midnight Riff — Take 04** (Midnight Riff, GP8, Rhythm Guitar, Drop D, 15.84 s, 8 measures, 38 notes):

- Source Audio waveform: click or use keyboard to seek the shared selection; Source Time clock; Sync Map popover; Replace audio dialog; Show/Hide Inspector.
- Imported Tab score: Authoritative badge, metadata, M1–M8 measure navigation, read-only tablature that fills the available width with natural string spacing, and scrolls both directions for larger tablatures, with shared selection, loop highlight and playhead, Replace tab dialog.
- Practice Transport: Play/Pause/Resume, Stop, Space shortcut, Source Time / Score position readouts, Speed popover (50/65/80/100%), Loop popover (Measure/Free, Start/End, Pre-roll, clear), Pocket EQ popover (bypass, Low-cut, Mid focus, High-cut, Reset).
- Inspector (docked at ≥1280px, drawer below): Sync controls — Sync mode, shared selection/readouts, derived performed tempo, pin Measure 1 / selected beat, anchor offset + Tempo Scale nudges, anchors list, Save Sync Map, Reset confirmation, Rename/Delete.
- Rename and Delete dialogs with their existing validation/copy; replace audio/tab dialogs with simulated review.
- Loading, Error + Retry, and Ready states; theme toggle; motion toggle; per-study knobs.
- **Nothing is persisted.** Reloading restores the mock project.

## Files

```
library-variants/
├── index.html                  # Library preview: shell, icon sprite, preview dock, toast
├── project.html                # Project preview: shell, icon sprite, preview dock, toast
├── README.md
├── css/
│   ├── base.css                # resets, motion rules, preview dock, shared dialog system
│   ├── v1-field-desk.css
│   ├── v2-night-tape.css
│   ├── v3-patchbay.css
│   ├── v4-rack.css
│   ├── v5-gig-poster.css
│   └── project.css             # Studio Desk structure, variant layers, popovers, responsive rules
└── js/
    ├── app.js                  # Library mock: seed data, templates, states, dialogs, events
    └── project.js              # Project mock: timeline/playback, tabs, sync, loop, EQ, dialogs
```

Temporary Playwright verification and screenshots live outside the repo in the session temp folder.

No production files were changed.
