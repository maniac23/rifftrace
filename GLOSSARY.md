# RiffTrace

RiffTrace is a local, desktop-first guitar practice and verification instrument: import a recording and an existing tablature score, align them on one timeline, and practice passages efficiently.

## Language

### Audio and projects

**Riff**:
A short guitar audio recording that is the input to a **Practice Project**.
_Avoid_: clip, sample, track, song

**Source Audio**:
The normalized mono 44.1 kHz WAV derived from a **Riff** or imported audio file and used for playback, alignment, and verification.
_Avoid_: upload, original file

**Loop Region**:
A temporary score-beat range of a **Practice Project** chosen for repeated playback during a practice session; it is mapped to **Source Audio** seconds and not stored with the **Practice Project**.
_Avoid_: loop setting, saved loop, A/B loop

**Practice Project**:
The root practice document built around **Source Audio** and an **Imported Tab**, holding their alignment and persisted practice data rather than automatic transcription.
_Avoid_: practice session, song, file, project

**Imported Tab**:
The authoritative existing Guitar Pro or MIDI tablature score loaded into a **Practice Project**, with source **Positions** preserved where present and imported timing kept as written.
_Avoid_: transcription, auto-tab, detected tab

**Sync Anchor**:
A correspondence point between a score **Beat** and a **Source Time** used to align an **Imported Tab** to its recording; manual Sync Anchors are user-placed and authoritative.
_Avoid_: sync marker, alignment marker

**Sync Map**:
The monotonic mapping from score **Beats** to **Source Time** seconds defined by ordered **Sync Anchors**, used to translate the synced cursor, **Loop Region** bounds, and playback timing.
_Avoid_: alignment curve, time warp

**Anchor Proposal**:
A session-only candidate **Sync Anchor** produced by automatic BPM, beat-grid/tap-phase, or DTW analysis and marked with heuristic confidence; it never enters the authoritative **Sync Map**, playback, or persisted project until the user explicitly accepts it, and accepting individual proposals promotes only those anchors.
_Avoid_: auto sync, auto correction, automatic alignment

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

### Musical structure

**Beat**:
The musical time unit derived from **Tempo**; one beat is a quarter note and all score timing is stored in beats.
_Avoid_: using seconds for musical timing

**Tempo**:
The written BPM of a **Practice Project**'s **Imported Tab**, as defined by its **Written Tempo Map**.
_Avoid_: speed

**Time Signature**:
The meter of a **Practice Project**'s **Imported Tab** that groups **Beats** into **Measures**.
_Avoid_: meter, rhythm

**Measure**:
A time span of a **Practice Project**'s **Imported Tab** defined by its **Time Signature** and **Written Tempo Map**, containing **Notes** positioned on the beat grid.
_Avoid_: bar

**Note**:
A single sounding event in a **Practice Project**; its source **Position**, start, and duration are canonical and its pitch is derived from the **Tuning**.
_Avoid_: tone, pitch event

**Chord**:
A group of **Notes** sharing the same onset beat.
_Avoid_: stack, polyphony

**Onset Group**:
A set of **Notes** whose performed start times fall within a short strum window and represent one physical attack.
_Avoid_: chord cluster, beat group

**Tuplet**:
A rhythmic grouping that notates three equal subdivisions in the time of two, preserved in **Imported Tab** notation.
_Avoid_: triplet flag, shuffle feel

**Pitch Bend**:
A continuous pitch-deviation articulation preserved from an **Imported Tab**.
_Avoid_: vibrato label, slide, whammy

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
A `(string, fret)` pair that fingers a **Note** under a **Tuning**. In a **Practice Project** the **Imported Tab** position is authoritative.
_Avoid_: fingering, placement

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
An advisory recommendation to adjust the **Sync Map** when timing residuals trend consistently across **Measures**; distinct from a **Verification Finding** and an **Anchor Proposal**, and never applied automatically.
_Avoid_: alignment hint, drift warning, auto correction

### Interface

**Library**:
The local collection view of saved **Practice Projects** where a user creates, opens, renames, and deletes them.
_Avoid_: home page, file browser

**Score Surface**:
The theme-bound tablature rendering area of the practice workspace; its styling follows the active theme without changing notation meaning.
_Avoid_: sheet, paper, canvas
