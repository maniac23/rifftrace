# RiffTrace

RiffTrace converts a short recorded guitar riff into editable guitar tablature and MIDI.

## Language

### Audio and projects

**Riff**:
A short guitar audio recording that is the input to a **Project**.
_Avoid_: clip, sample, track, song

**Source Audio**:
The normalized mono 44.1 kHz WAV derived from a **Riff** and used for playback and transcription.
_Avoid_: upload, original file

**Loop Region**:
A temporary start/end range of a **Project**'s audio chosen for repeated playback during an editing session; it is not stored with the **Project**.
_Avoid_: loop setting, saved loop

**Project**:
The root workspace holding one **Source Audio**, its **Transcription**, edits, and exports.
_Avoid_: song, file, session

**Transcription**:
The result of analyzing a **Project**'s **Source Audio**, consisting of timed **Notes** arranged into **Measures**.
_Avoid_: detection, result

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
A single sounding pitch in a **Project**, canonically identified by MIDI pitch, start beat, and duration in beats, with an optional **Position**.
_Avoid_: tone, pitch event

**Chord**:
A group of **Notes** sharing the same onset beat.
_Avoid_: stack, polyphony

**Quantization**:
Snapping **Notes** to a rhythmic grid of `1/8` or `1/16` notes (default `1/16`) when enabled.
_Avoid_: grid snap, timing fix

**Confidence**:
The per-note strength reported by transcription, used to flag a **Note** as low-confidence.
_Avoid_: velocity, amplitude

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
A `(string, fret)` pair that fingers a **Note**'s pitch under a **Tuning**; it is derived automatically unless locked by the user.
_Avoid_: fingering, placement

**Position Lock**:
The flag marking a user-chosen **Position** as authoritative until a pitch or tuning change invalidates it.
_Avoid_: pin, fixed position

**Unplayable Note**:
A **Note** whose pitch cannot be sounded by any **Position** under the current **Tuning** and fret range; it keeps `position: null` and is flagged rather than dropped.
_Avoid_: dropped note, bad note

**String Overlap**:
Two time-overlapping **Notes** whose **Positions** share a string; it is flagged rather than dropped when unavoidable.

**Pitch-Authoritative**:
The rule that a **Note**'s MIDI pitch and timing are canonical, while its **Position** is derived unless locked.
_Avoid_: fret-authoritative

### Editor interface

**Editor**:
The workspace view of a **Project** where its waveform, **Transcription**, and **Inspector** are shown and **Notes** are edited.
_Avoid_: studio, workspace, tab view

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
