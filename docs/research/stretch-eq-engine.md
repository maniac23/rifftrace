# Time-stretch and pocket-EQ engine placement

**Date:** 2026-12-21  
**Scope:** Research answer for issue #60. No production code was written or modified. Primary sources were read on 2026-12-21; local measurements were taken against the bundled distorted-guitar test fixtures on this machine (macOS/Apple Silicon).

## Bottom line

**Run the practice player's time-stretch and pocket EQ in the browser (Web Audio), and keep analysis/verification on the original audio in the backend.**

1. **Time-stretch:** build a dedicated practice transport in the SPA around an **AudioWorklet**. Start with the official **Signalsmith Stretch** Web Audio/WASM release (`signalsmith-stretch` npm, MIT) as the default stretch engine, because it is permissively licensed, actively maintained, supports buffer scheduling, seek, reported latency, and native input-buffer loop points. Keep **SoundTouchJS** (`@soundtouchjs/audio-worklet`, MPL-2.0) as the lower-CPU fallback/evaluation comparator. Do **not** use Web Audio `playbackRate` (it resamples and changes pitch) or rely on wavesurfer's `setPlaybackRate(rate, true)` as the core engine (browser-native, opaque quality, and ignored by wavesurfer's Web Audio backend).
2. **Pocket EQ:** run a real-time **Web Audio `BiquadFilterNode` chain** (high-pass low-cut → peaking mid focus → low-pass high-cut) after the stretch stage and before output/mix. Do not precompute EQ'd audio in the backend.
3. **Backend:** keep the existing FFmpeg/librosa/scipy pipeline on the original `source.wav` for conditioning, transcription, onset evidence, and verification. Treat backend pre-rendering (FFmpeg `atempo`, already available locally) as an optional cache/fallback, not the primary playback path.
4. **Timebase:** original Source Audio seconds are canonical. Markers, loop regions, pre-roll, waveform selection, tab beats, and verification evidence stay in source time and map affinely to stretched playback time (`t_play = t_source / rate`). Verification always runs on original audio timestamps, never on stretched audio.
5. **ADR-0006 impact:** the practice player needs the source-audio transport to become the master clock for practice playback (with alphaTab as notation/cursor follower via `PlayerMode.EnabledExternalMedia` or explicit position sync). The existing alphaTab-synth master-clock mode can remain for score-only 1× preview, but ADR-0006 should be superseded/extended for practice mode. Existing `sosfiltfilt` conditioning code is unchanged.

---

## 1. Constraints from the current repository

Evidence from this checkout (`658612a`):

- The product spec currently lists source-audio time-stretch as out of scope (`docs/product-spec.md:46`), and playback is alphaTab-synth master at 1× with wavesurfer mirrored as a slave (ADR-0006; `docs/architecture.md:106`). Accepted audio is normalized to mono 44.1 kHz s16le WAV and capped at 60 s / 25 MB (`docs/product-spec.md:15,57`).
- `frontend/app/components/WaveformPlayer.vue` creates wavesurfer.js 8.1.2 without a `backend` option, so wavesurfer's default HTML `<audio>` element drives playback; it does not currently call `setPlaybackRate`. The waveform is rendered from the original `source.wav` stream and flag markers are overlaid in project time.
- `frontend/package.json` has `wavesurfer.js@8.1.2` and `@coderline/alphatab@1.9.0`; no Web Audio DSP dependency is installed yet.
- `backend/app/services/transcription.py` conditions audio with a zero-phase Butterworth bandpass (`sosfiltfilt`) and librosa HPSS on the original file; all timestamps/beats are derived from that original timeline.
- Local FFmpeg 9.1 has `atempo` compiled in and **does not** have the `rubberband` filter (verified with `ffmpeg -filters`; its build configuration lacks `--enable-librubberband`). No `rubberband` CLI is installed.
- alphaTab 1.9.0 exposes `PlayerMode.EnabledExternalMedia`, documented as using an external audio/video source as the time axis, and `api.playbackSpeed` for its player (`frontend/node_modules/@coderline/alphatab/dist/alphaTab.d.ts`). ADR-0006 notes alphaTab cannot mix synth and external media in one player.

---

## 2. Time-stretch options

### 2.1 Browser-native playback rate

- **Web Audio `AudioBufferSourceNode.playbackRate`** is a k-rate `AudioParam`; the node *resamples* the buffer: `0.5` plays at 22,050 Hz effective rate, `2.0` at 88,200 Hz (MDN). It changes pitch with speed and has no `preservesPitch` property. Not usable for pitch-preserving practice at 50/65/80%.
- **HTMLMediaElement `preservesPitch`** (default `true`) asks the browser to compensate pitch when `playbackRate` changes (MDN; Baseline widely available, Chrome 86, Firefox 101, Safari 17.2 per MDN BCD). This is the easiest path for `<audio>` playback, but quality is browser/OS-dependent and opaque, there is no control over artifacts or loop seams, and it cannot be rendered deterministically offline.
- **wavesurfer.js 8.1.2** exposes `setPlaybackRate(rate, preservePitch)`, which sets `media.preservesPitch` then `media.playbackRate` (`dist/player.js`). With its default HTML media element this delegates to the browser-native time-stretcher; with `backend: 'WebAudio'`, `WebAudioPlayer` only changes `bufferNode.playbackRate` and restarts the buffer source (`dist/webaudio.js`) — it has no `preservesPitch` implementation, so pitch shifts. Either way, wavesurfer is a waveform/transport wrapper, not a controllable stretch engine.

**Verdict:** fine as a graceful fallback when AudioWorklet is unavailable, not as the core practice engine.

### 2.2 SoundTouchJS (Web Audio AudioWorklet)

- Monorepo `cutterbl/SoundTouchJS`, current packages `@soundtouchjs/core` and `@soundtouchjs/audio-worklet` v2.1.1 (published 2026-08-03), **MPL-2.0**; the older `soundtouchjs` npm package is deprecated/legacy. It ports the SoundTouch WSOLA-style time-stretch library and runs in an `AudioWorkletProcessor`, replacing the deprecated `ScriptProcessorNode`; it supports offline rendering and metrics per its README. Last commit in the repo is 2026-08-03; recent commits add a phase-vocoder worklet and dependency fixes.
- **Quality/behavior:** its own docs state the default WSOLA AudioWorklet "typically sounds better" for 0.5–2× and that extreme ratios (<0.5× or >2×) can produce audible artifacts; a separate phase-vocoder worklet is offered for smoother extreme-ratio slow-motion "where 'phasiness' is acceptable." That places 50% at the edge of the default comfortable range, so a distorted-guitar listening test is required.
- **Realtime implementation caveat:** their AudioWorklet README explains that SoundTouch stretches in small 128-sample blocks and recommends driving tempo via the *source's* `playbackRate` (mirrored to `stNode.playbackRate`) so the processor only corrects pitch, because higher tempos can otherwise starve output. Open issues at time of writing include `#87` (gate worklet output at startup to prevent underrun clicks) and `#89` (bug) — a sign that real-time worklet startup/underrun behavior is still being hardened. `@soundtouchjs/audio-worklet` has a small footprint (~296 KB unpacked plus dependencies).
- **Looping:** no loop-point API is documented; looping/seek must be handled by the app (buffer source restart/seek), making seam continuity our responsibility.

**Verdict:** credible, permissively licensed, actively maintained fallback or low-CPU engine; weaker documented quality margin at 0.5× and more app-level work for loop seams.

### 2.3 Signalsmith Stretch (official Web Audio/WASM AudioWorklet)

- Official C++11 pitch/time library `Signalsmith-Audio/signalsmith-stretch`, **MIT**, actively maintained (GitHub mirror pushed 2026-10-22; ~624 stars). The official `signalsmith-stretch` npm package (v1.3.2, published 2025-06-27, MIT, ~232 KB unpacked) is the WASM/AudioWorklet release with plain JS/UMD and ES module builds, in sync with the C++ library.
- **API fit:** `SignalsmithStretch(audioContext)` resolves to an `AudioNode` that can process either live input or sample buffers added with `addBuffers()` (streaming-friendly). It exposes `schedule({output, active, input, rate, semitones, loopStart, loopEnd, ...})`, `start()/stop()`, `inputTime` (current input time in the sample buffer, with configurable update interval), `latency()`, `dropBuffers()`, and `configure({blockMs, intervalMs, splitComputation, preset})`. Default preset is 120 ms block / 30 ms interval; `splitComputation` adds one interval of output latency to spread CPU more evenly. Input-buffer loop points are natively supported (`loopStart`/`loopEnd`), which is a direct fit for A/B looping and source-time loop points that survive speed changes.
- **Quality caveat from the maintainer:** the README says time-stretching "sounds best for more modest changes (between 0.75x and 1.5x)." 50% and 65% are outside/at the edge of that stated sweet spot, so quality on distorted guitar must be verified by listening test, not assumed. It is a spectral stretch algorithm (from the "Four Ways To Write A Pitch-Shifter" approach), with control over block/interval size and CPU smoothing; Signalsmith positions it for high-quality pitch/time stretching and it is the default method in Audiomentations via the `python-stretch` binding.
- **Latency:** reported dynamically by `latency()`; default preset trades ~120 ms block for quality (latency is inputLatency + outputLatency derived from STFT block/interval; exact numbers should be measured in browser). `blockMs`/`intervalMs` can be reduced, and the C++ docs note split computation smooths CPU spikes at the cost of one interval of latency.
- **Browser support:** uses WASM + AudioWorklet (Chrome 66, Firefox 76, Safari 14.1 per MDN BCD), matching the app's current Chrome/Firefox/Safari target.
- **Maintenance/licensing:** MIT (no copyleft/commercial-license issue), official publisher, actively updated C++ core and web wrapper.

**Verdict:** best primary engine candidate. Main risks to retire with a spike: quality at 0.5×/0.65× on distorted guitar, CPU/glitches under split computation in Safari/Firefox, and memory/transfer cost of adding buffers for 60 s audio (small: mono 60 s float32 ≈ 10.6 MB in RAM).

### 2.4 Rubber Band Library via WASM / backend

- Rubber Band Library (`breakfastquay/rubberband`) is GPL v2-or-later; its README states you must obtain a **commercial licence** to distribute under other terms (including Apple App Store distribution). GitHub mirror pushed 2026-12-09; v4.0 released 2024-10-25. It has R2 (fast) and R3 (finer, "almost always produces better results... significantly higher CPU") engines, real-time and offline modes, transient handling, phase lamination, formant preservation, and option flags such as `--crisp`, `--no-transients`, `--window-short/long`, `--pitch-hq` (CLI usage docs).
- **WASM packages are third-party and stale:** `rubberband-wasm` (Daninet) v3.3.0, GPLv2, published 2024-12-23, last commit 2024-12-23, ~644 KB unpacked, not an official Breakfast Quay web release. `rubberband-web` (delude88) v0.2.1, GPL-2.0-or-later, published 2022-10-18, last push 2022-11-14, described as a wasm-powered AudioWorklet for pitch shifting. Both carry GPL obligations; neither has the maintenance cadence of Signalsmith or SoundTouchJS.
- **FFmpeg `rubberband` filter:** requires FFmpeg built with `--enable-librubberband` (FFmpeg filters docs); the local FFmpeg 9.1 build does not include it. Backend use would require a custom FFmpeg build or separate Rubber Band CLI/library, plus GPL licensing analysis. `pyrubberband` is a thin Python wrapper that shells out to the CLI on files, still GPL-dependent on the Rubber Band binary.

**Verdict:** high-quality reference engine and a valid benchmark oracle, but not the default choice for this repo due to GPL/commercial licensing and unmaintained third-party WASM wrappers.

### 2.5 Tone.js

- `Tone.PitchShift` (source `Tone/effect/PitchShift.ts`) is a near-realtime pitch shifter using two delay lines modulated by sawtooth LFOs and crossfaded; it shifts the pitch of an incoming signal at its input rate. It is **not** a time-stretch engine. Tone.js (MIT, v15.1.22, ~5.4 MB unpacked with `standardized-audio-context` dependency) has `Tone.Offline` rendering, but no built-in tempo-independent time-stretch effect. Combining `playbackRate` with Tone.PitchShift would resample then re-pitch with delay-line artifacts, not match a dedicated stretch algorithm.

**Verdict:** not applicable; no need to add Tone.js.

### 2.6 Backend pre-render / offline processing

- **FFmpeg `atempo`:** present in local FFmpeg 9.1; accepts tempo in `[0.5, 100.0]`; docs warn tempo > 2 skips samples and suggest daisy-chaining instances; tempo can be commanded at runtime. Source `libavfilter/af_atempo.c` is an LGPL WSOLA implementation (fragment alignment via correlation, overlap-add). It handles 0.5/0.65/0.80/1.0 in one filter. Quality is classic WSOLA — cheap and robust, but less sophisticated than phase-resynthesis/transient-aware engines for distorted, dense guitar at 50%. It is a **file-to-file offline** tool; playback can start only after rendering (fast: measured below), and changing speed requires a different pre-rendered asset.
- **librosa `librosa.effects.time_stretch`:** already a backend dependency (ISC license, librosa 0.11.0 pinned). It is an STFT phase vocoder (`core.phase_vocoder` + `istft`); docs point users to `pyrubberband` for "high-quality time stretching". Phase vocoders are prone to transient smearing/phasiness on percussive attacks and distorted guitar pick transients; parameter tweaking (`n_fft`, `hop_length`) can trade time/frequency resolution but not eliminate it.
- **Signalsmith Python binding `python-stretch`** (PyPI 0.3.1, wrapper by third party, MIT library) is an option if a high-quality offline backend renderer is needed without GPL; not currently a project dependency.
- **Measured local render cost (speed only, not quality):** on this machine, FFmpeg 9.1 `atempo` for the 4.68 s `distorted-stoner-riff.wav` fixture took ~0.07 s (rate 0.5) and ~0.08 s (rate 0.65) wall including process start; `distorted-simple-riff.wav` (5.0 s) ~0.06 s. librosa 0.11.0 `time_stretch` took 0.29–0.63 s on the first call (Numba/STFT warm-up) and ~0.03 s warm per 4.68 s clip. With the product's 60 s cap, backend pre-render is cheap in wall time. Disk cost for uncompressed mono s16le variants at 50/65/80/100% is ~30.6 MB per 60 s project (~5.8× the 5.3 MB source), so cache with compression/LRU/on-demand if used.
- **Pre-render caveats:** pre-rendered variants make speed changes discrete and require crossfading/switching assets to avoid gaps; loop points must still be enforced by the player; pocket EQ still has to be live client-side (or you precompute per EQ preset, which is untenable). Verification/analysis should still use original audio.

---

### 2.7 Comparison highlights

| Option | Engine / runtime | 50–65% distorted-guitar quality signal | Realtime? | Loop seam support | Latency / CPU | License | Maintenance (as of 2026-12-21) |
|---|---|---|---|---|---|---|---|
| Web Audio `playbackRate` | Browser resampler | Pitch changes; unusable for pitch-preserving | Yes | Buffer `loopStart/loopEnd` exist but pitched | Very low latency/CPU | Web platform | N/A |
| HTMLMediaElement `preservesPitch` | Browser-native opaque | Browser-dependent; not controllable | Yes | Basic media loop only; gapless varies | Low; opaque | Web platform | N/A |
| wavesurfer 8 `setPlaybackRate` | Wraps above; WebAudio backend ignores pitch preservation | Not a dedicated engine | Yes | Limited | Low | BSD-3-Clause | Active; fine for waveform |
| SoundTouchJS AudioWorklet | WSOLA (+ optional phase vocoder worklet) | Docs: default WSOLA best 0.5–2×; edge at 0.5×; open startup/underrun issues | Yes | Manual app-level looping | Small blocks; CPU-light | MPL-2.0 | Active (v2.1.1, 2026-08) |
| Signalsmith Stretch WASM | Spectral STFT AudioWorklet, WASM | Maintainer: best 0.75–1.5×; needs listen test at 0.5× | Yes | Native input-buffer `loopStart/loopEnd`, schedule/seek | Reported latency; 120 ms default block, configurable, splitComputation trades latency | MIT | Active (v1.3.2 2025-06; core 2026-10) |
| Rubber Band WASM (third-party) | Rubber Band R2/R3 (GPL) | High-quality R3 reference; transient controls | Yes (wrapper-dependent) | App-level | Higher CPU for R3 | GPL-2.0(+), commercial required for proprietary | Stale wrappers (2022/2024) |
| FFmpeg `atempo` | Backend WSOLA, offline | Cheap WSOLA; weaker than spectral/transient-aware at 0.5× | No (pre-render) | Player must loop | ~0.06–0.08 s per 4.7 s clip locally; render latency once | LGPL filter in FFmpeg build | FFmpeg 9.1 present |
| FFmpeg `rubberband` | Backend Rubber Band, offline | High quality if built | No | Player must loop | Requires librubberband build | FFmpeg GPL build + Rubber Band GPL/commercial | Not in local build |
| librosa `time_stretch` | Backend phase vocoder | Phasiness/transient smear; docs recommend Rubber Band for quality | No | Player must loop | ~0.03 s warm per 4.7 s clip | ISC | Pinned dependency |
| Tone.js PitchShift | Delay-line granular | Not time-stretch | Yes (pitch only) | N/A | Low | MIT | Active but unnecessary |

---

## 3. Timebase mapping

**Canonical timebase = original `source.wav` seconds** (the same timeline as analysis outputs, onset evidence, beat/note timestamps, waveform peaks, and verification). This does not change when playback speed changes.

For a constant playback speed `r` (e.g. `r = 0.5`, `0.65`, `0.8`, `1.0`):

- Output/stretched duration: `D_play = D_source / r`; output time: `t_play = t_source / r`; inverse: `t_source = t_play * r`.
- Tab beats map to source seconds through the project BPM/grid (beats → source seconds), then through the same `1/r` scaling for display/playhead. If the tab cursor is driven from the source clock, the beat position is `sourceSeconds * bpm / 60` (subject to existing tempo/mapping rules), unaffected by speed.
- **Onset markers:** keep markers detected on original audio; draw at `t_source / r` when the UI timeline is displayed in playback time, or keep the waveform x-axis in source time and map the playhead `t_source` back. Do not re-run onset detection on stretched audio. Spectral/WSOLA engines can displace perceived transients slightly relative to the exact affine mapping (transient re-sync/crossfades, worklet latency); measure a constant engine offset in the spike if needed, rather than remapping per marker.
- **Sync anchors / evidence:** store/compare all anchors in source seconds; the playback engine reports its current **input** position (Signalsmith `inputTime` is input-buffer time; SoundTouchJS needs source-time bookkeeping around `playbackRate` mirroring) so UI/telemetry derive `t_source` from the engine, not by integrating output time.
- **Loop region + pre-roll:** store loop A/B in source seconds (`A_src`, `B_src`) and pre-roll `P_src` directly before A (`start_src = max(0, A_src - P_src)`). For Signalsmith, schedule `{input: start_src, rate: r, loopStart: A_src, loopEnd: B_src}` — loop points are in input-buffer seconds, so they are speed-independent and survive speed changes without recomputing source-time anchors. For any other engine, convert to output time at the engine boundary (`A_src / r`, `B_src / r`) and keep source time as the UI/telemetry truth. On speed change mid-session: preserve `t_source`/loop source points, reschedule rate; if a worklet cannot change rate seamlessly, schedule at an audio-context boundary or crossfade/seek to the same source position.
- **Pre-roll in practice:** pre-roll duration in playback time is `P_src / r`; if pre-roll is defined musically (e.g., one beat/bar), derive `P_src` from BPM first so it stays musically constant across speeds.
- **Verification:** run always on **original audio timestamps** (backend `source.wav`). Existing Basic Pitch/HPSS/onset analysis already works on the original timeline; stretched audio changes transients/phase and adds engine latency, so using it would make evidence speed-dependent and introduce avoidable error. If a practice session records user audio, log both session telemetry (speed, EQ settings, loop A/B, source-time playhead) and align against source-time references; do not time-stretch reference audio for verification.

---

## 4. Pocket EQ

**Recommendation: browser-side Web Audio `BiquadFilterNode` chain**, placed after the time-stretch stage (and after source/synth gain) and before the destination/master mix. Graph concept: `source/stretch → low-cut highpass → mid-focus peaking (optionally two bands) → high-cut lowpass → output gain/mix → destination`.

- **Capabilities from spec:** `BiquadFilterNode` supports `highpass`, `lowpass`, `peaking`, `bandpass`, shelves; each filter is single-input/single-output with `frequency`, `Q`, `gain`, and `detune` `AudioParam`s (a-rate for frequency/Q/gain/detune). Lowpass/highpass are 2nd-order 12 dB/octave resonant filters; for those two types `Q` is interpreted in **dB** (MDN Q docs), while for peaking `Q` relates to bandwidth and `gain` is boost/cut in dB.
- **Latency:** biquads are causal IIR filters with negligible filter latency; overall added latency is dominated by the AudioContext base/output latency (`baseLatency`, `outputLatency`, configurable via `latencyHint`, e.g. interactive vs playback per MDN). No backend round-trip.
- **Live changes:** `AudioParam` values and automation (`setTargetAtTime`, ramps) let low-cut/mid/high-cut knobs update while playing without rebuilding the graph or re-rendering audio. Ramp/crossfade parameter changes and EQ bypass to avoid zipper/click artifacts.
- **Interaction with stretch/loop/A-B:** because the chain sits after the stretch engine, the same filter settings apply to all speeds and loop/pre-roll; filters keep ringing across loop seams (do not rebuild the graph on loop restart, which would cause discontinuities). If source and synth are summed independently, put pocket EQ on the practice-source bus (or a shared bus if the product wants EQ on the mix); A/B comparison (EQ on/off or source vs synth) is a gain crossfade after the filter chain.
- **Preset persistence:** keep preset definitions and the active setting in typed frontend state with Zod validation; persist user-defined presets in local preferences (not Project JSON unless the product decides analysis/session state belongs in the project contract). No backend schema change needed for real-time EQ; if verification telemetry should include the practice condition, log the active EQ parameters/session state with the verification record.
- **Backend filtered audio is rejected for real-time EQ:** precomputing filtered files requires re-rendering for every parameter combination, cannot change live during playback, adds storage/cache complexity, and would duplicate the playback path. The existing backend `sosfiltfilt` Butterworth bandpass is zero-phase whole-file conditioning for analysis/transcription (non-causal, requires padding and offline pass); it is not a live monitoring filter and should remain analysis-only. Pocket EQ is a deliberate, user-controlled listening filter and does not need linear phase.

---

## 5. Recommended client/server split and architecture

**Client (Nuxt SPA, practice player):**

- A dedicated practice transport owns an `AudioContext`, decoded `AudioBuffer`/streamed buffers of `source.wav`, the stretch AudioWorklet, the biquad chain, and gain/mix nodes. Avoid binding time-stretch to wavesurfer's media element; use wavesurfer (or a lightweight canvas) for waveform visualization and region overlays, with all seeks/markers converted through the source timeline mapping.
- Default engine: `signalsmith-stretch` (official, MIT) in buffer mode: load source audio (mono 44.1 kHz; optionally downsample if needed), `schedule({input, rate, loopStart, loopEnd})`; use `inputTime` for source-time playhead/markers; route output through biquads. Use its `latency()` and schedule slightly ahead of context time as documented.
- Fallback: if AudioWorklet/WASM initialization fails, fall back to HTML `<audio>` with `preservesPitch = true` at supported speeds (or disable stretch controls with an explanatory state); never silently use pitch-shifting `playbackRate`.
- Evaluate `@soundtouchjs/audio-worklet` as a second engine only if the Signalsmith spike shows quality or CPU problems; keep the engine behind a small interface (`play/pause/seek/setRate/setLoop/currentSourceTime`) so swapping engines does not leak into UI/store mapping.
- Waveform/onset markers: render from original peaks; draw markers at mapped `t_source / r`; loop handles edited in source time. Playhead conversion uses the engine's input/source time, not output-time accumulation.

**Backend (FastAPI/Python):**

- Keep analysis/conditioning/transcription/tempo on original `source.wav` unchanged (`sosfiltfilt` bandpass + HPSS + Basic Pitch + onset detection remain as-is).
- Verification reads original audio + source-second evidence; telemetry receives source-time session events and practice-condition metadata (speed, EQ params, loop/pre-roll) without needing stretched audio files.
- Optional pre-render cache (only if the browser spike fails acceptance or for deterministic offline exports/tests): add an on-demand endpoint or background cache keyed by source content hash + rate + engine. FFmpeg `atempo` is already available and fast enough locally; if higher offline quality is needed without GPL, consider `python-stretch` (MIT Signalsmith binding) before adopting Rubber Band (GPL/commercial). Do not make real-time playback depend on pre-render availability.

**Benchmark/listening spike before committing to an engine (recommended acceptance gate):**

Use bundled distorted fixtures (`distorted-simple-riff.wav`, `distorted-stoner-riff.wav`, plus a clean fixture as control) at 50/65/80/100% in Chrome, Firefox, and Safari: blind A/B listening for transient clarity, pitch stability, and metallic/phasy artifacts; measure CPU per worklet (default vs cheaper/smaller block, splitComputation), startup latency and glitch count, loop-seam click/continuity with pre-roll, memory for 60 s audio, and onset-marker alignment versus the affine mapping. Set go/no-go thresholds before choosing Signalsmith Stretch vs SoundTouchJS vs backend pre-render cache.

---

## 6. Impact on ADR-0006 and existing conditioning code

- **ADR-0006** ("alphaTab synth as master clock, wavesurfer mirrored at 1×, no time-stretch") must be revised or superseded for the practice/verification pivot. The new practice player needs source audio (possibly stretched, EQ'd) as the transport master, with alphaTab as a notation/cursor follower. alphaTab 1.9.0's documented `PlayerMode.EnabledExternalMedia` supports using an external audio/video source as the time axis, and `playbackSpeed` only applies to alphaTab's player; use external-media/tick-sync mode for practice so cursor/notation follow the source transport. Keep synth-master 1× behavior only as a separate score-preview mode if still needed; document the split in a new ADR (and update `docs/architecture.md`/`docs/product-spec.md` lines that declare time-stretch out of scope).
- **Existing conditioning/verification code:** no change to `backend/app/services/transcription.py` bandpass/HPSS or analysis timestamps. The pocket EQ is not a replacement for analysis conditioning and must not be fed into transcription/verification. Verification evidence stays on original audio seconds/beats; any UI/telemetry timeline crossing into the practice player uses the documented affine mapping.
- **Dependencies:** adding `signalsmith-stretch` (MIT, ~232 KB unpacked) is a small client dependency; do not add Rubber Band GPL packages or Tone.js. Keep FFmpeg `atempo` as the zero-new-dependency backend fallback.
- **Loop regions / product contracts:** loop remains session-only per current spec; practice speed, EQ settings, and pre-roll are player/session state unless product explicitly adds them to Project JSON.

---

## 7. Sources

All accessed 2026-12-21.

- Repository files at `658612a`: `docs/adr/0006-alphatab-synth-master-clock.md`, `docs/architecture.md`, `docs/product-spec.md`, `docs/api.md`, `docs/design-system.md`, `frontend/app/components/WaveformPlayer.vue`, `frontend/app/stores/transport.ts`, `backend/app/services/transcription.py`, `frontend/package.json`.
- Installed packages inspected locally: `frontend/node_modules/wavesurfer.js` 8.1.2 (`dist/player.js`, `dist/webaudio.js`, `dist/wavesurfer.js`), `frontend/node_modules/@coderline/alphatab` 1.9.0 (`dist/alphaTab.d.ts`), FFmpeg 9.1 CLI (`ffmpeg -version/-filters`), librosa 0.11.0 in backend venv.
- Signalsmith Stretch README and source: https://github.com/Signalsmith-Audio/signalsmith-stretch (README.md, `signalsmith-stretch.h` presets/latency), web wrapper: https://github.com/Signalsmith-Audio/signalsmith-stretch/tree/main/web (README via npm registry, `web-wrapper.js`); npm package: https://www.npmjs.com/package/signalsmith-stretch (registry metadata v1.3.2, MIT, unpacked size); project page: https://signalsmith-audio.co.uk/code/stretch/; license: https://github.com/Signalsmith-Audio/signalsmith-stretch/blob/main/LICENSE.txt; Python binding: https://pypi.org/project/python-stretch/.
- SoundTouchJS: https://github.com/cutterbl/SoundTouchJS (README, `packages/audio-worklet/README.md`, `packages/phase-vocoder-worklet/README.md`, `packages/core/package.json`, `packages/audio-worklet/package.json`); npm registry metadata for `@soundtouchjs/audio-worklet`, `@soundtouchjs/core`, `soundtouchjs`; GitHub issues/commits API; SoundTouch upstream README: https://github.com/rspeyer/soundtouch/blob/master/README.md.
- Rubber Band: https://github.com/breakfastquay/rubberband (README.md, COPYING, default branch), https://breakfastquay.com/rubberband/, usage/options: https://breakfastquay.com/rubberband/usage.txt; npm registry metadata for `rubberband-wasm` (https://github.com/Daninet/rubberband-wasm) and `rubberband-web` (https://github.com/delude88/rubberband-web); FFmpeg rubberband filter docs: https://ffmpeg.org/ffmpeg-filters.html#rubberband.
- FFmpeg atempo docs: https://ffmpeg.org/ffmpeg-filters.html#atempo; source: https://github.com/FFmpeg/FFmpeg/blob/master/libavfilter/af_atempo.c.
- librosa: source `librosa/effects.py` (`time_stretch` docstring/implementation), license `LICENSE.md`: https://github.com/librosa/librosa; pyrubberband: https://github.com/bmcfee/pyrubberband.
- Tone.js: license/version from npm registry (v15.1.22, MIT); PitchShift source: https://github.com/Tonejs/Tone.js/blob/dev/Tone/effect/PitchShift.ts.
- MDN: `AudioBufferSourceNode.playbackRate` (https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode/playbackRate), `HTMLMediaElement.preservesPitch` (https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/preservesPitch), `BiquadFilterNode` and `Q` (https://developer.mozilla.org/en-US/docs/Web/API/BiquadFilterNode, .../Q), `AudioContext.baseLatency`/`outputLatency`, `Using AudioWorklet` (128-frame render quanta); MDN browser-compat-data for `HTMLMediaElement.preservesPitch` (Chrome 86, Firefox 101, Safari 17.2), `AudioWorklet` (Chrome 66, Firefox 76, Safari 14.1): https://github.com/mdn/browser-compat-data.
- Local timing measurements: `ffmpeg -i backend/tests/fixtures/guitar/distorted-{stoner,simple}-riff.wav -filter:a atempo={0.5,0.65}` and `librosa.effects.time_stretch` on the same fixture in the backend uv environment (wall-clock only; no subjective audio-quality evaluation performed here).
