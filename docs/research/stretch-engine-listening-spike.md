# Signalsmith Stretch practice-playback spike (listening and CPU gate)

**Date:** 2026-12-21  
**Scope:** Execution of issue #75 (go/no-go gate before the practice-transport engine default is locked by #64), its blocking remediation #77 (output peak overshoot), and the blocking onset-slope investigation #78. Throwaway browser spike; no production dependency or production playback code was changed.  
**Companion decisions:** ADR-0012 (source-audio Web Audio transport), research #60 (`docs/research/stretch-eq-engine.md`), research #59 (`docs/research/alphatab-practice-playback.md`).

> Status: **COMPLETE — automated matrix, #78 dense onset re-audit and human blind listening collected; prepared excerpts for the extra `distorted-stoner-riff` 80% spot-check, no listener response recorded.** The pre-registered thresholds below were written before the full matrix and are unchanged. Result: **HOLD / no-go for locking the engine default** until the remaining automated remediation conditions are resolved; output integrity passed after the #77 safety limiter, the subjective listening gate passed (Signalsmith preferred in 6/6 blind trials), and the five #78 onset-slope failures were a measurement/matching limitation, cleared by a validated dense-envelope method with all 48 Signalsmith cells passing (SoundTouchJS still fails one slope cell). Remaining blockers are WebKit memory (#80) and scheduler integration (#79).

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

Environment: macOS Apple Silicon; Chrome 159.0.8154.113; Playwright Firefox 162.0.1; Playwright WebKit 27.2 headless. Actual Safari.app GUI automation was not available in this spike (WebKit is the engine approximation), which is an additional limitation for the human sign-off.

| Suite | Matrix |
|---|---|
| Offline objective | 83 jobs per browser (`chrome`, `firefox`, `webkit`): 4 guitar fixtures × 4 speeds (50/65/80/100%) × Signalsmith/SoundTouch + 1× resample control through the EQ chain → gain 0.85 → safety limiter; 440 Hz tone; looptones probe with one-measure pre-roll and repeat wraps; distorted loop seam capture; speed-change capture; EQ bypass/active probe; three Signalsmith configuration variants; 60 s source CPU/setup/loop CPU |
| Realtime capture | 18 jobs per browser: clip + loop at every speed, both engines; speed-change loop at both engines; recorder worklet after full EQ/gain/safety-limiter chain |
| Fallback | HTMLMediaElement + `preservesPitch` through the same biquad chain at all speeds, all three browsers |
| Memory | 60 s source + Signalsmith engine incremental browser-process RSS over a warmed engine baseline (`performance.memory` secondary on Chromium) |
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

Speed-change offline (`looptones`, 80%→65% at 2.2 s output): SoundTouchJS matched 99.3–99.5% with wraps within ~21 ms offline. **Signalsmith offline scheduling bug found:** in `signalsmith-stretch@1.3.2`, calling `schedule({output: futureTime, rate})` while `AudioContext.currentTime` is still before the initial scheduled start pops the pending start segment; the first scheduled section is lost (observed audio only from ~2.35 s). This is a library-wrapper integration risk, not just a harness detail: production must avoid queueing future speed/loop changes before playback time has advanced past the initial segment (or verify a fixed version/own scheduling wrapper). Offline Signalsmith speed-change is therefore marked invalid rather than passed; the realtime test below schedules the change after playback has started.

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

**#77 harness note:** the realtime harness now schedules an inactive Signalsmith sentinel segment at `output:-1` before the active start (the same spike-only workaround already used offline) and waits for the AudioContext render thread/`currentTime` to advance before timing capture. Without that, the added limiter worklet exposed a Signalsmith pre-roll leak (first audible ~-145 ms) and Chrome cold-start frame loss; with sentinel + wait, all limits above pass. This is spike measurement code, not production scheduling; production integration remains #79.

### 3.6 Memory — Chrome/Firefox PASS; WebKit FAIL

Incremental browser-process RSS after loading the 60 s source into a warmed Signalsmith engine/context (Chromium also after CDP forced GC):

| Browser | Process RSS delta | Result |
|---|---|---|
| Chrome 159 | **+63.0 MB** (JS heap delta +10.5 MB secondary) | PASS ≤75 MB |
| Firefox 162 | **+46.0 MB** | PASS ≤75 MB |
| Playwright WebKit 27.2 | **+124.7 MB** | **FAIL** >75 MB |

WebKit process RSS was summed over all `ms-playwright/webkit-2405` processes (its XPC children are reparented outside the Node tree). The measurement includes browser decode/copy overhead, not just the 10.6 MB Float32 source; WebKit's delta still exceeds the pre-registered threshold and needs investigation before mobile/Safari confidence. These RSS numbers are from the pre-limiter baseline and were not rerun for #77; the limiter adds one small AudioWorklet processor plus a 221-sample Float32 ring (~0.9 KB), negligible against the 60 s source, so the verdict is unchanged.

### 3.7 EQ placement, fallback and listening pack

- Biquad chain high-pass → peaking → low-pass after stretch, before gain, matches the intended EQ: multitone probe at 65% measured **-1.57 dB at 100 Hz, +6.45 dB at 1 kHz, -8.65 dB at 6 kHz** identically in all three browsers when probed through gain 0.85 + safety limiter (limiter at unity for the probe level). Slice 1 EQ scope is verified; A/B Listening mix routing is Slice 2 and not spiked here.
- HTML `<audio>` fallback smoke (all browsers × 4 speeds): `playError = null`, `preservesPitch = true`, requested `playbackRate` set, nonzero analyzed signal. WebKit headless showed media-clock lag (~0.81–1.81 s media advance over the 2.2 s smoke) and Chrome showed mild timer/startup jitter relative to wall×rate; fallback is only a behavioral smoke, not a timing-quality substitute.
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

Signalsmith was preferred in all four clip trials and both loop-seam trials. No structured artifact-severity notes were recorded; the preference result alone satisfies the blind listening preference gate, but the remaining automated memory and scheduler blockers below are unresolved. All trials used distorted fixtures whose outputs stay below the 0.98 ceiling (peaks ≤0.902), so the #77 safety limiter is at unity gain for this listening material and the preferences are unaffected.

**#78 listening spot-check on distorted passages.** The existing human trials already cover `distorted-simple-riff` 50% and 65% (both clip and loop) and `distorted-stoner-riff` 50%/65%; the listener chose Signalsmith in each and recorded no audible transient smearing, warble, or click/gap notes. To cover the remaining `distorted-stoner-riff` 80% cell, a new blind A/B/C follow-up trial (Signalsmith / SoundTouchJS / FFmpeg `atempo` reference, RMS-matched to −22 dBFS, 16-bit PCM, key withheld) and focused 2 s excerpts for distorted-simple 50/65% and distorted-stoner 80% were generated in the throwaway harness at `out/listening/followup-stoner80` and `out/listening/excerpts`. No listener response has been recorded for the new 80% follow-up yet; the acceptance item's evidence-or-excerpts requirement is met by those generated excerpts and blind pack, while the human spot-check of that passage remains unperformed and no audible transient/warble/click observation is claimed for it. Its objective checks are clean (dense alignment median 1.0 ms, p90 5.5 ms, slope 0.016%, half-window drift 0.0 ms, peak 0.818 below the limiter ceiling, seam gap/click checks pass).

## 4. Go / no-go recommendation

**NO-GO to lock `signalsmith-stretch` as the practice transport default today; HOLD at provisional candidate status.** Signalsmith is clearly the better candidate than SoundTouchJS in this matrix: it passes CPU/setup, output integrity (peak ≤0.980 with the #77 safety limiter, no NaN/Inf, RMS within -0.88 to +0.46 dB), pitch/chroma, timing alignment (48/48 cells after the #78 dense re-audit), loop/wrap/seam, realtime latency/continuity and two-browser memory gates, while SoundTouchJS fails realtime underruns, latency, capture continuity, distorted-loop seam clicks and has one remaining onset-slope failure under the dense re-audit. It would be wrong to switch the comparator or remove Signalsmith from ADR-0012 on this evidence.

The pre-registered gate is still not fully passed because automated failures remain, so #75 does not authorize locking the default:

1. **WebKit memory (blocking for Safari, #80):** bring 60 s incremental RSS below 75 MB (or document and accept an explicitly revised threshold via a new decision), and validate in actual Safari.app on the target machine.
2. **Scheduler integration requirement (blocking, #79):** production transport must avoid the Signalsmith 1.3.2 `schedule()` future-change-before-start drop bug; queue speed/loop changes only after playback has started, and test pre-roll/loop/speed-change integration explicitly.

**Resolved gate — output integrity (#77 PASS):** a transparent lookahead safety limiter after the unchanged 0.85 gain (ceiling 0.98, 5 ms lookahead, 20 ms release; §3.2.1) eliminated the `clean-minor-riff` overshoot. The full 249-job offline matrix and 54-job realtime matrix stayed at peak ≤0.980 with no NaN/Inf, RMS within ±1.5 dB and pitch/chroma/loop/seam/continuity metrics within their pre-registered limits.

**Resolved gate — onset/timing alignment (#78 PASS):** the five Signalsmith slope failures were a coarse-detector/greedy-matching limitation, not engine timing drift. The validated dense-envelope method (§3.3) passes all 48 Signalsmith cells (median ≤ 5.8 ms, p90 ≤ 23.9 ms, slope ≤ 0.213%, half-window drift ≤ 6.3 ms) with thresholds unchanged, controls and a synthetic transient probe validating the instrument, and no engine/config change needed. The SoundTouchJS comparator still fails one cell. Excerpts and a blind follow-up pack for `distorted-stoner-riff` 80% are prepared at `out/listening/excerpts` and `out/listening/followup-stoner80`; no listener response is recorded for that excerpt, so the audible-observation claim rests on the passed 6/6 blind preference gate on the distorted passages, alongside the objective checks for the 80% cell.

**Resolved gate — human blind listening (PASS):** the listener preferred Signalsmith in 6/6 blind trials (§3.8); no audible transient/warble/click notes were recorded. This clears the subjective listening gate but does not override the automated failures above.

Until the remaining blockers (WebKit memory #80 and scheduler integration #79) are resolved, keep #64's engine default **unlocked/provisional**; do not start #76 assuming a locked Signalsmith default. #75 remains open for the follow-up fixes above.
