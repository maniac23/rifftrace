# RiffTrace Prototype Notes — Issue #8

Status: **validated with user and refined** (Dec 16 2026). Visual direction, flags, and flows approved; Inspector and Transcription settings made collapsible per feedback. Issue [#8](https://github.com/maniac23/rifftrace/issues/8) resolved. Prototype design implementation record: [prototype-design-record.md §12–§14](prototype-design-record.md#12-prototype-implementation-record-8). Live production contract: [design-system.md](design-system.md). Issue [#9](https://github.com/maniac23/rifftrace/issues/9) later reviewed the §5 Command Bar with a prototype-only toggle (see [Command Bar prototype review](#command-bar-prototype-review-issue-9-dec-16-2026)) and finalized the production contracts in `docs/`; the prototype remains a throwaway mock.

The prototype source is archived at commit `bfc5221` and is not present in `HEAD`. Retrieve archived files with `git show bfc5221:<path>` (for example `git show bfc5221:frontend/app/lib/alphatex.ts`); paths in this document refer to that archived commit, while the production frontend lives in `frontend/` on `HEAD`.

This is a **throwaway, clickable Nuxt 4 SPA prototype** with mock project data. It has no real audio pipeline, backend, database, authentication, or file downloads. The purpose is to validate the Verdigris Studio design system, component inventory, dense desktop editor workflow, and flag/state presentation before the MVP build. The prototype's mock `artist`/`key`/placeholder analysis fields and old solver shortcuts are not the production contract; canonical schemas and rules are in [data-model.md](data-model.md), [api.md](api.md), and [product-spec.md](product-spec.md).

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

The prototype keeps projects and edits in browser `localStorage` under `rifftrace-workspace-v1`; a browser refresh restores your Projects, notes, and settings. **Restore demo projects** resets the workspace to the three seeded demo Projects. Theme remains stored separately under `localStorage['rifftrace-theme']`.

## What is real vs. mocked

| Area | In the prototype |
|---|---|
| Project list and upload | Mock Projects and a simulated upload/analyzing pipeline. Dropping or choosing a file, or clicking **Use sample take**, progresses through uploading and analyzing and adds a fourth mock Project. Shared copy names WAV, MP3, M4A, OGG, and FLAC and the 60-second / 25MB limit. |
| Waveform | Deterministic SVG mock waveform generated from a seed, with type-aware flag markers (Lucide icon, tone, and outline shape: dashed pill / solid square / dotted box) that cluster rather than truncate when several sit close together. The selected marker shows its short label; hover or focus reveals it on others. No audio is loaded and `wavesurfer.js` is not wired yet. |
| Transport | Simulated Play/Pause/Stop, seek by clicking the waveform, keyboard Left/Right beat stepping, and loop region toggle using an interval timer. |
| Tablature | **Real** alphaTab `1.9.0` layout/rendering from alphaTex generated deterministically from the active Project. Tuning, tempo, time signature, note positions, and tie/rest engraving update live. Bravura fonts are served locally from `public/font/`. The score carries a store-synced playhead cursor, selected-note highlight, and clickable flag markers aligned from alphaTab `boundsLookup` in a `z-index: 2` annotation layer above the surface; markers use the flag's Lucide icon, shape, and short label on active/hover/focus. The host is auto-height (`min-h-[240px]`, no fixed clip) and re-initializes after width changes. |
| Note model and solver | **Real** prototype implementation of `docs/data-model.md`: pitch/fret/string relationship, position locking, tie-breaking, open-string preference, out-of-range, overlap, and low-confidence flags, tempo preservation in beats, time-signature measure rebuild, and quantization preview/apply. Low-confidence notes can be confirmed, edits can be undone/redone, and origin stays honest as Detected / Added by you / Edited by you. |
| Exports | Mocked loading/toast flow for the six product-spec formats, grouped into **Score & tablature** (PDF `.pdf`, Guitar Pro 7 `.gp`, MusicXML `.musicxml`, ASCII `.txt`) and **Data & interchange** (MIDI `.mid`, Project JSON `.json`), with a live export manifest. Selecting a format keeps the menu open with a disabled spinning row and “Preparing … export…” status. No file is written. |
| Theme | Manual dark/light toggle persisted locally and applied at the root `data-theme` before paint. alphaTab colors are re-read from semantic CSS variables on theme change. |

## How to drive the prototype

The **Prototype** footer docked below the workspace is the state switcher; it is not a product surface. Because it occupies its own layout strip, it never covers the editor, settings, or compact Library.

- **Library view:** `Ready`, `Loading`, `Empty`, `Error` switch the project list state. `Idle`, `Uploading`, `Analyzing`, `Failed` switch the Upload Dropzone state.
- **Editor view:** `Default`, `Low confidence`, `Out of range`, `String overlap` load the mock scenarios into the active Project. Changing scenario stops playback and resets prototype edits for that Project. `Design system` opens the live reference overlay. The **Chrome** group switches `Settings panel` / `Docs Command Bar` (prototype review of the §5 Command Bar; see below). Use the bar’s chevron to collapse it to a small **Prototype controls** toggle; it hides automatically while the mobile-width Inspector drawer is open.
- **Command Bar:** Undo/Redo buttons with descriptive labels, theme toggle (`Switch to light/dark theme`), keyboard-shortcuts popover, and **Design system**. In the editor it also carries the mocked **Export** menu (grouped formats + live manifest) and breadcrumb back to the Library. The global flag summary is type-aware (**Low confidence ×2**, **Out of range ×1**, **String overlap ×1**, or **Transcribed**); in Docs Command Bar mode it appears only at ≥1536px.
- **Keyboard:** `Space` play/pause, `←`/`→` step one beat, `Home` skip to start, `L` toggle loop, `J`/`K` next/previous flagged note (focuses and announces the selected row), `Cmd/Ctrl+Z` undo, `Shift+Cmd/Ctrl+Z` (or `Ctrl+Y`) redo, `Esc` close the Inspector drawer or a dialog. A focused waveform responds to `←`/`→` in ±0.5s; focused sliders keep native arrow behavior; Space on a button/switch keeps native activation. Shortcuts are ignored while typing or while a dialog is open. J/K hints and shortcut entries are hidden when no flags exist.
- **Inspector (right):** ≥1280px docks the Inspector on the right and keeps it pinned while scrolling (its height reserves the Command Bar, Prototype footer, and 12px top/bottom offsets, so the header never slides behind chrome). The Note List defaults to flagged notes when flags exist, stays capped at 38% of the pane (132px minimum) and scrolls the active row into view. Below it, the selected-note editor opens with **Why this note needs review** (flag rationale and overlap-partner link), followed by **Pitch**, then **Where to play it** (String, Fret, Lock, alternative positions), a single confidence meter, and collapsed Technical details; the editor's fields scroll in one region while **Confirm note** / **Remove note** stays fixed. **Confirm note** resolves a low-confidence flag, moves to the next flagged note, and offers **Undo** in the toast. **Collapse Inspector** reclaims the full-width workspace; reopen with **Inspector** beside the project title.
- **Transcription settings:** below the score, the section header collapses/expands tuning, tempo, meter, quantization, and analysis controls while keeping a live summary. Analysis sliders each pair with an exact number input.
- **Compact layout:** below 1024px (including 200% zoom at 720×450 and narrow 390×844) there is no blocking gate. The Library is a single-column list with search first, Projects next, and upload/notes after; cards stay within the viewport with long titles clamped to two lines. The editor reflows to one column and opens the Inspector as a drawer. The Prototype footer hides while the drawer is open. Overlays are plain dimmed surfaces without backdrop blur.

## Scenario map (mock data)

| Scenario | Seeded behavior | What to look for |
|---|---|---|
| `Default` | Clean Neon Tide performance data (79 notes, Standard E, 92 BPM, 4/4, 8 bars) | Dense editor layout, real engraved tablature, note list, Inspector, transport, settings |
| `Low confidence` | Notes at beats 10 and 26 detected at 56% confidence against the 70% threshold | Amber dashed `Low confidence` triangle markers (two waveform + two score, label visible on active, hover/focus on inactive), confidence meter with threshold tick, Inspector explanation |
| `Out of range` | Detected G6 (MIDI 91) at beat 12.5 has no playable string/fret ≤24 | Red `Out of range` badge, “1 note cannot be shown in the tablature. It has no playable string and fret in this tuning. It is still kept in the note list and Inspector.” warning above the score, note preserved with visible **No position** instead of a dash |
| `String overlap` | Two locked notes collide on string 3 (frets 7 and 9 overlapping in time) | Violet dotted `String overlap` layers marker (waveform + score), single-voice alphaTex with tied held notes, overlap explanation and partner link (`D4 · beat 6.5`) at the top of the selected-note editor |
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
- **Upload:** `Failed` shows the upload error banner with retry and choose-another actions; `Idle` resets; **Use sample take** advances through Uploading → Analyzing → adds `Neon Tide Take 4` with a success toast.
- **Editor scenarios:** all four mock scenarios load without overwriting the active Project id; low-confidence, out-of-range, and string-overlap presentations render as described above; alphaTab renders real SVG score output in each scenario with no fallback/canvas errors.
- **Transport:** Play/Pause advances and stops the simulated clock; waveform and loop controls are present and interactive; keyboard shortcuts are bound at the window level and suppressed while a note input or dialog is focused.
- **Inspector editing:** lock position toggles; changing fret `2 → 3` on a locked string-4 note raises pitch E3 → F3 and locks it; stepping pitch down re-derives an unlocked position; Add note creates a new user note at the snapped playhead; Delete opens a confirmation dialog and removes the note; note count and alphaTab re-render update.
- **Tuning:** Standard E → Drop D via the tuning popover preserves 79 notes and re-solves positions; Custom tuning dialog opens with six string editors, live low→high preview, built-in-match hint, reset, cancel, and apply. Changing String 6 from 40 (E2) to 38 (D2) previewed “Matches a built-in tuning: Drop D.” and applied as `Drop D copy` with the score header “Guitar Dropped D Tuning”.
- **Tempo and meter:** tempo input 92 → 120 updates BPM and seconds/beat while beat positions stay fixed; time signature 4/4 → 3/4 rebuilds measures from 8 to 11 and re-engraves with ties across bar lines.
- **Quantization:** grid select switches `1/16` ↔ `1/8`; preview reports affected starts/durations; **Quantize…** opens an AlertDialog with Cancel/Quantize notes; confirming updates quantization settings and the score; disabling is handled separately.
- **Export:** Export popover lists six entries grouped in Score & tablature (PDF, Guitar Pro 7, MusicXML, ASCII tablature) and Data & interchange (MIDI, Project JSON) with matching extensions and a live manifest. Selecting **PDF** keeps the popover open, marks that row busy/disabled with `Preparing PDF export…`, then clears and shows “PDF export prepared — neon-tide-hook-idea.pdf · simulated download — no file written in this prototype.” No console errors.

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

### Critique follow-up (Dec 16 2026)

The user approved fixing all 24 findings from `.impeccable/critique/2026-12-16T11-07-35Z__frontend.md` while keeping the Verdigris Studio look and making the tablature the active review surface. Implemented and verified in the browser:

- **Review loop / synchronization:** `Confirm note` resolves low-confidence flags, advances to the next flagged note, updates score/waveform/list counts, and exposes Undo. Undo restores both flagged notes, selection, and the transport clock (`0:16.9 → 0:06.5` in the checked flow). Score cursor, selection highlight, and flag markers come from alphaTab bounds; waveform markers cluster instead of truncating; the Note List auto-scrolls selection into view; programmatic selection seeks the playhead.
- **Editing truth / history:** stepping selected pitch C4 → C#4 marked the note **Edited by you**, updated the score marker label, and enabled `Undo pitch change`. Snapshot history covers tuning, tempo, meter, quantization, analysis settings, pitch, position, lock, confirm, delete, and add, with coalesced rapid edits and Command Bar + keyboard + toast Undo/Redo.
- **Accessibility / controls:** minimum 11px functional text and no small-text findings in a computed-style scan of the dark editor and light library; no text-contrast fails in the dark editor scan; 24px hit areas for range inputs, switches, and score/waveform markers; paired number inputs in Analysis settings; conflict-free keyboard handling and a shared shortcut map; modal gate with compact Library fallback. Waveform and score markers pair color with type-specific Lucide icons (`TriangleAlert` / `OctagonAlert` / `Layers`), distinct outline shapes (dashed pill / solid square / dotted box), and a short visible label on the selected marker (and on hover/focus for others); score markers sit above the alphaTab SVG canvas and expose `aria-pressed` / `data-active`.
- **Layout / overlays:** toasts anchor bottom-right at ≤360px and stack upward, measuring the footer strip and docked Inspector or open drawer so they stay clear. The Prototype controls now live in a 47px opaque flow footer below `<main>` (no blur/shadow), so the main scroll area ends at the footer top exactly; the Inspector reserves header + footer clearance and sits 12px above it. Compact Library serves Projects first and upload/notes after. See the second-critique section below for measurements.
- **Marker colorize checks:** Headless Chrome CDP verified dark/light themes and all three flag states. `Low confidence` → 2 waveform + 2 score markers, dashed pill radius, `TriangleAlert`, label `Low confidence`; `Out of range` → 1 waveform marker, no score marker, solid 3px radius, `OctagonAlert`; `String overlap` → 1 + 1 markers, dotted 6px radius, `Layers`. Hover revealed labels on inactive waveform and score markers after `.rt-score-annotations` received `z-index: 2`; contrast ratios for marker icons and labels were 8.25:1 (low, dark and light 6.48:1), 4.83:1 icon / 7.39:1 label (out, dark), and 5.68:1 (overlap, dark); no marker overflowed its score surface or waveform host, no horizontal overflow, zero console errors.
- **Copy / exports:** OGG and upload limits share constants in `app/lib/copy.ts`; duplicate empty-state actions removed; jargon replaced across controls/dialogs; Export menu groups six formats and shows the live manifest.
- **Checks:** `pnpm typecheck` passed and `pnpm build` passed (Nuxt 4.7.1, client 3.09 MB / 785.69 kB gzip; same two non-blocking warnings). Browser console was error-free throughout the scenario, undo, overlay, and theme checks.

### Harden pass (Dec 16 2026)

The second critique's hardening batch (F6, F7, F9) was implemented and browser-verified:

- **Add note under Flagged filter (F6):** when adding or selecting a note without flags, the Note List switches from **Flagged** to **All** so the new selected note is visible and scrolls into view. Verified with **Low confidence** active: Add note switched the filter from Flagged to All, created `n-user-01`, and the row plus persisted note were present.
- **Workspace safety and persistence (F7):** projects persist to `localStorage['rifftrace-workspace-v1']`; Project cards have separate **Rename** and **Delete** controls (the open action covers the card without nesting buttons). Rename uses a Reka dialog with validation and an 80-character limit; delete asks for confirmation and exposes **Undo** in the toast. The Library has a search field with clear/no-match handling, and empty states can restore the demo Projects. Verified rename `Glasshouse → Glasshouse Live`, search `glass → 1 of 3`, delete + confirmation + toast Undo restore, persisted data across reload (`Glasshouse Live` and `n-user-01` remained), search no-match + Clear, and restoring from an empty workspace.
- **Styleguide feedback layering (F9 — superseded by Second critique implementation):** `ToastHost` sits above dialogs (`z-120` vs the styleguide dialog's `z-100`/`z-110`) while remaining below the desktop-viewport gate (`z-140`). In the open Design System overlay, **Trigger toast** produced the example toast above the modal layer with its **Undo** action visible.
- **Checks:** `pnpm typecheck` passed. Browser flows had zero console errors. No changes were committed.

### Second critique batches (Dec 16 2026)

Applied the remaining recommendations one batch at a time; all changes remain uncommitted.

- **Colorize + audit (F16):** `scoreInfoColor` now uses the primary score ink (`--rt-score-ink`) instead of muted ink, so the alphaTab score label (`Guitar Standard Tuning`) measures **14.66:1 dark / 16.41:1 light** against the score surface. In-app light/dark reload checks and static detector scan (`[]`) showed zero console errors.
- **Distill / adapt / layout (F8, F11, F12):** the Prototype bar moved into an opaque flow footer (`AppShell` footer slot); blur, floating shadow, and overlay positioning were removed. Compact Library order now puts Projects above upload/notes. Settings controls flow in balanced columns with a sticky header and the 32px tuning trigger, removing whitespace holes.
- **Extract + clarify (F10, F13, F14, F17):** `.rt-kbd` now uses the documented monospace stack at 11px, clean status reads **Transcribed** everywhere, the `alphaTex` chip is gone from the score header, the J/K flag hint is hidden when there are no flags, and the quantization helper copy is shorter without an orphan line.
- **Measured checks (headless Chrome CDP + in-app browser):**
  - 1440×900 dark editor: footer y=853–900 (47px, `position: static`, opaque `bg-surface-default`, no backdrop/shadow); `<main>` and editor scroller end at 853; Inspector y=60–844; settings bottom at maximum scroll 829.3; no horizontal overflow. Settings columns show no holes: Tuning (102px tall) stacks above Tempo/Meter/Quantization in the left column at x=35 with 20px gaps, while Analysis fills the right at x=544.
  - 1100×800 with the Inspector drawer open: footer height remains 47px but `visibility: hidden`/`opacity: 0`; drawer spans x=700–1100.
  - 390×844 compact Library: Projects heading at y=85.9 precedes New transcription at y=854.8; footer y=701.1–844 (142.9px) sits below the main region (`main` and scroller end at 701.1); no horizontal overflow.
  - In-app browser: score header reads `Tablature 8 bars · 1 part` with no `alphaTex`; `.rt-kbd` computed `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` 11px; tuning trigger height 32px; clean status `Transcribed`; J/K hint absent on Default and present on Low confidence (`Low confidence ×2`); quantization helper `Timing uses the 1/16 grid. Changing it needs confirmation.`

### Second critique implementation (Dec 16 2026)

All 20 findings from `.impeccable/critique/2026-12-16T13-46-30Z__frontend.md` were implemented without changing the Verdigris Studio / Studio Instrument Panel direction. Verified with headless Chrome CDP at 390×844 (dark and light), 1440×900, and 720×450 with zero console errors:

- **F1 / F10 card containment:** Library grids use `grid-cols-1 items-start` with `min-w-0` cards, a two-line clamped title plus full `title`, and an `mt-auto` footer. At 390×844, cards measure x=16–374 (358px) with 28×28 Rename/Delete buttons at x=309–367; a 64-character long title with emoji stays clamped and keeps all actions on-screen. At 1440×900 the flagged Neon Tide card (215.7px tall, bottom 340.3) top-aligns at y=124.6 with the shorter Glasshouse card (187.7px tall, bottom 312.3) without stretching it.
- **F18 root overflow:** Upload Dropzone is `relative overflow-hidden`, containing its `sr-only` file input. Document `scrollWidth`/`scrollHeight` equal 390×844 and root `scrollY` stays 0 in both themes.
- **F2 review guidance:** `NoteEditor` places **Why this note needs review** first: flag icon, label, plain rationale, and overlap partner link (`D4 · beat 6.5`, rect y=438–466, editor `scrollTop=0`). At 1440×900 Low confidence guidance sits at y=388–481 ahead of **Where to play it** at y=625. Duplicated rationale and overlap partner blocks were removed from the bottom meter and PositionControl.
- **F3 export progress:** Export popover is controlled and stays open while exporting; the selected row is disabled/busy with a spinner and “Preparing export…”, all format rows are locked (`exportCount: 6`), and an inline `role="status"` reads “Preparing PDF export…”. After 850ms the busy state clears and the “PDF export prepared” toast appears.
- **F4 toast lifecycle:** at most one action toast is kept; new edits/confirmations clear it, and Undo actions carry a `snapshotId` checked against the latest history entry. Confirming two Low confidence notes leaves exactly one action button; clicking Undo restores one flag marker (`Undo confirm note` / `Redo confirm note`). Snapshot restore includes playhead seconds.
- **F5 styleguide isolation:** `ToastHost` is suppressed while the Styleguide dialog is open; the dialog renders its own inline demo toast (“Example undo” with one Undo button) inside the modal. No external toast sits above a modal.
- **F6 copy:** removed “confirmation toast” wording from Library notes and the delete dialog; both now point to the Undo action in the message after deleting. Library Delete dialog copy: “The message that appears after deleting it can undo the removal.”
- **F7 row names:** `NoteRow` aria-label includes position, duration, and `Flags: Low confidence` / `Flags: Out of range` (full flag labels).
- **F8 J/K focus:** pressing `J` selects the next flagged note, moves focus to `[data-note-id="n-066"]` (BUTTON), and announces “Selected C4 at beat 26, flagged low-confidence.” via a polite live region. The J/K score hint and shortcut entries are hidden when no flags exist.
- **F9 compact/zoom editor:** removed the blocking desktop gate. At 720×450, opening Neon Tide yields a single-column editor with no horizontal overflow, the score renders 3 alphaTab SVGs when scrolled into view, and **Open Inspector** opens a 400px drawer at x=320–720 with no backdrop blur. At 390×844 the editor and score remain usable with no overflow or gate.
- **F11 helper typography:** added `--rt-text-helper: 12px`, `--rt-leading-helper: 1.55`, and Tailwind `text-helper`; applied to multi-line guidance across Library notes/dropzone, settings/analysis/tuning/custom tuning dialogs, waveform/score footers, export hints, error guidance, toast messages, and Inspector copy. 11px stays for compact labels, badges, keycaps, and metadata.
- **F12–F14 copy/rows:** omitted-warning is grammar-aware: “1 note cannot be shown in the tablature. It has no playable string and fret in this tuning. It is still kept in the note list and Inspector.” `formatBeats` yields `1 beat` in both row display and aria labels (no `1 beats`); unplayable rows visibly show **No position** instead of a red dash and aria says “unplayable, no playable position”.
- **F15–F17 library/overlay:** removed the uppercase “Transcription workspace” eyebrow; placeholder is **Search projects…** with hint “Search matches title, artist, key, tuning, audio filename, or format.” (Drop D search returned 1 card); all four overlays (drawer, ConfirmDialog, CustomTuningDialog, Styleguide) compute `backdrop-filter: none`.
- **F19 focus return:** Escape from the Delete confirmation restored focus to the triggering **Delete project** button (`BUTTON`, connected); ConfirmDialog captures/restores prior focus generally.
- **F20 score host:** `.tab-host` uses `min-h-[240px]` with auto height (no fixed `h-[336px]`/`overflow-hidden`), and alphaTab's `.at-surface` sizes with it. Default 1440×900 measured both host and surface 353px tall, no clipping, 3 SVGs. A debounced `ResizeObserver` re-initializes alphaTab when host width changes.
- **Implementation notes:** new shared `FLAG_ICONS` already existed; export popover status uses `isExporting`, action toasts use `ToastAction.snapshotId`, and `formatBeats` lives in `app/lib/music.ts`.
- **Checks:** `pnpm typecheck` and `pnpm build` passed after the final edits. Temporary CDP test script/profile removed; dev server stopped.

### Breakpoint validation and remaining checks

- **Historical — superseded by the second critique implementation above:** the gate results below describe the earlier build. Current behavior removes the blocking gate and keeps compact Library and editor usable. The following exact-breakpoint checks are retained as history:
- **Exact-breakpoint validation (Dec 16 2026):** Headless Chrome via CDP exercised the real viewports the in-app browser could not resize to:
  - `1280×800`: Inspector docks at 360px beside an 864px score column; the drawer trigger hides and the command/workspace/footer flow keeps the footer clear of the main scroll region.
  - `1100×800` (dark and light): the docked Inspector is hidden, **Open Inspector** opens a 400px right-hand Reka drawer at x=700 with the header and 79 note rows; Tab stays inside the drawer, Escape closes it and returns focus to **Open Inspector**, and the Prototype bar is hidden (`visibility: hidden`, `opacity: 0`) while the drawer is open. Scrolling the selected-note pane reaches the Position controls without clipping under the fixed action row, and **Remove note** remains visible.
  - `1024×800`: the gate is still hidden (desktop editor minimum), the Inspector is a single-column drawer trigger, and there is no horizontal overflow.
  - `1023×800`, `768×900`, `390×844`: the desktop-viewport gate renders as a modal alertdialog with the app shell `inert`/`aria-hidden`; the card fits and stays centered; focus lands on **Open the compact Library**, Tab and Shift+Tab stay on that button, and Escape does not dismiss the gate. Opening the compact Library removes the gate with no horizontal overflow; opening a project from it brings the gate back because the editor needs desktop width.
  - `1023×800` and `390×844` compact Library: the Prototype footer wraps to 143px at 390px in its own flow strip, shrinking the main region (48–701px) rather than covering it; the library's content scrolls inside that region with standard bottom padding. Console stayed error-free throughout.
- Drag-and-drop from the OS file manager and a real file-picker selection were not exercised; the sample-take path and all forced upload states were.
- Production `pnpm preview` bundle was built but not browser-smoke-tested separately; the dev server is the validation target.

## Live validation outcome (Dec 16 2026)

1. **Visual direction:** Ok.
2. **Editor hierarchy:** requested Inspector and Transcription settings be collapsible — implemented (see above).
3. **Flags:** Ok.
4. **Flows:** ok.

Known prototype trade-offs are listed in [prototype-design-record.md §12.6](prototype-design-record.md#126-prototype-deviations-to-revisit-before-production): mock waveform/transport, mocked exports, direct Lucide icon sizing rather than the planned `Icon` wrapper, and prototype-level solver/quantization heuristics. Production decisions from #9 (including the desktop Command Bar) are recorded in [prototype-design-record.md §12.11](prototype-design-record.md#1211-command-bar-prototype-review-issue-9-dec-16-2026) and the architecture/data-model/API docs.

### Command Bar prototype review (issue #9, Dec 16 2026)

A **Chrome → Docs Command Bar** toggle was added to the Prototype footer (prototype-only; default remains `Settings panel`) to test the §5 layout. Outcome and measurements are recorded in [prototype-design-record.md §12.11](prototype-design-record.md#1211-command-bar-prototype-review-issue-9-dec-16-2026):

- Single-row 48px bar at 1440/1360/1280; two-row wrap at 1024–1279; three-row 155px at 390 is rejected in favor of the validated transport strip + below-score panel below 1024px.
- Full FlagSummary is hidden below 1536px in the bar (visible in Inspector); brand wordmark hidden at 1280–1359px.
- Desktop Command Bar mode hides the duplicate project metadata header and moves transport, tempo, meter, quantization popover, and tuning into the bar; the collapsible **Analysis settings** panel remains below the score.
- `pnpm typecheck` passed; temporary CDP review screenshots were not committed.

## Prototype screenshots

| | |
|---|---|
| ![Library dark](assets/prototype/library-dark.jpeg) **Library — dark default** | ![Library light](assets/prototype/library-light.jpeg) **Library — light theme** |
| ![Editor low confidence dark](assets/prototype/editor-low-confidence-dark.jpeg) **Editor — Low confidence scenario, dark** | ![Design system overlay dark](assets/prototype/styleguide-dark.jpeg) **Design System reference overlay, dark** |

![Editor — Inspector and Transcription settings collapsed, dark](assets/prototype/editor-collapsed-dark.jpeg)

**Editor — Inspector and Transcription settings collapsed, dark** (full-width workspace, compact settings summary retained).

## Implementation map (archived at `bfc5221`)

The files below describe the archived prototype at commit `bfc5221`, not the production `frontend/` tree on `HEAD`. Use `git show bfc5221:<path>` to inspect them.

- `frontend/nuxt.config.ts` — SPA mode (`ssr: false`), Pinia, Tailwind v4 Vite plugin, theme pre-paint boot script.
- `frontend/app/assets/css/main.css` — complete two-layer primitive/semantic token contract, dark/light themes, Tailwind `@theme inline`, score-surface integration styles, reduced-motion rule.
- `frontend/app/types/project.ts` — Project/Note/Tuning/Flag/Scenario types and `FLAG_META` / `SCENARIO_META`.
- `frontend/app/lib/music.ts` — pitch naming, beat/time conversion, clock/beat formatting, seeded PRNG.
- `frontend/app/lib/fretboard.ts` — built-in tunings, candidate positions, deterministic solver/flags, quantize preview/apply, tuning/recalc helpers.
- `frontend/app/lib/alphatex.ts` — deterministic Project → single-voice alphaTex generation that splits overlaps at note boundaries and ties held notes, plus rests, durations, tuning/tempo/meter headers, and omitted-note reporting.
- `frontend/app/components/CommandBarMusical.vue`, `QuantizationMenu.vue` — prototype-only §5 Command Bar controls and quantization popover for the #9 layout review; `TuningPicker` compact mode, `base/NumberInput` `sm` size, and `stores/studio.ts` `commandBarPrototype` toggle.
- `frontend/app/data/mock.ts` — mock Projects, scenarios, uploaded mock Project builder, deterministic waveform generator.
- `frontend/app/stores/studio.ts` — Pinia setup store for Projects, selection, states, theme, transport timer, settings mutations, note edits, desktop Inspector collapse state, mock upload/export, toasts, bounded undo/redo history, and `localStorage` workspace persistence plus rename/delete/restore operations.
- `frontend/app/components/` — shell, library (search, rename dialog, delete confirmation), editor, Inspector, musical controls, export, feedback, base controls, `PrototypeBar` and `StyleguideOverlay`.
- `frontend/app/app.vue` — `TooltipProvider`, state-driven Library/Editor switch, compact single-column responsive layout, global keyboard shortcuts with focus/live-region announcements for J/K.
- `frontend/public/font/` — locally served Bravura font files copied from `@coderline/alphatab`.
- `docs/assets/prototype/` — screenshots captured from the running prototype.
