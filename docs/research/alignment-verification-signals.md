# Research: beat alignment, drift, and non-alarmist verification signals

Ticket: [#61](https://github.com/maniac23/rifftrace/issues/61) · Date: 2026-12-21 · Baseline: `main` at `658612a`
Scope: research only; no production implementation code and no existing files changed.

Method: primary-source review of beat tracking, onset detection, audio-to-score synchronization and confidence calibration, plus throwaway probes against the bundled/local guitar fixtures (`backend/tests/fixtures/guitar/`) and synthetic clean/distorted/step-tempo/rubato/missing/extra-attack examples. Probe scripts lived in the session temp directory and were not committed; fixture audio and manifests were read-only. Quantitative probe results are labeled **fixture probe** or **synthetic probe** below and are directional evidence, not validation on real users.

## Decision summary

| Area | Recommendation for the pivot |
| --- | --- |
| Stored alignment model | Store a **piecewise monotonic anchor map**: sorted anchors `(scoreBeat → audioSeconds)`, with manual anchors as authoritative. Start with **one manual Sync Anchor + offset/global tempo-scale nudge** (equivalent to two anchors), and allow optional per-bar/beat anchors for local tempo changes. Interpolate linearly inside the anchor span and extrapolate with the nearest segment slope outside. Do not store a DTW path as the timeline. |
| Auto beat grid / tap / phase | Treat auto BPM/beat tracking as an **anchor proposer and phase suggestion**, never as the source of truth. Existing `librosa.beat.beat_track` output is a good coarse seed on steady excerpts but can lock to half/double tempo or fail under rubato (fixture/synthetic probes below). Show the proposed grid; let the user tap/phase-nudge and add anchors. |
| Drift handling | Distinguish **alignment error** (slow tempo mismatch absorbed by anchors/tempo scale) from **local residual drift** (per-bar timing deviation left after alignment). Use robust per-bar signed/median residual over onset groups, require sustained direction and enough matched attacks, and report uncertainty from anchor spacing. Use local tempo (PLP/tempogram) or banded chroma+onset DTW only as an **offline suggestion/reconciliation** pass, not per-keystroke computation. |
| First-pass telemetry | Implement three evidence-backed bar findings using cached **onset strength/peaks + RMS envelope**: *Drift*, *Missing Attack*, *Extra Attack*. Make chroma optional/later for evidence/confidence and pitch-mismatch context. Compute every score **onset group** (chord/strum counted once), not every note. |
| Tolerances | Use a **context-scaled tolerance**, not one global millisecond constant: combine alignment uncertainty with a base tolerance, cap below half the fastest expected local subdivision (practice grids include 16ths) and floor ~35 ms. Literature uses ±25/50/70 ms evaluation windows depending on task and labeling; repo note matching already uses ±50 ms and onset refinement ±40 ms. |
| Thresholds and confidence | Normalize onset/RMS evidence against the **local bar baseline** plus an absolute floor; never flag on raw peak counts alone. Store confidence as low/medium/high **derived from evidence** (not a calibrated probability until calibrated on labeled data). Extra Attack needs stricter evidence than Missing Attack because distortion/tails create many spurious peaks. |
| Non-alarmist behavior | Findings are “worth a listen” corroboration, not verdicts. Surface only high-confidence findings by default, rank limited bars per phrase, show the evidence (time, direction, strength, tolerance), allow dismiss/confirm feedback, and use neutral copy (“Timing sits ~120 ms early”, “No clear attack detected here — may be legato, muted, or skipped”). No alarms, no red “wrong note” language, no pretending infallibility. |
| Cost / placement | Compute and cache mono features (onset envelope, onset peaks, RMS; optional chroma) once per audio import, or lazily on first verification request, in a worker. On anchor edits, only remap score↔audio and recompute local stats from cached arrays (milliseconds per bar). Avoid full-rate DTW on every change: in `librosa 0.11.0` a 60 s DTW at hop 512 allocates a ~535–626 MB cost/backtrack matrix and took ~0.4–0.5 s in our probe; coarse hop 2048 uses ~33–39 MB and ~33 ms. |

---

## 1. Current repo context and constraints

- **Existing tempo path:** `backend/app/services/tempo.py:30-47` loads mono 44.1 kHz audio and calls `librosa.beat.beat_track` with defaults, returning rounded BPM and a consistency score derived from the coefficient of variation of detected beat intervals. Beat phase and beat times are not persisted or used downstream.
- **Existing onset path:** `backend/app/services/transcription.py:110-166` bandpasses/HPSS-separates audio and calls `librosa.onset.onset_strength`/`onset_detect` on the percussive component at the model rate. Pipeline config has 60–5000 Hz bandpass, 40 ms onset refinement, 75 ms harmonic window, 30 ms strum/onset grouping (`backend/app/services/analysis_pipeline.py:1-103`).
- **Runtime:** Python 3.11, `librosa 0.11.0`, `scipy 1.15.3`, `numpy 1.26.4` are already present. New heavy dependencies are unnecessary for first pass.
- **Sync behavior contract today:** transport maps alphaTab synth master clock to wavesurfer slave at 1× with drift correction around 80 ms (`docs/product-spec.md:80,135`). The practice pivot adds an explicit score↔audio map rather than only slave-clock correction.
- **Fixture corpus:** 4 bundled CC0 clips (2 clean, 2 distorted; 4–5 s), 2 local clips (~7 s), and 12 EGSet12 first-8s excerpts. Ground truth in manifests is event-level note timing, not a beat/bar-level performance alignment map; the fixture README already calls the set a regression signal, not an SLA.

## 2. Alignment models compared

### 2.1 Single manual Sync Anchor + offset/global tempo scale

Model: affine map `t_audio = offset + scale * t_score` (or anchor `(s0, a0)` plus tempo ratio `scale = detected_or_tapped_bpm / score_bpm`; offset nudge and tempo-scale nudge just update these two parameters). It is simple, invertible, cheap to evaluate, and matches a DAW-style “anchor + tempo scale” mental model.

Strengths:
- Handles arbitrary intro/lead-in silence, count-in, or a constant gap cleanly once the anchor is placed.
- Handles a small constant tempo mismatch over a short excerpt (a few percent) and partial takes/endings that stay on one constant tempo.
- Predictable, explainable, and exposes only two knobs for a user to nudge.

Limits:
- Cannot follow tempo changes, phrase rubato, or a performance that accelerates/ritards across sections. Error grows with distance from the anchor and is proportional to tempo error: at 120 BPM a 2% tempo error accumulates ~20 ms per second (~0.3 s over a 16 s passage).
- `Ellis 2007` explicitly notes that the fixed-target-tempo DP formulation is its main limitation: it tracks tempo changes only within roughly **±10%** of the target and has no notion of slowly varying tempo; abrupt tempo changes are not accommodated (paper §5.1). Librosa's `beat_track` follows that model with `start_bpm`, `tightness`, `trim`, and optional time-varying `bpm` argument; it is still a global-tempo prior by default.
- Auto BPM can pick the wrong metrical level (half/double). Fixture probe examples: `egset12-11` reported 44.6 BPM (median event IOI 1365 ms), `egset12-08` 49.2 BPM, `egset12-10` 184.6 BPM; local clips were more stable (114.8 and 103.4 BPM).
- **Synthetic probe** (8 bars of 8th notes, 1.5 s intro, distorted synth, ±8 ms jitter): a single affine map fit from endpoints had 4.4 ms MAE on steady tempo, but **160.7 ms MAE / 288.4 ms p90** on a two-section tempo step (116→126 BPM), and 66.3 ms MAE / 137.7 ms p90 on alternating bar rubato (+7–11% bar durations). Even an oracle least-squares affine fit left 81.9 ms MAE on the tempo step and 45.5 ms MAE on rubato.

### 2.2 Multi-anchor / piecewise monotonic warp

Model: ordered anchors `[(scoreBeat_i, audioSeconds_i)]` with strictly increasing score and non-decreasing audio times. Between anchors use piecewise linear interpolation; outside the first/last anchor extrapolate using the adjacent segment slope (or hold constant slope to avoid wild extrapolation). A global offset/tempo-scale nudge is just a parametric transform applied to all anchors; a local drag adds/moves one anchor.

Why this is the right primitive:
- It is still monotonic and interpretable, matches the formal definition of a score-to-performance alignment as a monotonic function `τ: [0,S) → [0,T)` (Rethinking Evaluation Methodology for Audio-to-Score Alignment, arXiv:2009.14374, Def. 2.1), and naturally represents intros (first anchor late), partial takes (anchors only over performed range), endings/rallentando (extra anchors), and local tempo changes.
- It degrades gracefully: no anchors in a region → linear segment with known slope; one manual anchor → affine; anchors every few bars → local tempo tracking controlled by the user.
- **Synthetic probe:** bar-start anchors (linear interpolation) gave **4.8 ms MAE / 9.7 ms p90** on steady, tempo-step, and alternating-rubato examples (anchors placed at bar starts; this is the oracle-anchor upper bound, illustrating model capacity not automatic anchor detection). Anchors every 2 bars were enough for steady and tempo-step (4.7 ms MAE) but **not** alternating bar rubato (74.5 ms MAE), showing anchor granularity must match how fast tempo changes. A practical UI can start with anchors every 4–8 bars and let the user add one where drift appears.

Storage/interaction recommendation:
- Store anchors as score position in **beats** (fractional) plus **audio seconds**, with `source: manual | auto_suggested`, optional `confidence`, and an anchor schema/version. Derive score seconds from the project's tempo/time-signature map (or from imported tab beat positions) so changing notation tempo does not silently corrupt audio anchors.
- Make manual anchors authoritative. Auto beat/grid proposals insert `auto_suggested` anchors that can be accepted or cleared; never overwrite manual anchors silently.
- Editing behavior: dragging an anchor moves its audio time; offset nudge shifts all anchor audio times; tempo-scale nudge scales audio times around a chosen origin anchor; “add anchor here” inserts at the nearest bar/beat; delete removes it. Enforce monotonicity on commit and show the resulting local tempo (BPM) between anchors.

### 2.3 Local tempo / beat tracking / phase

- `Ellis 2007` DP beat tracker optimizes onset strength plus log-ratio tempo consistency; `librosa.beat.beat_track` implements it. It is strong on steady pulse, but its default global tempo prior and `tightness=100` resist slow tempo changes; the paper's own sensitivity test only claims ~±10% tempo-change tracking.
- Local pulse representations address varying tempo: `Grosche & Müller 2011` introduce Predominant Local Pulse (PLP), which finds a local sinusoidal kernel per time position and overlap-adds it; the authors state it reveals local pulse even with continuous tempo changes and gives a kind of confidence in periodicity. `librosa.beat.plp` exposes this (documented as using a local max tempogram/phase prediction and optional tempo prior), and its local maxima can be beat estimates. This is a better **suggestion** source than a single global BPM, but still needs user confirmation and phase/bar alignment.
- Fixture probe of global beat tracking (librosa defaults, 44.1 kHz, hop 512) on the existing 18 clips:
  - Bundled 4 clips: median per-beat residual std **84.2 ms**; mean default onset-peak recall of manifest events at ±50 ms **0.84**; mean extra peaks **12.2** per 4–5 s clip.
  - Local 2 clips: median beat residual std **116.2 ms**; onset recall **1.00**, extra peaks **0.0** with default `onset_detect`.
  - EGSet12 12 clips: median beat residual std **43.2 ms**; recall **0.97**, extra peaks **12.7**; BPM estimates ranged from 44.6 to 184.6 (metrical-level ambiguity).
  - A local 2 s autocorrelation tempogram (`librosa.feature.tempo(..., aggregate=None, ac_size=2.0)`) had 0.13–0.39 coefficient of variation across clips and often p10/p90 intervals spanning ~100 BPM, so short-window tempo estimates are noisy; they should not drive automatic drift verdicts without smoothing/anchor confirmation.
- **Recommendation:** auto phase/tap nudge proposes a beat grid at the chosen metrical level; user tap or bar-phase nudge sets the anchor grid. Use local tempo/PLP or a small set of detected beat candidates to propose additional anchors on request, then let the user accept them.

### 2.4 Banded DTW / chroma+onset synchronization

What the primary sources support:
- Audio synchronization commonly builds a cost matrix from features and finds a minimum-cost monotonic warping path by DTW (`Ewert, Müller & Grosche 2009`, §3). Chroma features capture harmonic flow robustly but are temporally coarse; chroma-onset / DLNCO features add onset timing accuracy. On their RWC test with distorted MIDI (±30% random segment stretch), Chroma-only mean onset error was 44 ms on piano and 79 ms on strings/orchestra; Chroma+DLNCO was 19 ms on piano and 82 ms on strings, while DLNCO alone degraded to 269 ms on a string quartet lacking clear attacks. Takeaway: **combine robust harmonic features with onset features**; onset features alone are brittle where attacks are soft/smeared, and chroma alone is too coarse for tight timing.
- DTW global band constraints (Sakoe–Chiba band) restrict the path to a diagonal band around the main diagonal, speeding computation and preventing pathological paths, but can exclude the true path if the band is too narrow (`FMP Notebook C3S2 DTW variants`, citing Müller FMP 2015 §3.2.2; Sakoe & Chiba 1978). `librosa.sequence.dtw` exposes `global_constraints`, `band_rad`, `subseq`, step-size constraints and local weights; step sizes `[[1,1],[1,2],[2,1]]` bound local slope to 1/2–2.
- **Synthetic probe** (reference “tab synth” clean audio vs distorted performance audio, `chroma_cens`, hop 512, band_rad 0.1, step sizes `[[1,1],[1,2],[2,1]]`, weights all 1/2):
  - steady: **17.8 ms MAE / 36.6 ms p90**;
  - tempo step: **20.9 ms MAE / 40.6 ms p90**;
  - alternating bar rubato: **18.9 ms MAE / 40.2 ms p90**;
  - runtime in that small 18 s test was ~52–96 ms per DTW call. DTW absorbed both tempo step and rubato much better than a single affine map, at the cost of ~2× the residual of oracle piecewise bar anchors (4.8 ms MAE). This illustrates why DTW is useful for **proposing** a warp, not for claiming millisecond truth.
- **Risks:** DTW has no calibrated confidence, can lock onto repeated phrases or the wrong metrical level, and a band can accidentally cut off a real long tempo discrepancy. On repetitive guitar riffs with near-identical bars, chroma-only DTW is ambiguous, and onset-only DTW is fragile under distortion/tails. It also needs a reference representation of the imported tab (synthesized audio or symbolic chroma/onset features) and is more sensitive to timbre differences than manual anchors.

**Recommendation:** first pass uses anchors as the stored model. Offer an optional **“Suggest alignment/refine anchors”** action that runs coarse chroma+onset DTW in the background (or local tempo/PLP beat suggestions), converts the warp path into a small number of anchors (e.g., one per 1–2 bars or at path curvature/tempo-change points), marks them `auto_suggested` with low/medium confidence, and lets the user accept/discard. Never let DTW silently overwrite manual anchors, and do not run full-rate DTW synchronously on slider drags.

### 2.5 Computational cost (measured)

Using `librosa.sequence.dtw` with random normalized 12-d chroma vectors (cosine/euclidean equivalent scale; same matrix shape as real use), `backend/.venv` (`librosa 0.11.0`):

| Duration | hop | frames | band | time | peak Python alloc (approx) |
| ---: | ---: | ---: | --- | ---: | ---: |
| 8 s | 512 (~11.6 ms) | 690 | none | ~1.2–11 ms warm | ~10–84 MB |
| 32 s | 512 | 2,757 | any | ~125–154 ms | ~152–178 MB |
| 60 s | 512 | 5,168 | none | ~518 ms | ~535 MB |
| 60 s | 512 | 5,168 | 0.05/0.1/0.25 | ~412–502 ms | ~535–626 MB |
| 60 s | 2048 (~46 ms) | 1,292 | any | ~33 ms | ~33–39 MB |

Important implementation detail from `librosa 0.11.0` source: `global_constraints=True` fills off-band cells with `inf` (and copies `C` unless already `inf`-filled), but still allocates the full `D`/step matrices shaped like `C`; it speeds up some paths but **does not reduce memory** in this version. At 60 s and hop 512, that is hundreds of MB. Use coarse hop (2048) and/or windowed alignment (only the active bar region) if this is ever offered, or use a memory-restricted/multiscale DTW. Anchor-map evaluation itself is O(number of score events) and negligible.

## 3. Drift: what is real, what is alignment, and what is noise

Three distinct things get called “drift”:

1. **Tempo/scale mismatch (global alignment error):** the score tempo differs from the performance tempo or the user's Sync Anchor is misplaced. This is corrected by offset/tempo-scale nudge or a new anchor; it should not be reported as a bar-level *Drift* finding once alignment is accepted. Symptom: signed timing residual grows roughly linearly with time across bars (or changes abruptly at a tempo section). In the synthetic probe, single-anchor residual was 161 ms MAE on a tempo step and 66 ms on rubato; bar anchors reduced it to ~5 ms.
2. **Local residual drift (what *Drift* should surface):** after the stored anchor map, one bar's detected attacks sit consistently early or late relative to mapped score attacks. Symptom: median signed residual in a bar exceeds tolerance, with several matched attacks agreeing in sign; e.g. a picked phrase rushing against a steady backing track, or a bar that genuinely slows relative to the tab's nominal grid.
3. **False drift/noise:** onset detector jitter, strum/arpeggio spread (chord notes not simultaneous), soft/legato attacks, vibrato/tremolo, overlapping sustained notes, distorted-guitar spurious flux peaks, tempo estimation error, and anchor uncertainty. Symptoms: residuals alternate sign within a bar, only one weak attack disagrees, or the bar has few high-evidence onsets.

Handling rules:
- Align to onsets using per-bar **robust signed residuals** (median/trimmed mean) rather than mean absolute error, so a single ornament or missed attack does not create drift.
- Only surface *Drift* when there are enough matched, strong onset groups in the bar (e.g., ≥3–4 distinct onset groups or ≥half of expected groups), residual magnitude exceeds tolerance, direction is consistent (e.g., ≥2/3 of matched groups same sign) and the finding is larger than anchor uncertainty. Report direction (early/late) and magnitude (~ms), not just “drift”.
- Anchor spacing controls local uncertainty: between two manual anchors, interpolation error may be small for steady playing but grows with phrase rubato; estimate uncertainty from anchor gap / local tempo change or show anchor proximity as context. A dense anchor grid makes *Drift* more trustworthy; a single anchor + long clip should lower confidence.
- Distinguish local tempo change from local deviation: if bar start is aligned but attacks within the bar stretch progressively, that is a tempo/phase issue; suggest adding an anchor at the bar/next bar rather than labeling every beat as drift.
- Bars worth double-checking: prioritize bars where drift magnitude × confidence is high and/or multiple evidence types agree (onset residual plus optional chroma/energy cue). Do not surface every bar with small residual; avoid a wall of flags.

## 4. Per-bar telemetry from audio

### 4.1 Feature options and caveats

- **Onset strength envelope:** `librosa.onset.onset_strength` computes spectral flux (default log-power mel spectral flux with local max filtering along frequency; docs cite Böck & Widmer 2013). SuperFlux (`Böck & Widmer 2013`) adds maximum-filter vibrato suppression and adaptive peak picking (pre_max/post_max 30 ms, pre_avg 100 ms, post_avg 70 ms, combination width 30 ms in their paper); it reports up to ~60% fewer false-positive onsets on vibrato material. On guitar practice recordings, the useful takeaway is local-max/adaptive thresholding and avoiding counting spectral ripples (distortion, vibrato, tremolo) as attacks.
- **Onset peaks / tolerance:** literature evaluates onset matches with windows of ±25 ms (Böck & Widmer standard setting), ±50 ms (Bello et al. 2005, explicitly “relatively large window to allow for inaccuracy of hand labeling”), and ±70 ms (Wang dataset setting in Böck & Widmer). Those are evaluation conventions, not perceptual thresholds. For practice verification, tolerance should account for alignment uncertainty, beat-grid subdivision and player microtiming.
- **RMS / local energy:** `librosa.feature.rms` gives frame energy; useful to check that an expected attack coincides with an energy rise/attack rather than counting a decay or noise floor as an attack, and to avoid false Missing Attack when a soft note is still present. Distorted sustained guitar can keep high RMS across the bar, so RMS rise alone is not a note detector; combine with onset strength and compare against local baseline.
- **Optional chroma:** chroma (e.g., `chroma_cqt`/`chroma_cens`) is robust to timbre/transposition but temporally coarse; `Ewert et al. 2009` show chroma+chroma-onset features outperform either alone for synchronization (19 ms vs 44 ms on piano vs coarse chroma; onset-only fails on soft attacks). For first pass, chroma is not needed to compute the three signals, but a future/optional check can raise confidence when expected pitch class vs observed harmonic content agree/disagree, and can reduce Extra Attack false positives from harmonics/bleed by requiring spectral change consistent with a new pitch/attack. Do not use chroma alone to claim a wrong note on distorted guitar; note that `Ewert et al.`'s test was classical/pop RWC, not distorted electric guitar.
- **Guitar-specific onset evidence:** guitar onset detection studies note that electric guitar/high-gain material and soft onsets are challenging; `Mounir, Karsmakers & van Waterschoot 2016` report up to 61% better onset F1 with a spectral-sparsity ODF than LogFiltSpecFlux on guitar melodies/chords, and explicitly exclude some guitar libraries with poor performance across all tested algorithms. Treat onset detection on distorted guitar as noisy evidence, not ground truth.

### 4.2 Minimal first-pass signals and formulas (conceptual, not production code)

Preprocess: compute one onset strength envelope and one RMS envelope per audio (low/mid frame hop; e.g. hop 256–512 at 44.1 kHz or resampled 22.05 kHz), cache them plus peak list and local baseline stats. Group score events into **onset groups** (same score beat/strum window, e.g., 30–50 ms; reuse existing strum grouping idea) so a strummed chord is one expected attack, not six.

For each bar `b` under the current anchor map `τ`:
- Map each score onset group time `s_i` to expected audio time `t_i = τ(s_i)`.
- Define tolerance `tol_b = clamp(base_ms + k·σ_alignment, tol_min, min(tol_max, 0.5 · local_grid_step_ms))`. Reasonable starting constants for a prototype: `base ~35–40 ms`, `σ_alignment` from anchor spacing/uncertainty, `tol_min ~35 ms`, `tol_max ~70–80 ms`; ensure `local_grid_step_ms` reflects the shortest expected subdivision in that bar (e.g., 16th at 180 BPM = 83 ms → tol ≤ ~41 ms). At slower tempos 16ths are ~125 ms at 120 BPM → cap ~62 ms.
- Match each expected group to the strongest onset peak within `±tol_b` (and/or local max of onset envelope with backtraced peak time; `librosa.onset.onset_backtrack` can refine peak location).

**Drift**
- For matched groups, compute signed timing error `e_i = observed_peak_time_i - t_i` (ms). Compute bar median `m_b = median(e_i)` (or weighted by peak strength), plus count matched/expected and sign agreement.
- Candidate severity: `drift_score = |m_b|` relative to tolerance; flag only if `|m_b| > tol_b` (or a stricter dead-zone e.g. 1.25·tol), sign consistency ≥ ~2/3, matched groups ≥ 3 (or ≥ half of expected if bar is sparse), and median matched peak strength is not weak relative to bar baseline.
- Confidence: high if many strong matched groups + small anchor gap; medium if sparse/soft; low otherwise (hide or show as incidental). Optional direction phrase: “~X ms early/late”. If the whole clip has a linear residual trend, present that as an **alignment/tempo suggestion** (“Try a tempo-scale or anchor adjustment”) rather than per-bar *Drift* findings.

**Missing Attack**
- For each expected onset group with no onset peak above a strength gate within `±tol_b`, compute local evidence near `t_i`: max onset strength in `±tol_b`, local RMS rise/level relative to immediately before/after, and optional chroma novelty.
- Flag only when absence is evidenced: e.g., no qualifying peak AND expected-time onset strength `< ratio · bar_attack_baseline` (bar baseline from strong detected attacks in that bar, fallback to local clip baseline) AND optional RMS/onset evidence does not show a soft attack. Candidate ratio from synthetic probe: baseline false positives 0 at ratio 0.35–0.65; 3/3 removed attacks detected at ratio 0.35–0.5; at ratio 0.65 one still-detected soft attack was missed, and overlapping tails/noise can mask absence. Start conservative (e.g., ratio ~0.35–0.5) and calibrate; when uncertain, mark low confidence rather than asserting a miss.
- Do not flag rest bars/empty score beats, sustained/legato expectations if tab indicates tie, or every note of a chord when some attack exists (group-level only). Soft/rolled chords may have a weaker onset peak at some strings; score info (tie/legato/ornament) should reduce confidence.

**Extra Attack**
- Find onset peaks in the bar that are not within `tol_extra` (e.g., max(tol_b, ~60–80 ms)) of any mapped expected onset group. Score them by peak strength relative to bar attack baseline, plus isolatedness (not a secondary ripple adjacent to a matched peak), RMS rise, and optional chroma novelty/pitch mismatch.
- Flag only strong isolated peaks above a stricter threshold than Missing Attack (e.g., strength ≥ ~0.6–0.8× local strong-attack baseline and ≥ absolute floor, plus local onset prominence) and limit to a small number per bar; if the bar is dense or the signal is heavily distorted/noisy, lower confidence or suppress. In our synthetic baseline, even a clean distorted-tone take had 1 spurious extra peak over 8 bars under a permissive rule; on real distorted fixtures default onset detection produced 12–30 peaks for 4–8 expected events, so naive unmatched-peak counting would be unacceptably alarmist. Extra Attack should be the most conservative signal of the three.
- Optional chroma can help distinguish a real extra note from a harmonic/bleed peak by checking whether harmonic content changes at that time; defer unless false positives remain high in calibration. Note that an extra attack may be a legitimate ornament/interpretation not in the tab; copy should say “Extra attack heard near … — could be an ornament or difference from the tab.”

### 4.3 Tolerances, calibration, and uncertainty

- **Tolerance windows:** literature/implementation windows cluster at ±25 ms (clean onset eval), ±40–50 ms (repo onset refinement / note matching; Bello hand-label allowance), ±70 ms (looser onset eval). For verification UI, base tolerance around 40–60 ms for typical tempos plus alignment uncertainty is a sensible prototype, with cap at half the local shortest score subdivision to avoid confusing adjacent 16th/triplet events. Be explicit in the finding evidence which tolerance was used.
- **Local baselines beat fixed thresholds:** peak strength scales with recording level, gain/distortion, pick attack and conditioning; normalize onset strengths per clip/bar (e.g., median of strong detected attacks) and include an absolute floor to avoid firing on silence/noise. RMS should likewise be relative/rise-based rather than absolute unless normalized at import.
- **Calibration:** confidence outputs should be treated as uncalibrated until measured. Build a labeled dev set from (a) synthetic edits on real fixtures (mute/insert/shift attacks, add tempo steps), (b) hand-reviewed bars from real recordings, and (c) user dismiss/confirm feedback; measure precision per confidence bucket, recall for missing/extra edits, false-positive rate on known-clean bars, and calibration curves/expected calibration error. `Guo et al. 2017` show confidence estimates from modern models are often poorly calibrated and that reliability diagrams/ECE and post-hoc calibration (e.g., temperature/Platt scaling) are needed; even simple heuristic scores should be checked the same way before presenting as probabilities. Don’t label a heuristic 0–1 score as “probability correct” without this.
- **Uncertainty sources to record:** anchor spacing/local interpolation uncertainty, number/strength of matched attacks, tolerance used, onset detector sensitivity/preprocessing, and whether optional chroma agreed. Confidence should drop when anchors are sparse or when the bar is sparse/dense/soft/distorted.
- **Distinguishing real drift from false drift:** require direction consistency, robust median, ≥3 matched strong attacks, residual above adaptive tolerance and above anchor uncertainty; for variable tempo, use local tempo/anchor adjustment rather than labeling each bar wrong. For rubato, allow the user to add anchors; after anchoring, residual rubato within a bar may still be genuine expressive timing—phrase findings as “sits X ms late vs tab” not “wrong”.

### 4.4 Non-alarmist thresholds, labels, and copy

Suggested presentation contract:
- **Tone:** “Double-check” hints, not grades/verdicts. Never say “Wrong”, “Failed”, “Missed note”, or show red error counts. Use warm/neutral badge styling consistent with the design system; avoid alarm sounds/haptics.
- **Copy examples:**
  - Drift: “Timing sits ~120 ms late in bar 9 — worth a listen.” / “This bar pulls ~80 ms early against the tab.”
  - Missing Attack: “No clear attack detected at beat 3 — may be legato, muted, or skipped.” / “Soft or absent attack here — confirm by ear.”
  - Extra Attack: “Extra attack heard near beat 2.5 — could be an ornament or a difference from the tab.”
  - Alignment hint (not a finding): “Timing drifts steadily across this excerpt — try adjusting tempo scale or adding an anchor here.”
- **Visibility:** by default show findings only above a high-confidence threshold and cap counts per bar/phrase (e.g., at most 1–2 surfaced findings per bar, ranked by strength×confidence); medium/low findings can be muted dots or revealed on hover/in an inspector list. Never block playback or auto-edit tab/audio; every finding is advisory and dismissible.
- **Evidence on click:** clicking a finding highlights expected vs observed audio times/waveform region, explains the evidence (direction, ms, strength ratio, tolerance, matched count, confidence), offers A/B loop around the bar, and lets user confirm/dismiss (store feedback for calibration and suppress repeated findings in that bar).
- **Bars to surface:** bars with sustained signed drift beyond tolerance and strong matched evidence; bars where a strong expected attack has no onset/energy evidence; bars with a strong isolated extra attack. Do not surface bars with only one weak attack disagreement, bars with sparse/rest content, or every bar along a global alignment trend.

## 5. Probe details and observed numbers

### 5.1 Existing fixtures (read-only probe)

Script loaded each manifest clip, ran `librosa.onset.onset_strength` / `onset_detect` at 44.1 kHz hop 512, matched manifest event starts one-to-one to detected peaks within ±50 ms, computed event-time max onset strength vs random-time background, and ran `librosa.beat.beat_track`.

| Split | Clips | Default onset recall ±50 ms | Mean extra peaks/clip | Beat residual std median | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| Bundled CC0 | 4 | 0.84 | 12.2 | 84.2 ms | `distorted-simple-riff`: 30 peaks for 7 events; `distorted-stoner-riff`: 0.67 recall; `clean-minor-riff`: 23.4 event strength vs 5.6 background median |
| Local | 2 | 1.00 | 0.0 | 116.2 ms | `chasing-cars` 103.4 BPM, `come-as-you-are` 114.8 BPM; beat residual std ~113–120 ms |
| EGSet12 excerpts | 12 | 0.97 | 12.7 | 43.2 ms | BPM estimates 44.6–184.6; per-clip extra peaks 0–26 |

Interpretation: existing onset strengths separate manifest attacks from background on average, but peak picking produces many extra peaks on distorted material, and global beat tracking/beat residual consistency is not reliable enough to drive alignment or drift verdicts alone. This directly motivates local-bar-relative thresholds, group-level matching, conservative Extra Attack, and manual-anchor-first alignment.

### 5.2 Synthetic alignment probe

8 bars of eighth-note synth-guitar (clean reference vs distorted performance with ±8 ms jitter, 1.5 s intro), comparing model capacity:

| Scenario | Affine (endpoints) MAE / p90 | Affine (oracle LS) MAE | Piecewise anchors every bar MAE / p90 | Piecewise every 2 bars MAE | Chroma DTW MAE / p90 | `beat_track` BPM |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Steady 120 BPM | 4.4 / 8.2 ms | 3.9 ms | 4.8 / 9.7 ms | 4.7 ms | 17.8 / 36.6 ms | 120.2 |
| Tempo step 116→126 BPM | 160.7 / 288.4 ms | 81.9 ms | 4.8 / 9.7 ms | 4.7 ms | 20.9 / 40.6 ms | 117.5 |
| Alternating bar rubato (±~7–11% bar length) | 66.3 / 137.7 ms | 45.5 ms | 4.8 / 9.7 ms | 74.5 ms | 18.9 / 40.2 ms | 132.5 |

### 5.3 Synthetic verification sweep

Same 8-bar score; removed 3 attacked notes (bars 3/6/8) or inserted 4 ghost eighth-offbeat notes (bars 2/4/5/7) with a `librosa.onset.onset_detect` peak rule, bar-relative strong-peak baseline, and one-to-one expected-time matching. Results are illustrative of threshold behavior, not tuned production values:

| Tolerance / absence ratio | Baseline | Missing variant | Extra variant |
| --- | --- | --- | --- |
| 40–80 ms / 0.35 or 0.50 | 0 missing, 1 extra* | **3/3 missing**, 1 extra* | 0 missing, 4/4 extra (+1 baseline extra*) |
| 40–80 ms / 0.65 | 0 missing, 1 extra* | 3/3 missing | 1 false missing, 4/4 extra (+1 baseline extra*) |

`*` The baseline extra is a spurious onset peak produced even by the synthetic distorted tone under a permissive unmatched-peak rule; heavy distortion in real fixtures produced far more. Missing attacks were not detected when using a naive median of all local-max peaks (ripples inflated peak count) and could be masked by overlapping note tails at higher ratios. This supports using strength-gated onset peaks, bar-relative references, stricter Extra Attack evidence, and conservative confidence.

### 5.4 DTW cost probe

See §2.5 table. Probe used random 12-d features so feature extraction cost is excluded; shape-dependent results match the source allocation behavior (`global_constraints` zero/fill does not reduce matrix allocation in librosa 0.11.0).

## 6. Cost and placement recommendation

1. **On audio import/normalization (worker thread):** load normalized mono audio once; cache onset strength envelope, onset peak times/strengths (default + optionally adaptive), RMS envelope, and frame times. This is milliseconds to low tens of milliseconds for ≤60 s audio and reuses existing librosa/numpy. Optionally compute chroma lazily only when verification requests it.
2. **On anchor/nudge change:** no audio feature recomputation. Remap score onset groups through the piecewise map and recompute matched/bar stats from cached arrays; per-bar recompute is trivial. Debounce slider drags and update visible bars first; full-clip remap is still lightweight.
3. **Auto beat grid/tap suggestion:** run once on request (global beat tracker + optional PLP/local tempo), return suggested anchors/phase with confidence; do not block editing.
4. **Optional DTW refinement:** coarse hop (2048, ~46 ms frames) or windowed/bar-local alignment; run only on explicit “suggest alignment” request or at import in background; convert to a few anchors rather than storing path; consider memory-restricted/multiscale DTW later if full-rate alignment becomes necessary. Never run full-rate DTW inside playback loop or per drag.
5. **Verification evaluation:** compute for bars in/near viewport or on demand; persist only derived findings (with anchor revision) or recompute from cached features. Keep everything offline/local, no server.

## 7. Proposed data/interaction contract for the first pass

### 7.1 Alignment map

```text
SyncMap (schema v1)
  version: 1
  anchors: [
    { scoreBeat: number, audioSeconds: number, source: "manual" | "auto_suggested", confidence?: "low"|"medium"|"high" }
  ]  // sorted by scoreBeat; audioSeconds monotonic non-decreasing
  // derived helpers (not persisted or recomputed):
  // scoreBeatToAudioSeconds(beat): linear interpolation inside anchors,
  //   extrapolate with first/last segment slope outside; validate monotonic on edit.
  // audioSecondsToScoreBeat(time): inverse piecewise map for cursor/playback follow.
```

- A single manual Sync Anchor + global offset/tempo scale is represented as two anchors (or a base anchor plus a scale stored in the same map); an explicit nudge transform updates all anchors predictably around an origin.
- Auto beat grid / tap phase proposals are `auto_suggested`; accepting merges them into manual anchors, rejecting discards them. Bar/beat coordinates come from imported tab/score so the map is independent of notation projection.

### 7.2 Bar-level finding (derived telemetry)

```text
BarFinding
  id: string
  barIndex: number                 // 1-based bar in imported tab
  beatStart: number, beatEnd: number
  type: "drift" | "missing-attack" | "extra-attack"
  confidence: "low" | "medium" | "high"
  summary: string                  // non-alarmist copy, see §4.4
  evidence: {
    expectedAudioSeconds?: number
    observedAudioSeconds?: number
    direction?: "early" | "late"
    timingErrorMs?: number         // signed median or isolated event error
    toleranceMs: number
    onsetStrengthRatio?: number    // relative to local strong-attack baseline
    onsetStrength?: number
    rmsRatio?: number
    matchedGroups?: number
    expectedGroups?: number
    anchorUncertaintyMs?: number
    optionalChroma?: number        // later/optional
    reasonCodes: string[]          // e.g. "sustained-direction", "no-qualifying-onset", "sparse-bar"
  }
  anchorRevision: string           // findings recomputed/cleared when anchors change
  userFeedback?: "confirmed" | "dismissed"  // for calibration/UI, not ground truth
```

- Findings are advisory overlays derived from audio + score + anchor map; do not mutate notes/audio. Recompute on align/anchor/audio change; dismissals are session or project-level suggestions, not permanent truth.
- **Minimal UI interaction (first pass):** place/drag Sync Anchor, nudge offset/tempo scale, optional “Suggest beat grid/anchors” button, tap/phase nudge; bar-level subtle markers with an inspector list of findings; click finding → highlight expected/observed waveform region, play A/B loop, show evidence and confidence, confirm/dismiss. No auto-play interruption, no modal alarms, no red error styling.

## 8. Risks, limitations, and what to validate next

- **Probe limits:** fixture ground truth is note-event timing (best-effort, tiny corpus), not an independent bar/beat alignment truth; synthetic audio is simple harmonic pluck + tanh distortion, not real amps/effects/strumming; no real-user calibration yet. Do not treat synthetic threshold numbers as production defaults.
- **Distorted guitar:** onset detectors produce spurious spectral-flux peaks and miss soft/palm-muted/legato attacks; RMS stays high under sustain; chroma smears under heavy distortion. Extra Attack false positives are the biggest product risk; deemphasize or suppress under low confidence and show evidence.
- **Tempo/beat ambiguity:** half/double tempo, intros/silence, pickups, partial takes, endings and rubato can mislead auto BPM/beat/DTW. Manual anchors + user phase nudge must remain authoritative; auto suggestions need clear “suggested” state.
- **Bar/onset grouping:** chords/strums, arpeggios, grace notes, bends/vibrato and tied notes require score-aware grouping so Missing Attack does not fire on every inner chord tone. Use imported tab's onset groups/ties; keep rule transparent.
- **Alignment uncertainty:** sparse anchors make local drift claims weak; surface anchor uncertainty and encourage adding an anchor. Re-anchoring should refresh findings atomically and mark previously dismissed/confirmed feedback accordingly.
- **Calibration gaps:** heuristic confidences are not probabilities; validate with labeled synthetic edits on real fixtures, hand-labeled real bars, and user feedback; track per-signal precision/recall, false positives on clean/distorted bars, and calibration curves before tightening thresholds. Avoid tuning to individual fixtures (same caution as existing accuracy research).

## 9. Source index

Primary sources used (accessed 2026-12-21):

- **librosa 0.11.0 docs/source (pinned runtime):**
  - `librosa.beat.beat_track` — https://librosa.org/doc/latest/api/generated/librosa.beat.beat_track.html (also installed docstring/source: DP beat tracker following Ellis 2007; `start_bpm`, `tightness`, `trim`, optional time-varying `bpm`).
  - `librosa.onset.onset_strength` / `onset_detect` — https://librosa.org/doc/latest/api/generated/librosa.onset.onset_strength.html (spectral flux with local max frequency filtering; cites Böck & Widmer 2013).
  - `librosa.beat.plp` — https://librosa.org/doc/latest/api/generated/librosa.beat.plp.html (predominant local pulse; local maxima as beat estimates; tempo prior).
  - `librosa.sequence.dtw` — https://librosa.org/doc/latest/api/generated/librosa.sequence.dtw.html (Sakoe–Chiba `global_constraints`/`band_rad`, `subseq`, step sizes/weights; cites Müller FMP 2015).
  - `librosa.feature.rms`, `librosa.feature.tempo` — installed docstrings at `backend/.venv` (`librosa 0.11.0`).
- **Ellis, D. P. W. (2007). Beat Tracking by Dynamic Programming.** Journal of New Music Research 36(1):51–60. PDF: https://www.ee.columbia.edu/~dpwe/pubs/Ellis07-beattrack.pdf — DP objective combining onset strength and log-ratio tempo consistency; fixed target tempo, tracks tempo changes ~±10%, no slowly varying tempo notion, abrupt changes not accommodated.
- **Böck, S., & Widmer, G. (2013). Maximum Filter Vibrato Suppression for Onset Detection.** DAFx-13. PDF: https://phenicx.upf.edu/system/files/publications/Boeck_DAFx-13.pdf — SuperFlux maximum-filter trajectory tracking; up to 60% fewer false positives on vibrato material; peak-picking parameters; evaluation windows ±25 ms (combination 30 ms) and ±70 ms (combination 50 ms).
- **Bello, J. P., Daudet, L., Abdallah, S., Duxbury, C., Davies, M., & Sandler, M. B. (2005). A Tutorial on Onset Detection in Music Signals.** IEEE Trans. SAP 13(5). PDF: https://hajim.rochester.edu/ece/sites/zduan/teaching/ece472/reading/Bello_2005.pdf — 50 ms matching window explicitly allowed for hand-labeling inaccuracy; onset detection function/peak-picking tradeoffs.
- **Ewert, S., Müller, M., & Grosche, P. (2009). High Resolution Audio Synchronization Using Chroma Onset Features.** ICASSP. PDF: https://www.audiolabs-erlangen.de/fau/professor/mueller/publications/2009_EwertMuellerGrosche_HighResAudioSync_ICASSP.pdf — DTW on chroma vs DLNCO vs combined features; 44→19 ms piano error, 79→82 ms strings (DLNCO alone 269 ms); robustness/temporal-accuracy tradeoff; ±30% segment distortion test.
- **Grosche, P., & Müller, M. (2011). Extracting Predominant Local Pulse Information From Music Recordings.** IEEE TASLP 19(6):1688–1701. Abstract: https://petergrosche.github.io/publication/grosche-2010-extracting — PLP local sinusoidal kernels, continuous tempo changes, confidence in periodicity.
- **Müller, M. (2015). Fundamentals of Music Processing, Ch. 3 “Music Synchronization” and §3.2.2 DTW variants; FMP Notebook C3S2 DTW variants** — https://www.audiolabs-erlangen.de/resources/MIR/FMP/C3/C3S2_DTWvariants.html — monotonic DTW paths, step-size/slope constraints, Sakoe–Chiba band and Itakura parallelogram, pathological paths, multiscale DTW.
- **Sakoe, H., & Chiba, S. (1978). Dynamic programming algorithm optimization for spoken word recognition.** IEEE Trans. ASSP 26(1):43–49. DOI: https://doi.org/10.1109/tassp.1978.1163055 — original band-constrained DTW.
- **Rethinking Evaluation Methodology for Audio-to-Score Alignment (arXiv:2009.14374)** — https://arxiv.org/html/2009.14374v1 — formalizes alignment as monotonic `τ: [0,S)→[0,T)`; continuous time-based error metrics vs note-based metrics; expressive performance dis-alignments and note correspondence ±100 ms.
- **Mounir, M., Karsmakers, P., & van Waterschoot, T. (2016). Guitar note onset detection based on a spectral sparsity measure.** EUSIPCO. PDF: https://eurasip.org/Proceedings/Eusipco/Eusipco2016/papers/1570256369.pdf — guitar-specific onset detection, LogFiltSpecFlux comparison, up to 61% improvement; some guitar material remains hard for all tested methods.
- **Guo, C., Pleiss, G., Sun, Y., & Weinberger, K. Q. (2017). On Calibration of Modern Neural Networks.** ICML. PDF: https://arxiv.org/pdf/1706.04599.pdf — confidence calibration, reliability diagrams/ECE, miscalibration and post-hoc calibration; relevant to presenting heuristic confidence honestly.
- **madmom / Böck et al. tempo & beat work (context only):** madmom paper https://arxiv.org/pdf/1605.07008v1.pdf and Böck, Krebs & Widmer 2015 comb-filter tempo paper https://archives.ismir.net/ismir2015/paper/000196.pdf — neural/comb tempo and beat methods exist; comb tempo paper explicitly handles global tempo, not temporal evolution. Not proposed as a new dependency for first pass.

## 10. Reproducibility notes (throwaway probes)

- Fixture probe: read each manifest under `backend/tests/fixtures/guitar/`, `librosa.load(..., sr=44100, mono=True)`, `onset_strength` + `onset_detect(hop_length=512, units='time')`; matched unique manifest event starts one-to-one to peaks at ±50 ms; `beat_track` defaults; linear-fit residual std of beat times.
- Synthetic alignment probe: 8 bars × 4 beats × 2 attacks at nominal 120 BPM with 1.5 s intro; clean reference synthesized at nominal score times, distorted performance synthesized at actual times with tanh distortion and ±8 ms jitter; `chroma_cens`, DTW step sizes `[[1,1],[1,2],[2,1]]`, `band_rad=0.1`, hop 512; affine and piecewise comparison described in §5.2.
- Synthetic verification probe: removed/inserted notes on the same score, `onset_detect` peaks, bar-relative strong-peak baseline; numbers in §5.3.
- All probe scripts lived under the session temp directory and are intentionally not part of the repo; no fixture or production data was modified.
