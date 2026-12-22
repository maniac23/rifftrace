# RiffTrace

RiffTrace is a local, desktop-first guitar practice and verification instrument: import a recording and an existing tablature score, align them on one timeline, and practice passages efficiently.

## Language

### Audio and projects

**Riff**:
A short guitar audio recording that is the input to a **Project**.
_Avoid_: clip, sample, track, song

**Source Audio**:
The normalized mono 44.1 kHz WAV derived from a **Riff** or imported audio file and used for playback, alignment, and legacy transcription.
_Avoid_: upload, original file

**Loop Region**:
A temporary score-beat range of a **Practice Project** chosen for repeated playback during a practice session; it is mapped to **Source Audio** seconds and not stored with the **Practice Project**.
_Avoid_: loop setting, saved loop, A/B loop

**Project**:
The legacy pitch-authoritative workspace holding one **Source Audio**, its transcribed score, alignment, and exports; distinct from a **Practice Project**.
_Avoid_: song, file, session

**Practice Project**:
The root practice document built around **Source Audio** and an **Imported Tab**, holding their alignment and persisted practice data rather than automatic transcription.
_Avoid_: practice session, song, file

**Imported Tab**:
The authoritative existing Guitar Pro or MIDI tablature score loaded into a **Practice Project**, with source **Positions** preserved where present and imported timing kept as written.
_Avoid_: transcription, auto-tab, detected tab

**Sync Anchor**:
A correspondence point between a score **Beat** and a **Source Time** used to align an **Imported Tab** to its recording; manual Sync Anchors are user-placed and authoritative.
_Avoid_: sync marker, alignment marker

**Sync Map**:
The monotonic mapping from score **Beats** to **Source Time** seconds defined by ordered **Sync Anchors**, used to translate the synced cursor, **Loop Region** bounds, and playback timing.
_Avoid_: alignment curve, time warp

**Written Tempo Map**:
The ordered tempo changes of an **Imported Tab** in **Beats**, including mid-Beat changes, that determine its written timing.
_Avoid_: tempo track, BPM automation

**Tempo Scale**:
The factor applied to an **Imported Tab**'s written timing to produce performed **Source Time** in a single-anchor **Sync Map**.
_Avoid_: playback rate, speed, BPM override

**Offset**:
A uniform shift of every **Sync Anchor** in **Source Time** without changing its score **Beat**.
_Avoid_: delay, latency, shift

**Source Time**:
A position on the **Source Audio** timeline in seconds; the canonical timebase for alignment, **Loop Region** bounds, **Pre-roll**, markers, and verification, independent of **Playback Speed**.
_Avoid_: playback time, stretched time, output time

**Transcription**:
The result of analyzing a **Project**'s **Source Audio**, consisting of timed **Notes** arranged into **Measures**.
_Avoid_: detection, result

**Analysis Diagnostics**:
Structured metrics and effective configuration from the latest transcription run, attached to a **Project** for debugging and evaluation but outside its editable state.
_Avoid_: logs, debug output

### Musical structure

**Beat**:
The musical time unit derived from **Tempo**; one beat is a quarter note and all note timing is stored in beats.
_Avoid_: using seconds for musical timing

**Tempo**:
A **Project**'s tempo in BPM, either detected from audio or manually overridden.
_Avoid_: speed

**Time Signature**:
The meter of a **Project** that groups **Beats** into **Measures**.
_Avoid_: meter, rhythm

**Measure**:
A time span of a **Project** defined by the **Time Signature** and **Tempo**, containing **Notes** positioned on the beat grid.
_Avoid_: bar

**Note**:
A single sounding event in a **Practice Project** or legacy **Project**. In a **Practice Project** its source **Position**, start, and duration are canonical and its pitch is derived from the **Tuning**; in a legacy **Project** MIDI pitch and beat timing are canonical with an optional **Position**.
_Avoid_: tone, pitch event

**Chord**:
A group of **Notes** sharing the same onset beat.
_Avoid_: stack, polyphony

**Onset Group**:
A set of **Notes** whose performed start times fall within a short strum window and represent one physical attack.
_Avoid_: chord cluster, beat group

**Onset Refinement**:
The analysis step that moves a detected **Note**'s start onto a nearby percussive onset peak while preserving its duration.
_Avoid_: onset snapping, peak lock

**Harmonic Phantom**:
A false detected **Note** at a harmonic interval above a stronger detected **Note** whose **Confidence** is too low relative to it; removed during analysis.
_Avoid_: ghost note, harmonic artifact

**Confidence Gate**:
The analysis cleanup that drops detected **Notes** whose **Confidence** falls below an absolute floor or a fraction of the riff's median **Confidence**, leaving user **Notes** untouched.
_Avoid_: noise gate, threshold

**Quantization**:
The alignment of **Notes** to a **Rhythmic Grid** for notation. Quantization is applied when producing notated output; baking it into a **Note**'s **Performance Timing** is an explicit user action.
_Avoid_: grid snap, timing fix

**Rhythmic Grid**:
The timing division used by **Quantization**: straight (`1/8`, `1/16`) or triplet (`1/8T`, `1/16T`).
_Avoid_: grid, snap grid

**Grid Selection**:
The choice by analysis of the **Rhythmic Grid** with the lowest alignment error for a **Riff**, stored as the **Project**'s quantization grid until the user overrides it or analysis runs again.
_Avoid_: tempo guess, best grid

**Tuplet**:
A rhythmic grouping that notates three equal subdivisions in the time of two, used to write triplet **Rhythmic Grids** in notation projection and exports.
_Avoid_: triplet flag, shuffle feel

**Performance Timing**:
A **Note**'s stored start and duration in beats as detected from the **Source Audio** or edited by the user; MIDI export follows it directly.
_Avoid_: raw timing, actual timing, unquantized time

**Confidence**:
The per-note strength reported by transcription, used to rank **Notes**, gate weak detections, and flag a **Note** as low-confidence.
_Avoid_: velocity, amplitude, energy

**Pitch Bend**:
A continuous deviation from a **Note**'s nominal pitch, stored as a compact beat-relative curve and preserved through merging, position solving, and exports.
_Avoid_: vibrato label, slide, whammy

**Review Status**:
Whether a detected **Note** is still awaiting review or has been confirmed by the user; confirming suppresses a `low-confidence` **Flag** without changing the **Note**'s pitch, timing, or **Position**, and leaves playability **Flags** intact.
_Avoid_: solved, resolved, verified

### Guitar mapping

**Tuning**:
The assignment of **Open Pitches** to the six strings of a 6-string guitar; strings are numbered `1` (thinnest/highest-pitched) through `6` (thickest/lowest-pitched).
_Avoid_: preset, tuning preset

**Open Pitch**:
The MIDI pitch sounded by a string at fret `0` under a **Tuning**.
_Avoid_: base note, root

**Fret**:
A position on a string from `0` (open string) through `24` inclusive.
_Avoid_: key

**Position**:
A `(string, fret)` pair that fingers a **Note** under a **Tuning**. In a **Practice Project** the **Imported Tab** position is authoritative; in a legacy **Project** it is derived automatically unless locked by the user.
_Avoid_: fingering, placement

**Position Lock**:
The flag marking a user-chosen **Position** as authoritative until a pitch or tuning change invalidates it.
_Avoid_: pin, fixed position

**Unplayable Note**:
A **Note** whose pitch cannot be sounded by any **Position** under the current **Tuning** and fret range; it keeps `position: null` and is flagged rather than dropped.
_Avoid_: dropped note, bad note

**Hand Span**:
The fret distance between the lowest and highest fretted **Positions** sounded together or sustained across overlapping **Notes**; open strings are excluded.
_Avoid_: stretch, reach, finger spread

**Note Trimming**:
Shortening an earlier **Note** so a later attack on the same **Position** string ends it cleanly; only a strictly positive earlier-to-later span can be trimmed, and the change to stored **Performance Timing** does not mark the note user-edited.
_Avoid_: overlap cut, duration clamp

**String Overlap**:
Two time-overlapping **Notes** whose **Positions** share a string and cannot be resolved by **Note Trimming**, such as simultaneous attacks; flagged rather than dropped.

**Pitch-Authoritative**:
The legacy rule that a **Note**'s MIDI pitch and timing are canonical, while its **Position** is derived unless locked.
_Avoid_: pitch-first

**Fret-Authoritative**:
The rule of a **Practice Project** that a **Note**'s source **Position**, start, and duration are canonical, while its sounding pitch follows the staff **Tuning**.
_Avoid_: position-authoritative, tab-authoritative

### Practice

**Practice Annotation**:
A persisted user note attached to a score span of a **Practice Project**, optionally carrying **Practice Tags**.
_Avoid_: practice comment, reminder

**Practice Tag**:
A structured label on a **Practice Annotation**, such as palm mute, bend, slide, or riff marker, drawn from a built-in vocabulary or a custom value.
_Avoid_: marker, label

**MIDI Mapping**:
The import-time step that assigns **Positions** to pitch-only MIDI notes under a chosen **Tuning** before they become an **Imported Tab**.
_Avoid_: MIDI tabbing, solver pass

**Playback Speed**:
The pitch-preserving practice playback rate of **Source Audio**, shown as a percentage such as 50%, 65%, 80%, or 100%; distinct from the score's **Tempo**.
_Avoid_: tempo, BPM, stretch factor

**Pre-roll**:
Optional playback of one **Measure** of score context before a **Loop Region** begins, played on loop entry but not repeated on every loop iteration.
_Avoid_: count-in, lead-in

**Pocket EQ**:
A temporary three-band **Source Audio** equalizer — low-cut high-pass, mid-focus peaking band, and high-cut low-pass — with bypass and reset.
_Avoid_: amp EQ, EQ preset, tone preset

**A/B Listening**:
Comparing **Source Audio** and tab synth playback by choosing Audio, Tab Synth, or Mix balance with track mute and solo.
_Avoid_: A/B loop, monitor switch

**Verification Finding**:
An advisory measure-level observation about a **Practice Project** — Drift, Missing Attack, or Extra Attack — derived from synchronization and audio evidence, never editing the **Imported Tab** or blocking playback.
_Avoid_: verification flag, warning, error

**Verification Acknowledgement**:
The persisted user response to the **Verification Findings** on a **Measure** — confirmed as a real difference or dismissed as not useful — that resolves that **Measure** without changing the **Imported Tab**, **Source Audio**, or **Sync Map**.
_Avoid_: checked bar, review flag, accepted warning

**Alignment Suggestion**:
An advisory recommendation to adjust the **Sync Map** when timing residuals trend consistently across **Measures**; distinct from a **Verification Finding** and never applied automatically.
_Avoid_: alignment hint, drift warning, auto correction

### Editor interface

**Editor**:
The workspace view of a **Project** where its waveform, **Transcription**, and **Inspector** are shown and **Notes** are edited.
_Avoid_: studio, workspace, tab view

**Library**:
The local collection view of saved **Practice Projects** where a user creates, opens, renames, and deletes them.
_Avoid_: home page, file browser

**Command Bar**:
The persistent top bar of the **Editor** holding transport, **Tempo**, **Time Signature**, **Quantization**, **Tuning**, and export controls.
_Avoid_: toolbar, header, nav

**Inspector**:
The collapsible panel of the **Editor** where **Notes**, their pitch, timing, **Position**, **Position Lock**, and **Flags** are listed and edited.
_Avoid_: sidebar, properties panel, details panel

**Score Surface**:
The theme-bound tablature rendering area of the **Editor**; its styling follows the active theme without changing notation meaning.
_Avoid_: sheet, paper, canvas

**Undo History**:
The session-only sequence of **Project** states the **Editor** can step backward and forward through; it is discarded when the editing session ends and is not stored with the **Project**.
_Avoid_: version history, revisions

**Flag**:
A visible condition on a **Note** — `low-confidence`, `out-of-range`, or `string-overlap` — signaling review or a placement conflict, identified by icon and label as well as color.
_Avoid_: warning, error, marker
