# AlphaTab synth bridge spike (low-level `AlphaSynth` → practice Web Audio graph)

**Date:** 2026-12-22  
**Scope:** Execution of spike #76: route alphaTab 1.9.0's low-level `alphaTab.synth.AlphaSynth` through a custom `ISynthOutput` into the practice `AudioContext` graph, and decide whether that bridge is the Slice 2 target or whether the documented live-follower fallback is required. Throwaway browser spike only; no production dependency, production playback code, or `api.exportAudio` live path was added.

**Companion decisions:** ADR-0012 (source-audio Web Audio practice transport), research #59 (`docs/research/alphatab-practice-playback.md`), research #60 (`docs/research/stretch-eq-engine.md`), issue #64 (practice transport), issue #75 (`docs/research/stretch-engine-listening-spike.md`).

**Result:** **FAIL / fallback selected.** The custom `ISynthOutput` bridge does route into the shared practice graph and stays phase-locked with zero underruns over 60 s at 50/65/80/100% at low CPU. However, clean seek, loop wrap, and live speed changes are not achievable through alphaTab's public transport API: loop wraps lose ~53–58 ms with underruns, public `timePosition` seek misses the sync threshold and clicks, public `playbackSpeed` flushes the ring buffer and kills held notes, and the working speed workaround depends on alphaTab internals. The explicit ADR-0012 fallback (a live alphaTab synth follower slaved to the source master via position/rate correction, practice-grade sync behind the same transport interface) is selected.

---

## Pre-registered thresholds and method

Thresholds were written to the throwaway harness before collecting the matrix. They are unchanged in this report.

| Area | Metric | Pass threshold |
|---|---|---|
| Routing / A/B mix | Shared-graph routing | Synth bus and source bus separate gain paths in one `AudioContext`; each observable independently and at master |
| Routing / A/B mix | Independent gain | Mix gain error vs `sum(bus_i * gain_i)` ≤ 0.1 dB; cross-talk ≤ −80 dBFS |
| Sync / drift | Startup offset (first synth note onset vs source-master marker at same source time) | ≤ 1 AudioWorklet render quantum (128 frames; 2.667 ms at 48 kHz) |
| Sync / drift | Steady-state phase offset at 50/65/80/100% over a 60 s real-time run | ≤ 128 frames |
| Sync / drift | Cumulative drift (linear drift over 60 s, end steady offset minus start steady offset) | ≤ 128 frames |
| Seams / transitions | Seek, pause/resume, speed change, loop wrap, one-measure pre-roll re-lock | No exception, no processor error |
| Seams / transitions | Unexpected silent gap after start / at seam (intentional pause excluded) | No gap > 5 ms |
| Seams / transitions | Click at seam | Seam discontinuity ≤ 1.5× local pre-seam adjacent-sample max; peak ≤ 1.0 |
| Seams / transitions | Pitch on held notes at 50/65/80/100% | Median f0 within ±10 cents of control (no resampling pitch shift) |
| Track mute / solo | Distinct-channel multi-track score | Muting/soloing track channels isolates expected track |
| Track mute / solo | Shared-channel tracks | Documented and demonstrated: shared MIDI channel cannot be independently isolated |
| Cost / robustness | Steady-state synth generation CPU (one core = 100%) | ≤ 10% at every speed; worst case reported |
| Cost / robustness | Synth output underruns (worklet requested audio with empty ring after gate start) | 0 |
| Cost / robustness | Realtime capture continuity | ≥ 99.5% of frames captured; no unexpected gap > 5 ms |
| Cost / robustness | Startup latency (play request to first synth sample) | ≤ 250 ms |
| Cost / robustness | Incremental memory for soundfont + MIDI + 60 s capture/transport | ≤ 75 MB above warmed baseline |
| Coverage | Browser matrix | Chromium, Firefox, WebKit; actual Safari.app if available (note unavailable) |
| Plumbing | Ownership | Document code/API path required without `AlphaTabApi`, and worker vs main-thread cost |

### Harness validation

- **Environment:** macOS desktop (Apple Silicon), 48 kHz `AudioContext`, Playwright browsers: Chromium `160.0.8195.19`, Firefox `162.0`, WebKit `27.2`. Both desktop `Safari.app` and `safaridriver` are present, but this harness could not automate the installed Safari; `safaridriver` produced no usable session/status in this environment, so **actual Safari.app is unavailable for this spike**. Playwright WebKit is Safari's engine coverage here; actual Safari.app remains unvalidated.
- **Throwaway server/harness:** local HTTP server serving alphaTab 1.9.0 dist (`alphaTab.mjs`, `alphaTab.core.mjs`, `alphaTab.worklet.mjs`, fonts) and the app's actual `/soundfont/sonivox.sf2` (1,351,896 bytes). No repository production files or dependencies were changed.
- **Graph under test:** one `AudioContext` with source-master worklet → `sourceGain` → `masterGain` → destination, and synth-bridge worklet → `synthGain` → `masterGain` → destination. A recorder taps source pre-gain, synth pre-gain, and master output (recorder output goes to a zero-gain sink). The source master emits deterministic decaying click markers at exact render frames for each 1.000 s of source time; the drift score has matching note onsets at the same source times (120 BPM, 40 bars = 80 s source; ticks 0 and 1920 per bar = 1 s apart, notes 480 ticks long).
- **Synth bridge:** `BridgeOutput` implements `ISynthOutput` with `sampleRate` from the practice context and posts `play`/`pause`/`resetSamples`/`addSamples` to a custom `SynthBridgeProcessor` AudioWorklet (2048-frame chunks, 8192-frame ring capacity, 4096-frame target fill). `sampleRequest` is emitted to alphaTab when the worklet needs another chunk; `samplesPlayed` is posted per render quantum. The practice transport schedules a shared render-frame gate for source master and synth, and drives `AlphaSynth` position from source time (score ms = source ms / speed).
- **Onset metric:** the first synth note onset is detected when the note envelope crosses the analysis threshold (11 frames after the exact frame for this soundfont/attack), so startup offsets are reported as measured onset vs source marker. Offsets are quantized to alphaTab's 64-frame (1.333 ms) microbuffer.
- **60 s runs:** 60 s wall-clock recording at each speed (source time traversed = 30 s at 50%, 39 s at 65%, 48 s at 80%, 60 s at 100%). Every browser/speed cell recorded 60.16 s with zero missing capture frames.
- **Worker variant:** a module worker (`synth-worker.mjs`) hosts the low-level `AlphaSynth`, custom `WorkerSynthOutput`, score/MIDI generation, soundfont, and transport state, speaking a custom `sampleRequest`/`samplesPlayed`/`addSamples`/`resetSamples` protocol to the main-thread bridge worklet. Main-thread variant was the default for the transition and mute/solo tests; worker vs main was compared for drift, CPU, and pitch.

---

## Architecture sketch and API/worker constraints

### Graph and bridge

```
 source-master AudioWorklet ──► sourceGain ──┐
   (source clock, markers)                   ├──► masterGain ──► destination
 synth-bridge AudioWorklet ◄─ samples ───┐    │
   (ring buffer, 5 ms fade, underrun     │    │
    accounting, gate scheduling)         │    │
        ▲ addSamples / resetSamples      │    │
        │ sampleRequest / samplesPlayed  │    │
 BridgeOutput (custom ISynthOutput) ─────┘    │
        ▲                                    │
 AlphaSynth (TinySoundFont + MidiFileSequencer)
```

- `BridgeOutput` (`ISynthOutput`) is owned by the practice engine, not `AlphaTabApi`. It reports the practice `AudioContext.sampleRate`, implements `open`/`play`/`pause`/`activate`/`destroy`/`addSamples`/`resetSamples`, and exposes alphaTab-compatible EventEmitter events `ready`, `samplesPlayed`, and `sampleRequest`.
- `SynthBridgeProcessor` is a custom AudioWorkletNode. It is **not** alphaTab's built-in `AlphaSynthAudioWorkletOutput`: that built-in output owns its own `AudioContext` and connects directly to `destination`, so it cannot feed a shared synth bus or be independently gain-mixed with Source Audio.
- Source time is canonical. The transport computes score time from the Sync Map and sets `AlphaSynth.timePosition = scoreMs / speed` (alphaTab's public `timePosition` is real-time ms at current speed, while internal sequencer score time is scaled by `playbackSpeed`). The transport starts source and synth on the same scheduled render-frame gate.
- The harness used a 5 ms worklet gain envelope for bridge-owned pause/resume: `transportPause` fades the worklet output to zero and stops consuming/requesting without calling `AlphaSynth.pause()`, so the synth keeps its frozen position and held voices resume without a flush/click. This is bridge-owned transport behavior, not alphaTab behavior.

### What has to be owned without `AlphaTabApi`

Without `AlphaTabApi`, the spike had to own and wire all of the following:

1. **AudioWorklet output bridge and ring buffer** (custom processor, message protocol, request/fill accounting, sample transfer, underrun reporting, gate scheduling, fade envelope).
2. **Worker plumbing if generation stays off the main thread** (module worker bootstrap, custom `ISynthOutput` on worker side, `sampleRequest`/`samplesPlayed` relay, transferred `addSamples` buffers, position/state/stats messages). AlphaTab's `AlphaSynthWebWorker` and `AlphaSynthWorkerSynthOutput` are internal/not exposed as a supported standalone bridge; using them would also be tied to alphaTab's own worker protocol and player lifecycle.
3. **Score and MIDI generation** (`ScoreLoader.loadAlphaTex`, `new MidiFile()`, `AlphaSynthMidiFileHandler`, `MidiFileGenerator` capturing `tickLookup`, and `synth.loadMidiFile`). No `AlphaTabApi` player exists to do this.
4. **Soundfont fetch/parse** (`/soundfont/sonivox.sf2` to `Uint8Array`, `synth.loadSoundFont(data, true)`), readiness coordination, and `readyForPlayback`.
5. **Transport scheduling and position reporting** (shared render-frame gate, seek/re-lock, speed changes, pause/resume, loop range/wrap behavior, sample-tracked position vs source master).
6. **Mute/solo routing by MIDI channel** (`synth.setChannelMute` / `setChannelSolo` for each track's `primaryChannel` and `secondaryChannel`), including the shared-channel limitation.
7. **Cursor/highlight following the practice transport** independently of the synth clock. This was probed separately (see below): render the score with `PlayerMode.EnabledExternalMedia` and a custom cursor handler, then drive `api.tickPosition` / explicit tick updates from the practice source-time position through the Sync Map. No synth player clock is required for rendering or cursor placement.
8. **Position/tick events** for any UI/debug consumers: `AlphaSynth.positionChanged` gives `currentTime`/`currentTick`, but without `AlphaTabApi` the engine must forward ticks or compute them from the transport and Sync Map; alphaTab's synth clock must not become the UI clock.

### AlphaTab 1.9.0 constraints observed

- `AlphaSynth` is public (`new AlphaSynth(output, bufferTimeMs)`), but its constructor internally creates `TinySoundFont` and `MidiFileSequencer`; the sequencer is not intended as a general-purpose scheduler API.
- `AlphaSynthBase.onSampleRequest()` synthesizes in **32 × 64-frame stereo microbuffers** = 2048 stereo frames (4096 interleaved `Float32` samples, 42.67 ms at 48 kHz) per request, only when `state === 1` and not finished; it allocates an interleaved stereo `Float32Array` and emits a subarray. The bridge/worker protocol and worklet must handle arbitrary returned sample lengths and 64-frame granularity.
- Event dispatch inside `MidiFileSequencer._fillMidiEventQueueLimited` advances `currentTime` by one microbuffer and dispatches events with `event.time < currentTime`. For notes exactly on a boundary this can synthesize them up to one 64-frame microbuffer **early** (observed bounded offsets 0 to −64 frames relative to markers). This explains the sawtooth offsets and is not cumulative drift.
- `timePosition` setter while playing calls `sequencer.mainSeek`, updates position with `isSeek=true`, and calls `output.resetSamples()` (flushes queued output). A live seek therefore has a ring-buffer flush/refill gap.
- `playbackSpeed` setter rescales `timePosition` through that same public setter (`timePosition *= oldSpeed / newSpeed`), which triggers `resetSamples()` and kills active voices via the seek path. The public setter is not safe for mid-note live speed changes. Setting `synth.sequencer.playbackSpeed` plus `synth.updateTimePosition(newTimePosition, false)` avoids the flush and passes pitch/seam metrics, but depends on internal sequencer/position methods not promised as a stable public contract.
- Native looping (`playbackRange {startTick,endTick}` + `isLooping`) calls `tickPosition = startTick` in `checkForFinish()`, which routes through the `timePosition` setter and `output.resetSamples()` at each wrap, flushing queued samples (~50 ms) and causing underruns.
- `pause()` calls `output.pause()` and `noteOffAll(false)`; `play()` requires stopped state and loaded MIDI. The smooth pause/resume in this spike is therefore bridge-owned fade behavior, not proof that `AlphaSynth.pause`/`play` are seam-clean.
- `api.exportAudio` is offline-only and has no playback-speed option; it was not used for the live transport path.
- Worker vs main-thread generation both work. Worker audio drift is identical to main-thread, at essentially the same sub-1% synth CPU, with the extra worker protocol/transfer plumbing and higher observed process-tree RSS growth in this harness. The synth cost itself is small (~0.12–0.22 ms per 2048-frame chunk); keeping the main thread free is better for UI jank, but that choice does not fix the transport-API failures below.

### Cursor/highlight probe (independent of synth clock)

A separate probe rendered a one-track alphaTex score with `settings.player.playerMode = PlayerMode.EnabledExternalMedia` and a custom `ICursorHandler` (`onAttach`, `placeBarCursor`, `placeBeatCursor`, `transitionBeatCursor`), without creating or playing an `AlphaSynth`. It returned:

- `actualPlayerMode = 4` (`EnabledExternalMedia`); rendered DOM produced the alphaTab surface and cursor elements (`at-cursors`, `at-cursor-bar`, `at-cursor-beat`); custom handler received `attach`, `bar`, `beat` calls.
- Setting `api.tickPosition = 1920` moved the reported tick from `2` to `1921` and invoked `bar` + `beat` cursor updates again; a direct private `_cursorUpdateTick(1920, false, 1, false, true)` also updated cursors. No synth/AudioContext was created in that probe.
- Caveat: `api.tickPosition` is alphaTab's player position API and in external-media mode would normally target that mode's player/media state; production should use the external-media handler or explicit tick/cursor updates from the practice source-time position, and verify scroll/cursor styling in the real `TablatureViewport`. The probe confirms the renderer can follow external ticks without the synth clock.

---

## Browser coverage and measurements

### Browser matrix

| Browser | Version | Engine/source | Result |
|---|---|---|---|
| Chromium | 160.0.8195.19 | Playwright bundled Chromium | Full suite run |
| Firefox | 162.0 | Playwright bundled Firefox | Full suite run |
| WebKit | 27.2 | Playwright bundled WebKit | Full suite run |
| Safari | — | Desktop `Safari.app` | **Unavailable** to automate in this harness; WebKit coverage only |

No console or page errors were recorded in the final runs unless noted.

### 1. Shared-graph routing and independent A/B gain

All three browsers: `AudioContext` running at 48 kHz; source and synth buses observable independently and at master.

| Browser | Mix gain error vs `sum(bus_i * gain_i)` | Residual source-only | Residual synth-only | Residual mixed |
|---|---:|---:|---:|---:|
| Chromium | −1.48e−7 dB | −226.5 dBFS | −214.1 dBFS | −146.6 dBFS |
| Firefox | −1.40e−7 dB | −226.5 dBFS | −214.1 dBFS | −146.5 dBFS |
| WebKit | −1.47e−7 dB | −226.5 dBFS | −214.1 dBFS | −146.6 dBFS |

Thresholds: gain error ≤ 0.1 dB, cross-talk ≤ −80 dBFS. **PASS** (margin > 100 dB). The residual is capture/quantization noise, not bus bleed; muting/isolating a bus leaves the other path intact.

### 2. 60 s sync / drift matrix (50/65/80/100%)

Each cell is a 60.16 s real-time capture at 48 kHz. `Startup` is first onset offset in frames; `max |offset|` is worst steady note-onset offset vs source marker; `linear drift` is fitted slope × 60 s; `half-window drift` is second-half median minus first-half median. Positive/negative offsets reflect the 64-frame microbuffer dispatch boundary and the 11-frame onset detector.

| Browser | Speed | Startup (frames) | max \|offset\| (frames) | Linear drift (frames) | Half-window drift (frames) | Underruns | CPU (%) | Avg chunk (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Chromium | 50% | +11 | 56 | −44.7 | −64 | 0 | 0.358 | 0.153 |
| Chromium | 65% | +11 | 53 | +8.1 | +2 | 0 | 0.350 | 0.149 |
| Chromium | 80% | +11 | 53 | +17.2 | +29 | 0 | 0.334 | 0.142 |
| Chromium | 100% | +11 | 56 | −37.4 | −64 | 0 | 0.294 | 0.125 |
| Firefox | 50% | +11 | 53 | −44.1 | −64 | 0 | 0.504 | 0.215 |
| Firefox | 65% | +11 | 53 | +8.6 | +2 | 0 | 0.512 | 0.219 |
| Firefox | 80% | +11 | 53 | +17.6 | +32 | 0 | 0.497 | 0.212 |
| Firefox | 100% | +11 | 53 | −37.2 | −64 | 0 | 0.455 | 0.194 |
| WebKit | 50% | +11 | 53 | −44.1 | −64 | 0 | 0.288 | 0.123 |
| WebKit | 65% | +11 | 53 | +8.6 | +2 | 0 | 0.312 | 0.133 |
| WebKit | 80% | +11 | 53 | +15.2 | +16 | 0 | 0.346 | 0.148 |
| WebKit | 100% | +11 | 53 | −35.6 | −64 | 0 | 0.299 | 0.128 |

Worst observed: max absolute offset **56 frames (1.167 ms)**, linear drift **44.7 frames (0.93 ms)**, half-window drift **64 frames (1.33 ms)**; all ≤ 128 frames (2.667 ms). **PASS** for phase lock/no cumulative drift. Observed offsets are bounded sawtooth values around 0/−64 frames, consistent with microbuffer quantization; there is no accumulating slope. Startup offset +11 frames (0.229 ms) ≤ 128 frames. Recorded frames missing: 0 in every cell. Overflow: 0 in every cell.

### 3. Pitch preservation on held notes (50/65/80/100%)

Sustained A4 (440 Hz control) score, analyzed by YIN CMND on the held note after the speed is applied. All browsers and all four speeds gave:

| Metric | Result | Threshold | Verdict |
|---|---:|---|---|
| Median f0 | 438.663 Hz (−5.267 cents) | ±10 cents | **PASS** |
| YIN CMND | 0.00424 | (confidence check) | Good |

The −5.27-cent offset is consistent with the soundfont sample's own tuning/analysis, identical across speeds and browsers: `playbackSpeed` is pitch-preserving event-time scaling, not resampling.

### 4. Seams and transitions (all three browsers unless noted)

Negative results are shared across Chromium/Firefox/WebKit; range notation shows browser variation.

| Transition / path | Observed | Threshold / verdict |
|---|---|---|
| Bridge-owned pause/resume (worklet 5 ms fade, synth not paused) | Pause fade 4.98 ms; resume latency 0–2.67 ms; pause seam click 0.268–0.282; resume click 0.181–0.183; underruns 0; held A4 RMS 0.0539–0.0540 after resume; one intentional pause gap | **PASS** for this bridge-owned workaround. Uses worklet envelope, not `AlphaSynth.pause`/`play`; does not fix seek/loop/speed. |
| Live speed change via **public** `synth.playbackSpeed` (100%→50% mid-held A4) | Click 0.851 (Chromium) / 1.217 (Firefox, WebKit); longest gap 37.3–40 ms; 1 underrun (128 frames); held note pitch after = null (note killed) | **FAIL** click (>1.5), gap (>5 ms), underrun, held note not preserved |
| Live speed change via **private** `synth.sequencer.playbackSpeed` + `synth.updateTimePosition(..., false)` | Click 0.851; longest gap 0.021 ms (1 frame); gaps > 2 ms 0; underruns 0; pitch before −4.61 cents / after −5.79 cents; position advances ~1803–1805 ms after 300 ms + 1.2 s at 50% | **PASS metrics**, but depends on internal sequencer/position API; not a maintainable public contract. |
| Live seek via **public** `synth.timePosition` | Seek gap 2.667 ms (1 quantum); 1 underrun (128 frames); start click 1.221 (Chromium) / 1.632 (Firefox, WebKit), pre-only up to 2.106; end click 0.58–0.78; post-seek offsets −240 frames (5 ms) | **FAIL** click (>1.5), underrun, post-seek phase offset >128 frames |
| Scheduled re-lock after seek (stop, prefill, shared gate) | Seek gap 24–29.33 ms; start click 1.221–1.632 (pre-only up to 2.106); end click 0.58–0.78; 0 underruns; post-seek offsets −53 frames (within threshold) | **FAIL** gap (>5 ms) and click (>1.5); sync after restart would pass, but seam is not clean |
| Native loop wrap (`playbackRange` + `isLooping`, 2 s loop) | 3 wraps at frames ~103k/199k/295k: wrap gaps 52.67 / 55.33 / 58.00 ms; 3 underruns (192 frames); 8 gaps > 3 ms total; click ratio 0 (silence) | **FAIL** gap and underruns. Root cause: native wrap resets tick position → `timePosition` setter → `output.resetSamples()` flushes ring ~50 ms. |
| One-measure pre-roll re-lock (2 s source pre-roll at 120 BPM before target 10 s) | At 100%: target offsets −53/−53 frames; underruns 0; seam click 0.948; seam window has musical rest (48.67 ms gap, no underrun). At 65%: target offset −33 frames; underruns 0; seam click 0; seam gap 0 | **PASS** for pre-roll start/gate re-lock (sync and underruns); pre-roll is a scheduled start from an earlier source point, not a seek-after-stop clean seam. |

Coverage note: pre-roll was measured at 100% and 65% only, and live speed change only at 100%→50%; 50%/80% transitions and pre-roll→loop-wrap sequences were not separately measured. The overall FAIL is not sensitive to these gaps because loop wraps fail outright and seek/speed failures appear consistently across browsers.

There is no clean path to all five transition requirements (seek, pause/resume, speed change, loop wrap, pre-roll) with the public low-level API: the native transport calls `resetSamples()` on seeks/speed changes/loop wraps, flush is inherent to that path, and avoiding it requires internal access and/or a bridge-owned double-buffered re-scheduler that overlaps old and new synth streams. That is not "maintainable plumbing" for Slice 2.

### 5. Track mute/solo via alphaTab MIDI channels

Multi-track alphaTex score: `Lead` primary channel 0 / secondary 1 (E4, key 64 at ticks 0/1920), `Rhythm` primary channel 2 / secondary 3 (A4, key 69 at ticks 0/1920). Both tracks used the default acoustic-guitar program; per-track instrument/program and distinct-voice mapping were not separately exercised. Notes were emitted on primary channels 0 and 2 only; secondary channels 1 and 3 were present in `playbackInfo` (the pair `AlphaTabApi` mutes/solos together) but carried no note events in this fixture, so the isolation tests exercise primary channels only. Results are RMS / estimated f0 after each state; all three browsers matched:

| State | Distinct channels (Lead ch0, Rhythm ch2) | Shared-channel variant (both tracks forced to ch0) |
|---|---|---|
| Both tracks | RMS 0.0683–0.0686 | RMS 0.0685–0.0685 |
| Mute channel 0 | Leaves A4, RMS 0.0489–0.0492, f0 438.7 Hz | Silence, RMS 0 |
| Mute channel 2 | Leaves E4, RMS 0.0489–0.0491, f0 328.6 Hz | Unchanged (both notes), RMS ~0.0685–0.0688 |
| Solo channel 0 | Leaves E4, RMS ~0.0491, f0 328.6 Hz | Both notes, RMS ~0.0685–0.0688 |
| Solo channel 2 | Leaves A4, RMS ~0.0492, f0 438.7 Hz | Silence, RMS 0 |

**PASS** for distinct-channel isolation; **documented limitation demonstrated**: when tracks share a MIDI channel, muting that channel silences both tracks, soloing the other channel silences both, and no channel-level operation can isolate them independently. This matches AlphaTabApi's per-track `playbackInfo.primaryChannel`/`secondaryChannel` mapping and must be surfaced in product UI; the spike did not rewrite tabs or build stem separation.

### 6. Cost, robustness, and startup

| Metric | Result | Threshold | Verdict |
|---|---|---|---|
| Synth generation CPU (steady state) | 0.288–0.512% of one core across all browsers/speeds; worst 0.512% (Firefox 65%); avg 0.123–0.219 ms per 2048-frame chunk | ≤10% | **PASS** |
| Synth output underruns (drift/pre-roll/pause) | 0 in drift matrix (all cells), pre-roll, bridge pause/resume; native loop 3 per 3 wraps; public speed change 1; naive seek 1 | 0 for clean transport | **PASS for steady playback; FAIL for loop/seek/public speed paths** |
| Capture continuity | 0 missing frames in 12 × 60.16 s cells (100%) | ≥99.5% | **PASS** |
| Startup latency (play request → first synth sample/gate) | 157.3–160.0 ms scheduled; gate observation 158.9–161.0 ms; prefill wait 4–7 ms | ≤250 ms | **PASS** |
| Startup / load timings | Soundfont fetch 4–5.5 ms (1.35 MB); load 3.8–5 ms; score/MIDI generation included in init | — | Usable |
| Memory | Chromium main-thread: JS heap 14.3 MB used / 17.1 MB total after init and after 60 s; Chromium worker variant main-side heap 11.9 MB used / 14.3 MB total. Process-tree RSS delta from pre-page baseline: Chromium main +90.8 MB init / +101.8 MB after 60 s; Firefox +178.7 MB init (RSS unreliable as warmed baseline); WebKit tree attribution unreliable (+14 MB init / negative after run); worker Chromium +113.7 MB init / +219 MB after 60 s. `performance.memory` absent in Firefox/WebKit; `performance.measureUserAgentSpecificMemory` unavailable in all three. | ≤75 MB above **warmed** baseline | **Not cleanly gated** — process-tree deltas include fresh renderer/audio process startup and are not a warmed-baseline measurement; no claim of meeting the 75 MB warmed-baseline threshold from this harness. Flag for a dedicated warmed-process memory probe if any bridge path is revisited. |
| Browser coverage | Chromium, Firefox, WebKit all full suite; actual Safari.app unavailable (see matrix) | Chromium/Firefox/WebKit + Safari if available | **PASS within available matrix**; Safari actual not validated |
| Worker vs main generation | Chromium 60 s worker: max abs 56 frames, linear drift −37.4, startup +11, 0 underruns, CPU 0.321%, avg 0.137 ms/chunk; main Chromium 100%: max abs 56, linear drift −37.4, 0 underruns, CPU 0.294%, avg 0.125 ms/chunk. Earlier 4 s comparison: worker 0.596% / 0.258 ms vs main 0.455% / 0.197 ms. Audio drift/pitch identical; worker adds protocol/transfer plumbing and higher observed process-tree RSS delta (+219 MB vs +102 MB at 60 s in this harness, not root-caused). | Usable cost | Synth itself is cheap in both; worker is preferable if jank matters, but does not solve transport cleanliness. |

---

## Acceptance checklist

1. **Shared-graph routing and A/B mix** — **PASS**: custom `ISynthOutput` + worklet feeds the practice `AudioContext` synth bus; source and synth buses independently gain-mixed; gain error ~1.5e−7 dB; crosstalk ≤ −146 dBFS.
2. **Phase lock/no cumulative drift at 50/65/80/100% over 60 s** — **PASS**: startup +11 frames; worst steady 56 frames (1.167 ms); worst linear drift 44.7 frames (0.93 ms); worst half-window drift 64 frames; 0 underruns/overflow/missing frames across 12 cells; bounded microbuffer quantization.
3. **Clean seek, pause/resume, speed changes, loop wraps, pre-roll; no clicks/gaps/pitch shift** — **FAIL overall**: bridge-owned pause/resume and one-measure pre-roll pass; pitch preservation passes; public seek fails click/underrun/phase; scheduled re-lock fails gap/click; native loop fails gaps/underruns; public live speed change fails gap/underrun/held-note; private speed workaround passes metrics only through internal APIs.
4. **Per-track mute/solo via channels, shared-channel documented** — **PASS** distinct channels; **documented/demonstrated** shared channel cannot be isolated.
5. **CPU, underruns, memory, startup latency, browser coverage, plumbing ownership** — CPU/underruns (steady)/startup/continuity/browser matrix **PASS**; memory warmed-baseline gate **not established** (report limitation above); plumbing ownership documented; actual Safari unavailable.
6. **Pass/fail decision** — **FAIL / unacceptable risk for the direct bridge as Slice 2 target**; use documented fallback (live alphaTab synth follower slaved to source master via position/rate correction, practice-grade sync behind the same transport interface).

---

## Failure evidence and selected fallback

### Failure evidence summary

1. **Loop wrap is not seamless**: native `isLooping` + `playbackRange` resets position via `tickPosition` setter → `timePosition` setter → `output.resetSamples()`; queued ring audio is discarded, producing 52.7–58 ms wrap gaps and 3 underruns per 3 wraps across all tested browsers.
2. **Live seek is not clean**: public `timePosition` seek flushes output and yields a one-render-quantum gap/underrun, a start click up to 1.63× adjacent-sample max (pre-only 2.11×), and a persistent −240-frame (5 ms) phase offset after seek. Scheduled re-lock restores ±53-frame sync and zero underruns but has a 24–29 ms silence gap and start click 1.22–1.63×; it still fails clean seam thresholds.
3. **Live speed change is not public-API safe**: `playbackSpeed` setter rescales position through the seek path, flushing output, causing 37–40 ms gaps/underrun and killing held notes (`pitchAfter` null). The internal workaround passes but relies on `synth.sequencer` and `updateTimePosition` internals.
4. **Maintainability**: achieving clean transitions would require either relying on private alphaTab internals (sequencer/position fields) or building a bridge-owned double-buffered scheduler that pre-synthesizes and crossfades the next stream ahead of seek/loop boundaries, in addition to owning worker protocol, output bridge, score/MIDI/soundfont, transport scheduling, mute/solo, and cursor sync. That is disproportionate plumbing for Slice 2 and vulnerable to alphaTab updates; the bridge's steady-state success does not justify it when the ADR already provides a simpler follower fallback.

### Fallback (selected, per ADR-0012)

> **Live alphaTab synth follower slaved to the source master via position/rate correction** — practice-grade sync, not sample-accurate Mix — **behind the same transport interface**.

- Source master stays the single clock and graph: source bus (stretch → Pocket EQ → gain) and Tab Synth bus (gain) remain in one `AudioContext`; source time remains canonical.
- Keep the low-level `AlphaSynth` + custom `ISynthOutput` bridge work only where it directly helps implement the follower (shared bus routing, soundfont/MIDI generation, per-channel mute/solo, pitch-preserving speed), but **do not** rely on sample-accurate single-clock phase-lock or on alphaTab's native seek/speed/loop transitions for Mix.
- Follower behavior: the practice transport reports authoritative audible source-time position through the Sync Map; the follower corrects synth position/rate on drift (practice-grade tolerance rather than one render quantum), and handles pause/resume, seek, speed changes, loop wraps, and pre-roll by re-aligning to the source master using the same transport interface. Intentional re-alignments remain outside the sample-accurate Mix guarantee; audition/solo Tab Synth or Mix is practice-grade.
- Product/UI must surface the shared-MIDI-channel isolation limitation for track mute/solo regardless of path, keep cursor/highlight driven by practice transport ticks (external-media handler or explicit tick/cursor updates, not synth clock), and use source-time position for waveform/markers/verification.
- `api.exportAudio` remains offline-only for cached reference stems and is not a live speed/Mix path.

### Work worth carrying forward / follow-ups

- Reuse the validated shared-graph routing, gain bus isolation, pitch-preserving speed mode (with a non-killing transition strategy), soundfont path `/soundfont/sonivox.sf2`, MIDI generation/tick lookup approach, and channel mute/solo mapping for the fallback/follower.
- If a sample-accurate bridge is ever revisited, gate it on a bridge-owned double-buffered overlap scheduler with public/stable alphaTab APIs and a warmed-baseline memory probe (including worker heap/RSS); current evidence does not meet the clean-transition or memory-gate bar.
- Validate actual Safari.app in a later real-browser checklist; this spike only validated Playwright WebKit 27.2.

---

## References

- ADR-0012: `docs/adr/0012-source-audio-practice-transport.md`
- Issue #64: practice-transport wayfinder map
- Issue #76: this spike
- Research #59: `docs/research/alphatab-practice-playback.md`
- Research #75: `docs/research/stretch-engine-listening-spike.md` (pre-registered spike report precedent)
- Throwaway harness (not committed): local temp directory `alphatab-spike` with `worklets.js`, `bridge.js`, `analysis.js`, `synth-worker.mjs`, `run.mjs`, `THRESHOLDS.md`; raw JSON results in `/tmp/spike-final-{chromium,firefox,webkit}/` and `/tmp/spike-matrix/`.
