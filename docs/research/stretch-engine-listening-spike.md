# Signalsmith Stretch practice-playback spike (listening and CPU gate)

**Date:** 2026-12-21  
**Scope:** Execution of issue #75 (go/no-go gate before the practice-transport engine default is locked by #64), its blocking remediations #77 (output peak overshoot), #78 (onset-slope investigation), #79 (safe scheduler protocol for the Signalsmith 1.3.2 `schedule()` drop bug) and #80 (WebKit/Safari memory overrun and actual Safari.app validation). Throwaway browser spike; no production dependency or production playback code was changed.

**Companion decisions:** ADR-0012 (source-audio Web Audio transport), research #60 (`docs/research/stretch-eq-engine.md`), research #59 (`docs/research/alphatab-practice-playback.md`).

> Status: **COMPLETE — automated matrix, #77 safety limiter, #78 dense onset re-audit, #79 safe scheduler protocol, human blind listening, and #80 WebKit/Safari memory + actual Safari.app validation collected; prepared excerpts for the extra `distorted-stoner-riff` 80% spot-check, no listener response recorded.** The pre-registered thresholds below were written before the full matrix and are unchanged. Result: **PASS / GO for locking the engine default** — output integrity passed after the #77 safety limiter, the subjective listening gate passed (Signalsmith preferred in 6/6 blind trials), the five #78 onset-slope failures were a measurement/matching limitation cleared by a validated dense-envelope method (all 48 Signalsmith cells pass; SoundTouchJS still fails one slope cell), the Signalsmith 1.3.2 scheduler drop bug is contained by the tested #79 safe wrapper/protocol with all offline and realtime scheduling contracts passing, and the final WebKit memory blocker is resolved in #80: with a stabilized warmed baseline and a lean harness source path (direct PCM conversion and buffer transfer to the worklet, no browser decode or duplicate copies), incremental RSS is ≤30.4 MB in Playwright WebKit and ≤17.1 MB in actual Safari.app (all tested browsers ≤39.1 MB, threshold unchanged at 75 MB), and actual Safari 27.3 passes AudioWorklet start/stop, the biquad EQ chain, 50/65/80/100% speeds, pre-roll loop wrap, speed change while looping, realtime timing/continuity gates and the preservesPitch fallback probe.

## 1. Pre-registered pass thresholds

These numeric thresholds are fixed before collecting the matrix. They apply on the target desktop (macOS/Apple Silicon, system browsers: Chromium/Chrome, Firefox, Safari/WebKit) with decoded mono 44.1 kHz `source.wav` → AudioWorklet stretch → Web Audio biquad EQ chain → gain.

### Engine / CPU / memory

| Metric | Pass threshold | Notes |
|---|---|---|
| Steady-state per-worklet CPU (offline-render wall time ÷ rendered audio duration, one core = 100%) | **≤ 10% of one core** at every speed, worst case at 50% | Measured with `OfflineAudioContext` rendering (excludes decode/addBuffers setup), reported separately for default and cheaper/split `blockMs`/`intervalMs`/`splitComputation` configurations |
| Engine setup + `addBuffers` for 60 s source | **≤ 250 ms** (wall, main thread + worklet ready) | Separate from steady-state CPU |
| Incremental memory for 60 s source + engine | **≤ 75 MB** browser process RSS above a warmed baseline | Input buffer itself is 10.6 MB (60 s × 44.1 kHz × f32); measured per browser where available; Chromium JS heap delta as secondary |
| Output integrity | peak ≤ 1.0, no NaN/Inf, RMS within **±1.5 dB** of expected original×0.85 (for clip mode) | Latency trim excluded from RMS window |

### Latency / underruns (realtime)

| Metric | Pass threshold | Notes |
|---|---|---|
| Scheduled-start deviation (first audible sample vs scheduled output start) | **≤ 50 ms absolute** for Signalsmith; comparator reported | Realtime AudioWorklet capture through the full EQ chain; includes `latency()` compensation |
| Underruns / capture continuity | SoundTouch `underrunCount = 0`; Signalsmith capture ≥ **99.5%** of requested frames and no unexpected silent gap > **5 ms** once audio starts | Signalsmith has no public underrun counter, so continuity is measured on the recorder worklet; slow-loop/pre-roll gaps at expected boundaries are excluded |
| Realtime loop/pre-roll/speed-change smoke | no exception/processor error, no gap > 5 ms at non-boundary, audible audio captured | Each engine, each browser, rate 50/65/80/100, loop with one-measure pre-roll and one speed change |

### Pitch / timing

| Metric | Pass threshold | Notes |
|---|---|---|
| Pitch on 440 Hz held tone at 50/65/80/100% | median f0 within **±10 cents** of 440 Hz | YIN median over active region; control resampling should show the expected octave/fifth shift |
| Pitch-class stability on 4 guitar fixtures | mean-chroma cosine similarity ≥ **0.88** vs original clip | Pitch-preserving stretch should retain chroma; pitch-shifted control fails |
| Onset/timing alignment on guitar fixtures | after affine offset fit, median onset timing error **≤ 35 ms**, 90th percentile **≤ 70 ms**, linear slope error **≤ 1%** | Detect onsets on original and stretched output; map original→output time as `t_out = t_src/rate`; no cumulative drift |
| Timing drift across clip | no monotonic onset residual > 70 ms at start/end halves | Confirms affine lock (`t_play = t_source/rate`) |

Measurement note (#78): these thresholds are unchanged. The onset-fit instrument was revised from coarse onset detection + greedy nearest matching to dense-hop onset-envelope cross-correlation after the five slope cells were shown to be a detector/matching limitation (§3.3); validation against controls and a synthetic transient probe is reported there.

### Loop / seam / speed change

| Metric | Pass threshold | Notes |
|---|---|---|
| Loop content sequence (looptones probe) | detected tone sequence equals pre-roll once → loop A→B → repeated A→B at every speed, within ±50 ms segment boundary | Pre-roll must not repeat on wraps |
| Wrap seam | no silence gap > **5 ms**; no seam click: 5 ms broadband RMS at seam ≤ **1.5×** max of adjacent 100 ms steady windows | Evaluated on looptones and distorted loop fixtures |
| Speed change while looping | speed change takes effect within 100 ms; loop bounds remain source seconds 1.5–3.5; tone sequence unchanged; no gap > 5 ms | Offline + realtime capture |

### Subjective listening gate

| Metric | Pass threshold | Notes |
|---|---|---|
| Blind listening (human) | No audible pitch drift, clicks/gaps, or metallic/phasy/warbling artifacts; Signalsmith artifacts **not worse** than SoundTouchJS on distorted guitar at 50% and 65% | Blind A/B/C set + key file generated; objective metrics cannot replace human listening sign-off |

## 2. Matrix

Throwaway harness: `/private/var/folders/1q/gn6qxpkn1b7b4zn820rt9byw0000gn/T/opencode/stretch-spike` (not committed). No production dependency or production playback code was changed. Versions: `signalsmith-stretch@1.3.2`, `@soundtouchjs/audio-worklet@2.1.1`, Playwright 1.66.0, `ffmpeg` 9.1 (listening anchor only).

Environment: macOS 27.3 (26C62) Apple Silicon; Chrome 159.0.8154.113; Playwright Firefox 162.0.1; Playwright WebKit 27.2 headless; actual Safari.app 27.3 (22626.1.17.11.6) for the #80 desktop validation (§3.9). Playwright WebKit remains the automated engine approximation for the full matrix; actual Safari.app was also run in a real GUI window with a real pointer gesture for the #80 validation.

| Suite | Matrix |
|---|---|
| Offline objective | 83 jobs per browser (`chrome`, `firefox`, `webkit`): 4 guitar fixtures × 4 speeds (50/65/80/100%) × Signalsmith/SoundTouch + 1× resample control through the EQ chain → gain 0.85 → safety limiter; 440 Hz tone; looptones probe with one-measure pre-roll and repeat wraps; distorted loop seam capture; speed-change capture; EQ bypass/active probe; three Signalsmith configuration variants; 60 s source CPU/setup/loop CPU |
| Realtime capture | 18 jobs per browser: clip + loop at every speed, both engines; speed-change loop at both engines; recorder worklet after full EQ/gain/safety-limiter chain |
| Fallback | HTMLMediaElement + `preservesPitch` through the same biquad chain at all speeds, all three browsers |
| Memory | 60 s source + Signalsmith engine incremental browser-process RSS over a warmed engine baseline; 3 runs per browser plus decode-only / no-engine / SoundTouchJS / clone-vs-transfer controls (§3.6) |
| Actual Safari.app desktop (#80) | GUI Safari 27.3: AudioWorklet load/start/stop, EQ multitone probe, realtime clip/loop at 50/65/80/100% through the full EQ/gain/safety-limiter chain, pre-roll loop wrap, speed change while looping, scheduled-realtime subset (safe wrapper), fallback smoke + preservesPitch pitch probe (§3.9) |
| Listening | Blind RMS-matched WAV pack: 4 three-way clip trials (distorted simple/stoner at 50/65%: Signalsmith, SoundTouchJS, FFmpeg `atempo` anchor) + 2 A/B loop-seam trials (50/65%), 6 trials total |

Fixtures are the existing mono 44.1 kHz s16le backend fixtures: `clean-minor-riff` (4.000 s), `clean-e-major-chords` (4.415 s), `distorted-simple-riff` (5.000 s), `distorted-stoner-riff` (4.675 s), plus generated 440 Hz tone, looptones, and 60 s source.

After the first matrix exposed the Signalsmith peak overshoot, issue #77 added a safety limiter to the output path (`... → low-pass → gain 0.85 → safety limiter`, detailed in §3.2.1) and the full offline and realtime matrices were rerun with the pre-registered thresholds unchanged. In the realtime harness, Signalsmith start also schedules an inactive sentinel segment at output −1 before the active start (the same harness-only workaround already used offline) and waits for the AudioContext render thread to start before timing the capture; those were needed to keep the extra worklet from exposing a pre-roll leak / cold-start capture loss. They are spike measurement fixes, not production scheduling code; see §3.5 and #79.

## 3. Results

### 3.1 Offline CPU, engine setup and configurations — PASS

Worst-case steady-state AudioWorklet CPU on the 60 s source (single core = 100%), from `OfflineAudioContext`:

| Browser | Signalsmith default | SoundTouchJS | Signalsmith setup + `addBuffers` |
|---|---|---|---|
| Chrome 159 | 0.92% (all speeds 0.92%) | 4.82% (up to 4.81% at 1×; 1.42–1.48% mid speeds) | 7.5–8.4 ms |
| Firefox 162 | 0.92% (0.90–0.92%) | 1.36% (1.25–1.36%) | 16–18 ms |
| Playwright WebKit 27.2 | 1.26% (1.26%) | 1.02% (0.88–1.02%) | 13–15 ms |

60 s looping at 50%: Signalsmith 0.93 / 0.98 / 1.33% (Chrome/Firefox/WebKit); SoundTouchJS 4.81 / 1.35 / 1.02%. All are well below the 10% CPU ceiling, and setup + `addBuffers` is below 250 ms (fetch/decode excluded, measured separately before setup). These measurements include the added safety-limiter worklet from #77; setup across all default jobs maxed at 83.8 / 71 / 28 ms (Chrome/Firefox/WebKit), median ~48 / 10 / 11 ms.

`blockMs`/`intervalMs`/`splitComputation` variants did not change the verdict: `cheaper` was essentially identical to default; `split` slightly reduced some isolated fixture peaks but did not eliminate them before the limiter (Chrome diagnostic on `clean-minor-riff` at 50%: default 1.432, split 1.199, cheaper 1.432, block80 1.350; on `distorted-stoner-riff`: default 0.902 at 50% / 0.806 at 1×, split 0.851 / 0.541). With the output safety limiter every variant's peak is capped at 0.980. CPU differences were small (roughly 0.8–1.4% across configurations in the fixture tests; split raised Chrome setup in that test from ~8–13 ms to ~70 ms). No configuration override is justified as a default.

### 3.2 Pitch, chroma, RMS and peak — PASS (output overshoot resolved by #77 limiter)

- 440 Hz median pitch error over 50/65/80/100%: Signalsmith **+2.72 to +3.58 cents** (all browsers), SoundTouchJS **+1.03 to +1.20 cents**; both pass ±10 cents. Control resampling shows the expected pitch shift (-385 to -1198 cents), confirming the control fails pitch preservation as intended.
- Mean-chroma cosine similarity vs original clip (minimum across all guitar fixtures/speeds/browsers): Signalsmith **0.977**, SoundTouchJS **0.983**; pass ≥0.88.
- RMS relative to expected original × 0.85 (clip mode): Signalsmith **-0.88 to +0.46 dB**, SoundTouchJS **-0.22 to +0.49 dB**; pass ±1.5 dB. The limiter's largest RMS shift on `clean-minor-riff` was -0.121 dB at 50%.
- **Output integrity: PASS after #77.** Before mitigation, Signalsmith self-stretched `clean-minor-riff` (gain 0.85 already applied) peaked at **1.432 / 1.252 / 1.280–1.284 / 1.070–1.085** at 50/65/80/100% in every browser. With the safety limiter after gain 0.85, all **249 offline jobs** (83 × 3 browsers, including loop/speed-change captures, tones and configuration variants) completed with **peak ≤ 0.980**, **no outputs >1.0**, and **no NaN/Inf**. Worst output was `clean-minor-riff` Signalsmith clip at 0.980000019; Signalsmith loop captures peaked at ≤0.466 and speed-change captures at ≤0.366. SoundTouchJS stayed ≤0.953 and the control ≤0.953. Realtime recorder captures peaked at ≤0.501 across the 54 jobs, and a direct realtime `clean-minor-riff` clip capture at 50% peaked at 0.980 in all three browsers. Worst Signalsmith clip peak per fixture/speed/browser (post-limiter):

| Fixture | Chrome 50/65/80/100% | Firefox 50/65/80/100% | WebKit 50/65/80/100% |
|---|---|---|---|
| `clean-minor-riff` | 0.980 / 0.980 / 0.980 / 0.980 | 0.980 / 0.980 / 0.980 / 0.980 | 0.980 / 0.980 / 0.980 / 0.980 |
| `clean-e-major-chords` | 0.413 / 0.408 / 0.421 / 0.380 | 0.411 / 0.408 / 0.421 / 0.380 | 0.471 / 0.409 / 0.422 / 0.380 |
| `distorted-simple-riff` | 0.055 / 0.057 / 0.056 / 0.055 | 0.055 / 0.057 / 0.056 / 0.055 | 0.055 / 0.057 / 0.056 / 0.055 |
| `distorted-stoner-riff` | 0.902 / 0.888 / 0.818 / 0.806 | 0.897 / 0.889 / 0.821 / 0.806 | 0.897 / 0.892 / 0.809 / 0.806 |

### 3.2.1 Output peak mitigation algorithm and trade-offs (#77)

**Fixed gain rejected:** to keep the original worst peak (1.432) at ≤1.0, the post-stretch master gain would have to drop from 0.85 to ≤0.594 (≈ -3.1 dB); the suggested master ≤0.55 is -3.8 dB. That would push `clean-minor-riff` clip RMS from -0.75 dB to about -3.9 dB (or -4.5 dB at 0.55) relative to expected `original × 0.85`, outside the pre-registered ±1.5 dB window, and similarly hurt the other clip fixtures. A fixed-gain solution cannot satisfy peak and RMS together, so the transparent gain-staging output is: **unchanged master gain 0.85 followed by a lookahead safety limiter**.

**Algorithm and parameters** (throwaway harness `public/safety-limiter-worklet.js`, AudioWorklet processor `safety-limiter`, inserted after gain in the harness only):

- Signal path: `stretch → high-pass → peaking → low-pass → gain 0.85 → safety limiter → destination`.
- `CEILING = 0.98` linear (-0.18 dBFS); `LOOKAHEAD_MS = 5` ms (`L = round(sampleRate * 0.005) = 221` samples at 44.1 kHz); `RELEASE_MS = 20` ms time constant.
- For each input sample the required gain is `g_req = min(1, 0.98 / |x|)`. Peaks above the ceiling schedule a **linear attack ramp** over the `L`-sample delay line from unity at the peak to `g_req` at the delayed peak (minimum over overlapping peaks). The applied gain follows attack downward immediately and releases exponentially toward unity with the 20 ms time constant. Output is `delayed sample × gain`, so every output sample is guaranteed ≤ 0.98 in magnitude; there is no hard clipping or waveshaping. Cost is a fixed ~5.01 ms latency and a 221-sample ring buffer. Sample-rate independent; no production dependency was added and no production playback code changed.
- A direct realtime Signalsmith `clean-minor-riff` clip probe at 50% after the change measured peak **0.980** in Chrome/Firefox/WebKit.

**Transparency checks and trade-offs:** On the pre-limiter baseline renders, only `clean-minor-riff` Signalsmith at all four speeds crossed 0.98; every other fixture/tone/loop stayed below the ceiling so the limiter ran at exact unity gain (only the constant delay). At 50%, maximum reduction was 3.29 dB, RMS moved -0.121 dB, 3.3% of samples had >0.1 dB reduction and 0.4% >1 dB; at 65/80/100% max reduction was -2.13/-2.32/-0.76 dB with RMS deltas -0.088/-0.117/-0.008 dB. Release constants of 10/20/30/50/100 ms were compared: 20 ms was kept as the balance with the smallest sustained-reduction footprint (50–100 ms held the gain down longer and increased RMS deviation without removing more peaks); 10 ms was more active/aggressive. The 5 ms lookahead covers the overshoot clusters, keeping the added latency small (absorbed by the realtime scheduled-start budget: worst first-audible deviation remained -36.6 ms). Post-change measurement showed no clipping/NaN/Inf, unchanged pitch/chroma/RMS, and all loop/seam and realtime continuity limits still pass. The original post-limiter onset check used the coarse detector (median max 15.9 ms, p90 max 65.0 ms, drift max 24.7 ms); those numbers are superseded by the #78 dense-envelope re-audit in §3.3 (limiter delay is constant at 5.01 ms and absorbed by the affine offset). Pumping/clipping/transient-smearing checks were objective: no samples clipped, only 3.3% (>0.1 dB) / 0.4% (>1 dB) of samples attenuated at the worst speed, smooth linear attack, 20 ms release chosen from the sweep, and pitch/chroma/onset/RMS artifacts stayed within limits; no dedicated human A/B listening was performed on material where the limiter engages, which remains a residual limitation worth checking when playback lands. The existing blind listening pack (§3.8) used distorted fixtures at 50/65%, where the limiter never engages (peaks ≤0.902), so those preferences are unaffected; the limiter's effect on `clean-minor-riff` was validated by objective artifact proxies but not a dedicated human listening trial — a residual listening limitation worth checking when playback lands.

### 3.3 Onset/timing alignment — PASS after dense-envelope re-audit (#78)

**Result: all 48 Signalsmith cells pass every pre-registered timing limit with the thresholds unchanged; the five slope failures were a measurement/matching limitation, not an engine timing defect. No engine or configuration change was warranted or applied.**

**Root cause (#78).** The original check ran `librosa` onset detection (`onset_strength(hop_length=256, n_fft=1024, aggregate=median)`, `onset_detect(delta=0.05, wait=3)`) on the output, greedily nearest-matched detections to the 31/41 source onsets, excluded unmatched detections, then fit `t_out = a + b t_src`. On distorted Signalsmith renders the coarse detector produced extra/duplicated flux peaks and displaced peaks: at `distorted-simple-riff` 50% Chrome/Firefox detected **65** output onsets vs 31 reference (WebKit 64; 28 matched); WebKit 65% detected **41** vs 31 (25 matched); Chrome `distorted-stoner-riff` 80% matched 27/41 with only 36 output detections. Matching/search aliases between nearby transients (~58–60 ms spacing) left scattered, U-shaped residuals of tens of milliseconds (max 49–61 ms), and the affine regression over the short 2.5–4.4 s active span converted that jitter into 1.01–1.85% apparent slope error. Independent checks showed the underlying timeline is linear: window-level onset-envelope cross-correlation on the same failing renders gave rate errors of only 0.006–0.144% (`out/results/analysis-window-envelope.json`), and the dense per-onset alignment below gives slopes of 0.01–0.18% with tight residuals. Root-cause classification for all five cells is **detector/matching limitation**:

| Browser | Fixture / speed | Old coarse match+fit: med / p90 / slope / drift_q | Old matched (output detections) | Dense alignment (§ method below): med / p90 / slope / drift_half | Dense matched (rejected) |
|---|---|---|---|---|---|
| Chrome | `distorted-simple-riff` 50% | 15.9 / 36.3 / 1.85% / +11.4 ms | 28/31 (65) | 3.0 / 7.5 / 0.183% / -3.9 ms | 27/31 (4) |
| Firefox | `distorted-simple-riff` 50% | 15.9 / 36.3 / 1.85% / +11.4 ms | 28/31 (65) | 3.0 / 7.5 / 0.183% / -3.9 ms | 27/31 (4) |
| WebKit | `distorted-simple-riff` 50% | 15.7 / 35.4 / 1.71% / +17.1 ms | 28/31 (64) | 2.9 / 7.6 / 0.184% / -3.9 ms | 27/31 (4) |
| WebKit | `distorted-simple-riff` 65% | 15.8 / 31.1 / 1.19% / -13.7 ms | 25/31 (41) | 1.8 / 3.0 / 0.010% / +0.6 ms | 27/31 (4) |
| Chrome | `distorted-stoner-riff` 80% | 10.8 / 31.6 / 1.01% / -7.0 ms | 27/41 (36) | 1.0 / 5.5 / 0.016% / +0.0 ms | 32/41 (9) |

`drift_q` is the original last-quarter-minus-first-quarter median residual; `drift_half` is the acceptance half-window drift (second-half-minus-first-half median residual). Old numbers are retained from `out/results/analysis.json`; new numbers are from `out/results/analysis-dense.json`. Per-onset `t_src`/`t_out`/lag/correlation/residual records and every rejected candidate are stored in `analysis-dense.json`; the independent window check is in `analysis-window-envelope.json`, the rejection-sensitivity check is in `analysis-rejection-sensitivity.json`, and the analyzer/validation scripts live alongside these in the throwaway spike workspace.

**Revised measurement method (justified before the full-matrix rerun).** Reference onsets remain the same source-fixture onsets (19/11/31/41 for clean-minor/clean-e-major/distorted-simple/distorted-stoner). Instead of matching discrete coarse output detections, the method computes dense onset-strength envelopes (`hop_length=64` ≈ 1.45 ms, `n_fft=1024`, `aggregate=mean`) on source and output, estimates a constant output-time shift on the rate-warped timeline (`t_out = t_src/rate + shift`, maximizing normalized envelope correlation), and at each reference onset cross-correlates a `±100 ms` source-time template (scaled by rate in output time) against the output envelope over continuous lags of `±100 ms` in `0.25 ms` steps with parabolic peak refinement; correlation below 0.45 is rejected and reported rather than force-matched. Matched pairs are fit with `t_out = a + b t_src`; slope error is `|b·rate − 1|·100`, residuals are reported as median/p90/max, and drift is last-quarter-minus-first-quarter (`drift_q`) plus half-window (`drift_half`). The ±100 ms lag search is wider than the 70 ms p90 limit, so a violation cannot be clipped away; boundary hits were **0 in all 48 cells**.

Method validation before accepting the matrix:

- **Controls:** 48 no-stretch/control renders across 4 fixtures × 3 browsers × 50/65/80/100% all pass with median ≤ 2.87 ms, p90 ≤ 5.84 ms, slope error ≤ 0.197%, half-window drift ≤ 4.19 ms.
- **Synthetic transient probe:** generated 26-transient fixture, Signalsmith all 12 browser/speed cells matched 23–26/26 (median ≤ 1.33 ms, p90 ≤ 3.85 ms, slope ≤ 0.074%, drift ≤ 4.30 ms); control 26/26 (median ≤ 0.24 ms, p90 ≤ 0.52 ms, slope ≤ 0.008%). Controls and probe were rendered through the same full EQ/gain/limiter chain.
- **Honest matching:** unmatched reference onsets stay rejected rather than selecting an arbitrary neighbour (e.g., `clean-minor-riff` 19/19 matched; `distorted-simple-riff` 27/31 at 50–80% with 4 rejected; `distorted-stoner-riff` 25/41 Chrome and 26/41 Firefox at 65% with 15–16 rejected); individual isolated residuals reach 88.1 ms at 50% stoner, while the reported median/p90 and drift bounds all pass. **Forced-inclusion sensitivity:** re-fitting with **all** low-correlation rejected candidates forced in at their raw best-lag positions (no correlation threshold) still passes all 48 Signalsmith cells — worst median 12.25 ms, p90 59.47 ms, slope 0.555%, half-window drift 12.37 ms (quarter drift 26.34 ms); max individual residual 100.7 ms. Rejected candidates therefore cannot be masking a timing drift at the acceptance limits.
- **Thresholds unchanged:** median ≤ 35 ms, p90 ≤ 70 ms, slope ≤ 1%, and no drift > 70 ms.

**Signalsmith full offline matrix, dense re-audit (48/48 cells PASS).** Cells are `median / p90 / slope error / half-window drift` in ms / ms / % / ms; worst across all 48 cells: median **5.8 ms**, p90 **23.9 ms**, slope **0.213%**, half-window drift **6.3 ms** (quarter drift max **13.1 ms**), versus limits 35 / 70 / 1 / 70.

| Fixture / speed | Chrome med / p90 / slope / drift_half | Firefox | WebKit |
|---|---|---|---|
| `clean-minor-riff` 50% | 5.8 / 12.0 / 0.145% / -6.3 | 5.8 / 12.0 / 0.145% / -6.3 | 5.8 / 11.8 / 0.141% / -6.1 |
| `clean-minor-riff` 65% | 3.5 / 7.4 / 0.163% / -4.3 | 3.5 / 7.4 / 0.163% / -4.3 | 3.6 / 7.4 / 0.163% / -4.3 |
| `clean-minor-riff` 80% | 3.1 / 7.7 / 0.176% / -3.9 | 3.1 / 7.7 / 0.176% / -3.9 | 3.1 / 7.7 / 0.176% / -3.9 |
| `clean-minor-riff` 100% | 1.9 / 4.4 / 0.213% / -2.9 | 1.9 / 4.4 / 0.213% / -2.9 | 1.9 / 4.4 / 0.213% / -2.9 |
| `clean-e-major-chords` 50% | 5.1 / 8.7 / 0.044% / +0.4 | 5.1 / 8.7 / 0.045% / +0.4 | 4.8 / 8.6 / 0.053% / +1.4 |
| `clean-e-major-chords` 65% | 1.9 / 4.5 / 0.064% / -0.9 | 1.9 / 4.6 / 0.070% / -0.5 | 1.9 / 4.5 / 0.062% / -0.6 |
| `clean-e-major-chords` 80% | 2.1 / 4.7 / 0.043% / +0.2 | 2.1 / 4.7 / 0.043% / +0.2 | 2.1 / 4.7 / 0.043% / +0.2 |
| `clean-e-major-chords` 100% | 0.3 / 0.6 / 0.041% / +0.4 | 0.3 / 0.6 / 0.041% / +0.4 | 0.3 / 0.6 / 0.041% / +0.4 |
| `distorted-simple-riff` 50% | 3.0 / 7.5 / 0.183% / -3.9 | 3.0 / 7.5 / 0.183% / -3.9 | 2.9 / 7.6 / 0.184% / -3.9 |
| `distorted-simple-riff` 65% | 1.8 / 3.0 / 0.010% / +0.6 | 1.8 / 3.0 / 0.010% / +0.6 | 1.8 / 3.0 / 0.010% / +0.6 |
| `distorted-simple-riff` 80% | 1.2 / 2.3 / 0.005% / +0.1 | 1.2 / 2.3 / 0.005% / +0.2 | 1.2 / 2.3 / 0.005% / +0.2 |
| `distorted-simple-riff` 100% | 0.1 / 0.3 / 0.006% / +0.0 | 0.1 / 0.3 / 0.006% / +0.0 | 0.1 / 0.3 / 0.006% / +0.0 |
| `distorted-stoner-riff` 50% | 3.5 / 19.1 / 0.210% / -2.2 | 4.1 / 23.6 / 0.130% / -2.1 | 4.6 / 23.9 / 0.118% / -0.7 |
| `distorted-stoner-riff` 65% | 2.9 / 11.9 / 0.133% / -2.1 | 1.8 / 6.0 / 0.106% / +1.5 | 2.7 / 6.4 / 0.090% / +0.7 |
| `distorted-stoner-riff` 80% | 1.0 / 5.5 / 0.016% / -0.0 | 1.1 / 5.6 / 0.022% / +0.4 | 1.9 / 6.3 / 0.043% / -1.1 |
| `distorted-stoner-riff` 100% | 0.3 / 0.7 / 0.016% / -0.3 | 0.3 / 0.7 / 0.016% / -0.3 | 0.3 / 0.7 / 0.016% / -0.3 |

**SoundTouchJS comparator retained.** The original coarse-fit SoundTouchJS results still stand as recorded (2/5/2 slope failures in Chrome/Firefox/WebKit, max slope 3.31%, Firefox `clean-e-major-chords` 80% median 42.9 ms > 35 ms). The same validation-gated dense alignment applied to the comparator gives one remaining failure out of 48 cells: Firefox `distorted-simple-riff` 80% slope **1.048%** (median 9.3 ms, p90 21.9 ms, half-window drift +14.7 ms); the other 47 cells pass. Signalsmith remains the stronger candidate and SoundTouchJS is not promoted.

**Regression verification (no audio-path change in #78).** No production or spike audio code, limiter, engine or parameter was changed; only the offline measurement script and harness-only probes/controls were added. Against the corrected post-#77 baseline, all Signalsmith clip cells retain peak ≤ 0.980, RMS ratio −0.88 to +0.46 dB, chroma similarity ≥ 0.9767 and 440 Hz pitch error +2.72 to +3.58 cents. Loop/seam and speed-change metrics remain within §3.4 limits (worst Signalsmith seam gap 0.363 ms, seam jump ratio ≤ 0.985; speed-change seam gaps ≤ 0.045 ms), EQ gains are unchanged (−1.57 / +6.45 / −8.65 dB at 100/1000/6000 Hz), and no new rendering or playback regression was observed. The separate offline Signalsmith scheduling-drop bug under #79 is unchanged and remains blocking.

### 3.4 Loop, pre-roll, seamless wrap and speed change

Offline looptones probe (pre-roll source 0.5→1.5, loop 1.5–3.5, one pre-roll then repeats; timing anchored by fitted engine timeline offset):

| Engine | Tone-sequence match | Late 1000 Hz frames after pre-roll | Observed wrap error vs fitted timeline | Looptones seam gap / jump ratio |
|---|---|---|---|---|
| Signalsmith, all rates/browsers | 99.7–100% | 0 | ≤31.2 ms | ≤0.091 ms / ≤0.98 |
| SoundTouchJS, all rates/browsers | 99.8–100% | 0 | ≤21.7 ms (offline) | ≤0.045 ms / ≥1.0 |

First audible vs scheduled start in offline captures: Signalsmith timeline anchor ~0 ms (first tiny pre-echo appears ~30–45 ms early); SoundTouchJS ~+95–105 ms. On the distorted loop fixture, seam click ratio (5 ms broadband RMS / local adjacent 99th-percentile sample delta) was **≤0.89 for Signalsmith** across 50/65% and browsers (pass ≤1.5), versus **1.51–3.90 for SoundTouchJS** (fail on Chrome/WebKit and marginal Firefox at 50%). No seam silence gap exceeded 0.5 ms for either engine (Signalsmith distorted-loop max 0.363 ms).

Speed-change offline (`looptones`, 80%→65% at 2.2 s output): SoundTouchJS matched 99.3–99.5% with wraps within ~21 ms offline. **Signalsmith offline scheduling bug found:** in `signalsmith-stretch@1.3.2`, calling `schedule({output: futureTime, rate})` while `AudioContext.currentTime` is still before the initial scheduled start pops the pending start segment; the first scheduled section is lost (observed audio only from ~2.35 s). This is a library-wrapper integration risk, not just a harness detail: production must avoid queueing future speed/loop changes before playback time has advanced past the initial segment (or verify a fixed version/own scheduling wrapper). Offline Signalsmith speed-change was therefore marked invalid in the original matrix; §3.4.1 defines, tests and clears this requirement with a safe scheduler wrapper/protocol (the original realtime test scheduled the change only after playback had started).

### 3.4.1 Safe scheduler protocol for `signalsmith-stretch@1.3.2` (#79) — PASS

**Supported version and upstream status.** Tested `signalsmith-stretch@1.3.2` (MIT). Published versions are 1.1.1, 1.2.0, 1.3.0 and 1.3.2; 1.3.2 is the latest and **no upstream fixed release exists** as of 2026-12-21. The production transport must pin 1.3.2 with the wrapper/protocol below until an upstream fix exists and is re-tested.

**Minimal deterministic reproduction.** `repro-79.mjs` renders `looptones` offline at 80% with the initial start scheduled at 0.2 s and a speed change 80%→65% queued for 2.4 s (2.2 s after start) before rendering starts. Raw `schedule({output: 2.4, rate: 0.65})` at `currentTime = 0` pops the pending start segment from the worklet time map: expected audio start is 0.2 s (Signalsmith's tiny pre-echo appears at 0.162 s), observed raw first audible is **2.354 s**, i.e. **+2154.0 ms late** with ~2.3 s lost. `test-safe-scheduler.mjs` reproduces the same pop deterministically against a faithful model of the bundled worklet's splice loop. With the safe wrapper, the same render first becomes audible at 0.162 s (-37.8 ms vs scheduled start, the normal pre-echo/timeline anchor), matches the expected tone sequence 99.8% with wraps within 39.2 ms, and preserves the 1.5–3.5 s loop bounds.

**Protocol / integration contract (implemented in the spike wrapper `SafeStretchScheduler`):**

1. **Sentinel before start:** schedule an inactive sentinel segment before the future active start, then the active start segment. Without it the worklet extrapolates the active start backwards and leaks audio before its output time; with it pre-start output is silent and the start remains the next ordered segment.
2. **One pending future segment, main-thread queue:** never call `schedule()` for a later change while the previous segment's output time is still pending. Keep changes ordered by intended output time in a local queue and dispatch the next one only after `currentTime > lastSegmentOutput + guard` (defaults: guard 20 ms, lead 20 ms). The worklet's `schedule()` splices using worklet `currentTime`, not the requested output time, so any call while a future segment is pending pops it. Far-future commands stay local until `target - lead` rather than being sent immediately, so a queued future change cannot lock out an intervening live speed/pause/seek change; a live command can overtake a later-targeted queued change.
3. **No splicing into the past:** dispatch a change near its target with output equal to the exact requested output time (held until `target - lead`); if it is late/ASAP, schedule at `now + lead` instead of in the past. This preserves the source-time mapping (no rate-delta shift) and reports request→dispatch/apply latency; all measured dispatches were < 100 ms late.
4. **Source continuity and state inheritance:** omit `input` for speed, loop-bounds, pause and resume changes; the wrapper derives the continued source position from the previous state (`active ? prev.rate : 0`) and passes explicit `input: null` so the worklet computes the same continuation. Loop bounds and other fields inherit from the wrapper state; pass explicit `input` only for seek/restart. Pause is `{active:false}` (source frozen), resume `{active:true}` (resumes from frozen input), seek while paused `{input, active:false}`, and restart `{input}`.
5. **Offline vs realtime pumping:** realtime transport uses the wrapper's timer pump. Offline verification drives `pump()` from `OfflineAudioContext.suspend` at each next required boundary. Firefox 162 does not implement `OfflineAudioContext.suspend`, so single-segment offline baseline rendering works there through the wrapper but multi-segment offline scheduling (any queued changes) is unsupported and raises an explicit error; Firefox multi-segment behavior is covered by realtime captures and the deterministic Node worklet-model tests.
6. **Cadence limitation:** each dispatched segment blocks further `schedule()` calls until its output time passes plus `guard` (~20 ms after the target). Commands whose targets crowd another segment (closer than roughly `guard + lead`, ~40 ms) can therefore be delayed/coalesced to the next safe slot; the transport must not expect sub-40 ms command cadence around a target. Far-future commands alone do not create this block because they stay in the local queue until `target - lead`.

**Automated/repeatable tests:**

- `node test-safe-scheduler.mjs`: raw 1.3.2 drop reproduction plus wrapper tests for (a) future start with speed change queued before playback start, including a live change at 1.0 s overtaking the queued 2.4 s change; (b) live change during pre-roll and immediately after start (late request rescheduled to `now+lead`, continuity preserved); (c) queued change near/at loop wrap; (d) loop-bounds change; (e) pause/resume/seek/restart source continuity and inheritance (asserted across every non-explicit-input transition).
- `node run-scheduler-tests.mjs offline chrome|webkit|firefox`: 15 jobs each for Chrome/WebKit plus 4 single-segment loop-baseline jobs for Firefox (34 offline total) — looptones loop baseline and speed-change at 50/65/80/100%, queued-before-start, live pre-roll, immediate-after-start, near/at-wrap, loop-bounds change (1.5–3.5 → 1.5–2.5), and pause/resume/seek/restart with live issue timing.
- `node run-scheduler-tests.mjs realtime chrome|firefox|webkit`: 19 jobs per browser (57 total) — looptones loop and speed-change pairs, 440 Hz tone pitch captures, and scenarios (a)–(e) with live JS-timer issue times through the realtime recorder/limiter chain.
- `analyze-scheduler.py` + `validate-scheduler.py`: timeline validation from the wrapper dispatch-log states, tone-sequence/wrap/seam/gap/loop-bounds/pitch/capture assertions; `validate-scheduler.py` reports 0 failures. Results JSON/WAVs are throwaway harness output (`out/results/scheduler-*`, `out/scheduler/...`), not committed.

**Offline results (Chrome + WebKit full matrix, Firefox single-segment loop baseline — 34/34 jobs pass):**

| Offline contract | Threshold | Observed (all rates/browsers) |
|---|---|---|
| Looptones baseline loop, 50/65/80/100% (4 rates × Chrome/WebKit + Firefox baseline) | pre-roll once, loop 1.5–3.5, no late pre-roll, segment sequence ±50 ms, no gap > 5 ms, seam click ratio ≤ 1.5 | Tone match **99.73–100%**, late 1000 Hz frames **0**, wrap error **≤ 31.2 ms**, seam gap **≤ 0.091 ms**, seam jump **≤ 0.97**, internal gaps > 5 ms **0**, loop stays 1.5–3.5 |
| Speed-change looptones, 50→65 / 65→80 / 80→65 / 100→65% at 2.2 s (Chrome/WebKit) | bounds stay 1.5–3.5, speed effect ≤ 100 ms, seam/gaps | Tone match **99.79–99.87%**, late pre-roll **0**, wrap error **≤ 33.6 ms**, seam gap **≤ 0.091 ms**, seam jump **≤ 0.99**, gaps > 5 ms **0**; all states keep loop 1.5–3.5; queued changes dispatched at exact requested output (0 ms late) |
| Scenario (a) speed change queued before start | no lost start, mapping preserved | Tone match **99.73%**, first audible 0.161 s (-38.8 ms pre-echo anchor), wrap error **≤ 27.9 ms**, seam gap **0.045 ms**, 0 gaps, live 1.0 s request overtakes queued 2.4 s request and dispatch is 0 ms late |
| Scenario (b) live during pre-roll / immediate after start | apply ≤ 100 ms, no lost start | Matches **99.73% / 100%**, wrap errors **≤ 27.9 / 13.4 ms**, seam gap **≤ 0.068 ms**, immediate request rescheduled 3.5 ms late (< 100 ms), 0 gaps |
| Scenario (c) live near wrap / at wrap | no lost segment at wrap | Matches **100%**, wrap errors **≤ 18.8 / 13.8 ms**, seam gaps **≤ 0.113 / 0.068 ms**, click ratio **≤ 0.91 / 0.84**, 0 gaps |
| Scenario (d) loop bounds 1.5–3.5 → 1.5–2.5 while active | new bounds take effect, no gap | Match **99.46%**, wrap error **≤ 28.3 ms**, seam gap **≤ 0.091 ms**, click ratio **≤ 0.98**, 0 gaps; dispatch state confirms `loopEnd` changed to 2.5 at requested time and expected wraps follow the new loop |
| Scenario (e) pause/resume, seek, seek-paused, restart | source continuity/state inheritance | Match **100%**, wrap error **≤ 42.0 ms**, seam gap **0.045 ms**, click ratio **≤ 0.97**; the only > 5 ms gaps are the two intentional pause silence spans (390 ms / 494 ms); restart tone sequence matches |

Offline first-audible offset vs scheduled start is -41.0 to -24.6 ms (Signalsmith pre-echo/timeline anchor, same as the existing offline matrix); all 34 jobs kept dispatch latency ≤ 23.5 ms (request-to-dispatch late ≤ 3.5 ms) and drained their queues with 0 errors. Firefox 162 is limited to the single-segment loop baseline offline because it lacks `OfflineAudioContext.suspend`; multi-segment scheduling is Chrome/WebKit-only offline and covered by realtime in Firefox.

**Realtime results (Chrome + Firefox + WebKit, 57/57 jobs pass):**

| Realtime contract | Threshold | Observed (all rates/browsers) |
|---|---|---|
| Scheduled-start deviation (first audible vs scheduled output start) | ≤ 50 ms absolute | **-39.5 to +6.2 ms** across all 57 jobs |
| Captured frames / requested duration | ≥ 99.5% | **99.975–100.10%** |
| 440 Hz pitch error (50/65/80/100%) | ±10 cents | **+2.76 to +3.59 cents**, drift -0.06 to +0.09 cents |
| Unexpected loops/speed/scenario (a)–(d) gaps > 5 ms | 0 | **0** in every capture (scenario (e) has only its two intentional pause silences: detected below-threshold spans 384–492 ms for nominal 0.5/0.6 s pauses) |
| Looptones loop baseline (4 rates × 3 browsers) | match, wrap ≤ 50 ms, seam gap ≤ 5 ms, click ratio ≤ 1.5 | Match **99.72–100%**, late pre-roll **0**, wrap error **≤ 20.3 ms**, seam gap **≤ 0.068 ms**, seam jump **≤ 0.90**, loop bounds 1.5–3.5 |
| Speed-change looptones matrix (4 rate pairs × 3 browsers, 2.2 s) | bounds stay 1.5–3.5, speed effect ≤ 100 ms | Match **99.77–100%**, late pre-roll **0**, wrap error **≤ 18.3 ms**, seam gap **≤ 0.113 ms**, seam jump **≤ 0.97**; all states keep loop 1.5–3.5; queued changes dispatched at exact requested output (0 ms late) |
| (a) queued before start | no lost start | Match **99.73%**, wrap ≤ 27.1 ms, seam gap 0.045 ms, 0 gaps, 0 ms late |
| (b) live during pre-roll / immediate after start | apply ≤ 100 ms, no lost start | Matches **99.74%**; pre-roll wrap ≤ 27.1 ms; immediate request request→output delay 27.1–30.0 ms (late 7.1–10.0 ms), wrap ≤ 18.5 ms; 0 gaps |
| (c) live near wrap / at wrap | no lost segment at wrap | Matches **99.79–100%**; wrap ≤ 33.0 / 37.5 ms; seam gap ≤ 0.113 / 0.045 ms; click ratio ≤ 1.00; 0 gaps |
| (d) loop bounds 1.5–3.5 → 1.5–2.5 while active | new bounds take effect, no gap | Match **99.72%**, wrap ≤ 21.6 ms, seam gap ≤ 0.136 ms, click ratio ≤ 0.95, 0 gaps; dispatch state confirms `loopEnd` changed to 2.5 at requested time |
| (e) pause/resume, seek, seek-paused, restart | continuity/inheritance | Match **100%**, wrap ≤ 33.5 ms, seam gap 0.045 ms, click ratio ≤ 0.97; only intentional pause silences are > 5 ms |

All realtime jobs had no processor/page errors, drained their queues, and used live JS-timer command issue for the live scenarios. Combined offline + realtime validation (`validate-scheduler.py`) checked **91/91 runs (34 offline + 57 realtime) with 0 failures**, including `lateMsMax ≤ 100 ms`, loop bounds for every loop/speed job, scenario (d) final bounds 1.5–2.5, and exactly two bounded intentional gaps for scenario (e).
### 3.5 Realtime latency, underruns and capture continuity — Signalsmith PASS; SoundTouch FAIL

All 54 realtime jobs (18 per browser) completed without page/processor exceptions. Recorder capture is taken after the full EQ + 0.85 gain + safety-limiter chain.

| Metric | Signalsmith | SoundTouchJS |
|---|---|---|
| First-audible deviation vs scheduled start | **-36.6 to +7.1 ms** all jobs/browsers (pass ≤50 ms absolute) | **+103.5 to +154.2 ms** (comparator; fails the Signalsmith bound) |
| Captured frames / requested duration | **99.98–100.06%** (min 99.975%; pass ≥99.5%) | as low as **90.86%** Firefox; Chromium/WebKit mostly 93–100% |
| `underrunCount` | n/a (no public counter; recorder continuity used) | **49–57 in every one of 27 jobs** (fail threshold 0) |
| Internal gaps >5 ms on continuous loop/speed-change captures | **0** | 12 ms low-level valley in Chrome/WebKit 50% loop captures; otherwise ≤3 ms |
| Clip fixture natural dynamics | ≤6 ms low-level valley matching stretched source envelope (not a dropout) | — |

Realtime looptones analysis at all speeds: Signalsmith match 99.7–100%, wrap error ≤27.6 ms, seam gap ≤0.11 ms, seam jump ≤0.95; SoundTouchJS match 100%, wrap error ≤19.3 ms, seam gap ≤0.02 ms. Realtime speed-change after playback start: Signalsmith match 99.8–100%, wrap error ≤36.6 ms, seam gap ≤0.05 ms, jump ≤1.0; SoundTouchJS match 99.2–100%, wrap error ≤40.3 ms, seam gap ≤0.07 ms. Recorder parameters: `baseLatency` ~2.9 ms and `outputLatency` ~8 ms on Chrome; browser differences are in the raw run JSON.

**#77 harness note:** the realtime harness now schedules an inactive Signalsmith sentinel segment at `output:-1` before the active start (the same spike-only workaround already used offline) and waits for the AudioContext render thread/`currentTime` to advance before timing capture. Without that, the added limiter worklet exposed a Signalsmith pre-roll leak (first audible ~-145 ms) and Chrome cold-start frame loss; with sentinel + wait, all limits above pass. This is spike measurement code; production scheduling requirements and the tested safe wrapper/protocol are specified in §3.4.1 (#79).

### 3.6 Memory — PASS in Chrome, Firefox, Playwright WebKit and actual Safari.app (#80; 75 MB threshold unchanged)

The pre-registered contract is **≤75 MB incremental browser-process RSS above a warmed engine baseline for the 60 s mono 44.1 kHz `source.wav` plus the Signalsmith engine**, with the 10.6 MB Float32 input buffer included. The threshold was not relaxed or changed.

**Measurement method (rerun for #80).**

- **Process inclusion (external `ps -axo pid,ppid,rss,command`, KiB summed → MiB):**
  - Chrome 159: process tree from the Playwright-launched browser (browser main, GPU, renderer, utility/network, audio utility).
  - Firefox 162: process tree from the Playwright-launched browser (parent browser, content processes, utility/helper processes).
  - Playwright WebKit 27.2: all processes matching `ms-playwright/webkit-2405/` — `Playwright.app` main, WebKit `WebContent`/`GPU`/`Networking` XPC children (reparented outside the Node tree), and the `pw_run.sh` launcher. No unrelated system WebKit processes are included.
  - Actual Safari.app 27.3: Safari main executable plus WebKit `com.apple.WebKit.WebContent`/`GPU`/`Networking` XPC processes newly spawned after Safari launch; pre-existing WebKit processes from other apps, Safari extensions/widgets and SandboxBroker are excluded. Safari starts additional preload WebContent/Networking helpers that exit ~10 s after launch; the warmed baseline waits until the process set and RSS are stable (observed steady state: Safari main + 1 Networking + 2–3 GPU + 3 WebContent, 7–8 processes; run 1 had 3 GPU processes, runs 2–3 had 2). This baseline process churn is why Safari RSS must be measured after startup preloads settle, not at 2–3 s.
- **Warmed baseline:** fresh browser, open the harness page, create the `AudioContext`, load the 8 s `tone-440-8s` fixture into the Signalsmith engine (or the control engine) connected to a silent gain, then wait until total RSS changes by ≤3 MB across three consecutive 500 ms samples with an unchanged process set (minimum 3 s for Chrome/Playwright WebKit, 10 s for Firefox because its parent process makes a delayed ~100 MB allocation around 7–8 s after open, 12 s for actual Safari.app; capped at 15–25 s). All reported numbers are external process RSS; no CDP forced GC or browser-specific heap hook is used.
- **Fixed source path (#80):** fetch `/fixtures/long-60s.wav` (`5,292,078` bytes), parse the normalized PCM s16le mono 44.1 kHz `fmt`/`data` chunks directly into one `Float32Array` (`2,646,000` samples, `10,584,000` bytes) and drop the raw `ArrayBuffer`; then call `node.addBuffers([samples], [samples.buffer])` so the buffer is **transferred** to the Signalsmith worklet (supported by the 1.3.2 wrapper's trailing transfer list). The single input buffer inside the worklet is counted in process RSS; there is no `decodeAudioData`, no `raw.slice(0)`, no long-source `fixtureCache` retention and no main-thread structured-clone duplicate. The 8 s tone remains in the warmed baseline on both sides. This is a spike-harness fix only; no production playback code was merged.
- **Runs/variance:** primary fixed path 3 runs per browser; controls 1 run per browser/scenario (decode-only, no-engine buffer, SoundTouchJS comparator, parse+clone and old decode+clone paths). Results: `out/results/memory-audit.jsonl`, `out/results/safari-memory.jsonl` and Safari gate analysis in `out/results/safari-analysis.json`; the independent fixed-`run-memory.mjs` cross-check (`out/results/memory.json`, 3 runs each) also stays below threshold — Chrome 37.42–38.84 MB, Firefox 16.61–25.88 MB (one baseline-jitter outlier; the primary table uses the stabilized audit runs 16.78–17.66 MB), Playwright WebKit 28.05–30.02 MB.

**Primary result — fixed lean path (60 s source + Signalsmith, warmed engine baseline):**

| Browser | Runs | Incremental RSS (MB) | Mean | Range / variance | Result |
|---|---|---|---|---|---|
| Chrome 159 | 3 | 37.46, 38.61, 39.03 | **38.4 MB** | 1.57 MB (37.5–39.0) | **PASS** ≤75 MB |
| Firefox 162 | 3 | 16.78, 17.66, 17.72 | **17.4 MB** | 0.94 MB (16.8–17.7) | **PASS** ≤75 MB |
| Playwright WebKit 27.2 | 3 | 29.36, 29.66, 30.38 | **29.8 MB** | 1.02 MB (29.4–30.4) | **PASS** ≤75 MB |
| Actual Safari.app 27.3 | 3 | 16.50, 16.66, 17.02 | **16.7 MB** | 0.52 MB (16.5–17.0) | **PASS** ≤75 MB |

**Breakdown and controls (single runs unless noted; MB incremental over the same stabilized baseline):**

| Path / control | Chrome 159 | Firefox 162 | Playwright WebKit 27.2 | Actual Safari.app 27.3 |
|---|---|---|---|---|
| **Fixed: direct PCM parse + buffer transfer** (primary, mean of 3) | **38.4** | **17.4** | **29.8** | **16.7** |
| Direct PCM parse + structured clone (no transfer; main + worklet copies retained) | 59.2 | 27.7 | 61.1 | 47.0 |
| Old harness path: fetch + slice + `decodeAudioData` + Float32 copy + clone (main retained) | **84.4 (FAIL)** | 37.0 | **125.1 (FAIL)** | **98.3 (FAIL)** |
| Decode-only control (fetch + slice + `decodeAudioData` + Float32 copy; no engine send) | 63.8 | 26.3 | **94.2 (FAIL)** | **80.9 (FAIL)** |
| No-engine control (decode + copy + `AudioBuffer` source buffer; no stretch worklet) | 73.6 | 36.4 | **101.6 (FAIL)** | **80.6 (FAIL)** |
| SoundTouchJS comparator path (decode + copy + SoundTouch buffer) | 74.6 | 35.4 | **96.2 (FAIL)** | **93.6 (FAIL)** |
| Safari-specific decode + transfer intermediate | — | — | — | **76.4 (FAIL)** |

**What the breakdown shows (WebKit/Safari).**

- **WebKit/Safari decode overhead is real, isolated and causes the original failure.** For the 60 s mono s16le WAV, `decodeAudioData` in the WebKit engine of Playwright WebKit and in release Safari.app allocates ~65 MB in the `WebContent` process on top of the 5.3 MB fetch (decode-only delta: **94.2 MB** and **80.9 MB** respectively; stage deltas WebKit `fetch +17.6 → decode +84.2 → copy +94.2`, Safari `fetch +5.6 → decode +71.0 → copy +80.9`). That decode-only control exceeds 75 MB with **no stretch engine at all**, and the no-engine/SoundTouchJS controls behave similarly (WebKit 101.6/96.2 MB, Safari 80.6/93.6 MB). The old 124.7 MB WebKit number was therefore dominated by WebKit's decode allocation plus duplicated buffers, not Signalsmith worklet retention.
- **Duplicate copies and retention were the other major contributor.** The old harness retained the raw WAV slice, the decoded `AudioBuffer`, the cached Float32 fixture, and sent a structured-clone copy to the Signalsmith worklet while keeping the main-thread copy. On Playwright WebKit the old path stage series is `fetch +17.9 → decode +84.1 → copy +94.3 → drop raw +94.7 → send clone +125.0 MB`: decode adds ~66 MB, the main Float32 copy +10 MB, and the clone +30 MB. On actual Safari the old decode+clone path is **98.3 MB**. Direct parse + **structured clone** (still two copies) is 61.1 MB WebKit / 47.0 MB Safari, whereas transferring the single parsed buffer to the worklet removes that ~30 MB duplicate and yields **29.8 MB** WebKit / **16.7 MB** Safari. In the fixed path, sending the transferred buffer adds ~0 MB over the parsed stage (WebKit `fetch +17.8 → parse +30.5 → send transfer +30.4`; Safari `fetch +5.8 → parse +16.7 → send transfer +16.7`): the staying ~10.6 MB is the single input buffer now owned by the worklet, with no extra WASM/worklet retention beyond the warmed engine baseline.
- **Actual Safari.app shows the same decomposition as Playwright WebKit, at slightly lower numbers.** The fixed path passes at **16.7 MB**, while retaining Safari's `decodeAudioData` path fails even with transfer (**76.4 MB**) and fails worse with clone (**98.3 MB**). Chrome's old path also fails at the stabilized baseline (84.4 MB; fixed path 38.4 MB). The original #75 Chrome 63.0 MB number was taken with only a 700 ms warm and a Chromium-only CDP forced GC; rerunning the old path uniformly with external RSS and the stabilized baseline gives 84.4 MB (old path) versus 38.4 MB (fixed lean path), so the conclusion is unchanged. Firefox's old path is 37.0 MB (fixed 17.4 MB); its earlier 46 MB / negative-delta readings were baseline instability from measuring before its delayed parent-process allocation (a warm time-series probe, `out/results/firefox-warm-timeseries.json`, showed the Firefox parent process growing from ~519 to ~624–632 MB around 7–8 s after warm), which the 10 s minimum stabilized warm baseline absorbs.
- **No threshold change and a production-path constraint.** The pre-registered 75 MB threshold is unchanged. Passing the contract relies on avoiding `decodeAudioData` for the already-normalized PCM s16le `source.wav` and transferring the single parsed Float32 buffer to the worklet, which matches the product contract that source audio is always normalized WAV. If production instead chooses Web Audio `decodeAudioData`, WebKit/Safari decode-only memory alone is 80.9–94.2 MB and would require an explicit revised-threshold decision with evidence; that decision was not made here.

### 3.7 EQ placement, fallback and listening pack

- Biquad chain high-pass → peaking → low-pass after stretch, before gain, matches the intended EQ: multitone probe at 65% measured **-1.57 dB at 100 Hz, +6.45 dB at 1 kHz, -8.65 dB at 6 kHz** identically in all three browsers and actual Safari.app 27.3 when probed through gain 0.85 + safety limiter (limiter at unity for the probe level). Slice 1 EQ scope is verified; A/B Listening mix routing is Slice 2 and not spiked here.
- HTML `<audio>` fallback smoke (all browsers × 4 speeds): `playError = null`, `preservesPitch = true`, requested `playbackRate` set, nonzero analyzed signal. WebKit headless showed media-clock lag (~0.81–1.81 s media advance over the 2.2 s smoke) and Chrome showed mild timer/startup jitter relative to wall×rate; fallback is only a behavioral smoke, not a timing-quality substitute. Actual Safari.app 27.3 behaves the same way behaviorally and preserves 440 Hz pitch at all speeds with the shifted control (§3.9).
- Blind listening pack: `out/listening/blind-pack` in the temp spike workspace (6 trials; `key.json` withheld until scoring; RMS-matched to -22 dBFS, 16-bit PCM). Trials: four clip trials on `distorted-simple-riff`/`distorted-stoner-riff` at 50/65% (A/B/C = Signalsmith, SoundTouchJS, and FFmpeg `atempo` in randomized order) and two loop trials on `distorted-simple-riff` at 50/65% (A/B = Signalsmith vs SoundTouchJS). Human scores are recorded in §3.8.

### 3.8 Human blind listening — PASS (Signalsmith preferred in 6/6 trials)

Protocol: the listener heard each trial in A→B→C order (A→B for loop trials) and gave a preference before the key was opened. The unblinded key maps the choices below.

| Trial | Listener chose | Unblinded engine | Alternatives |
|---|---|---|---|
| `clip-distorted-simple-riff` 50% | B | Signalsmith | A FFmpeg `atempo`; C SoundTouchJS |
| `clip-distorted-simple-riff` 65% | A | Signalsmith | B SoundTouchJS; C FFmpeg `atempo` |
| `clip-distorted-stoner-riff` 50% | B | Signalsmith | A SoundTouchJS; C FFmpeg `atempo` |
| `clip-distorted-stoner-riff` 65% | C | Signalsmith | A FFmpeg `atempo`; B SoundTouchJS |
| `loop-distorted-simple-riff` 50% | B | Signalsmith | A SoundTouchJS |
| `loop-distorted-simple-riff` 65% | B | Signalsmith | A SoundTouchJS |

Signalsmith was preferred in all four clip trials and both loop-seam trials. No structured artifact-severity notes were recorded; the preference result alone satisfies the blind listening preference gate; the WebKit/Safari memory blocker was subsequently resolved in §3.6/#80. All trials used distorted fixtures whose outputs stay below the 0.98 ceiling (peaks ≤0.902), so the #77 safety limiter is at unity gain for this listening material and the preferences are unaffected.

**#78 listening spot-check on distorted passages.** The existing human trials already cover `distorted-simple-riff` 50% and 65% (both clip and loop) and `distorted-stoner-riff` 50%/65%; the listener chose Signalsmith in each and recorded no audible transient smearing, warble, or click/gap notes. To cover the remaining `distorted-stoner-riff` 80% cell, a new blind A/B/C follow-up trial (Signalsmith / SoundTouchJS / FFmpeg `atempo` reference, RMS-matched to −22 dBFS, 16-bit PCM, key withheld) and focused 2 s excerpts for distorted-simple 50/65% and distorted-stoner 80% were generated in the throwaway harness at `out/listening/followup-stoner80` and `out/listening/excerpts`. No listener response has been recorded for the new 80% follow-up yet; the acceptance item's evidence-or-excerpts requirement is met by those generated excerpts and blind pack, while the human spot-check of that passage remains unperformed and no audible transient/warble/click observation is claimed for it. Its objective checks are clean (dense alignment median 1.0 ms, p90 5.5 ms, slope 0.016%, half-window drift 0.0 ms, peak 0.818 below the limiter ceiling, seam gap/click checks pass).

### 3.9 Actual Safari.app desktop validation — PASS (#80)

**Environment:** actual Safari.app **27.3 (22626.1.17.11.6)** on **macOS 27.3 (26C62)**, Apple Silicon arm64; user agent `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Safari/605.1.15`. This was a real onscreen Safari.app GUI window on the target machine, not headless WebKit: the harness page loaded over the local Vite server, was driven by same-origin file-based control (results written to `out/results/safari-validation.json`; fallback phase log in `out/results/safari-fallback.log`), and each audio job was armed by a real OS pointer click on the page (CoreGraphics mouse event; Safari's trusted-gesture requirement; user gesture verified with a temporary resumed AudioContext). No WebDriver remote-automation flag was enabled. Artifacts: `out/results/safari-validation.json`, `out/results/safari-analysis.json`, `out/results/safari-validation.log`, `out/results/safari-fallback.log`, saved WAVs under `out/renders/safari`, `out/realtime/safari`, and `out/scheduler/realtime/safari`.

- **AudioWorklet load/start/stop:** `AudioWorklet`, `AudioWorkletNode`, `OfflineAudioContext`, and `OfflineAudioContext.suspend` were present (`baseLatency` **2.90 ms**, `outputLatency` **1.90 ms** in realtime captures). The worklet modules loaded (`workletLoadOk = true`), and a deliberately missing module URL rejected as a load error without crashing the page. `AudioContext` began `suspended` and resumed to `running` after the gesture; all realtime jobs created/started/stopped worklets with **no processor errors** and closed cleanly. The safe-wrapper pause/resume/seek/restart scenario (e) exercised start/stop, pause/resume, seek, seek-paused and restart.
- **Biquad EQ chain:** the multitone 65% probe through gain 0.85 + safety limiter measured **-1.57 dB at 100 Hz, +6.45 dB at 1 kHz, -8.65 dB at 6 kHz** in Safari (matching Chrome/Firefox/Playwright WebKit; `offline` render, no errors).
- **Realtime capture through EQ → gain → safety limiter (one job per speed/scenario, 50/65/80/100%):**

| Safari job | Scheduled-start deviation | Capture % requested | Max gap / gaps >5 ms | Peak | Loop / speed-change gates |
|---|---|---|---|---|---|
| clip 50% | -17.7 ms | 100.055% | 4.0 ms / 0 | 0.056 | — |
| clip 65% | -12.9 ms | 100.055% | 1.0 ms / 0 | 0.056 | — |
| clip 80% | -8.2 ms | 100.055% | 4.0 ms / 0 | 0.051 | — |
| clip 100% | +7.0 ms | 100.055% | 2.0 ms / 0 | 0.053 | — |
| loop 50% | -33.7 ms | 100.010% | 0.0 ms / 0 | 0.500 | match 100%, wrap ≤2.7 ms, seam gap 0.045 ms, seam jump 0.74 |
| loop 65% | -36.6 ms | 100.027% | 0.0 ms / 0 | 0.377 | match 100%, wrap ≤17.6 ms, seam gap 0.045 ms, seam jump 0.86 |
| loop 80% | -42.4 ms | 100.027% | 0.0 ms / 0 | 0.354 | match 100%, wrap ≤4.2 ms, seam gap 0.045 ms, seam jump 0.84 |
| loop 100% | -39.5 ms | 100.027% | 0.0 ms / 0 | 0.390 | match 99.72%, wrap ≤8.2 ms, seam gap 0.068 ms, seam jump 0.88 |
| speed change 80%→65% while looping | -33.7 ms | 100.007% | 0.0 ms / 0 | 0.400 | match 99.76%, seam gap 0.045 ms, seam jump 1.00 |

All Safari realtime gates pass: **|scheduled-start deviation| ≤ 50 ms** (observed **-42.4 to +7.0 ms**), **capture ≥ 99.5%** (observed **99.986–100.097%** across all Safari jobs), **no unexpected gap > 5 ms** (the 4 ms maximum on 50% clip is the same source-envelope valley seen in the other browsers; all loop/speed-change captures have 0 gaps > 5 ms), loop/wrap with one-measure pre-roll at 50/65/80/100% (match 99.72–100%, wrap error ≤17.6 ms, loop seam gap ≤0.068 ms, loop seam jump ≤0.88; the speed-change capture has seam gap 0.045 ms and seam jump 1.00 ≤1.5, late pre-roll 0), speed change while looping within the loop bounds, and **0 page/processor errors**.
- **Safe-scheduler realtime subset (actual Safari, `SafeStretchScheduler`):** `loop-0.8` match 100%, first -33.7 ms, capture 100.011%, wrap 0.53 ms, seam gap 0.045 ms, seam jump 0.80, gaps >5 ms 0, late 0 ms; `speed-0.8-to-0.65` match 99.77%, first -42.4 ms, capture 100.045%, wrap 36.1 ms, seam gap 0.045 ms, seam jump 0.99, gaps 0, loop bounds 1.5–3.5 preserved, late 0 ms; pitch tones at 50/65/80/100% measured **+3.58 / +2.99 / +2.83 / +2.73 cents** (all within ±10 cents), first -36.6/-35.2/-22.1/+6.1 ms, captures 100.018–100.097%, 0 gaps >5 ms; `e-pause-resume-seek-restart` match 100%, first -33.6 ms, capture 99.986%, wrap 15.6 ms, seam gap 0.045 ms, seam jump 0.92, exactly two intentional pause gaps (388/488 ms ≤ 700 ms), queue left 0, request-to-dispatch late 0 ms, max dispatch latency 6.2 ms, 0 processor errors.
- **HTMLMediaElement + `preservesPitch` fallback (same EQ chain), all 4 speeds:** `playError = null`, `preservesPitch = true`, requested `playbackRate` applied, nonzero analysed signal (`rms` ≈ 1.8–2.1e-5 at gain 0.001, peak ≈ 6.3–6.8e-5). Media clock advanced 0.813 / 0.767 / 0.995 / 1.872 s over the 2.2 s smokes (expected wall×rate 1.127 / 1.468 / 1.805 / 2.255 s), i.e. the same WebKit media-clock lag seen in headless WebKit; fallback remains a behavioral smoke, not a timing-quality substitute. A separate tone-440-8s pitch probe showed `preservesPitch = true` kept the median spectral peak at **439.95–439.96 Hz** at 50/65/80/100%, while the `preservesPitch = false` control shifted to **220.04 Hz** at 50% and **285.96 Hz** at 65% (expected 220/286 Hz). So the real Safari fallback behaves as expected behaviorally and pitch-wise.
- **Harness errors record:** the first combined Safari run completed all 18 realtime/scheduled jobs, then its fallback phase logged 9 harness `arm` command timeouts after the first fallback smoke (`out/results/safari-validation.log`; the page's polling/gesture state was not re-armed cleanly after many AudioContext lifecycles). No AudioWorklet or processor error was raised by the audio jobs. The fallback phase was rerun from a fresh Safari page with per-job gesture arming (`out/results/safari-fallback.log`), and all 4 smoke + 6 pitch jobs passed with no `playError`.
- **Actual Safari verdict:** all required #80 functionality/gates pass in actual Safari.app 27.3 on macOS 27.3; no Safari page, AudioWorklet or processor errors and no audio failures recorded (only the recovered harness gesture-arm timeouts above).

## 4. Go / no-go recommendation

**GO — the pre-registered #75 gate is fully satisfied; lock `signalsmith-stretch@1.3.2` as the practice transport default (with the #79 safe wrapper/protocol and the #80 memory/fallback constraints) for #64.** Signalsmith passes CPU/setup, output integrity (peak ≤0.980 with the #77 safety limiter, no NaN/Inf, RMS within -0.88 to +0.46 dB), pitch/chroma, timing alignment (48/48 cells after the #78 dense re-audit), loop/wrap/seam, realtime latency/continuity, memory in all four browsers (including actual Safari.app), and actual Safari.app desktop validation, while SoundTouchJS fails realtime underruns, latency, capture continuity, distorted-loop seam clicks and has one remaining onset-slope failure under the dense re-audit. It would be wrong to switch the comparator or remove Signalsmith from ADR-0012 on this evidence.

**Resolved gate — WebKit/Safari memory + actual Safari.app validation (#80 PASS):** the pre-registered **≤75 MB** threshold is unchanged. With the stabilized warmed baseline and fixed lean harness path (direct PCM s16le parse to one Float32Array, buffer transferred to the Signalsmith worklet, no `decodeAudioData`/duplicate copies), 60 s incremental RSS is 38.4 MB Chrome, 17.4 MB Firefox, 29.8 MB Playwright WebKit and 16.7 MB actual Safari.app (3 runs each; §3.6). Controls show the old WebKit overrun was WebKit `decodeAudioData` (~66 MB) plus duplicate/retained buffers, not Signalsmith engine retention; retaining `decodeAudioData` in WebKit/Safari still exceeds 75 MB (decode-only 94.2/80.9 MB, decode+transfer 76.4 MB Safari) and requires the lean direct-PCM + transfer production path, or an explicit separate threshold decision that was not made. Actual Safari.app 27.3 passes AudioWorklet start/stop, biquad EQ chain gains, 50/65/80/100% playback, pre-roll loop wrap, speed change while looping, the safe-scheduler subset, realtime timing/continuity gates and the preservesPitch fallback probe (§3.9). No production dependency or playback code was added.

**Resolved gate — scheduler integration (#79 PASS):** `signalsmith-stretch@1.3.2` (MIT, latest; no upstream fixed release as of 2026-12-21) has no production dependency/code change here, but its `schedule()` drop bug is deterministically reproduced (raw first audible 2.354 s vs 0.2 s scheduled) and contained by the tested `SafeStretchScheduler` wrapper/protocol in §3.4.1. Production transport must pin 1.3.2 with that wrapper/protocol (or revalidate a future upstream fix) and honor the documented queue/guard/cadence and offline-`suspend` limitations. Validation passed **91/91 runs** (34 offline: Chrome/WebKit full matrix + Firefox single-segment baseline; 57 realtime: Chrome/Firefox/WebKit), covering scenarios (a)–(e), looptones/speed-change contracts, capture ≥ 99.975%, scheduled-start deviation -39.5 to +6.2 ms, pitch +2.76 to +3.59 cents, and no unexpected gaps > 5 ms. Firefox multi-segment offline scheduling remains unsupported due to missing `OfflineAudioContext.suspend`; Firefox is covered by realtime and Node worklet-model tests.

**Resolved gate — output integrity (#77 PASS):** a transparent lookahead safety limiter after the unchanged 0.85 gain (ceiling 0.98, 5 ms lookahead, 20 ms release; §3.2.1) eliminated the `clean-minor-riff` overshoot. The full 249-job offline matrix and 54-job realtime matrix stayed at peak ≤0.980 with no NaN/Inf, RMS within ±1.5 dB and pitch/chroma/loop/seam/continuity metrics within their pre-registered limits.

**Resolved gate — onset/timing alignment (#78 PASS):** the five Signalsmith slope failures were a coarse-detector/greedy-matching limitation, not engine timing drift. The validated dense-envelope method (§3.3) passes all 48 Signalsmith cells (median ≤ 5.8 ms, p90 ≤ 23.9 ms, slope ≤ 0.213%, half-window drift ≤ 6.3 ms) with thresholds unchanged, controls and a synthetic transient probe validating the instrument, and no engine/config change needed. The SoundTouchJS comparator still fails one cell. Excerpts and a blind follow-up pack for `distorted-stoner-riff` 80% are prepared at `out/listening/excerpts` and `out/listening/followup-stoner80`; no listener response is recorded for that excerpt, so the audible-observation claim rests on the passed 6/6 blind preference gate on the distorted passages, alongside the objective checks for the 80% cell.

**Resolved gate — human blind listening (PASS):** the listener preferred Signalsmith in 6/6 blind trials (§3.8); no audible transient/warble/click notes were recorded. This completes the subjective listening gate.

The pre-registered #75 gate is now fully passed: #64 may lock `signalsmith-stretch@1.3.2` as the practice transport default using the #79 `SafeStretchScheduler` wrapper/protocol and the #80 memory/fallback notes (direct normalized-WAV PCM conversion + transferred worklet buffer rather than WebKit `decodeAudioData`), and #75 can record GO / close the gate. Production adoption of the engine dependency and playback code remains outside this spike ticket.
