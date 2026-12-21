# Research: Guitar Pro, MIDI, and ASCII tab import paths

Ticket: [#58](https://github.com/maniac23/rifftrace/issues/58) · Date: 2026-12-21
Versions checked: **alphaTab 1.9.0** (tag [`v1.9.0`](https://github.com/CoderLine/alphaTab/tree/v1.9.0), installed `@coderline/alphatab@1.9.0`), **PyGuitarPro 0.11** (PyPI, inspected on Python 3.11.18), **mido 1.3.3** (already in `backend/pyproject.toml`; inspected on Python 3.11.18).

Method: primary-source inspection of the installed alphaTab package, alphaTab v1.9.0 source and docs, PyGuitarPro 0.11 model/parser source, and mido docs/API; plus throwaway Node and Python 3.11.18 probes against real fixtures from the alphaTab v1.9.0 test-data corpus and synthetic MIDI files. Probe scripts/fixtures were not committed; observed results are summarized below.

## Recommendation

| Area | Decision |
| --- | --- |
| **Guitar Pro (GP3/GP4/GP5/GPX/GP7/GP8)** | **Parse client-side with alphaTab 1.9.0 `ScoreLoader.loadScoreFromBytes`.** It is already a dependency and the renderer, covers every requested format (including GPX and GP7/8), and its importer is the most mature option. Extract its `Score` model into a renderer-neutral `TabImportDraft` (below); do not persist alphaTab objects or its JSON dump. |
| **MIDI (`.mid`)** | **Parse server-side with `mido`** (already a dependency; MIT). Map SMF tracks/meta events/notes into the same `TabImportDraft`, with explicit warnings for missing string/fret/tuning and lost performance data. |
| **ASCII tab** | **No general ASCII parser in MVP.** Offer paste/preview plus explicit manual mapping (or a constrained future dialect), emitting the same draft only where the user maps it. alphaTab imports no ASCII, ASCII dialects are non-standard, and no maintained turnkey parser was found. |
| **Python GP3–5 fallback** | **Do not add PyGuitarPro for MVP.** It only covers GP3–5, would require a new LGPL-3.0 dependency (approval required by `AGENTS.md`), and would create two GP parsers with different models. Keep it as the only credible Python fallback if server-side GP3–5 import is later mandated without a JS runtime. |
| **Do not force imports through the audio-analysis path** | Imported tabs must preserve source string/fret as **locked positions** and bypass the Viterbi/Note Trimming path; the current single-tuning/single-tempo/single-meter/flat-note Project schema also needs the pivot's track/bar/beat/articulation model before full-fidelity persistence. |

## 1. What alphaTab 1.9.0 actually imports (verified)

`Environment.buildImporters()` returns exactly these importers (verified Node probe):

`Guitar Pro 3-5` · `Guitar Pro 6` · `Guitar Pro 7-8` · `MusicXML` · `Capella` · `AlphaTex`

There is **no MIDI importer** and **no ASCII importer**. alphaTab's `midi` namespace is for MIDI *generation/playback*, not score import. The supported-format docs similarly list GP3–GP8, MusicXML, and Capella ([import/load overview](https://alphatab.net/docs/features/import-load/), [Guitar Pro importer](https://alphatab.net/docs/features/import-load/guitar-pro)).

Source references: [`ScoreLoader.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/importer/ScoreLoader.ts), [`Gp3To5Importer.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/importer/Gp3To5Importer.ts), [`GpxImporter.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/importer/GpxImporter.ts), [`Gp7To8Importer.ts`](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/importer/Gp7To8Importer.ts).

### Verified fixture coverage

Probes against [alphaTab v1.9.0 test-data](https://github.com/CoderLine/alphaTab/tree/v1.9.0/packages/alphatab/test-data) loaded all of:

- GP3 `guitarpro3/notes.gp3`
- GP4 `guitarpro4/effects.gp4`
- GP5 `notes.gp5`, `bends.gp5`, `hammer.gp5`, `repeat-close-alternate-endings.gp5`, `alternate-endings-section-error.gp5`
- GPX (GP6) `guitarpro6/notes.gpx` and `guitarpro6/file-system-compressed.gpx` (compressed container)
- GP7 `guitarpro7/notes.gp`, `effects.gp`, `repeat-close-alternate-endings.gp`, `tuplets.gp`
- GP8 `guitarpro8/beat-tempo-change.gp`

Container handling is hidden by `ScoreLoader`: GP3–5 are legacy binary headers (`FICHIER GUITAR PRO `), GP6 `.gpx` is a custom compressed container holding `score.gpif`, and GP7/8 `.gp` is a ZIP with `Content/score.gpif` plus stylesheet/config blobs. GP8 uses the same ZIP/GPIF envelope with newer GPIF features ([Guitar Pro formats](https://alphatab.net/docs/features/import-load/guitar-pro)). alphaTab's own GP3–5 and GP7 feature tables claim mature coverage of notation, bends, ties, hammer-on/pull-off, slides, palm mute, lyrics, tempo changes, tuplets, etc.; unsupported edge cases are mainly page setup and some mix-table effects.

`ScoreLoader.loadScoreFromBytes(bytes: Uint8Array, settings?)` is exposed at `alphaTab.importer.ScoreLoader` in the core ESM bundle and is usable headlessly in Node (probe used `dist/alphaTab.core.mjs`; the app can call it client-side without a rendering surface). Per the [direct importer docs](https://alphatab.net/docs/features/import-load/direct-importer-use), prefer `ScoreLoader` over constructing individual importer classes.

### Loader behavior and errors (probed)

- The loader resets its reader and tries importers in order; it catches **only `UnsupportedFormatError`** and continues. Any other parser exception is logged (`Score import failed due to unexpected error`) and **re-thrown immediately** — later importers are not tried.
- Verified error outcomes:
  - MIDI bytes and ASCII text → `UnsupportedFormatError` (`AlphaTabError.type = 1`), message `No compatible importer found for file`.
  - Empty bytes, 8 random bytes, 40-byte and 800-byte truncated GP5 → `EndOfReaderError` (`type = 1`), message `Unexpected end of data within reader`. So malformed/truncated data does not always surface as `UnsupportedFormatError`; catch `AlphaTabError` (and defensively `Error`) and show the message. See [handling load errors](https://alphatab.net/docs/features/import-load/handling-load-errors).
- `ImporterSettings` (`new Settings().importer`) relevant controls ([source](https://github.com/CoderLine/alphaTab/blob/v1.9.0/packages/alphatab/src/importer/ImporterSettings.ts), [tuning/encoding docs](https://alphatab.net/docs/features/import-load/tuning-importer-behavior)):
  - `encoding` (default UTF-8): GP7/8, GP6, MusicXML.
  - `gp3To5encoding` (default `windows-1252`, new in 1.9.0): legacy GP3–5 text. Non-Western files (e.g. Shift-JIS/Cyrillic) will mojibake unless the user can override this.
  - `beatTextAsLyrics` (default false): opt-in heuristic for GP3–5 lyrics stored in beat text (documented as imperfect).
  - `maxDecodingBufferSize` (default 128,000,000): resource-exhaustion guard, especially for unzip/decoding. Lower it to the app's import size cap for local files.
- `JsonConverter.scoreToJson(score)` / `jsonToScore()` work (probe: GP5 bends round-tripped with bend points) and `scoreToJsObject()` returns a `Map`. This is alphaTab's own full serialization (styles, layout, playback, backing-track bytes; e.g. `scoreToJson` on `effects.gp4` ~161 KB, `notes.gp3` ~43 KB). **Do not use it as the RiffTrace project schema**; extract only musical fields into the normalized draft.

### alphaTab model extract (verified fields)

Probe output on the fixtures above:

- **Positions/timebase**: `MasterBar.start` and beat/note ticks use **960 ticks per quarter note**. Verified `4/4` bars start at ticks `0, 3840, 7680` (4 × 960). Convert `beat = ticks / 960`.
- **Tempo**: `Score.tempo` gives the initial/current BPM, but changes live in `MasterBar.tempoAutomations[]` (`{ value: bpm, ratioPosition: 0..1, text }`). Verified GP8 `beat-tempo-change.gp`: bar 0 had 60 BPM at `ratioPosition 0.5`, bar 1 had 100 at 0 and 120 at 0.6375, bar 2 had 121 at 0 — **tempo changes can occur mid-bar**, not only at barlines. Absolute beat = bar start beat + `ratioPosition × bar duration`.
- **Meter/pickup**: per-`MasterBar` `timeSignatureNumerator/Denominator`, `isAnacrusis`, `isFreeTime`, `tripletFeel`. Verified GP5 alternate-endings fixture has 1/4 bars; `alternate-endings-section-error.gp5` loaded with 3/4 → 4/4 meter change.
- **Repeats/endings**: `MasterBar.isRepeatStart`, `isRepeatEnd`, `repeatCount` (number of plays of the repeat section), `alternateEndings` (bit flag; "each bit defines for which repeat counts the bar is played"), and computed `repeatGroup`. Verified on GP7 `repeat-close-alternate-endings.gp`: bar 0 repeat start; bar 1 `alternateEndings = 5`; bar 2 `alternateEndings = 2`; bar 3 repeat end `repeatCount = 4`; bar 4 normal. Parse this structure, do not infer repeats from barlines alone. alphaTab itself exposes repeat-group traversal logic in core, so the unroller should match its play order.
- **Tracks/staves/tuning**: `Score.tracks[]` → `Track.name`, `staves[]`, `playbackInfo`, `isPercussion`; `Staff.tuning` is a high-to-low MIDI pitch array (`[64,59,55,50,45,40]` = high E → low E), with `tuningName`, `capo`, `transpositionPitch`, `isStringed`, `isPercussion`. Current RiffTrace stored tuning order is string 6→1 (low→high); map by pitch/string explicitly, never by raw array order.
- **String numbering is reversed in alphaTab** (verified): alphaTab `Note.string = 1` is the **lowest/thickest** string (`stringTuning = 40`), `Note.string = 6` is the highest/thinnest (`stringTuning = 64`). RiffTrace Project string `1` is highest/thinnest. Convert **`projectString = 7 − alphaTabNote.string`** for 6-string guitar; use `note.stringTuning` as the open pitch of that string. (For variable string counts, map from the bottom: `projectString = staff.tuning.length + 1 − note.string` under standard 1=highest numbering.)
- **Beats/voices**: `Bar.voices[]` (alphaTab can hold multiple voices per bar); `Voice.beats[]`; `Beat` exposes `duration` (enum), `dots`, `tupletNumerator/Denominator` (`-1/-1` when none), `isEmpty`/`isRest`, `lyrics: string[] | null`, `text`, `grace`, `isPalmMute`, `isLetRing`, `pickStroke`, `brushType`, `tremoloPicking`, `chordId`, and more.
- **Notes**: `Note.string`, `fret`, `realValue`, `isTieOrigin/isTieDestination`, `isHammerPullOrigin/isHammerPullDestination`, `slideInType/slideOutType/slideTarget`, `bendType/bendStyle/bendPoints` (`BendPoint { offset 0–60, value }`), `isPalmMute`, `isLetRing`, `isGhost`, `isDead`, `isStaccato`, `isHarmonic/harmonicType/harmonicValue`, `vibrato`, `accentuated`, `isTrill`, `isSlap/isPop`, `isLeftHandTapped`, `dynamics`, etc. A GP5 bends probe showed `hasBend = true` with 2 `bendPoints`; hammer fixture showed hammer/pull flags.
- **Velocity caveat**: alphaTab `Note` has no 1–127 MIDI velocity field; it stores `dynamics` (`DynamicValue`; GP3–5 importer reads the GP dynamic byte 1..8 and maps it to `DynamicValue` 0..7 via `toDynamicValue`, default F=5; GPIF files also carry dynamic symbols). Its MIDI generator re-derives velocity from that. Example: PyGuitarPro read velocity 95 on `notes.gp5`, alphaTab exposed `dynamics = 5 (F)`. Treat velocity as an **approximation** unless a future path reads raw GP3–5 velocity directly; preserve `dynamics` in the draft and derive a deterministic project velocity.
- **Bends**: `BendPoint.value` is in 1/4-note bend units (offset relative to note duration), while RiffTrace's existing `bend` is a read-only detected semitone-vs-beat pitch curve with stricter normalization (`0..durationBeats`, first/last endpoints, ≤12 semitones). Do not silently overload one as the other; preserve GP bend articulation type/style/points with an explicit conversion or warning.
- **Lyrics/chords**: beat `lyrics`/`text` and chord references exist; page layout, styles, backing tracks and RSE/soundbank choices are non-musical for practice/verification and can be dropped as info-only omissions.

## 2. Parser options comparison

| Option | Formats covered | Runtime | License | Maintenance / Python 3.11 | Verified behavior | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| **alphaTab 1.9.0 `ScoreLoader`** | GP3, GP4, GP5, GPX/GP6, GP7, GP8 (+ MusicXML/Capella/alphaTex); **not MIDI/ASCII** | JS/TS; browser client (also Node core headlessly); no Python runtime | **MPL-2.0** (file-level copyleft); already bundled; rendered-score attribution must remain visible ([attribution](https://alphatab.net/docs/attribution)) | Pinned current dependency; v1.9.0 tag; active upstream ([repo](https://github.com/CoderLine/alphaTab)) | All probe fixtures GP3–GP8 loaded; 960 PPQ; full model fields above; clean errors; GP3–5 encoding setting | **Primary parser for all GP formats** |
| **PyGuitarPro 0.11** | **GP3, GP4, GP5 only** (read + write) | Python ≥3.10; verified Python 3.11.18 | **LGPL-3.0-only** (new dependency; notice/source obligations; modifications must be shared) | PyPI 0.11 (2026-05-03), repo last pushed 2026-12-08, 376★, Development Status 4 Beta, depends `attrs` ([PyPI](https://pypi.org/project/PyGuitarPro/), [repo](https://github.com/Perlence/PyGuitarPro)) | Loaded GP3/4/5 fixtures incl. effects, repeats, bends, hammers; model has notes/effects/measure headers/tempo; raw `struct.error` on truncated/empty, `GPException` on unsupported headers (incl. GP7 zip/ASCII); writes supported | **Do not add for MVP.** Fallback only if server-side GP3–5 is required without a JS runtime |
| **PyGuitarPro class decomposition** | Same as above | Python | Same | Same | `Track.strings` is high→low `[64,59,55,50,45,40]`; `Note.string` 6 = low E (matches Project/standard numbering, opposite alphaTab); `Note.velocity` preserves 1–127; `MeasureHeader` exposes `isRepeatOpen`, `repeatClose`, `repeatAlternative`, meter, and beat `effect.mixTableChange.tempo` | Note numbering differs from alphaTab — a key reason not to run both parsers |
| **mido 1.3.3** | Standard MIDI Files (SMF type 0/1/2 header parsing) | Pure Python; verified on backend Python 3.11.18 | **MIT** (already dependency) | Stable/Production; active; already used for MIDI export ([PyPI](https://pypi.org/project/mido/), [MIDI file docs](https://mido.readthedocs.io/en/latest/files/midi.html)) | Synthetic type 1 SMF (480 PPQ) round-tripped tracks, `set_tempo`, `time_signature`, program change, note on/off, pitch wheel; truncated/fake MIDI raised builtin `EOFError`; type 2 loads but `.length` raises `ValueError`; SMPTE header parsed with negative `ticks_per_beat` | **Primary `.mid` parser server-side** |
| **ASCII parser** | No standard format; alphaTab has no ASCII importer | — | — | Quick repo survey found no maintained turnkey ASCII-tab parser library | — | **No automatic parser in MVP; paste/preview + manual mapping** |

License note for alphaTab: MPL-2.0 is file-level copyleft. Shipping an unmodified npm dependency in the frontend is already covered by the project's current use; we must keep the `LICENSE`/notices and the alphaTab attribution visible in rendered scores. Any modifications to alphaTab's own files would need their source published under MPL-2.0; our separate code stays separate. PyGuitarPro's LGPL-3.0 is workable if dynamically imported and unmodified, but it still requires license notice and a new-dependency decision, and does not cover GPX/GP7.

## 3. Source-specific extraction notes

### Guitar Pro (via alphaTab)
- Use `ScoreLoader.loadScoreFromBytes(new Uint8Array(buffer), settings)` in a bounded client-side parse step (consider a worker or loading guard for large files). Validate size before read; set `settings.importer.maxDecodingBufferSize` to a sane cap (e.g. ≤ 64 MB or chosen file-size cap); expose `gp3To5encoding` override for legacy files.
- Extract into `TabImportDraft` immediately; keep only serializable primitives. Do not pass `Score` across the API boundary or persist alphaTab column/map data.
- Preserve **all** tracks/staves/voices initially in the draft, even if the destination project is guitar-only; drop/filter at commit with warnings (e.g. percussion, 7-string, bass).
- GP3–5 velocities are compressed by alphaTab into dynamic symbols; capture `dynamics` and also emit the `velocity-quantized` approximation warning.
- GPX/GP7/GP8 give the same model, so one extractor handles GP3–GP8, avoiding format-specific branches in RiffTrace.

### MIDI (via mido)
- Reject SMPTE-division files (`ticks_per_beat <= 0`) or handle via explicit timebase conversion; reject/ask for type 2 (asynchronous multi-track sequences) and multi-song files; accept types 0/1.
- Merge all messages into a tick timeline per track: `note_on` (velocity > 0) starts a note; `note_off` or `note_on` velocity 0 ends the matching `(channel, pitch)`; close dangling notes at `end_of_track` with a warning; skip zero-length notes with a count. Convert ticks to beats by dividing by `ticks_per_beat`.
- Extract `track_name`, `set_tempo` map, `time_signature` map, `program_change`/channel, and optionally pitch bend. Build a conductor tempo/meter map. MIDI has no tuning, string, fret, guitar articulations, or handedness; emit `midi-no-fingering` warning and leave positions unassigned (default standard tuning can be applied only as an explicit user choice/solver step, not silently presented as source tab).
- Pitch bend is channel-wide (not per-note), typically ±2 semitones unless RPN 0,0/0,1 changes the range; sustain pedal (CC64) and overlapping same-pitch notes require pairing policy. MVP: drop pitch bend/sustain/CC with an explicit warning count rather than guessing per-note curves; preserve tempo/meter maps.
- mido raises builtin exceptions (`EOFError`, `OSError`, `KeyError`, `ValueError`, etc.) on malformed files; enforce an upload/file size cap and catch broadly, returning a structured import error.

### ASCII tab
- ASCII tab is a text layout, not a spec: tuning is often missing, rhythm is often absent/approximate, articulations use inconsistent characters. A parser would either fail on real tabs or silently fabricate timing.
- AlphaTab's own ASCII support is export-only; its import list excludes ASCII. No maintained general-purpose parser was identified in a quick repository search.
- Recommended MVP: accept pasted text, show a preview, ask the user to confirm string/tuning and map tokens (or mark it unsupported for now). If automated support is later needed, define a narrow documented dialect first and parse it into the same `TabImportDraft` with warnings.

## 4. What must survive import

| Data | GP source (alphaTab model) | MIDI source (mido) | Handling in normalized draft | If absent/limited |
| --- | --- | --- | --- | --- |
| **Tracks** | `Score.tracks[]`, name, `playbackInfo`, percussion flag; staves | SMF tracks, `track_name`, channel/program | Keep all tracks + staves; track id, name, instrument/program; filter/reject only at commit with warning | Percussion tracks/non-guitar staves listed as ignored/skipped; never silently vanish |
| **Tuning** | `Staff.tuning` high→low, `tuningName`, `capo`, `transpositionPitch`, `isStringed` | None | Per-staff `tuning.strings[{string, openPitch}]` (1 = highest), capo/transposition; preserve variable string count | MIDI: `tuning: null`/default warning; non-6-string or unsupported capo/transposition → warning or track rejection |
| **Tempo map** | `Score.tempo` + `MasterBar.tempoAutomations` (`ratioPosition`, BPM) | `set_tempo` meta events | Full sorted `tempoMap[{beat,bpm}]` from beat 0, including mid-bar fractional beats | If Project remains single-BPM: use initial BPM, warn `tempo-map-collapsed` with change count (note positions in beats stay correct) |
| **Time signature / pickup** | Per-masterbar numerator/denominator, `isAnacrusis`, free time | `time_signature` meta | Per-bar numerator/denominator + pickup flag; bar `durationBeats` computed from actual meter | If Project remains single-meter: use first meter for UI/persistence, warn `meter-map-collapsed`; keep expanded bar durations so timing never assumes constant meter |
| **Repeats / alternate endings** | `isRepeatStart`, `isRepeatEnd`, `repeatCount`, `alternateEndings` bitmask, repeat groups | None (MIDI is already linear) | **Unroll by default** into a linear bar timeline (see below); record `sourceBarIndex` for provenance | Warn `repeats-expanded` with source vs expanded bar counts; fallback to source order + warning on invalid repeat structure |
| **Bars / beats / rests / tuplets / grace** | `MasterBar`/`Bar`/`Voice.beats`, duration enum, dots, tuplet fields, grace, rest flags | Note on/off timing only; rests/tuplets inferred | Preserve bar boundaries, voice index, beat duration/dots/tuplets/rests; positions in exact quarter-note beats (`ticks/960` for GP) | Do not quantize imported timing by default; general tuplets not supported by a single-voice projection get a warning |
| **Voices / overlapping notes** | Up to multiple `Bar.voices[]`; overlapping sustains | Overlapping notes per channel | Keep `voiceIndex` per beat; preserve overlapping notes and source durations | If editor renders single-voice only, merge/project with `multi-voice-projected` warning and keep all notes in draft |
| **Notes (pitch/string/fret)** | `Note.string`, `fret`, `stringTuning`, `realValue` | MIDI note number → `pitch`; no string/fret | `pitch` (0–127), `string` (project numbering), `fret`, `durationBeats`; `positionLocked = true` for GP | MIDI: `string/fret = null` + `midi-no-fingering`; optionally derive later with tuning solver. Frets > 24 → warn/out of project range, do not clamp |
| **Ties** | `isTieOrigin`/`isTieDestination` (per note) | Implicit via sustain/legato only | Canonical sounding note merges tied chain into total duration; retain tie group/role metadata for future notation split/re-export | Broken/unmatched tie → warning, keep separate notes |
| **Velocity / dynamics** | `Note.dynamics` (`DynamicValue`; GP3–5 0..7 bucket, and beat-level dynamics) | `note_on` velocity 1–127 exact | Preserve `dynamics` and derive deterministic `velocity` (1..127); MIDI keeps exact velocity | GP emits `velocity-quantized` info/approximation; never claim bit-exact GP velocity |
| **Articulations** | Hammer/pull, slides (in/out/target), bends (`bendType/style/points`), palm mute, let ring, ghost, dead, staccato, harmonics, vibrato, accents, trill, tremolo picking, grace, slap/pop, tapping, whammy, brush/pick stroke | Essentially absent (some via CC/program/pitch bend, not portable) | Canonical `articulations[]` on notes/beats with parameters; preserve for rendering and practice; map GP bend points intentionally (see below) | MIDI: `midi-articulations-unavailable` warning; project schema must support articulations or explicitly report dropped ones |
| **Lyrics / text** | Beat `lyrics[]`, `text`; optional `beatTextAsLyrics` heuristic | None | Keep in draft per beat (`lyrics`, `text`); preserve in project if cheap, otherwise warn `lyrics-dropped` with count | Never drop silently; optional metadata |
| **Chords/diagrams, styles, layout, backing track, RSE** | `chordId`/chords, stylesheet, systems layout, backingTrack, soundbank info | Chord names absent | Chord names/diagrams optional (warn if dropped); page layout/styles/backing track are non-musical for practice — info-only omission list | Ignore by default, record in `lossReport.info` if desired |

### Repeats, alternate endings, and unrolling policy

- The pivot's practice/verification timeline and existing alphaTex/GP7 projection are bar-linear; keeping repeat flags in persisted bars would complicate measure numbering, cursor mapping, imports into theory/practice tools, and note indexing.
- **Default: normalize to linear bars by unrolling repeats and alternate endings on import**, using alphaTab's repeat-group play order (`repeatCount` = number of repeats/plays; `alternateEndings` bitmask bit per repeat count). Each expanded bar keeps `sourceBarIndex`; duplicate notes get new unique ids and offsets by actual preceding bar duration (important when meter changes).
- **Keep source repeat metadata in provenance/draft report**, but treat the committed project as expanded linear bars. Tell the user: `Repeats expanded: 5 source bars → N measures`.
- **Caps and guards**: cap expanded bars (configurable; alphaTab's GP3–5 importer itself limits GP3–5 scores to 1,000 bars) and notes (e.g. configurable safety cap); if exceeded, reject expansion with a clear `repeat-expansion-capped` error or require explicit user confirmation. Guard against malformed structures: repeat end without matching start, alternate ending without repeat, non-progressing traversal, absurd repeat counts. On ambiguity, fall back to **one pass in source order** with a `repeat-structure-invalid` warning.
- MIDI is already linear; no unrolling. Pickup/anacrusis bars keep their shorter actual duration — do not pad to a full bar.

## 5. Normalized import shape (`TabImportDraft`)

This is a transport/normalization contract between parsers (browser GP, server MIDI) and the project write path; it is renderer-neutral JSON, not alphaTab JSON and not necessarily the persisted Project document. It intentionally carries the ticket's `tracks`, `tuning`, `bars`, `beats`, `notes`, and `articulations` explicitly.

```text
TabImportDraft
  schemaVersion: 1
  source: { format, parser, parserVersion, originalFilename?, encodingUsed? }
  metadata: { title?, artist?, album? }
  tempoMap: [{ beat, bpm }]                         // beat 0 present; fractional beats allowed
  timeSignatures: [{ startBeat, numerator, denominator }]
  bars: [{                                          // linear, unrolled timeline
    index, sourceBarIndex, startBeat, durationBeats,
    numerator, denominator, isPickup,
    repeat?: { isStart?, isEnd?, repeatCount?, alternateEndings? }   // provenance only
  }]
  tracks: [{
    id, name, isPercussion,
    instrument?: { program, channel },
    staves: [{
      index, isStringed, isPercussion,
      tuning: { name?, capo?, transpositionPitch?, strings: [{ string, openPitch }] },
      bars: [{
        barIndex,
        voices: [{
          index,
          beats: [{
            startBeat, durationBeats, dots, tuplet?: { numerator, denominator },
            isRest, grace?, lyrics?: string[], text?,
            articulations: [{ type, params? }],       // beat-wide effects
            notes: [{
              id, pitch, string?, fret?, positionLocked,
              durationBeats,                          // sounding duration (ties merged)
              velocity?, dynamics?,
              tie?: { role: "origin" | "destination" | "both", groupId },
              articulations: [{ type, params? }]     // note-level effects
            }]
          }]
        }]
      }]
    }]
  }]
  unroll: { applied, sourceBarCount, expandedBarCount, expandedNoteCount, capped }
  warnings: [{ code, severity: "info"|"warning"|"error", message,
               location?: { trackId?, staffIndex?, barIndex?, beatIndex?, noteId? }, count? }]
  lossReport: {
    dropped: [{ feature, count, reason }],
    approximated: [{ feature, count, reason }]
  }
```

Design rules:

- **IDs** are fresh, deterministic/unique opaque strings within the draft; notes duplicated by repeat expansion get distinct ids.
- **Timing is beats**, not seconds or milliseconds: GP ticks/960 (quarter-note beats); MIDI ticks/`ticks_per_beat`. Do not round to the current quantization grid on import; preserve tuplets/general durations and let practice UI display/quantize explicitly.
- **Positions**: GP note `string/fret` are source-derived and `positionLocked: true`; `pitch` is the sounding MIDI pitch (`note.realValue`/tuning+fret as appropriate, including transposition/capo handled explicitly). MIDI notes have `string/fret = null` and `positionLocked: false`; do not auto-lock guessed fingering.
- **Articulations**: canonical types with structured params, e.g. `hammer-on`, `pull-off`, `slide` (`{direction, targetPitch?, targetString?, targetFret?}`), `bend` (`{type: "prebend"|"bend"|"release"|"bend-release"|"tremolo-bar", points:[{offset, quarterToneValue}], style}`), `palm-mute`, `let-ring`, `staccato`, `tenuto`, `accent`, `ghost`, `dead`, `harmonic` (`{kind, pitch?}`), `vibrato`, `trill`, `tremolo-picking`, `grace`, `slap`, `pop`, `tap`, `whammy`, `brush`, `pick-stroke`. Preserve source specifics in `params`; keep beat-wide vs note-level placement faithful.
- **Ties**: merge tied chains into one sounding note for project duration (`durationBeats`), retaining tie role/group in draft for notation splitting/source fidelity; unresolved ties warn.
- **`lossReport` is user-visible**: show summary in the import preview before commit (selected track, expanded bar count, warnings, approximated velocity/bends, dropped features) and keep the warnings in import activity/log. Never silently import a lossy file.
- **Commit projection**:
  - If the pivot's persisted schema supports multi-track/tempo-map/meter-map/articulations/lyrics, store the draft directly (or near-directly). If MVP persists only one active track/one tuning/one BPM/one meter, select the active track in the import UI (default first non-percussion guitar staff), preserve all source notes' pitch/start/duration and **locked time string/fret**, and flatten remaining maps with explicit warnings (`tempo-map-collapsed`, `meter-map-collapsed`, skipped tracks). Do not drop tracks before user confirmation.
  - Imported specs must bypass the audio-analysis transcription/solver/Note Trimming path: **do not run Viterbi on source positions and do not trim imported same-string sustains**. Existing `docs/data-model.md` Note Trimming would shorten overlapping/arpeggiated notes if applied; imported notes need locked/source positions and duration preservation (a pivot schema should record position provenance, e.g. `position.source = "imported"` vs solved).
  - Existing Project creation (`POST /api/projects`) requires an audio upload and defines a fixed 6-string/single-tempo/single-meter model; import-first projects without audio are a required follow-up schema/API change, not solved by parsers. Flag in pivot planning.

## 6. Risks and failure modes

| Risk / failure | Evidence | Mitigation |
| --- | --- | --- |
| **Silent tab corruption via existing solver/trim** | `docs/data-model.md`: Viterbi assigns unlocked positions and Note Trimming shortens earlier same-string notes; imported polyphony/overlaps would be altered | Lock imported positions and bypass solver/trim for imported notes; persist imported durations; design pivot schema for tracks/voices/articulations |
| **Schema loss** | Existing model has one 6-string tuning, one BPM, one meter, single flat `notes[]`, no tracks/articulations/lyrics; GP files commonly have multiple tracks, tempo/meter changes, repeats, ties, bends | `TabImportDraft` carries full structure; explicit `lossReport`; user picks track/confirm collapse; extend schema before claiming fidelity |
| **Repeat/repeat-alternate misinterpretation or explosion** | Fixtures include repeat + alternate endings + inconsistent `alternate-endings-section-error.gp5`; long repeat counts could expand huge timelines | Use alphaTab repeat-group semantics; unroll with cycle/progress guards; cap expanded bars/notes; fallback to one pass + warning; show expansion count pre-commit |
| **Malformed/untrusted files** | alphaTab rethrows `EndOfReaderError` early; PyGuitarPro raises raw `struct.error`; mido raises `EOFError`; alphaTab GP3–5 has internal limits; GP7 zip can be decompression bomb | Wrap all parsers, no partial commit; cap input bytes and `maxDecodingBufferSize`; reject/guard expansion caps; surface parser message with friendly error; run parsing off the UI thread/with timeout where practical |
| **Text encoding mojibake** | GP3–5 default `windows-1252`; non-Western files need `gp3To5encoding` override; GP7/GPX default UTF-8 | Expose encoding option/fallback in legacy GP import; include `encodingUsed` in draft |
| **Velocity/bend fidelity expectations** | alphaTab exposes `dynamics` not raw 1–127; GP3–5 maps dynamic byte 1..8 → `DynamicValue`; bends are rich GP articulation points vs RiffTrace's single pitch-bend curve | Report `velocity-quantized`; preserve dynamics and GP bend params in articulations; only project to the old `bend` curve when a documented lossy mapping is accepted; keep original bend in draft |
| **MIDI ambiguity** | Probes: SMPTE yields negative `ticks_per_beat`; type 2 `.length` raises `ValueError`; truncated MIDI raises `EOFError`; MIDI has no tuning/fingering/articulation; pitch bend is channel-wide | Reject/convert SMPTE, require linear type 0/1; cap size; merge dangling notes; warnings for no-fingering and dropped pitch bend/sustain; derive positions only on explicit user action |
| **Dependency/license drift** | alphaTab MPL-2.0 file-level copyleft and attribution requirement; PyGuitarPro LGPL-3.0 and new dependency not approved in `AGENTS.md` | Keep alphaTab attribution visible in rendered scores; do not strip license/notices; avoid PyGuitarPro unless approved and needed; record parser versions in draft `source` |
| **Two parsers / two string models** | alphaTab `Note.string=1` is lowest string; PyGuitarPro `Note.string=6` is lowest/standard; project numbering is 1=highest | Single GP parser (alphaTab) and explicit mapping table in extractor; unit tests over the same fixture corpus for all formats |
| **Client/server split duplication** | All GP parsing is browser JS; MIDI parsing is Python; two normalization implementations can diverge | Share one JSON schema/contract (`TabImportDraft`) and cross-parser fixtures; keep parser-specific extraction thin; validate draft server-side before commit |
| **ASCII false fidelity** | ASCII has no standard rhythm/tuning/articulation grammar; no maintained parser found | Defer; paste/preview/manual mapping; if automated later, narrow documented dialect + explicit warnings/loss report |
| **Fixture/corpus coverage** | No `.gp*`/`.mid` fixtures exist in repo today; probes used alphaTab's test-data | Add a small curated fixture set per format/edge case (GP3/4/5/GPX/GP7/GP8, repeats, bends, ties, multi-track; MIDI type 0/1, tempo/meter changes, malformed) before implementation; check fixture licensing/attribution |

## 7. Suggested implementation split (research recommendation, not code)

1. **Browser**: `ScoreLoader.loadScoreFromBytes` → GP extractor → `TabImportDraft` (tracks/tuning/bars/beats/notes/articulations; full tempo/meter maps; unrolled linear bars; warnings/loss report). Include import preview/summary and track/encoding choices.
2. **Backend**: mido `.mid` parser → same `TabImportDraft`; server-side draft validation and commit mapping into the pivot Project schema. ASCII remains a UI paste/preview + manual mapping path emitting the same draft if/when added.
3. **Testing**: shared draft fixtures and round-trip checks (alphaTab `Gp7Exporter`/loader for GP, mido parse-back for MIDI); assert string/tuning conversion, locked positions, tied durations, tempo/meter maps, repeat expansion counts, and loss report codes. Revisit PyGuitarPro only if a backend-only GP3–5 requirement appears.

## Sources

- alphaTab 1.9.0 docs: [import/load overview](https://alphatab.net/docs/features/import-load/), [Guitar Pro formats](https://alphatab.net/docs/features/import-load/guitar-pro), [direct importer use](https://alphatab.net/docs/features/import-load/direct-importer-use), [handling load errors](https://alphatab.net/docs/features/import-load/handling-load-errors), [tuning/encoding behavior](https://alphatab.net/docs/features/import-load/tuning-importer-behavior), [score-to-JSON](https://alphatab.net/docs/features/export/score-to-json), [attribution](https://alphatab.net/docs/attribution)
- alphaTab v1.9.0 source and fixtures: [repository at v1.9.0](https://github.com/CoderLine/alphaTab/tree/v1.9.0), [`importer/`](https://github.com/CoderLine/alphaTab/tree/v1.9.0/packages/alphatab/src/importer), [test-data](https://github.com/CoderLine/alphaTab/tree/v1.9.0/packages/alphatab/test-data), installed package `frontend/node_modules/@coderline/alphatab` (`package.json`, `LICENSE`, `dist/alphaTab.core.mjs`, `dist/alphaTab.d.ts`)
- PyGuitarPro: [PyPI 0.11](https://pypi.org/project/PyGuitarPro/), [GitHub](https://github.com/Perlence/PyGuitarPro), installed package source `guitarpro/` in Python 3.11 probe venv
- mido: [PyPI 1.3.3](https://pypi.org/project/mido/), [MIDI files documentation](https://mido.readthedocs.io/en/latest/files/midi.html), `backend/pyproject.toml`
- RiffTrace contracts: [`docs/data-model.md`](../data-model.md), [`docs/api.md`](../api.md), [`docs/product-spec.md`](../product-spec.md), [`docs/architecture.md`](../architecture.md), [`docs/research/alphatab-exports.md`](./alphatab-exports.md), `AGENTS.md`
