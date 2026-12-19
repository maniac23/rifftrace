# Improving Real Electric-Guitar Transcription Accuracy in RiffTrace

**Date:** 2026-12-19  
**Scope:** Evidence-backed ways to improve RiffTrace's real electric-guitar accuracy, grounded in the current repository implementation and public primary sources. No code or existing files were modified for this note.

> **Follow-up status:** The first two recommendations (measurement/diagnostics and evidence-gated fast reattack splitting) were implemented after this note; see [Follow-up implementation outcome](#follow-up-implementation-outcome) at the end for current numbers and rejected experiments. Baseline numbers in the sections below describe the state when this note was written.

## Bottom line

RiffTrace already has a useful, working baseline: Basic Pitch + cleanup + Viterbi positioning gets **Note P/R/F1 = 0.778 / 0.632 / 0.698**, **Position = 0.639**, and **Grid = 8/12** on EGSet12. The next gains are more likely to come from **fixing the error-prone post-processing and evaluation seams around Basic Pitch** than from immediately swapping models:

1. **Measure before tuning:** keep and inspect Basic Pitch's raw frame/onset/contour posteriors, and add per-note failure attribution (harmonic false positive, missed reattack, chord-tone suppression, grid prior, fingering ambiguity). The current adapter discards those posteriors (`backend/app/services/transcription.py:193`).
2. **Preserve fast same-pitch reattacks with onset evidence rather than a hard 250 ms floor.** EGSet12 clips 02 and 04 contain ground-truth same-pitch repeats as close as 183 ms and 120 ms, below the current reattack spacing rule (`transcription.py:39-40,239-251`). Relaxation must be evidence-gated, because a previous broader split caused extra fragments.
3. **Make harmonic cleanup and confidence evidence-based.** Current harmonic suppression uses only pitch interval + confidence ratio (`transcription.py:572-616`), which risks both leaving false subharmonics (e.g. the open Basic Pitch issue "False fundamentals") and deleting real upper chord tones (octaves/fifths) in dense chords. Raw onset/frame posteriors and spectral context can distinguish these cases.
4. **Fix grid-model over-selection without retuning constants blindly.** The current score's zero-residual priors are non-monotonic across grids (`1/8T` at 0.0784 beats is slightly cheaper than `1/16` at 0.0800), and the 0.04-beat density step is only 20 ms at 120 BPM / 16 ms at 150 BPM, so ordinary human timing deviation triggers finer grids. Phase-invariant and simple density variants already regressed known-grid/triplet tests, so this needs a noise-aware, monotonic scoring redesign validated across all fixtures.
5. **Treat Position as partly a tablature-ambiguity problem.** Exact `(string, fret)` accuracy is capped by alternate valid fingerings and by duplicate-pitch/dyad cases that the current per-pitch dedup cannot represent (EGSet12-06 has duplicate pitch 64 on two strings at 9 onsets). Improve pitch/onset first, then retune or learn the solver with held-out data, and report an "acceptable alternative fingering" oracle alongside exact Position.
6. **Large model/data investments are promising but longer-term:** domain-adapted or guitar-specific models and electric-guitar training data (GuitarSet, Guitar-TECHS, EGSet12, EGFxSet-style tone augmentation, SynthTab, GOAT) have published evidence for better pitch/tab robustness, but licensing, packaging, offline CPU budget, and tablature label mismatch must be solved first.

---

## 1. Current pipeline, contracts, and measured baseline

### 1.1 Current pipeline (baseline at `2fd2f49`)

The recent accuracy work is on `main` at `2fd2f49` ("pin harmonic window boundary and align merge docs"), `677c490` ("preserve repeated attacks and suppress tail overtones"), and `80a11fc` ("improve real-guitar transcription cleanup").

Default typed configuration is in `backend/app/services/analysis_pipeline.py:10-103`:

- Bandpass 60–5000 Hz, order 4 (`FilterConfig`); HPSS margin 1.0, kernel 31 (`HpssConfig`).
- Basic Pitch frequency bounds 60–5000 Hz (`BasicPitchConfig`).
- Onset refinement tolerance 40 ms (`OnsetRefinementConfig`).
- Harmonic suppression: window 75 ms, intervals `[12, 19, 24, 28, 31, 34, 36]`, confidence ratio 0.65 (`HarmonicSuppressionConfig`).
- Merge gap 30 ms, semitone window 1 (`MergingConfig`).
- Confidence gate: ratio 0.25, absolute floor 0.10 (`ConfidenceGateConfig`).
- Grid selection: density penalty 0.04, triplet bias 0.015 (`GridSelectionConfig`).
- Solver: onset window 30 ms, max fret 24, fret weight 1.0, string weight 0.5, preferred zone max fret 9, zone weight 0.25, hand span limit 4, span weight 12.0, zigzag weight 0.5 (`SolverConfig`).

Execution order (`backend/app/services/analysis.py:82-162`, `docs/product-spec.md:101`):

1. Condition audio with bandpass + HPSS; run Basic Pitch on harmonic component (`transcription.py:74-118,178-225`).
2. Detect percussive onsets with librosa on the HPSS percussive component (`transcription.py:128-153`).
3. Refine onsets to nearest percussive peak within ±40 ms (`transcription.py:374-409`).
4. Suppress harmonic phantoms, strongest-first (`transcription.py:572-616`).
5. Merge legato/vibrato fragments unless an intervening onset separates them (`transcription.py:459-560`).
6. Apply adaptive confidence gate (`transcription.py:637-683`).
7. Deduplicate same-pitch overlaps, preserve reattacks (`>=250 ms` spacing + onset peak within 40 ms), cap at 6 simultaneous notes, convert seconds to beats (`transcription.py:239-295,685-720`).
8. Select rhythmic grid on unsnapped beats (`quantization.py:56-170`).
9. Solve fretboard positions with Viterbi costs and canonical Note Trimming (`fretboard.py:131-275`).

Tempo detection (`backend/app/services/tempo.py:30-54`) calls `librosa.beat.beat_track` on raw 44.1 kHz mono audio and returns only rounded BPM plus a beat-consistency confidence; beat phase/times are not used by grid selection.

### 1.2 Measured baseline

The report-only evaluator is `backend/scripts/evaluate_accuracy.py` over `backend/scripts/accuracy.py`. It evaluates the real analysis pipeline with `AnalysisSettings()` defaults, quantization enabled, and the clip's tuning, then converts predicted notes back to source seconds. Note matching requires exact MIDI pitch and onset within ±50 ms, one-to-one maximum-cardinality matching (`accuracy.py:32,517-573`); Position accuracy is exact `(string, fret)` among true-positive notes (`accuracy.py:594+`); Grid accuracy is exact selected grid per clip.

| Dataset | Clips | Note P | Note R | Note F1 | Position | Grid |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Bundled CC0 (2 clean, 2 distorted) | 4 | 0.370 | 0.755 | 0.497 | 0.400 | 3/4 |
| Local nonredistributable | 2 | 0.405 | 0.625 | 0.492 | 0.200 | 1/2 |
| EGSet12 first 8 s excerpts | 12 | 0.778 | 0.632 | 0.698 | 0.639 (168/263) | 8/12 |

EGSet12 observations from the current run:

- Grid wrong on 4/12: clips 02, 10, 12 select `1/16` instead of expected `1/8`; clip 04 selects `1/8T` instead of expected `1/16`.
- Lowest Note F1: clips 11 (0.348), 06 (0.503), 03 (0.550), 04 (0.590).
- Lowest Position: clips 04, 12, 07, 02.

These metrics and any future scores should be read as regression signals, not production SLAs: the bundled set is tiny and best-effort labeled, the local set has two clips, and EGSet12 is twelve 8 s excerpts. `docs/architecture.md:181` and `backend/tests/fixtures/guitar/README.md` say the same.

### 1.3 Contracts that constrain design

- **Pitch-authoritative notes / do not drop out-of-range notes:** `docs/adr/0004` and `docs/product-spec.md:27,64,76,90` require unplayable notes to remain with `position: null` and `out-of-range`; silently dropping notes by narrowing Basic Pitch frequency bounds would violate this.
- **Flags are limited:** `low-confidence`, `out-of-range`, `string-overlap` (`docs/product-spec.md:27,64-68`). New diagnostic categories can be internal metrics, not new user-visible flags, unless contracts change.
- **Stored Performance Timing is unsnapped:** `docs/adr/0008`, `docs/product-spec.md:25,58`, `docs/architecture.md:142`; grid selection persists `quantization.grid`, and snapping happens on explicit re-quantization or notation projection. Consequently, **grid-selection changes affect Grid/notation quality, not Note timing or Position scores in the current evaluator** (which reads stored beats), unless other steps change.
- **Grid set is fixed:** only `1/8`, `1/16`, `1/8T`, `1/16T`; other tuplets are out of scope (`docs/product-spec.md:25,42`).
- **Server thresholds are provisional/code-configured:** `AnalysisSettings` exposes only `onsetThreshold`, `frameThreshold`, `minimumNoteLengthMs`, `lowConfidenceThreshold` (`backend/app/models/project.py:101-105`); cleanup/grid/solver settings are typed server config reported in diagnostics, not API-editable (`docs/product-spec.md:73`, `docs/architecture.md:147`). The evaluator currently hardcodes `AnalysisSettings()` and default pipeline config (`accuracy.py:413-421`), so config sweeps need a small evaluation seam.
- **Offline/local + Python 3.11 constraint:** pinned `basic-pitch 0.4.0`, CoreML CPU-only on Darwin, `librosa 0.11.0`, `scipy 1.15.3`, `numpy 1.26.4`; no TensorFlow installed (`docs/architecture.md:88-96,175`, `docs/research/basic-pitch-python311-spike.md`). Any new model must fit this runtime or ship an ONNX/CoreML/TFLite path.
- **Position solver contract:** Viterbi over onset groups, soft hand span, preferred zone, deterministic tie-break, canonical Note Trimming (`docs/adr/0009`, `docs/architecture.md:143`, `fretboard.py:131-275`).

---

## 2. Primary-source evidence

### 2.1 Basic Pitch: strengths, assumptions, and known seams

- **Basic Pitch paper (Bittner et al., ICASSP 2022):** <https://arxiv.org/abs/2203.09893>. A lightweight instrument-agnostic model jointly predicting frame, onset, and note/contour outputs with harmonic stacking. It reports state-of-the-art GuitarSet note results at publication against TENT for the mono half of GuitarSet, but the paper explicitly notes note-event creation is heuristic and that onset detection lags specialized piano models (it discusses improvements to note-event creation as future work). This supports focusing on decoding/post-processing before replacing the network.
- **Basic Pitch repository (Apache-2.0):** <https://github.com/spotify/basic-pitch>; inference defaults and runtime options in <https://github.com/spotify/basic-pitch/blob/main/basic_pitch/inference.py>; decoding in <https://github.com/spotify/basic-pitch/blob/main/basic_pitch/note_creation.py>.
  - Input is always resampled to 22,050 Hz.
  - Defaults: onset threshold 0.5, frame threshold 0.3, minimum note length 127.7 ms (`DEFAULT_*` in `inference.py:185-190`). RiffTrace passes 75 ms (`AnalysisSettings.minimumNoteLengthMs`), which is more permissive and may admit shorter fragments/FPs.
  - `constrain_frequency` zeroes onset/frame activations outside min/max frequency **before** peak detection and note creation (`note_creation.py:314-343`). That is why narrowing max frequency drops notes rather than letting RiffTrace flag them.
  - `output_to_notes_polyphonic` infers extra onsets from positive frame differences, uses peak-picked onsets, searches forward with an 11-frame energy tolerance, removes a ±1-bin neighborhood from remaining energy, and optionally applies the "melodia trick" to extract additional notes from leftover frame energy (`note_creation.py:360-515`). Each event's "amplitude" is the **mean of frame activations over the note**, not a calibrated probability (`note_creation.py:439,508`).
  - `predict()` returns `model_output` containing `note`, `onset`, and `contour` arrays as well as note events (README: <https://github.com/spotify/basic-pitch#model-prediction>). RiffTrace currently discards `_model_output` (`transcription.py:193`), so per-note onset strengths and frame/contour evidence are lost.
- **Open issue "False fundamentals" (#205):** <https://github.com/spotify/basic-pitch/issues/205>. The issue is open; its full body could not be fetched reliably via GitHub's API/HTML in this session (see Uncertainties). The title itself identifies a class of error relevant to guitar: false fundamentals/subharmonics. Current RiffTrace suppression only checks candidates **above** a parent (`candidate.pitch - parent.pitch in [12,19,24,...]`, `transcription.py:596-598`), so lower false fundamentals are not covered.

### 2.2 Real electric guitar is a distinct domain

- **Pedroza et al., DAFx 2024, "Leveraging Real Electric Guitar Tones and Effects to Improve Robustness in Guitar Tablature Transcription Modeling":** <https://arxiv.org/abs/2405.14679> (HTML: <https://arxiv.org/html/2405.14679v3>). Introduces/evaluates **EGSet12** and shows a large acoustic-to-electric domain gap for TabCNN trained on GuitarSet:
  - GuitarSet CV (TabCNN): multi-pitch F1 0.826 ± 0.025; tablature F1 0.748 ± 0.047.
  - EGSet12 (TabCNN, GuitarSet only): multi-pitch F1 **0.638 ± 0.060** (P 0.819, R 0.530); tablature F1 **0.447 ± 0.071**; TDR 0.695 ± 0.075.
  - Adding resynthesized GuitarSetFX: EGSet12 multi-pitch F1 **0.740 ± 0.055**; tablature F1 0.557 ± 0.088.
  - Adding GuitarProFX synthetic electric tones/effects: EGSet12 multi-pitch F1 **0.719 ± 0.061**; tablature F1 **0.585 ± 0.084**; TDR 0.819 ± 0.075.
  - The paper reports gains of over 10 F1 points on EGSet12 mainly through recall, with precision stable or improved; authors attribute robustness gains to tone/effect diversity and better multipitch robustness.
  - **Caveat:** these are frame-level multipitch/tablature metrics on 22,050 Hz audio, not RiffTrace's note-level exact-pitch ±50 ms event matching. RiffTrace's 0.698 EGSet12 F1 is not directly comparable to these numbers; the evidence is directional (domain diversity matters, electric training data helps), not a target value.
- **EGSet12 dataset:** <https://zenodo.org/records/11406378>, CC-BY-4.0. Twelve original solo electric-guitar performances (average 31.65 s, 379.8 s total), recorded with a Sire T7 Telecaster into a Yamaha B15 amp and ECM8000 mic at 15 cm, no effects other than the amp; original files at 48 kHz (mono signal in stereo files). Includes `.gp`, `.jams`, and `.wav`; varied styles and techniques (alternate/hybrid picking, palm mute). RiffTrace currently evaluates only 0–8 s excerpts, roughly 96 s of 380 s.
- **Guitar-TECHS (Pedroza et al., ICASSP 2025):** <https://arxiv.org/abs/2501.03720>, dataset <https://zenodo.org/records/14963133>, CC-BY-4.0. Over five hours of electric guitar across three players, diverse guitars/amps/interfaces, four capture perspectives, techniques/chords/scales/excerpts, with MIDI onset/duration annotations. Training TabCNN with Guitar-TECHS modestly improved GuitarSet CV (multi-pitch F1 0.828 vs 0.826) and improved EGSet12 tablature disambiguation rate from **0.695 ± 0.075 to 0.776 ± 0.106**. This is direct evidence that adding diverse real electric-guitar training data improves electric-domain robustness.
- **Riley, Edwards, Dixon, ICASSP 2024, "High Resolution Guitar Transcription via Domain Adaptation":** <https://arxiv.org/abs/2402.15258>; companion page <https://xavriley.github.io/HighResolutionGuitarTranscription/>. On the entire GuitarSet zero-shot, Basic Pitch note-level onset P/R/F at 50 ms is **54.6 / 85.0 / 66.1**, while their adapted high-resolution model (GuitarSet + 79 aligned annotations) reaches **83.9 / 85.5 / 84.7**. Basic Pitch's high recall but low precision in that setting is a pattern relevant to RiffTrace's bundled/local precision (0.370/0.405) and suggests onset note-event precision is a major weakness. Their paper explicitly notes limits: mostly clean jazz guitar, no distortion/effects, bends/slides/harmonics not handled; no code repository link was found from the companion page during this review.

### 2.3 Guitar-specific transcription and tablature assignment

- **FretNet (Cwitkowitz, Hirvonen, Klapuri, ICASSP 2023):** <https://arxiv.org/abs/2212.03023>; code <https://github.com/cwitkowitz/guitar-transcription-continuous>. Continuous-valued pitch contours anchored by string/fret using a 6-channel harmonic CQT (4 octaves, 3 bins/semitone, first five harmonics and subharmonic of E2), 22,050 Hz, hop 512, three CNN blocks (16/32/48 filters) with tablature, deviation, and onset heads. On GuitarSet CV, frame multi-pitch F1 is essentially tied with TabCNN (0.818 vs 0.820), tablature frame F1 is 0.727 vs 0.717, and string-dependent note precision improves sharply (**0.678 vs 0.398**) with lower recall (0.419 vs 0.486; F1 0.506 vs 0.430). Removing the onset head increased recall to 0.559 but lowered precision to 0.490, confirming the precision/recall role of explicit onset prediction. This is acoustic GuitarSet evidence, not electric EGSet12 evidence; the repository's README is a research codebase, its top-level `LICENSE` returned 404, and it depends on `amt-tools`/TensorFlow, so it is not a drop-in offline replacement today. Still, it is a strong design reference for adding onset-aware note grouping and string-aware training later.
- **SynthTab (Zang et al., ICASSP 2024):** <https://arxiv.org/abs/2309.09085>; repo <https://github.com/yongyizang/SynthTab>. Large synthesized guitar tablature dataset (~13k hours from DadaGP across timbral profiles, with known rendering bugs noted in README) . Pre-training TabCNNx4 on SynthTab improves cross-dataset performance and mitigates overfitting (e.g. pre-trained without fine-tuning: GuitarSet tab F1 43.1, multi-pitch F1 70.2; paper concludes pre-training + fine-tuning consistently helps, while unseen-guitar generalization remains hard). README states the dataset is CC BY-NC 4.0 (non-commercial) and nearly 2 TB, so it is a research/pretraining investment, not an immediate bundled asset.
- **MIDI-to-Tab (Edwards et al., 2024):** <https://arxiv.org/abs/2408.05024>. Symbolic string assignment (not audio transcription); shows the guitar tablature problem has many valid fingerings: their model agrees with ground-truth string only 73.18% while guitarists significantly preferred it over commercial baselines in a 15-guitarist user study, and ground truth had max chord stretch 6 vs 12 for the model. Takeaway for RiffTrace: exact `(string, fret)` is an imperfect proxy for playable/correct fingering; report alternate-fingering oracle/tolerance and consider open-string/playability priors rather than chasing 100% exact Position.
- **GOAT (Loth et al., ISMIR 2025):** <https://arxiv.org/abs/2509.22655>. High-quality DI electric-guitar dataset (~5.9 h unique + 29.5 h amp-augmented) with Guitar Pro and tablature annotations, techniques, and MIDI/tab baselines. Potentially valuable future training/evaluation resource; license/access details were not verified here.

### 2.4 What the literature suggests about priorities

- Domain mismatch on electric guitar is real and significant (Pedroza et al.); **Guitar-TECHS and EGSet12 show data diversity and EGFx-style effects matter**, especially for tablature/Position and recall.
- Basic Pitch's generic note decoder produces onset/decoding precision problems (Riley et al.; Basic Pitch's own heuristic-decoding limitation); **preserving raw posteriors and improving onset/duplicate decisions is a high-leverage, low-cost next step**.
- Explicit onset modeling improves note precision in guitar-specific models (FretNet), and "melodia trick"/frame-difference decoding heuristics in Basic Pitch can fabricate or fragment notes.
- Tablature is ambiguous (MIDI-to-Tab); **Position gains also come from better pitch/onset input and from accepting/reporting alternate fingerings**, not only solver weights.

---

## 3. Repo-specific diagnosis and concrete improvement opportunities

### 3.1 Evaluation and measurement gaps (fix first)

- **Raw information is thrown away:** `BasicPitchTranscriber` captures `_model_output` and discards it (`transcription.py:193`), using only event amplitude as confidence (`transcription.py:205-219`). Basic Pitch's raw `onset`/`note`/`contour` arrays are available from the same call. Without them we cannot tell whether a missed reattack had a strong onset posterior, whether a false positive was a leakage harmonic with zero onset evidence, or whether confidence is calibrated.
- **Evaluation is single-config and coarse:** `evaluate_clip` hardcodes `AnalysisSettings()` and default pipeline config (`accuracy.py:413-421`), so A/B tests of thresholds/cleanup need code changes. The manifest validator rejects audio outside 3–8 s (`accuracy.py:43-45,187-193`), preventing full-length EGSet12 or longer holdout evaluation. Metrics have no onset-error distribution, no harmonic-interval FP breakdown, no repeated-note recall, no chord/dense-polyphony split, no calibration, and no confidence intervals; Position has no alternate-fingering allowance.
- **Tiny, partially derived ground truth:** EGSet12 manifest excerpts are 0–8 s (12 of 12 clips, ~96 s of 379.8 s) and events/expectedGrid come from Guitar Pro/JAMS material; `backend/tests/fixtures/guitar/README.md` notes ground truth is best-effort for bundled clips. The grid expected labels reflect notation intent, while human performance timing can deviate from the nominal grid. Tuning to all 12 clips would overfit.
- **RiffTrace's EGSet12 numbers are already strong compared with bundled/local P (0.778 vs 0.370/0.405).** The bundled/local low precision suggests distortion/reverb/bleed cases are the larger precision problem, whereas EGSet12 is already high precision with lower recall (0.632). Any global threshold change will trade these regimes; track all three benchmarks separately.

**Concrete evaluation additions (no model changes):**

1. Add optional arguments to `accuracy.py::evaluate_clip` / `evaluate_manifest` for `AnalysisSettings` and `AnalysisPipelineConfig` so configs can be swept without changing defaults or fixtures.
2. Add a diagnostic dump per predicted/truth event: pitch, onset, confidence, matched status, onset error, predicted/true position, flag set, Basic Pitch onset/frame peak at start (once raw output retained), nearest lower/higher detected parent and harmonic interval, and whether a same-pitch repeat is nearby. Classify FPs as `harmonic-relation`, `duplicate/fragment`, `subharmonic`, `spurious`, `onset-shift`; classify FNs as `missed-reattack`, `suppressed`, `merged`, `gated`, `out-of-range`, `polyphony-capped`, `pitch-error`.
3. Add metrics: P/R/F1 at ±25/50/75 ms; per-class recall (mono vs chord, repeated same-pitch vs unique, low vs high fret); FP distribution across harmonic intervals; Position "exact or valid alternative" oracle (see below); grid confusion matrix and score margin; bootstrap 95% CIs over clips/notes.
4. Make full-length/multi-excerpt evaluation possible in a research runner (not necessarily the fixture CI gate), and add held-out CC-BY-4.0 data (GuitarSet / Guitar-TECHS) for tuning and final validation separate from EGSet12.

### 3.2 Same-pitch reattacks, duplicates, and dense chords

**Evidence:**

- Current rule preserves repeated same-pitch attacks only if spacing is at least 250 ms and an onset peak is within 40 ms of the later start (`transcription.py:39-40,239-251`; `docs/product-spec.md:107`).
- Manifest timing analysis (`backend/tests/fixtures/guitar/local/egset12/manifest.json`) shows:
  - **EGSet12-02:** 23 events over 21 onsets; **15 same-pitch repeat intervals < 250 ms**, minimum **0.183 s**.
  - **EGSet12-04:** 72 events over 18 onsets (repeated four-note chords); **36 same-pitch repeat intervals < 250 ms**, minimum **0.120 s**.
  - **EGSet12-06:** 126 events over 21 onsets (six-note chords throughout); **9 onsets contain the same pitch on two strings**, e.g. MIDI 64 on `(string 1, fret 0)` and `(string 2, fret 5)` at 4.614 s, 5.256 s, 5.544 s.
- `deduplicate_same_pitch` clusters overlapping same-pitch notes, splits only on end-of-gap or `_is_distinct_reattack`, and picks one cluster winner (`transcription.py:254-295`). Two overlapping same-pitch detections at 120–183 ms spacing cannot be preserved as separate attacks regardless of onset evidence. `notes_from_events` runs deduplication then caps at 6 simultaneous notes (`transcription.py:685-691`; `MAX_SIMULTANEOUS_NOTES = 6`, line 35). Six-string chords with a duplicate pitch can therefore lose a real note either to same-pitch collapse or to the 6-note cap if a phantom survives.

**Recommendation (quick post-processing win, but evidence-gated):**

- Carry per-note onset evidence from Basic Pitch's raw `onset` posterior (e.g. max onset activation in a small window around note start, or onset peak position) and combine it with percussive onset peaks.
- Replace the hard 250 ms floor with a two-tier rule: (a) keep a conservative refractory floor (e.g. calibrate between 80–150 ms, not per-fixture), and (b) split overlapping same-pitch detections only when onset evidence is strong at the later attack and the later note's frame energy/reattack shape supports a new attack. Keep the existing fragment test (`test_deduplicate_same_pitch_collapses_fragments_without_distinct_reattack`) and add tests at 120/180 ms spacing with/without onset evidence.
- Avoid simply lowering the spacing threshold without onset evidence: the prior "onset-aware overlap dedup splitting without spacing+tolerance" experiment produced extra fragments (see §5).
- For duplicate-pitch chords on two strings, recognize the pitch-pitch limitation: Basic Pitch cannot tell unison string assignments from pitch alone. Near-term, do not force one; quantify its effect on EGSet12-06 (it creates FNs and possibly Position mismatches). Medium-term, a string-aware model or solver evidence (neck position consistency, previous/next notes) could hypothesize a duplicate; at minimum report it as an upper-bound/ambiguity issue rather than tuning dedup around it.
- Expected impact: likely raises recall on EGSet12-02/04 repeated-chord passages (where min spacing is below 250 ms) and could improve Position if fewer notes are dropped before Viterbi grouping. Risk: fragmenting sustained distorted notes; validate via FP/duplicate counts and all three benchmarks. Pointers: `transcription.py::_is_distinct_reattack`, `deduplicate_same_pitch`, `notes_from_events`; tests in `backend/tests/test_analysis_pipeline.py:433-475,708,894`.

### 3.3 Harmonic suppression and confidence calibration

**Evidence:**

- `suppress_harmonic_phantoms` sorts by confidence and removes a candidate if its pitch is +12/+19/+24/+28/+31/+34/+36 semitones above a stronger accepted parent, its confidence/parent confidence `< 0.65`, and it either starts within ±75 ms of the parent or begins during the parent's sounding tail (`transcription.py:572-616`).
- This rule cannot suppress false fundamentals **below** a parent (negative intervals absent; Basic Pitch issue #205 "False fundamentals").
- Conversely, it can delete legitimate notes: an octave (`+12`), octave+fifth (`+19`), or two-octave (`+24`) chord tone is common in real guitar chords. If the upper note's amplitude/frame confidence is less than 0.65 of the stronger lower note and it begins within 75 ms, it is suppressed even if it has its own onset. Dense chords (EGSet12-06) and full strums are the highest-risk cases; this is a hypothesis to test with the proposed diagnostic counts.
- Confidence is just Basic Pitch's mean frame activation (`note_creation.py:439,508`), not calibrated probability. The confidence gate threshold is `max(0.10, 0.25 * median confidence of non-protected notes)` (`transcription.py:637-683`), a relative rule that behaves differently on sparse vs dense/dirty audio.

**Recommendations (medium priority; some quick experiments):**

1. **Keep raw posteriors and add per-note features:** onset activation at note start, onset peak offset, frame activation trajectory (attack/decay, re-attack dip), and perhaps activation at harmonic intervals. Use these in cleanup and confidence gating, and log them in diagnostics. No model change required.
2. **Test suppression ablations by harmonic interval and context** on all three benchmarks plus synthetic harmonic/strum tests: e.g. leave-one-interval-out, separate near-onset (simultaneous chord onset) from delayed tail suppression, and do not suppress candidates with a strong independent onset posterior unless tail evidence clearly indicates leakage. Do not tune to EGSet12 clips individually; use grouped/holdout validation.
3. **Add subharmonic/false-fundamental cleanup carefully:** test negative intervals (`-12`, `-19`, `-24`) only with spectral/harmonic evidence (e.g. candidate fundamental energy weak relative to the upper note's harmonic structure, short-lived candidate, onset near upper attack/tail) and low confidence ratio. Avoid deleting genuine root notes of power chords or drop-tuned low strings; keep out-of-range notes flagged rather than dropping via Basic Pitch frequency bound changes.
4. **Calibrate confidence:** compare raw amplitude, frame peak, onset strength, and a logistic/isotonic calibration against matched/unmatched status on validation data; use calibrated probabilities for suppression/gating thresholds. Risk: overfitting tiny fixtures; use cross-clip calibration and report calibration curves/ECE.
5. Expected effect: mainly **Note precision** (harmonics, false fundamentals, fragments) and **Note recall** (retaining real upper chord tones, preserving true reattacks); indirectly better Position via cleaner onset groups. Risks: over-suppression hurts chord recall; under-suppression hurts precision. Pointers: `transcription.py::suppress_harmonic_phantoms`, `confidence_gate_threshold`, `apply_confidence_gate`; tests `test_analysis_pipeline.py:519-574`.

### 3.4 Conditioning and onset refinement

**Evidence/observations:**

- Basic Pitch is trained on general audio; RiffTrace feeds it only the HPSS **harmonic** component (`transcription.py:74-125,187-194`), while HPSS percussive is used only for onset peaks.
- Onset refinement snaps every note start to the nearest percussive onset peak within ±40 ms (`transcription.py:374-409`), ignoring Basic Pitch's own predicted onset timing. On distorted/sustained guitar, HPSS percussive transients can be weak or smeared; onset detection may miss fast repeated attacks or snap to a nearby strum peak. Conversely, Basic Pitch's frame-based timing can be late/early due to hop/window alignment.
- `detect_percussive_onsets` uses default librosa onset detection on the percussive component with hop 512 (`transcription.py:128-153`), without tuning sensitivity/delta or combining onset likelihoods.

**Recommendations (experiments, not assumptions):**

- Ablate conditioning variants: raw bandpassed audio vs HPSS harmonic vs a small mix of harmonic + percussive; evaluate Note P/R/F1 and onset error on all three benchmarks. Because Basic Pitch was not trained on HPSS-filtered audio, HPSS may remove useful transient cues; however it may help distorted sustain. Measure, do not assume.
- Compare onset refinement strategies: current ±40 ms snap vs no snapping vs snapping to Basic Pitch's onset head peak vs fused onset score (Basic Pitch onset + percussive onset strength). Keep the rule that onset peaks still drive merge/reattack checks where useful.
- Expected effect: Note F1 (timing matches within ±50 ms, especially fast passages) and possibly Position (better onset groups). Risks: onset snapping changes which onset groups the Viterbi solver forms; test `test_onset_refinement_*` and grouping tests (`test_quantization.py:311-334`, `test_fretboard.py:480-516`). Pointers: `transcription.py::condition_audio_components`, `detect_percussive_onsets`, `refine_onsets`, `BasicPitchTranscriber`.

### 3.5 Rhythmic grid selection

**Code evidence and arithmetic (`quantization.py:56-80`):**

Grid score = mean absolute beat residual to nearest grid + `0.04 * log2(1/step)` + `0.015` if triplet. At zero residual:

| Grid | Step (beats) | Density penalty | Triplet bias | Total prior |
| --- | ---: | ---: | ---: | ---: |
| `1/8` | 0.5 | 0.0400 | 0 | **0.0400** |
| `1/16` | 0.25 | 0.0800 | 0 | **0.0800** |
| `1/8T` | 1/3 | 0.0634 | 0.015 | **0.0784** |
| `1/16T` | 1/6 | 0.1034 | 0.015 | **0.1184** |

Two concrete pathologies:

1. **Non-monotonic prior:** `1/8T` (finer in some positions and triplet) has a *lower* zero-residual score than straight `1/16` (0.0784 vs 0.0800). Exact ties are rare, so a noisy `1/16` performance can select `1/8T` — matching clip 04's `1/8T` vs expected `1/16`.
2. **Tolerance too tight in beat units:** moving from `1/8` to `1/16` costs 0.04 beats. That is 20 ms at 120 BPM, 16 ms at 150 BPM, and 13.3 ms at 180 BPM. Human microtiming and tempo estimation error commonly exceed this, so a true `1/8` performance with >~20 ms average jitter gets a lower residual on `1/16` — consistent with clips 02, 10, 12 selecting `1/16` instead of `1/8`.

Additionally, grid selection scores absolute beats from time zero (`snap_to_grid(beat, step)` in `quantization.py:34-35,62-67`) and ignores beat phase from `tempo.py:39`; a pickup, lead-in, or tempo estimation offset shifts every beat and can distort all residuals. However, changing grid anchoring may interact with measure/downbeat semantics in `docs/adr/0008` and is not a free change.

**Recommendations (medium, contract-aware):**

- First, expose grid candidate diagnostics in the evaluation report (per-candidate residuals and totals already exist in `GridSelectionDiagnostics`, `quantization.py:103-150`; `evaluate_accuracy.py` does not print them). Confirm which term drives each EGSet12 mismatch before changing the formula.
- Replace the linear penalty in beats with a **tempo-aware, tolerance-based model**: e.g. treat residual below a timing-noise threshold as near-zero (dead-zone/robust loss), or model residuals with a Gaussian/Laplace noise scale in seconds derived from tempo uncertainty and beat-consistency confidence, then add a monotonic per-grid complexity penalty. Fix the ordering so no triplet grid outranks a coarser/equally coarse straight grid without better onset evidence.
- Consider weighting onsets by confidence/evidence (filter weak phantom onsets) and clustering strums more robustly; currently `onset_group_beats` uses a fixed 30 ms window (`quantization.py:38-53`, solver config).
- Phase handling: test using `beat_frames`/phase to anchor residuals only as an experiment; if adopted, preserve the product contract for stored timing and downbeat/measure alignment, and consider phase-invariant scoring only if it does not regress triplet/known-grid unit tests.
- **Important:** phase-invariant scoring and density variants were already tried in this session and regressed triplet/known-grid tests (`backend/tests/test_quantization.py:254-310`). Do not simply lower/raise 0.04 or 0.015 or remove phase anchoring. Treat any scoring change as a new model-selection criterion validated on synthetic known-grid cases, triplet cases, bundled/local fixtures, and multiple EGSet12 excerpts — not fitted to 12 expected labels.
- Expected effect: directly improves **Grid accuracy** and notation projection quality, not the current Note/Position metrics (stored timing is unsnapped), unless weak onsets are also filtered before solving. Risks: confusing genuine triplets with straight subdivisions; overfitting to expectedGrid derived from notation. Pointers: `quantization.py::grid_score_components`, `select_rhythmic_grid`, `evaluate_grid_selection`, `_select_from_scores`; config in `analysis_pipeline.py:67-74`.

### 3.6 Position solver accuracy

**Evidence:**

- Position accuracy is 0.639 on EGSet12 (168/263 matched notes), 0.400 bundled, 0.200 local; low on EGSet12 clips 04, 12, 07, 02.
- The Viterbi solver (`fretboard.py:131-275`) uses fixed costs: fret movement 1.0, string jump 0.5, high-fret zone above fret 9 weight 0.25, soft hand-span limit 4 with span weight 12.0, zigzag 0.5. It groups notes by 30 ms onset window and enforces one active note per string (conflicts flagged).
- Preferred-zone bias against frets >9 can push high-position passages into lower positions with larger fret/string movement, and fixed weights were chosen/tuned earlier (including per-fixture tuning commit `220d994`), not learned from diverse data.
- Ground-truth tablature is one valid fingering; MIDI-to-Tab shows alternative fingerings can be equally/even more playable and exact string agreement around 73% while guitarist preference is high. Current Position metric has no alternate-fingering credit.
- Duplicate pitch on two strings (EGSet12-06) is collapsed before position solving, so position assignment for such dyads cannot reflect both strings.

**Recommendations:**

- **Measure Position ceiling/ambiguity:** for every matched note, compute whether the predicted `(string, fret)` is a valid playable alternative at that pitch/tuning and whether the phrase remains playable; report exact Position alongside "pitch matches and predicted fingering is playable/alternative" and an oracle upper bound where each TP is allowed to pick the closest valid position. This separates pitch/onset errors from finger-choice disagreements.
- **Inspect error structure first:** per-clip/fret-zone/chord-vs-single breakdowns, fret-movement totals, preferred-zone violations, and solver diagnostics for EGSet12 clips 04/12/07/02. Check how many errors are open-string vs fretted duplicates or high-fret passages (clip 04 uses frets around 8+; zone bias may matter). Do not tune on these clips alone.
- **Lightweight solver improvements:** learn/calibrate weights (fret movement, string jump, zone/prior per fret, open-string preference, chord-shape/hand-span penalty, zigzag) on held-out tablature from GuitarSet/Guitar-TECHS or other licensed data, with EGSet12 held out. A small log-linear/learned reranker over Viterbi candidate positions is lower-risk than replacing the solver with a large model; constraints (one note per string, string-overlap flags, canonical trimming, locks) must remain.
- **Duplicate-pitch/unison support:** decide whether the Note model can emit two Notes with the same pitch/onset on different strings; currently `deduplicate_same_pitch` prevents it. This is a larger design change touching note matching and solver; first quantify how much of EGSet12-06 F1/Position comes from 9 duplicate-pitch onsets.
- Expected effect: modest Position gains from better pitch/onset input and calibration; potentially larger gains on high-position/alternate-fingering passages if weights are learned on diverse data. Risks: tuning to EGSet12 GP fingerings, non-generalizable weight changes, disrupting lock/trimming behavior. Pointers: `fretboard.py::solve_positions`, `_group_assignments`, `_note_candidates`, `SolverConfig` in `analysis_pipeline.py:76-87`; tests in `backend/tests/test_fretboard.py`.

### 3.7 Model and data investments (larger, higher upside)

**Options, from lowest to highest integration cost:**

1. **Fine-tune Basic Pitch on guitar/electric data, or train a small Basic-Pitch-compatible decoder/student.** Basic Pitch is Apache-2.0, tiny, already runs offline via CoreML, and has multiple serializations ([README](https://github.com/spotify/basic-pitch#model-runtime)). Fine-tuning/additional training data could address the electric-domain gap while retaining the existing pipeline and runtime. Needs a training environment (not the local Python 3.11/CoreML-only runtime), careful dataset licensing, and holdout evaluation. Data candidates: GuitarSet (CC-BY-4.0, acoustic hex JAMS with string/fret), Guitar-TECHS (CC-BY-4.0, electric, diverse hardware, MIDI labels), EGSet12 (CC-BY-4.0, keep strictly for evaluation to avoid contamination), tone/effect augmentation using EGFxSet-style guitar effects (as in Pedroza et al.), optionally SynthTab (CC BY-NC 4.0, non-commercial and 2 TB; check compatibility before using). GOAT (ISMIR 2025) is a promising future electric dataset after license review.
2. **Adopt/replicate a lightweight onset-aware guitar model (e.g. FretNet/TabCNN-style with explicit onset head).** FretNet's explicit onset head and string/fret outputs address precision and position jointly, and its architecture (3 small CNN blocks, 22,050 Hz) is plausibly CPU-feasible. However, published evidence is on acoustic GuitarSet, code is research-grade with unresolved licensing/packaging, and TensorFlow is not in the local pinned runtime; would require porting/exporting to ONNX/CoreML and electric-domain training.
3. **High-resolution/domain-adapted model (Riley et al.-style) or larger pretrained model.** Published zero-shot GuitarSet gains are compelling, but the evaluated material is mostly clean jazz guitar without distortion/effects/bends, code/weights licensing was not confirmed here, and model size/inference cost may conflict with synchronous local analysis of up to 60 s audio (`docs/architecture.md:147`). Consider only after establishing a tab/electric benchmark and CPU latency budget.
4. **Dataset expansion as a first-class investment:** build a licensed internal/eval set with clean, distorted, humbucker/single-coil, amp-mic/DI, strumming/arpeggio, palm-mute, bends, fast repeated notes, and high-fret passages. Use GuitarSet + Guitar-TECHS for training/held-out dev, EGSet12 full-length for external test, and preserve bundled/local fixtures as regression smoke tests. Always keep a composer/player-grouped split by clip/piece to prevent leakage.

**Expected effect:** larger potential Note recall/F1 and Position/TDR gains than post-processing alone; Pedroza et al. and Guitar-TECHS provide direct evidence that electric/effects data diversity improves EGSet12 tablature metrics. **Risks:** dataset licenses (CC-BY attribution; SynthTab non-commercial), annotation mismatch (GuitarSet is acoustic hex; EGSet12/Guitar-TECHS labels differ), overfitting to small public sets, download/compute costs, CoreML/ONNX export/parity issues, and runtime regressions. Validate against held-out clips and latency/memory budgets, not only offline accuracy.

---

## 4. Prioritized roadmap

### Phase 0 — Instrumentation and evaluation (days; no accuracy claim yet)

| Change | Purpose | Pointers |
| --- | --- | --- |
| Retain Basic Pitch `model_output` in `BasicPitchTranscriber` behind an internal/diagnostics option and derive per-note onset/frame features | Enables evidence-based cleanup and error taxonomy | `backend/app/services/transcription.py:163-225` |
| Add configurable settings/pipeline config to `evaluate_clip`/`evaluate_manifest` | Fast, reproducible ablations without editing defaults | `backend/scripts/accuracy.py:399-443` |
| Add per-note match/diagnostic dump + richer metrics (onset tolerance curve, FP harmonic-interval histogram, repeat recall, chord/mono split, Position alternative oracle, grid candidate diagnostics, bootstrap CIs) | Understand why each benchmark fails before tuning; prevents overfitting | `accuracy.py:517+`, `evaluate_accuracy.py`, `quantization.py:103-150` |
| Extend research-only evaluation to multiple/full-length EGSet12 excerpts and a held-out CC-BY guitar set | Reduce variance from 12×8 s excerpts and separate tuning from test | `accuracy.py:43-45,187-193`, fixture README |

### Phase 1 — Quick, isolated post-processing wins (days–weeks)

1. **Evidence-gated same-pitch reattack splitting** using raw Basic Pitch onset posterior + percussive peaks; replace hard 250 ms floor with conservative refractory floor + onset evidence; add 120/180 ms repeat tests. Expected: recall/F1 gain on clips 02/04 and repeated-note riffs; watch fragment FP rate. Files: `transcription.py:239-295`, tests `test_analysis_pipeline.py:433-475,894`.
2. **Harmonic-suppression evidence ablation:** test interval subsets, separate near-onset vs tail, add strong-independent-onset protection, and investigate subharmonic false fundamentals (`-12/-19/-24`) with spectral evidence. Expected: precision gain and/or chord recall gain; risk of over/under-suppression. Files: `transcription.py:572-616`.
3. **Confidence calibration/feature-based gating:** compare mean frame activation with onset activation/frame peak/calibrated score; calibrate thresholds on held-out clips, not per fixture. Expected: precision/recall balance and fewer weak-bleed notes. Files: `transcription.py:637-683`.
4. **Conditioning/onset-refinement ablations:** raw vs harmonic vs blended input; Basic Pitch onset posterior vs percussion-snapped onsets. Expected: onset-match/F1 improvement on distorted/fast passages. Files: `transcription.py:74-153,187-194,374-409`.

### Phase 2 — Algorithm redesign with stronger validation (weeks)

5. **Grid-selection redesign:** fix non-monotonic prior, replace beat-scaled linear penalty with tempo/noise-aware tolerance model, incorporate onset confidence/evidence, test beat phase only with contract review. Validate on synthetic known grids/triplets + all benchmarks, with multiple excerpts and no tuning to 12 EGSet12 labels. Expected: Grid accuracy improvement (e.g. fixing the 02/04/10/12 over-selection patterns); no direct Note/Position metric effect. Files: `quantization.py:34-100`, `analysis_pipeline.py:67-74`.
6. **Position solver validation and reranking/weight learning:** analyze error structure, add alternative-fingering metric, tune/learn costs on held-out licensed tablature, quantify duplicate-pitch ceiling (EGSet12-06). Expected: Position gain, especially high-fret/alternate-position passages; preserve solver constraints/tests. Files: `fretboard.py:88-275`, `analysis_pipeline.py:76-87`.
7. **Decide duplicate-pitch/unison policy:** quantify F1/Position impact of same-pitch dyads (EGSet12-06) and whether a pitch-authoritative model can represent them cleanly; avoid ad-hoc dedup hacks. Files: `transcription.py:254-295,685-691`, `fretboard.py`.

### Phase 3 — Model/data investments (weeks–months)

8. **Fine-tune/adapt a lightweight guitar model (Basic Pitch or FretNet/TabCNN-style with onset head) on diverse electric + acoustic data**, export via CoreML/ONNX/TFLite for offline Python 3.11 use, keep fallback to current Basic Pitch. Validate held-out electric/clean/distorted + latency. Data: GuitarSet, Guitar-TECHS, EGFx-style tone augmentation; keep EGSet12 held out; review SynthTab/GOAT licenses.
9. **Build a robust internal benchmark** with more clips/players/tones, manual or carefully aligned ground truth, and alternate-fingering annotations; track per-clip and pooled metrics with confidence intervals. Use EGSet12 full-length and other public CC-BY sets as external tests, not tuning targets.

---

## 5. Ideas already tried/rejected (do not repeat as-is)

1. **Phase-invariant grid scoring / density penalty variants:** regressed triplet and known-grid tests. Any grid change must preserve/expand `backend/tests/test_quantization.py` cases (`test_grid_score_zero_residual_scores_show_density_and_triplet_penalties`, tie-break/triplet preference tests) and be evaluated as a new scoring model, not a constant tweak.
2. **Onset-aware overlap dedup splitting without spacing + tolerance:** caused extra note fragments. Reattack splitting must require both spacing sanity and strong onset/evidence, with explicit fragment tests and FP monitoring.
3. **Capping Basic Pitch `maximumFrequency` to the guitar range to discard out-of-range detections:** incompatible with the pitch-authoritative contract and `out-of-range` flagging (`docs/adr/0004`, `docs/product-spec.md:27,64,76,90`). Basic Pitch zeroes bins outside bounds before note creation (`note_creation.py:314-343`), so narrowing bounds would silently drop notes rather than retain them flagged. Keep frequency bounds broad; fix false positives in cleanup/calibration and preserve out-of-range notes.
4. **Per-fixture or per-clip threshold tuning (`220d994` style):** do not tune to individual fixtures; use grouped/holdout validation and require consistent gains across datasets/error classes.

---

## 6. Measurement and validation plan (including EGSet12 robustness)

### 6.1 Dataset use and avoiding overfitting

- **Do not tune on all 12 EGSet12 clips.** Use EGSet12 as an external evaluation set or with leave-one-clip-out/grouped cross-validation; if developing on EGSet12 is unavoidable, split by piece into dev/test subsets and report untouched test results. Add an independent held-out set from GuitarSet/Guitar-TECHS (CC-BY-4.0) with the same evaluation script, acknowledging label-source differences.
- **Expand EGSet12 coverage:** current 12×8 s excerpts (~96 s) omit most of the 379.8 s dataset and may overrepresent opening phrases. Evaluate multiple non-overlapping 8 s windows per piece and full-length analysis (memory/runtime permitting; uploads are ≤60 s, full tracks average ~32 s). Keep the 12 first-excerpt manifest as a stable smoke/regression set, and add a separate multi-excerpt/full-length manifest or research runner so results are comparable over time.
- **Ground-truth caveat:** manifest timing/expectedGrid are derived from Guitar Pro/JAMS material (see attribution in `backend/tests/fixtures/guitar/local/egset12/manifest.json` and fixture README). Human timing may deviate from nominal notation grid, and GP string/fret is one valid fingering. Verify audio alignment of event times; report grid confusion with adjacency classes (`1/8`↔`1/16`, straight↔triplet) and margins rather than only exact grid; report Position as exact + playable/alternative-fingering oracle. A predicted `1/16` for an `1/8` piece is a notation-fit error, not necessarily a transcription failure; still, product Grid accuracy requires exact selection.
- **Bundled/local caveats:** bundled ground truth is best-effort (2 clean, 2 distorted, tiny); local has 2 nonredistributable clips. Use them as regression/sanity and distortion/clean regime checks, not statistically strong evidence. Pool metrics (micro) can be dominated by dense clips; always show per-clip scores and macro averages/medians as well.
- **Confidence and significance:** with 2–12 clips, differences of a few notes can swing F1 by several points. Report bootstrap 95% CIs clustered by clip (and note-level where appropriate), effect sizes, and per-clip wins/losses. A change should improve multiple datasets or a clearly identified error class, not one micro-F1 number on EGSet12.
- **Evaluation protocol:** freeze the baseline (`2fd2f49`) results; run ablations with fixed seeds/deterministic model; log config, package/model version, and per-clip metrics; separate tuning/dev from final test; re-run all three benchmarks plus unit tests after each accepted change. Final verification should follow repo workflow (`./scripts/check`, `./scripts/check-e2e` as required by repo instructions).

### 6.2 Metrics to add to `backend/scripts/accuracy.py` (research seam)

- Existing: exact-pitch ±50 ms one-to-one Note P/R/F1, exact Position among TPs, per-clip Grid accuracy, pooled aggregate. Keep these as canonical regression metrics and definitions in fixture README.
- Add: onset tolerance sweep (±25/50/75 ms); per-clip macro and micro; FP/FN diagnostic categories; per-note `(pitch, string, fret, fret zone, chord vs single, repeated vs unique, confidence)` slices; Position exact + playable-alternative oracle; grid candidate residuals/scores/margins and confusion matrix; confidence calibration (reliability/ECE) once raw posteriors exist; analysis runtime and peak memory for model changes.
- Tests: unit tests for new metrics (one-to-one matching, alternative fingering, grid confusion) without changing existing assertions; add fixture-like synthetic audio/event tests for repeated notes at 120–183 ms and harmonic octave/fifth chords.

### 6.3 Acceptance bar for changes

- No regression in existing unit tests (especially cleanup, reattack, grid triplet/known-grid, solver/lock/trimming).
- Note P/R/F1: at least no regression on any benchmark; target improvements on EGSet12 recall/F1 and/or bundled/local precision with corroborating error-diagnostic counts (e.g., fewer harmonic FPs, preserved reattacks) and CIs excluding zero where possible.
- Position: report exact + alternative oracle; accept weight/calibration changes only if gains generalize across held-out clips/players and do not harm lock/trimming or P/R/F1.
- Grid: correct known synthetic grid cases and reduce grid confusions on multi-excerpt EGSet12 and held-out data without degrading triplet recall; report score margins, not just accuracy.
- Runtime: no unacceptable latency/memory regression on CPU/CoreML for ≤60 s uploads; new models must load offline and keep Python 3.11 compatibility.

---

## 7. Uncertainties and sources that could not be verified

- **Basic Pitch issue #205:** title/state "False fundamentals" verified from GitHub page; GitHub API returned no data and the HTML body could not be extracted reliably in this session, so no specific pitch/octave example from the issue is relied upon here beyond the open issue title/class of false-fundamental error.
- **Riley et al. code/weights:** companion page and paper verified; no direct code repository link found, and the paper's scope is mostly clean jazz guitar without distortion/effects, so production suitability/offline feasibility is unverified.
- **FretNet code:** public repo verified, but top-level LICENSE returned 404 and it relies on TensorFlow/amt-tools/GuitarSet research scripts; practical offline packaging/licensing is unresolved.
- **SynthTab licensing/size:** README states CC BY-NC 4.0 for the dataset and documents rendering bugs; repository LICENSE file text was fetched but dataset licensing should be reviewed before any commercial use. Not evaluated locally.
- **Guitar-TECHS / GuitarSet / EGSet12 licenses:** verified CC-BY-4.0 via Zenodo records (14963133, 3371780, 11406378); attribution obligations apply. GOAT license/access not verified.
- **EGSet12 ground-truth derivation:** manifest attribution and event timestamps indicate Guitar Pro/JAMS-derived labels; exact audio alignment and whether performance timing vs notation quantization affects the ±50 ms metric was not re-annotated here. Validate against the source `.gp`/`.jams` files before making strong per-clip claims.
- **Basic Pitch fine-tuning feasibility:** runtime/export paths (CoreML/ONNX/TFLite) are documented and the model is Apache-2.0, but the training code and export parity were not tested in this review; local runtime pins no TensorFlow.
- **No benchmark rerun was performed for this note:** the numeric baseline is the current reported run (commits `80a11fc`, `677c490`, `2fd2f49`); per-clip grid mismatch details and low-F1/low-Position clip lists are from that reported evaluation.

---

## 8. Source and code reference index

**Primary papers/datasets/repositories**

- Bittner et al., *A Lightweight Instrument-Agnostic Model for Polyphonic Note Transcription and Multipitch Estimation* (ICASSP 2022): <https://arxiv.org/abs/2203.09893>
- Basic Pitch repository (Apache-2.0): <https://github.com/spotify/basic-pitch>; `inference.py`: <https://github.com/spotify/basic-pitch/blob/main/basic_pitch/inference.py>; `note_creation.py`: <https://github.com/spotify/basic-pitch/blob/main/basic_pitch/note_creation.py>; issue #205: <https://github.com/spotify/basic-pitch/issues/205>
- Pedroza et al., *Leveraging Real Electric Guitar Tones and Effects to Improve Robustness in Guitar Tablature Transcription Modeling* (DAFx 2024): <https://arxiv.org/abs/2405.14679>
- EGSet12 dataset (CC-BY-4.0): <https://zenodo.org/records/11406378>
- Riley, Edwards, Dixon, *High Resolution Guitar Transcription via Domain Adaptation* (ICASSP 2024): <https://arxiv.org/abs/2402.15258>; companion: <https://xavriley.github.io/HighResolutionGuitarTranscription/>
- FretNet (ICASSP 2023): <https://arxiv.org/abs/2212.03023>; code: <https://github.com/cwitkowitz/guitar-transcription-continuous>
- SynthTab (ICASSP 2024): <https://arxiv.org/abs/2309.09085>; code/data: <https://github.com/yongyizang/SynthTab>
- Guitar-TECHS (ICASSP 2025): <https://arxiv.org/abs/2501.03720>; dataset (CC-BY-4.0): <https://zenodo.org/records/14963133>
- GuitarSet dataset (CC-BY-4.0): <https://zenodo.org/records/3371780>
- Edwards et al., *MIDI-to-Tab: Guitar Tablature Inference via Masked Language Modeling* (2024): <https://arxiv.org/abs/2408.05024>
- GOAT (ISMIR 2025): <https://arxiv.org/abs/2509.22655>

**Repository files/functions referenced**

- `backend/app/services/analysis_pipeline.py:10-103` — `FilterConfig`, `HpssConfig`, `BasicPitchConfig`, `OnsetRefinementConfig`, `HarmonicSuppressionConfig`, `MergingConfig`, `ConfidenceGateConfig`, `GridSelectionConfig`, `SolverConfig`, `DEFAULT_PIPELINE_CONFIG`.
- `backend/app/services/analysis.py:82-162` — `analyze_transcription` pipeline ordering and diagnostics.
- `backend/app/services/transcription.py` — constants lines 34-40; `condition_audio_components` lines 74-118; `detect_percussive_onsets` lines 128-153; `BasicPitchTranscriber` lines 163-225 (discard at 193); `_is_distinct_reattack`/`deduplicate_same_pitch` lines 239-295; `refine_onsets` lines 374-409; `merge_legato_vibrato` lines 459-560; `suppress_harmonic_phantoms` lines 572-616; `confidence_gate_threshold`/`apply_confidence_gate` lines 637-683; `notes_from_events` lines 685-720.
- `backend/app/services/tempo.py:30-54` — `detect_tempo`.
- `backend/app/services/quantization.py:26-170` — `grid_step_beats`, `snap_to_grid`, `onset_group_beats`, `grid_score_components`, `_select_from_scores`, `select_rhythmic_grid`, `evaluate_grid_selection`, `apply_grid_selection_with_diagnostics`.
- `backend/app/services/fretboard.py:35-275` — `calculate_hand_span`, `_note_candidates`, `_group_assignments`, `solve_positions`.
- `backend/scripts/accuracy.py` — `evaluate_clip` lines 399-443; `match_notes` lines 517-573; `evaluate_notes` lines 594+; duration validation lines 43-45,187-193.
- `backend/scripts/evaluate_accuracy.py` — CLI/report formatting.
- `backend/tests/test_analysis_pipeline.py` — conditioning/onset/harmonic/merge/reattack tests (e.g. 239,329-341,433-475,519-574,708,826-894).
- `backend/tests/test_quantization.py:254-334` — grid score, tie-break, onset grouping tests.
- `backend/tests/test_fretboard.py` — solver/grouping/flags/trimming tests.
- `docs/product-spec.md:25-27,42,58,64-76,90,101,107,146-158,173` — product contracts and acceptance criteria.
- `docs/architecture.md:88-96,139-147,169,175,181` — stack, pipeline, limits.
- `docs/adr/0004-pitch-authoritative-note-model.md`, `docs/adr/0008-performance-timing-and-notation-quantization.md`, `docs/adr/0009-viterbi-fretboard-solver.md`.
- `backend/tests/fixtures/guitar/README.md` and manifests under `backend/tests/fixtures/guitar/` — fixture schema, licenses, metrics, EGSet12 excerpt definitions.


## Follow-up implementation outcome

Implemented after the research note:

- **Raw posteriors retained:** `BasicPitchTranscriber` keeps Basic Pitch's `onset` posterior and records each Note's peak value near its start as `TranscribedNote.onset_strength`, propagated through onset refinement, merging, de-duplication, and 6-note trimming.
- **Evaluation instrumentation:** `evaluate_clip`/`evaluate_manifest` accept `AnalysisSettings` and `AnalysisPipelineConfig` overrides; `ClipEvaluation.diagnostics` records onset-tolerance scores (`±25/50/75 ms`), repeat recall, duplicate-pitch truth, harmonic-window false positives, pipeline stage counts, and grid candidate scores. `evaluate_accuracy.py --details` prints or serializes them.
- **Evidence-gated fast reattack preservation:** same-pitch repeats are preserved at `100–249 ms` spacing only with `onset_strength >= 0.65`; repeats at `>= 250 ms` still require a nearby percussive onset peak within `40 ms`. The `100 ms` floor prevents fragment splitting, and a sweep over `0.60–0.68` showed `0.65` as the conservative balance (lower thresholds split false harmonic fragments in clean-minor and dense EGSet12-06 chords).

Measured effect (same 18 evaluated clips; Note P/R/F1, exact Position, Grid):

| Dataset | Before follow-up | After follow-up |
| --- | --- | --- |
| Bundled CC0 (4) | P .370 / R .755 / F1 .497; Pos .400; Grid .750; TP40 FP68 FN13 | P .360 / R .755 / F1 .488; Pos .400; Grid .750; TP40 FP71 FN13 |
| Local private (2) | P .405 / R .625 / F1 .492; Pos .200; Grid .500; TP30 FP44 FN18 | P .405 / R .625 / F1 .492; Pos .200; Grid .500; TP30 FP44 FN18 |
| EGSet12 first 8 s (12) | P .778 / R .632 / F1 .698; Pos .639; Grid 8/12; TP263 FP75 FN153 | P .778 / R .649 / F1 .708; Pos .633; Grid 8/12; TP270 FP77 FN146 |

The change trades three bundled false positives for seven recovered EGSet12 true positives (notably fast repeated notes in clips 02 and 04) and two extra EGSet12 false positives. Diagnostics show EGSet12-02 repeat recall `16/20` and EGSet12-04 `39/72`, so sub-100 ms/weak-onset and noisy repeats remain the next recall target.

Experiments evaluated and **not shipped**:

- **Harmonic independent-onset protection:** protecting candidates with strong independent onset evidence at several thresholds/ratios only increased false positives.
- **Higher global confidence gate:** `ratio=0.60, floor=0.30` raised aggregate F1 slightly (about `.648 → .654` across the 18 cached clips) and improved all three groups, but broke 11 existing pipeline/API fixtures and was not validated broadly enough to change a global product default; keep `0.25/0.10` for now and revisit with calibration on held-out data.
- **Grid candidate diagnostics:** `--details` confirms EGSet12-04 expected `1/16` loses to `1/8T` by only `0.002` (`0.120` vs `0.118`) and EGSet12-12 expected `1/8` loses to `1/16` by `0.006` (`0.145` vs `0.139`). Raising triplet bias to `0.018` improves EGSet12 grid `8/12 → 9/12` by flipping only the near-tie in clip 04, but it reverses the resolution ordering (`1/8T` becomes more penalized than the finer `1/16`), so it was rejected as overfitting an unverified label. Density/deadzone variants remain rejected. A principled noise-aware redesign with synthetic triplet/known-grid validation is still needed.
- **Position ambiguity:** not yet implemented in the report; duplicate-pitch truth diagnostics now flag cases such as EGSet12-06 (`18` duplicate-pitch events), where per-pitch de-duplication and the 6-note cap can collapse real unisons. An alternate-fingering oracle should accompany the next Position solver pass.
