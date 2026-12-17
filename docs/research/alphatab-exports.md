# Research: alphaTab integration and export implementation path

Ticket: [#6](https://github.com/maniac23/rifftrace/issues/6) · Date: 2026-12-16 · Finalized in [#9](https://github.com/maniac23/rifftrace/issues/9)
Versions checked: **alphaTab 1.9.0** (tag [`v1.9.0`](https://github.com/CoderLine/alphaTab/tree/v1.9.0), commit `9f1aa10460df1b326123d28a2222f7b20d081e61`), **wavesurfer.js 8.1.2** (tag [`8.1.2`](https://github.com/katspaugh/wavesurfer.js/tree/8.1.2), commit `1a9a02793b5e682401f583e6a7cc0fe9e71dd0c3`), **mido** 1.3.3 API (current docs), **MusicXML 4.0** (W3C Community Group Report, 2021-06-07).

Method: primary-source inspection of the alphaTab and wavesurfer.js sources/docs at the pinned tags, the official docs sites, W3C MusicXML 4.0 and mido documentation, plus small runtime probes against the published `@coderline/alphatab@1.9.0` package in Node v22.20.0 (alphaTex parsing, GP7 export, GP7 re-import, GPIF XML inspection). Probe scripts were throwaway and are not committed; observed results are summarized below.

## Decision summary

| Area | Recommendation |
| --- | --- |
| Editor / alphaTex | Generate deterministic alphaTex from the Project JSON through the single-voice tie-split projection and call `api.tex(tex)` whenever state changes. `position: null` notes are omitted with a visible warning (see #9 decision below). |
| Tuning changes | Rebuild the whole alphaTex document on every tuning change (new `\tuning (...)` parsed low-level into a `Score`); no incremental score mutation needed. |
| Playback sync | **Decided (#9):** alphaTab synth (`EnabledSynthesizer`) is the single master clock; wavesurfer mirrors at 1× (no time-stretch) with ~80 ms drift correction, independent mute, and session-only Loop Region. |
| Guitar Pro 7 | Use `new alphaTab.exporter.Gp7Exporter().export(score, settings)` client-side on the single-voice tie-split projection (verified round-trip for custom 6-string tuning, notes, measures, tempo, meter); `position: null` notes are omitted with a warning. |
| PDF | **Decided (#9):** MVP uses `AlphaTabApi.print()` behind a "Print / Save as PDF" action triggered by a click; there is no alphaTab PDF-bytes API; direct jsPDF/SVG remains deferred. |
| Server exports | MIDI via `mido.MidiFile` (SMF Type 1, explicit `set_tempo`/`time_signature`, validate by re-parsing with mido); MusicXML 4.0 via `xml.etree.ElementTree` with `<staff-tuning>` line 1 = project string 6, `<technical><string>/<fret>`, single-voice tie-split projection (no `<technical>` for unpositioned notes); ASCII tab as a pure deterministic formatter + out-of-range footer; share one fixture set across formats and parse outputs back. |

---

## 1. Project JSON → alphaTex/Score, tuning changes, re-render, and playback sync

### 1.1 Project → alphaTex/Score mapping

alphaTex is alphaTab's text notation format. A document declares score/staff metadata (`\title`, `\tempo`, `\track`, `\tuning`, `\ts`, labels) and then lists bars separated by `|`, with beats grouped by voices ([alphaTex document structure](https://alphatab.net/docs/alphatex/document-structure), [structural metadata](https://alphatab.net/docs/alphatex/structural-metadata)).

Mapping rules validated against 1.9.0:

- **Metadata**: `\title "..."`, `\tempo 120`, `\ts (4 4)`, `\track "Guitar" { instrument distortionguitar }`, and `\tuning (...)` around the notes. Probe: `score.tempo` returned `120`, `score.title` returned the title, and `score.masterBars` exposed `timeSignatureNumerator`, `timeSignatureDenominator` and `start` (quarter = 960 ticks; a 4/4 bar starts at 3840 ticks). alphaTab's `\tempo`/`\ts`/`\tuning` metadata is documented in the [score metadata](https://alphatab.net/docs/alphatex/score-metadata) and [staff metadata](https://alphatab.net/docs/alphatex/staff-metadata) references.
- **String numbering is opposite to the RiffTrace storage order.** Project tunings are stored 6→1 (lowest to highest). alphaTex `fret.string` uses string `1` as the highest-pitched/thinnest string, and `\tuning (...)` lists pitches string 1→6, highest to lowest ([alphaTex syntax — fret.string](https://alphatab.net/docs/alphatex/syntax), [tuning metadata](https://alphatab.net/docs/alphatex/staff-metadata)). Probe: `\tuning (Eb4 Bb3 Gb3 Db3 Ab2 Eb2)` parsed to `staff.tuning = [63, 58, 54, 49, 44, 39]` (high→low), open string 1 played MIDI 63 (Eb4) and open string 6 played MIDI 39 (Eb2). For a project position `{string: s, fret: f}` (s = 1..6, 1 = thinnest), emit `${f}.${s}`.
- **Chords and rests**: simultaneous notes are written in parentheses `(0.1 0.2 ... )`; a rest is `r`; duration suffixes are `.1`, `.2`, `.4`, `.8`, `.16`, … (the importer accepts `-4, -2, 1, 2, 4, 8, 16, 32, 64, 128, 256`; see also [alphaTex beat properties](https://alphatab.net/docs/alphatex/beat-properties) and the [alphaTex importer duration check](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/importer/AlphaTexImporter.ts#L530-L540)). Probe: `(0.1 ... 0.6)` produced six simultaneous notes with the expected open-string pitches, and `r` produced a rest beat. Runtime probes on alphaTab 1.9.0 showed colon duration syntax (`:4`, `:8`, `:16`) is not reliable and must not be emitted; dots go after the duration (`0.1.4{d}`, `0.1.2{dd}`) and ties go on each note token inside a chord (`(0.1{t} 2.2{t}).4`).
- **Dotted values and ties**: beat properties `d` and `dd` set one/two dots ([alphaTex beat-properties handler](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/importer/alphaTex/AlphaTex1LanguageHandler.ts#L1864-L1868)); note property `t` (or `-` note token) marks a tie destination ([note-properties handler](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/importer/alphaTex/AlphaTex1LanguageHandler.ts#L2500-L2504), [AlphaTex exporter emits `t`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/importer/alphaTex/AlphaTex1LanguageHandler.ts#L3686-L3688)). Probes: `0.1{d}` produced `playbackDuration = 1440` (dotted quarter, 1.5 × 960) and `dots = 1`; a note with `{t}` produced `isTieDestination = true` while retaining its pitch.
- **Durations and barlines**: alphaTab's beat model is sequential note values, so arbitrary project `startBeat`/`durationBeats` values must be decomposed into legal alphaTex durations, split at measure boundaries, filled with rests, and tied with `{t}` where a note crosses a barline or cannot be represented by one note value ([document structure](https://alphatab.net/docs/alphatex/document-structure)). With the product's `1/8`/`1/16` quantization grids this is a finite decomposition table (whole → 64th plus dotted variants, then ties). Probe: a tie across a barline parsed as two tied whole notes across two master bars.
- **Single staff, tablature only**: use one guitar track/staff with `\staff {tabs}` (probe parsed one staff with the custom tuning intact; docs describe staff metadata scopes in [document structure](https://alphatab.net/docs/alphatex/document-structure)).

#### Major limitation: `position: null` / out-of-range notes

alphaTex guitar staves only accept `fret.string`; the importer computes pitch from the tuning, and notes must not mix fretted and pitched note kinds in one staff ([document structure — Notes](https://alphatab.net/docs/alphatex/document-structure)). Probe: placing pitched tokens such as `C4` on a guitar staff caused the importer to treat the staff as a pitched/non-fretted staff, clearing the tuning (`tuning: []`) and yielding `NaN` fret/string. Therefore a note the backend flags `out-of-range` with `position: null` (pitch below the lowest open string or above fret 24) **cannot be rendered as a tablature note in alphaTab, PDF or GP7 without changing the staff kind**.

Recommendation: keep the editor/inspector and non-tablature exports faithful to all notes, but exclude `position: null` notes from the generated tab score and show a visible warning stating how many notes were omitted (and keep them in Project JSON, MIDI, MusicXML without `<technical>` string/fret, and an out-of-range appendix in ASCII tab). Do not silently discard them server-side.

### 1.2 Custom tunings and tuning changes

The built-in and custom tunings are all 6-string, which matches alphaTab's tuning model. `\tuning (...)` accepts any six note names with accidentals/octaves and stores concert-MIDI pitches ([alphaTab staff metadata](https://alphatab.net/docs/alphatex/staff-metadata), [syntax — fret.string](https://alphatab.net/docs/alphatex/syntax)). Probe with half-step-down custom tuning `(Eb4 Bb3 Gb3 Db3 Ab2 Eb2)` parsed and round-tripped through GP7 without change (`[63, 58, 54, 49, 44, 39]`).

When the user changes the project tuning, the backend re-derives unlocked positions and clears invalid locks per the data model. On the frontend, **regenerate the complete alphaTex from the updated project and call `api.tex(tex)`** (or parse with `ScoreLoader.loadAlphaTex` and call `api.renderScore(score, [0])`). alphaTab reparses on every `api.tex()` call and fires the same `scoreLoaded` event as a file load ([load alphaTex inline](https://alphatab.net/docs/features/import-load/load-alphatex-inline), [`AlphaTabApiBase.tex` source](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/AlphaTabApiBase.ts#L882-L892)). The project has one tuning per project, so no mid-score `\tuning` switching is needed.

### 1.3 Re-rendering on note edits

- `api.tex(tex, tracks?)` reparses the string and calls `renderScore`; parsing errors go through `onError` ([source](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/AlphaTabApiBase.ts#L882-L892), [docs](https://alphatab.net/docs/features/import-load/load-alphatex-inline)).
- `renderScore(score, trackIndexes?)` replaces `api.score`, clears the tick cache and renders the supplied track indexes; `api.render()` only re-renders the already-loaded score ([source](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/AlphaTabApiBase.ts#L684-L707), [`_internalRenderTracks`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/AlphaTabApiBase.ts#L762-L790), [`render()`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/AlphaTabApiBase.ts#L1011-L1019)).
- Because a re-render creates a new `Score` and resets the tick cache, pause/debounce edits while playing and re-seek using `api.timePosition` after `scoreLoaded`/render rather than assuming the old cursor tick cache survives. `api.timePosition` is the wall-clock playback position in milliseconds and has a setter ([seeking by tick and time](https://alphatab.net/docs/features/play-sync/seeking-by-tick-and-time), [source](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/AlphaTabApiBase.ts#L1506-L1544)).

### 1.4 Cursor/synth playback sync with wavesurfer.js time

Primary facts:

- alphaTab exposes a transport: `play()`, `pause()`, `stop()`, `playPause()`; `playerStateChanged` carries `state` and `stopped` ([play/pause/stop](https://alphatab.net/docs/features/play-sync/play-pause-stop)). `tickPosition` is in MIDI ticks (stable across tempo), `timePosition` is playback milliseconds (wall clock, reflects tempo/speed); `playerPositionChanged` fires with `{currentTick, endTick, currentTime, endTime, isSeek}` during playback ([seeking by tick and time](https://alphatab.net/docs/features/play-sync/seeking-by-tick-and-time)). Cursor/highlight are controlled by `player.enableCursor` and `player.enableElementHighlighting`; `playedBeatChanged` fires per played `Beat` ([cursor and element highlighting](https://alphatab.net/docs/features/interact/cursor-and-element-highlighting)). `playbackSpeed` (0.1–3.0) scales the tempo and the transport/cursor follow; `playbackRange = {startTick, endTick}` plus `isLooping` loops a tick range ([playback speed](https://alphatab.net/docs/features/play-sync/playback-speed), [looping a section](https://alphatab.net/docs/features/play-sync/looping-a-section)).
- For external audio, alphaTab defines `PlayerMode.EnabledExternalMedia` with an `IExternalMediaHandler` (`backingTrackDuration` ms, `playbackRate`, `masterVolume`, `seekTo(timeMs)`, `play()`, `pause()`) and `api.player.output.updatePosition(ms)` called on media time updates (~50 ms) and seeks ([video sync](https://alphatab.net/docs/features/play-sync/video-sync), [`ExternalMediaPlayer.ts` source](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/synth/ExternalMediaPlayer.ts#L10-L53)). However, alphaTab plays **either** synthesized audio or backing/external media — the two do not mix ([backing-track audio](https://alphatab.net/docs/features/play-sync/backing-track-audio)).
- wavesurfer.js 8.1.2 exposes times in **seconds**: `getCurrentTime()`, `setTime(time)`, `seekTo(progress 0..1)`, `getDuration()`, `isPlaying()`, `play(start?, end?)`, `setPlaybackRate(rate, preservePitch?)`, and events `ready(duration)`, `play`, `pause`, `finish`, `timeupdate(currentTime)`, `seeking(currentTime)`, `interaction(newTime)`, `click` ([`src/wavesurfer.ts` at 8.1.2](https://github.com/katspaugh/wavesurfer.js/blob/8.1.2/src/wavesurfer.ts#L120-L140), [methods](https://github.com/katspaugh/wavesurfer.js/blob/8.1.2/src/wavesurfer.ts#L968-L1107), [official docs](https://wavesurfer.xyz/docs/)). Regions are also defined in seconds and emit `region-clicked(region, e)` ([`src/plugins/regions.ts`](https://github.com/katspaugh/wavesurfer.js/blob/8.1.2/src/plugins/regions.ts)).

**Decision (#9):**

1. **Playback**: alphaTab synthesized playback (`EnabledSynthesizer`) is the single master clock. wavesurfer.js mirrors play/pause/seek/time at 1× (no time-stretch); when wavesurfer diverges from alphaTab time by about 80 ms, correct its position. Each source has independent mute. A Loop Region is session-only and applied to alphaTab `playbackRange`/`isLooping`; source audio is never time-stretched, so manual BPM changes move the synth/cursor map without stretching the recording. (`EnabledExternalMedia` + `IExternalMediaHandler` remains documented above as the rejected single-clock alternative because it loses synth playback.)
2. **Time mapping**: `api.timePosition` is already milliseconds wall-clock, matching `wavesurfer.getCurrentTime() * 1000`; use the project's tempo map (beats→seconds) only when mapping beats/ticks to waveform time (e.g., quantized notes/regions or a lead-in offset). Convert consistently (`÷ 1000` into wavesurfer, `× 1000` into alphaTab) and update cursor from alphaTab's `playedBeatChanged`/built-in cursor rather than polling DOM.
3. Enable `player.enableCursor` and (optionally) `player.enableElementHighlighting` so alphaTab draws its own cursor during synth playback ([cursor docs](https://alphatab.net/docs/features/interact/cursor-and-element-highlighting)).

---

## 2. `Gp7Exporter` fidelity for 6-string custom tunings, notes and measures

### Verified behavior (alphaTab 1.9.0 probe)

`new alphaTab.exporter.Gp7Exporter().export(score, new alphaTab.Settings())` returned a `Uint8Array` GP7 ZIP container with entries `VERSION` (`7.0`), `Content/BinaryStylesheet`, `Content/PartConfiguration`, `Content/LayoutConfiguration`, and `Content/score.gpif`. This matches the source: `Gp7Exporter.writeScore` clones the score via `JsonConverter`, writes GPIF XML with `GpifWriter`, writes the binary stylesheet/part/layout configs and ZIP entries, with an optional backing-track asset ([`Gp7Exporter.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/exporter/Gp7Exporter.ts#L15-L56), [GP7 export docs](https://alphatab.net/docs/features/export/export-to-guitar-pro-7)).

Inspection of the exported `Content/score.gpif` and re-import via `ScoreLoader.loadScoreFromBytes(bytes, settings)` showed:

- **Custom 6-string tuning preserved**: input half-step-down tuning parsed as `[63, 58, 54, 49, 44, 39]`; GPIF contained `<Property name="Tuning"><Pitches>39 44 49 54 58 63</Pitches>...` (low-to-high order); re-imported staff tuning was identical `[63, 58, 54, 49, 44, 39]`. This aligns with GPIF's tuning serialization in [`GpifWriter.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/exporter/GpifWriter.ts).
- **Notes preserved**: six-string open chord, single fretted notes, rests, durations and notes across measures all re-imported with the same fret/string mapping and MIDI pitches (e.g. MIDI 63, 58, 54, 49, 44, 39, 66, 63, 61). GPIF notes carried `ConcertPitch`, `TransposedPitch`, `String`, `Fret`, `Midi` properties.
- **Measures, meter and tempo preserved**: title, tempo `120`, 4/4 time signature, bar count and beat durations survived re-import.
- **Multi-voice round-trip**: a two-voice, two-bar score (with rests filling bar slots) exported and re-imported with both voices and beats intact.
- **Ties**: parsing `0.1 | 0.1{t}.1` sets `isTieOrigin` on the first note and `isTieDestination` on the second; the exported GPIF contains `<Tie origin="true" destination="false"/>` and `<Tie origin="false" destination="true"/>` ([`GpifWriter.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/exporter/GpifWriter.ts#L245-L249)), and re-import preserved the tie origin/destination flags along with fret/string/MIDI.

The alphaTab repo's own `Gp7Exporter` tests round-trip GP3/GP4/GP5/GP6/GP7/GP8 fixtures and alphaTex scores, compare serialized score JSON, and include regression tests for exactly four `<Voices>` tokens per bar, note `String`/`Fret`/`Midi` invariants, deterministic export and an untouched source score ([`Gp7Exporter.test.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/test/exporter/Gp7Exporter.test.ts)).

### Known limitations / data loss

- **Four voices per bar in GPIF**: the format requires exactly four voice slots per bar. `GpifWriter._writeBarNode` keeps indices <4, moves overflow non-empty voices into free slots, and drops any remaining voices with a warning (`Bar ... has N non-empty voices; Guitar Pro supports max 4. Dropping M.`) ([source](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/exporter/GpifWriter.ts#L1832-L1870), [docs](https://alphatab.net/docs/features/export/export-to-guitar-pro-7)). RiffTrace's single-voice tie-split projection (below) stays within one voice and avoids this ceiling; no voice packer or overflow warning is needed.
- **alphaTab-only features are approximated/downgraded**: the export docs state GP7/GP8 open the output, GP8-only additions are downgraded where possible, and alphaTab-only features (custom sub-element colors, stylesheet flags Guitar Pro doesn't know) fall back to the closest GP7 approximation ([GP7 export docs](https://alphatab.net/docs/features/export/export-to-guitar-pro-7)). The repo's tests also ignore unsupported `automations` (volume automations are not supported in GPIF) and GP8-only bend fields on conversion ([`Gp7Exporter.test.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/test/exporter/Gp7Exporter.test.ts)). RiffTrace's MVP model has no bends/automations/custom colors, so these do not affect the six export fields.
- **Out-of-range / `position: null` notes (#9 decision)**: omit them from the tablature score used by editor alphaTex, PDF, and GP7 with a visible warning stating how many were omitted; retain them in the Note List/Inspector and in MIDI, MusicXML (pitch without `<technical>`), Project JSON, and the ASCII tab out-of-range footer. Never silently discard notes.
- **Single-voice tie-split projection (#9 decision)**: all notation rendering/exports use one deterministic voice (see [ADR-0007](../adr/0007-single-voice-tie-split-notation.md)). Notes with fractional beat offsets are rounded to the nearest 1/16 beat for notation only (JSON/MIDI preserve exact beats); the timeline is split at note and measure boundaries and sustained notes are tied. This avoids the GPIF four-voice ceiling entirely; no voice packer or overflow warning is needed. Project JSON and MIDI keep canonical unprojected notes and timing.

### Runtime-verified alphaTab 1.9 details (issue #15)

Probes against the bundled `@coderline/alphatab` 1.9.0 and the projection/editor tests verified:

- **String mapping**: alphaTex `.1` / Project string `1` (thinnest) parses to alphaTab model `Note.string = 6`; convert with `projectString = 7 - note.string`. `\tuning` stays high-to-low (Project strings `1→6`).
- **Durations, dots, ties**: use `.4`, `.8`, `.16` suffixes (`.1` whole, `.2` half); dotted beat properties follow the duration (`0.1.4{d}`); ties attach to each note token inside a chord (`(0.1{t} 2.2{t}).4`), not the chord itself.
- **DOM and bounds**: alphaTab's outer `.at-surface` is a wrapper `<div>`; rendered SVGs use `.at-surface-svg` (there is no `.at-viewport` element in 1.9). Note bounds require `core.includeNoteBounds: true` and traverse `boundsLookup.staffSystems[].bars[].bars[].beats[].notes[]`. `noteMouseDown` provides the model `Note` for score→Inspector selection.

### Runtime-verified playback caveats (issue #23)

Playback transport probes against alphaTab 1.9.0 exposed asynchronous event behavior that the `playbackRange`/seeking docs do not mention:

- **Pause snaps playback asynchronously**: `pause()` snaps the alphaTab player tick to the start of the current beat and emits `playerPositionChanged`/`playerStateChanged` after the call. A delayed echo from that snap can arrive after a newer explicit `timePosition`/`tickPosition` seek and overwrite the store if every event is accepted.
- **Explicit seeks echo asynchronously**: setting `timePosition` or `tickPosition` emits `playerPositionChanged` with `isSeek: true`. Immediately after setting `tickPosition`, `timePosition` may still read the previous time while the tick already updated; the later echo carries the matching time/tick.
- **Transport handling**: while paused with a ready synth, `frontend/app/stores/transport.ts` tracks a pending paused seek target (`timeMs` or `tick`) and accepts only matching echoes within `SEEK_ECHO_TOLERANCE_MS`/`SEEK_ECHO_TOLERANCE_TICKS`; unmatched non-seek or stale seek events are ignored. Clear that pending target when playback starts or the synth/score changes.
- **Loop range lifetime**: `playbackRange` only has meaningful `endTime`/`endTick` values after the score is loaded. Reapply loop state on `playerReady`/`scoreLoaded`, convert waveform ms to ticks using project tempo (`bpm * TICKS_PER_QUARTER / 60_000`), clamp to score ticks, and force the waveform mirror sync when a loop wrap is observed.

### Recommendation

Use `Gp7Exporter` client-side on the single-voice tie-split `Score` generated from alphaTex (`ScoreLoader.loadAlphaTex(tex)`). Add a frontend fixture test that exports a custom-tuning multi-measure project (with ties, chords, and an omitted out-of-range note) to `.gp`, re-imports it with `ScoreLoader`, and asserts tuning, bar count, beat durations, note fret/string/MIDI fidelity, tie flags, and the GPIF `<Voices>` slots.

---

## 3. PDF export route: `AlphaTabApi.print()` vs direct jsPDF/SVG

### Option A — `AlphaTabApi.print(width?, additionalSettings?)`

What it does (alphaTab 1.9.0 source, [`AlphaTabApi.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/platform/javascript/AlphaTabApi.ts#L47-L160)):

- Synchronously opens a popup with `window.open('', '', 'width=0,height=0')!`, writes a minimal HTML document, creates a fresh `AlphaTabApi` with a print-optimized settings clone (lazy loading disabled, `display.scale = 0.8`, `display.stretchForce = 0.8`, width `210mm` for page layout / `297mm` for horizontal layout, player/cursor/highlight/soundfont disabled), renders the tracks, and on `postRenderFinished` calls `preview.print()` (browser print dialog). The docs describe this as the supported way to print alphaTab because default browser printing can show empty space due to responsive/lazy rendering ([controls tutorial](https://alphatab.net/docs/tutorial-web/controls)).
- It supports `additionalSettings` such as `{ display: { barsPerRow: 5 } }` to customize print pagination ([JSDoc](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/platform/javascript/AlphaTabApi.ts#L47-L70)).
- There is **no PDF-bytes API** in alphaTab 1.9.0; a source search of the alphaTab 1.9.0 package/source finds only the print-popup path and no PDF writer.

Tradeoffs/limitations:

- **Requires a browser print dialog → user chooses "Save as PDF"**; it is not a one-click `.pdf` download and cannot specify a PDF filename beyond setting the popup document title from the score title (RiffTrace has no artist metadata) ([source](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/platform/javascript/AlphaTabApi.ts#L70-L130), [MDN `window.print`](https://developer.mozilla.org/en-US/docs/Web/API/Window/print)).
- **Popup blockers**: the implementation calls `window.open` and immediately dereferences the result without a null check; if a popup is blocked, the call can throw ([source](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/platform/javascript/AlphaTabApi.ts#L70-L85), [MDN `window.open` popup blocker behavior](https://developer.mozilla.org/en-US/docs/Web/API/Window/open)). Trigger it directly from a user click and handle failure gracefully.
- **Output is HTML/SVG rendered by the browser**; browser print headers/footers/margins/page-size settings come from the user's print dialog, so pixel-identical PDFs across browsers are not guaranteed.
- **Positive**: print-optimized pagination/re-render is maintained by alphaTab, works with SVG rendering (the default web engine; browsers rasterize SVG at printer resolution — [SVG output docs](https://alphatab.net/docs/features/render/svg-output)), and requires no extra dependencies or font plumbing.

### Option B — direct jsPDF + SVG generation

What would be required:

- Render the score without the visible player using `alphaTab.rendering.ScoreRenderer` (Node/headless docs show `ScoreLoader`, `core.engine = 'svg'` or `'skia'`, `ScoreRenderer`, `partialLayoutFinished`/`partialRenderFinished` collecting SVG chunks from `renderer.renderResult(id)`, then `renderer.renderScore(score, [0])`) ([Node.js headless rendering](https://alphatab.net/docs/features/render/nodejs-headless-rendering)). In the browser an offscreen renderer can emit SVG similarly.
- The alphaTab SVG canvas emits music glyphs as `<text>` elements with numeric character references and class-based CSS, plus `<path>`/`<rect>` shapes ([`CssFontSvgCanvas.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/platform/svg/CssFontSvgCanvas.ts), [`SvgCanvas.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/platform/svg/SvgCanvas.ts)), so the SVG depends on embedded/loaded music fonts for symbols and text.
- jsPDF itself is a PDF generation library ([jsPDF README](https://github.com/parallax/jsPDF/blob/master/README.md)); converting the SVG output requires the companion `svg2pdf.js` plugin (`import 'svg2pdf.js'; await doc.svg(element, ...); doc.save(...)`) ([svg2pdf.js README](https://github.com/yWorks/svg2pdf.js/blob/master/README.md)). svg2pdf.js explicitly warns that it supports only a limited part of the SVG spec, requires a fully functional DOM (does not work with JSDOM), and that fonts/characters outside the basic set must be added before conversion ([svg2pdf.js README](https://github.com/yWorks/svg2pdf.js/blob/master/README.md)).
- Extra work: pagination per A4 page (splitting systems across pages), font embedding (Bravura/SMuFL + text fonts), scaling, and visual fixture tests. The backend stack has no Node/alphaTab runtime, so browser-side conversion is the only fit without adding server-side dependencies. Adding `jspdf` and `svg2pdf.js` would also be new frontend dependencies.

### Decision

Ship **Option A (`api.print()`)** for MVP, labeled "Print / Save as PDF" and triggered directly from a click, and include manual validation across Chromium, Firefox and Safari (multi-page score, custom tuning labels, symbols present, no clipped systems; popup-block behavior; save as PDF). Option B is a future enhancement only if product requires a one-click `.pdf` download. The browser-print dependency is an accepted, bounded risk and part of the Stage 4 verification checklist rather than an open planning question.

---

## 4. Server-side MusicXML, ASCII tab and MIDI generation + fixture validation

All generated server-side from the canonical Project JSON model (pitch-authoritative `Note.pitch`, `startBeat`, `durationBeats`, `velocity`, `position`; project tuning 6→1, tempo and time signature). Because APIs are pure functions of Project JSON, the same fixtures validate all formats.

### 4.1 MIDI with mido

mido's documented file model: `MidiFile` has `tracks` (each a list of messages with delta-time `time` in ticks), `ticks_per_beat` is PPQN resolution, `MidiFile(type=...)` selects SMF 0/1/2 (Type 0 must have exactly one track; Type 1 supports multiple tracks), and save writes via `save()`; `MetaMessage('set_tempo', tempo=mido.bpm2tempo(bpm))` sets tempo (default 500000 µs/quarter = 120 BPM), `MetaMessage('time_signature', numerator=..., denominator=...)` sets meter, and `Message('note_on', note=..., velocity=..., time=...)` / `Message('note_off', ...)` carry notes ([mido — Standard MIDI Files](https://mido.readthedocs.io/en/latest/files/midi.html)). mido provides `bpm2tempo`/`tempo2bpm` and tick/second conversion helpers ([same docs](https://mido.readthedocs.io/en/latest/files/midi.html)).

Recommended generator:

- Create `MidiFile(type=1, ticks_per_beat=480)` (480 PPQN gives integer ticks for 1/16-grid quarter-beat values: quarter = 480, 1/16 = 120; arbitrary project beats round to nearest tick).
- Track 0 (conductor): `MetaMessage('track_name')`, `MetaMessage('set_tempo', tempo=bpm2tempo(project.tempo.bpm))`, `MetaMessage('time_signature', numerator=..., denominator=...)`; append a `MetaMessage('end_of_track', time=0)` if mido does not add one automatically (verify on write).
- Track 1 (guitar): `Message('program_change', channel=0, program=...)`, then merged note events sorted by absolute tick: `note_on` at `round(startBeat * 480)` and `note_off` at `round((startBeat + durationBeats) * 480)` with `velocity` clamped/exact 1–127; convert absolute ticks to delta `time` values. For same-tick note-off/note-on of the same pitch, emit note-off before note-on to avoid stuck notes. Use `channel=0`, notes across all pitches including `position: null` (MIDI does not need string/fret).
- Validate fixture: parse bytes with `MidiFile(file=io.BytesIO(payload))`, assert `type == 1`, `ticks_per_beat == 480`, tempo/time-signature meta values, every fixture note has matching on/off with correct tick delta and velocity, no unmatched note_off, total duration matches expected beats→ticks; only use the subset of mido docs' API that ships in the pinned 1.3.3.

### 4.2 MusicXML with an XML parser

W3C MusicXML 4.0 tablature rules ([MusicXML tablature tutorial](https://www.w3.org/2021/06/musicxml40/tutorial/tablature/)):

- Use `<score-partwise version="4.0">` with `<part-list>`/`<score-part>` and `<part id="P1">`, one `<measure number="...">` per derived measure.
- First measure `<attributes>`: set `<divisions>` (number of divisions per quarter note); with the project's 1/16 grid, `divisions=4` makes a quarter = 4 and a 1/16 note = 1; optional `<key>`, `<time>` (`<beats>4</beats><beat-type>4</beat-type>`), `<clef><sign>TAB</sign><line>5</line></clef>`, and `<staff-details><staff-lines>6</staff-lines>` with `<staff-tuning line="1">` … `<staff-tuning line="6">` (project string 6 = lowest = line 1, project string 1 = highest = line 6; each contains `<tuning-step>`, optional `<tuning-alter>`, `<tuning-octave>`) ([staff-tuning element reference](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/staff-tuning/), [tutorial tablature](https://www.w3.org/2021/06/musicxml40/tutorial/tablature/)).
- Each note: `<pitch><step>..</step><alter>..</alter><octave>..</octave></pitch>`, `<duration>` in divisions, `<voice>`, `<type>` derived from duration (`whole`/`half`/`quarter`/`eighth`/`16th`), and `<notations><technical><string>1..6</string><fret>0..24</fret></technical></notations>` where string is 1 = highest and fret 0 = open ([technical element](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/technical/), [string](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/string/), [fret](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/fret/), [divisions](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/divisions/)). For `position: null` notes, emit the `<pitch>` without `<technical>` so every note remains present.
- Rhythmic splitting/ties: use the single-voice tie-split projection (ADR-0007): split the timeline at note and measure boundaries, emit sequential chord/rest slices in one voice, round notation timings to the nearest 1/16 beat, and mark sustained segments with `<tie type="start|stop">` plus `<notations><tied type="start|stop"/></notations>`. No `<backup>`/multi-voice packing is required. Keep MusicXML generation independent of alphaTab (pure Python DOM/ElementTree) as required by the architecture.
- Validation: serialize with `xml.etree.ElementTree.tostring`/`ElementTree.write(xml_declaration=True, encoding='utf-8')`; in fixtures parse with `ET.fromstring(payload)` (well-formedness), assert root/version, number of `<measure>` elements equals derived measures, every fixture note pitch/duration/string/fret maps correctly (or appears without `<technical>` when `position: null`), staff-tuning lines count equals 6 and match project tuning, tie segments sum to original rounded duration. Optionally add XSD validation against the official MusicXML 4.0 schema in CI if an XSD-capable parser is later approved (stdlib `ElementTree` only checks well-formedness, which matches the acceptance criterion).

### 4.3 ASCII tab

Pure Python deterministic formatter (no alphaTab dependency): one block per system/measure group, six text lines in display order string 1 (top) to string 6 (bottom), measure lanes separated by `|`, each note token at a column derived from quantized beat offset, chords aligned on the same column, two-digit frets padded consistently (e.g. two columns per note token), rests left blank. Header includes title/tempo/tuning/meter and measure numbers; include all derived measures and all notes whose `position` is present. Because ASCII cannot represent a pitch with no string/fret, append an "Out of range / unpositioned notes" footer listing each such note's beat, pitch and flag (`out-of-range`) so the "includes all measures/notes" acceptance criterion is observable. Golden fixture tests can compare exact string or parse columns back and assert every fixture note appears at the expected measure/string/column and every measure delimiter count is correct.

### 4.4 Shared fixtures and validation matrix

Create one set of Project JSON fixtures covering: custom 6-string tuning (e.g. half-step down, DADGAD), standard + built-in tunings, chords and single notes, all frets 0–24 boundaries, rests, notes crossing barlines (ties), 1/16 and 1/8 grids, unquantized fractional beats (preserved in JSON/MIDI, rounded to 1/16 in notation), tempo/time-signature variants, overlapping same-string notes with lock/overlap flags, and a note with `position: null` flagged `out-of-range`. For each fixture:

- **MIDI**: parse with `mido.MidiFile`, assert SMF type/PPQN, tempo/meter, note-on/off pitches/durations/velocities, end-of-track.
- **MusicXML**: parse with `xml.etree.ElementTree.fromstring`, assert well-formedness, measures count, tuning lines, note string/fret/pitch/duration, rests and ties.
- **ASCII**: assert every measure delimiter and note token per string/measure, including out-of-range footer.
- **Project JSON**: serialize through the schema model and assert round-trip/schema validity.
- **Frontend alphaTab/GP7**: use the same alphaTex generator fixtures in a Node-capable frontend test: `ScoreLoader.loadAlphaTex` → assert bars/beats/pitches/tuning; `Gp7Exporter.export` → re-import via `ScoreLoader.loadScoreFromBytes` → assert tuning, measures, note fret/string/MIDI, and verify the ZIP has `VERSION`, `Content/score.gpif`, stylesheet/part/layout entries (probe proved this runs in Node with the 1.9.0 ESM package).

## Resolved decisions and remaining verification (issue #9)

All four open items from the #6 research were decided in #9:

1. **Notation projection**: single-voice tie-split projection for all notation (editor, PDF, GP7, MusicXML) with notation rounding to 1/16 beat — no multi-voice packer or GPIF overflow risk ([ADR-0007](../adr/0007-single-voice-tie-split-notation.md)).
2. **Out-of-range notes**: omitted from tab/score exports with a visible warning stating how many were omitted; retained in the Note List/Inspector and MIDI/MusicXML/JSON/ASCII footer (see `docs/data-model.md` §4.9).
3. **Print-to-PDF**: `api.print()` "Print / Save as PDF" chosen; manual cross-browser pagination/popup validation remains a Stage 4 acceptance checklist item.
4. **Playback transport**: alphaTab synth is the single master clock mirroring wavesurfer at 1× with ~80 ms drift correction, independent mute, session-only Loop Region ([ADR-0006](../adr/0006-alphatab-synth-master-clock.md)).

## Source index

**alphaTab (1.9.0)**
- Docs: [GP7 export](https://alphatab.net/docs/features/export/export-to-guitar-pro-7) · [MIDI export](https://alphatab.net/docs/features/export/export-midi) · [alphaTex export](https://alphatab.net/docs/features/export/export-to-alphatex) · [SVG output](https://alphatab.net/docs/features/render/svg-output) · [Node.js headless rendering](https://alphatab.net/docs/features/render/nodejs-headless-rendering) · [Load alphaTex inline](https://alphatab.net/docs/features/import-load/load-alphatex-inline) · [Controls/printing](https://alphatab.net/docs/tutorial-web/controls) · [Play/pause/stop](https://alphatab.net/docs/features/play-sync/play-pause-stop) · [Seeking by tick and time](https://alphatab.net/docs/features/play-sync/seeking-by-tick-and-time) · [Video sync / external media](https://alphatab.net/docs/features/play-sync/video-sync) · [Backing-track audio](https://alphatab.net/docs/features/play-sync/backing-track-audio) · [Playback speed](https://alphatab.net/docs/features/play-sync/playback-speed) · [Looping a section](https://alphatab.net/docs/features/play-sync/looping-a-section) · [Cursor and element highlighting](https://alphatab.net/docs/features/interact/cursor-and-element-highlighting) · alphaTex: [document structure](https://alphatab.net/docs/alphatex/document-structure), [syntax](https://alphatab.net/docs/alphatex/syntax), [structural metadata](https://alphatab.net/docs/alphatex/structural-metadata), [score metadata](https://alphatab.net/docs/alphatex/score-metadata), [staff metadata](https://alphatab.net/docs/alphatex/staff-metadata), [beat properties](https://alphatab.net/docs/alphatex/beat-properties), [note properties](https://alphatab.net/docs/alphatex/note-properties).
- Source at tag `v1.9.0`: [`AlphaTabApi.ts` print](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/platform/javascript/AlphaTabApi.ts#L47-L160) · [`AlphaTabApiBase.ts` tex/renderScore/render](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/AlphaTabApiBase.ts#L684-L892) · [`AlphaTabApiBase.ts` position/playbackSpeed](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/AlphaTabApiBase.ts#L1506-L1641) · [`ExternalMediaPlayer.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/synth/ExternalMediaPlayer.ts#L10-L53) · [`Gp7Exporter.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/exporter/Gp7Exporter.ts) · [`GpifWriter.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/exporter/GpifWriter.ts#L1832-L1870) · [`Gp7Exporter.test.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/test/exporter/Gp7Exporter.test.ts) · [`AlphaTexImporter.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/importer/AlphaTexImporter.ts#L530-L585) · [`AlphaTex1LanguageHandler.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/importer/alphaTex/AlphaTex1LanguageHandler.ts#L1860-L1870) · [`CssFontSvgCanvas.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/platform/svg/CssFontSvgCanvas.ts) · [`SvgCanvas.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/platform/svg/SvgCanvas.ts).

**wavesurfer.js 8.1.2**
- [`src/wavesurfer.ts` events](https://github.com/katspaugh/wavesurfer.js/blob/8.1.2/src/wavesurfer.ts#L120-L140) · [methods](https://github.com/katspaugh/wavesurfer.js/blob/8.1.2/src/wavesurfer.ts#L968-L1107) · [`src/plugins/regions.ts`](https://github.com/katspaugh/wavesurfer.js/blob/8.1.2/src/plugins/regions.ts) · [official docs](https://wavesurfer.xyz/docs/).

**mido / MIDI**
- [mido — Standard MIDI Files](https://mido.readthedocs.io/en/latest/files/midi.html).

**MusicXML 4.0**
- [Tablature tutorial](https://www.w3.org/2021/06/musicxml40/tutorial/tablature/) · [staff-tuning](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/staff-tuning/) · [technical](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/technical/) · [string](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/string/) · [fret](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/fret/) · [divisions](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/divisions/) · [backup](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/backup/) · [tie](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/tie/).

**PDF / browser**
- [jsPDF README](https://github.com/parallax/jsPDF/blob/master/README.md) · [svg2pdf.js README](https://github.com/yWorks/svg2pdf.js/blob/master/README.md) · [MDN `window.print`](https://developer.mozilla.org/en-US/docs/Web/API/Window/print) · [MDN `window.open`](https://developer.mozilla.org/en-US/docs/Web/API/Window/open).
