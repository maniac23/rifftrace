# What Else Can Improve Transcription Accuracy

Research note, 2026-12-19, against `main` at `96cccfa`.
Follow-up to [transcription-accuracy-improvements.md](transcription-accuracy-improvements.md) after the
frequency, harmonic-suppression, fast-reattack, and diagnostics work through PR #55.
This note was originally written against `main` at `96cccfa`; the implementation status appendix
below records the measurement and research-tooling work subsequently added in the same change.
No production thresholds or model defaults changed in that pass.

## Bottom line

The remaining error is no longer mostly "the detector cannot hear the note." It is split across
four places:

1. **Decisions made after Basic Pitch** — weak-event gating, repeated attacks under ~100 ms,
   harmonic/subharmonic cleanup, confidence values that are mean activation rather than
   probabilities, and a hand-weighted position solver.
2. **Missing attribution** — the current diagnostics count errors but cannot say which stage
   removed a missed reference note, whether a repeated attack was rejected by the 100 ms floor,
   or how much Position error is caused by fingering ambiguity versus wrong pitch/onset.
3. **Domain mismatch** — Basic Pitch is instrument-agnostic and was not trained on guitar; the
   main public guitar-only evidence says decoding, a second-stage verifier, and modest
   supervised guitar adaptation help, while high-gain electric tone remains a real failure mode.
4. **Evaluation headroom** — three small benchmark sets, EGSet12 only as first-8-second excerpts,
   no confidence intervals, no per-note dumps, and grid labels derived from Guitar Pro/JAMS.

The best order is: **fix measurement/attribution and cache posteriors first**, then run targeted
conditioning/reattack/cleanup/Position-oracle experiments, then decide whether a learned verifier
or fine-tuned front end is justified, and only then consider a different guitar-specific model.
Do not repeat global threshold, density/triplet-constant, max-pitch-cap, or independent-onset
harmonic experiments; those were already measured and rejected or broke contracts.

## What is already settled (do not propose unchanged)

- 60 Hz low-frequency floor; harmonic intervals `[12, 19, 24, 28, 31, 34, 36]`, 75 ms window,
  ratio 0.65, and tail suppression.
- Onset-aware same-pitch merge; fast reattack preserved for 100–249 ms only with Basic Pitch
  `onset_strength >= 0.65`; >=250 ms needs a nearby onset peak within 40 ms.
- Raw Basic Pitch onset posterior is retained as `TranscribedNote.onset_strength`.
- `accuracy.py --details` already reports tolerance scores, repeat recall, duplicate-pitch truth,
  harmonic-window FPs, stage counts, and grid candidates.
- Rejected: independent-onset protection for harmonic suppression (more FPs); phase-invariant or
  weighted grid scoring and density/triplet-bias tuning (regressed or overfit); a global confidence
  gate at 0.60/0.30 (11 existing tests broke, broad validation missing); a maximum-pitch cap
  (violates the pitch-authoritative/out-of-range contract).
- Current non-comparable reference points at `96cccfa`: bundled 4 clips P/R/F1 `.360/.755/.488`,
  Position `.400`, Grid 3/4; local 2 clips `.405/.625/.492`, Position `.200`, Grid 1/2; EGSet12
  first-8s excerpts `.778/.649/.708`, Position `.633`, Grid 8/12 (TP 270 / FP 77 / FN 146).
  EGSet12-02 repeat recall 16/20, EGSet12-04 39/72, EGSet12-06 has 18 duplicate-pitch truth
  events; clips 02/10/12 choose `1/16` where `1/8` is expected, 04 chooses `1/8T` where `1/16` is
  expected, by margins of 0.002–0.006.

## Produced by `backend/scripts/accuracy.py` now, and what it still cannot answer

`evaluate_clip` already accepted `analysis_settings` and `pipeline_config` overrides, so research
comparisons do not need edits to production defaults. The implementation appendix below adds
stage-attributed missed-note records, a false-positive taxonomy, Position oracles, and uncertainty
statistics. The following deeper research capabilities remain future work:

- **Missed-note attribution.** A truth note can disappear at Basic Pitch decoding, onset
  refinement, harmonic suppression, legato merge, confidence gate, same-pitch dedup, the 6-note
  cap, or position candidates. A per-note record should carry the final stage that removed it, raw
  onset/frame peaks at that pitch near the truth onset, and whether it was suppressed as a child or
  parent of another note.
- **False-positive taxonomy.** At minimum: octave/harmonic above an active note, subharmonic
  below an active note, duplicate-pitch fragment near a truth event, wrong pitch in a chord,
  right pitch at wrong onset (bucketed by onset delta), and sustained-note echo.
- **Position oracle.** Run the solver on ground-truth pitches/onsets and compare its positions to
  the annotated positions. This separates "solver cannot choose an acceptable fingering even
  with perfect notes" from "pitch/onset error put the solver in the wrong place." Also report
  exact Position, acceptable-alternative fingering (same pitch, valid string/fret, playable
  sequence), and error by string/fret zone/open string.
- **Uncertainty and slices.** Bootstrap over clips (and players where known), macro vs pooled
  micro, per-clip and per-class slices: repeat vs unique, chord vs single note, clean vs
  distorted, low fret vs high fret, standard vs alternate tuning. With 2–12 clips, a global
  aggregate hides clip-level swings; the Inlay team explicitly scored IDMT once and kept small
  subsets in view, which is the right discipline even though their corpus is much larger.
- **Full-length and excerpt reporting.** EGSet12 is 12 tracks averaging ~31.65 s (379.8 s total);
  the current manifest uses only the first 8 s of each (96 s). Add a research path for full tracks
  and multiple excerpts, reported separately from the short-fixture number.

## What primary sources add beyond the prior note

### 1. Basic Pitch decoding is a separate, cheap research surface

Basic Pitch 0.4.0's `predict()` runs inference and then calls `output_to_notes_polyphonic()`.
That decoder exposes `onset_threshold`, `frame_threshold`, `minimum_note_length`, `melodia_trick`,
and (on the decoder itself) `infer_onsets`; the current RiffTrace caller does not pass the last two.
The Inlay project's `tune_pitch.py` documents the useful pattern: run the network once per excerpt,
cache its posteriorgram, and score many decoder settings against the same cache. Their conclusion
from a threshold grid on GuitarSet was that the optimum was a plateau (their shipped threshold
configuration scored F1 `.779`; the best threshold-only candidate `.777` with a different
precision/recall split; older defaults `.740`). More importantly, a missed-note diagnostic found
that 0.1% of missed GuitarSet notes had essentially no onset activation, 80% were above .30, and
22% were above the .60 onset gate; their median frame activation was .413 against a .45 frame gate.
Basic Pitch requires *both* onset and sustained frame support, so a clear attack can be discarded by
the frame gate. This is direct evidence that blind threshold swings are not the lever, while a
cached-posterior research harness is high value.

Source: [Inlay pitch-tuning](https://github.com/Jack-Kroll/Inlay/blob/main/docs/pitch-tuning.md),
[Inlay note-verifier diagnostic](https://github.com/Jack-Kroll/Inlay/blob/main/docs/note-verifier.md),
[Inlay tune_pitch.py](https://github.com/Jack-Kroll/Inlay/blob/main/processing/tools/tune_pitch.py),
[Basic Pitch inference](https://github.com/spotify/basic-pitch/blob/main/basic_pitch/inference.py).
Inlay is an MIT-licensed engineering repo, not peer-reviewed, and its numbers are on GuitarSet
acoustic excerpts, not RiffTrace's fixtures.

### 2. A learned second-stage verifier is stronger than more threshold rules

The Inlay note verifier takes permissive onset candidates (peak >= .15 keeps 98.7% of reference
notes within 50 ms in their measurement, at 27.1 candidates per real note), reads a small patch of
posteriorgram plus a CQT alongside it, and predicts three things: whether a real note attacks
there, the onset-frame offset, and the string. The model is small (0.67M parameters), but the
audio pass is already running; their CQT adds about 2.5 s per 30 s of audio in their stack.
Reported held-out results: note F1 `.821 -> .898` on a held-out GuitarSet player versus their
best threshold decoder; their final held-out table reports GuitarSet player 05 note F1 `.902`,
string `.872`, tab F1 `.786`; Guitar-TECHS player P3 `.749 / .612 / .458`; IDMT `.853 / .597 / .509`
(nothing trained on IDMT). Their string head alone reaches `.858` from posteriorgram and `.879`
with CQT on that held-out player, while musical context alone manages `.644`. They also explain
why a threshold-only custom onset decoder tied with the shipped thresholds (`.799` vs `.797`):
a single activation value cannot distinguish a quiet real note from the octave of a loud note; the
surrounding harmonic-temporal patch can.

Sources: [Inlay README](https://github.com/Jack-Kroll/Inlay),
[note verifier](https://github.com/Jack-Kroll/Inlay/blob/main/docs/note-verifier.md),
[tab logic/caveats](https://github.com/Jack-Kroll/Inlay/blob/main/docs/tab-logic.md).
Caveats: non-peer-reviewed, one developer's measurements, acoustic and electric dry/amp data
differ from RiffTrace's clips, string-head performance degrades on unfamiliar domains, and their
string fusion uses one global weight.

### 3. Guitar-domain fine-tuning helps, but is modest and trades off tone regimes

Two independent lines of evidence:

- Inlay ported Basic Pitch to PyTorch, verified parity with the CoreML model (max absolute
  difference 2.6e-5 CPU / 1.5e-6 MPS on three excerpts), and fine-tuned it on GuitarSet players
  00–03, Guitar-TECHS P1/P2, and EGFxSet notes (clean and pedal-processed). They report having to
  match three undocumented training details (contour-label bin offset, weighted-positive onset
  loss, unit-norm kernels) or held-out accuracy fell. The final front end improves held-out
  Guitar-TECHS P3 note F1 `.731 -> .749` and IDMT `.850 -> .853`, is level on GuitarSet `.902`,
  and **worsens** the synthetic distortion diagnostic (`.543 -> .531`). The gain is real but small;
  their own docs warn not to over-read string/tab columns that retraining a verifier alone can move.
  Inlay is MIT; Basic Pitch is Apache-2.0.
- A 2026 CBMI paper, *Domain-Adaptive Fine-Tuning for Polyphonic Guitar-to-MIDI Transcription*
  (Alexe & Băicoianu, DOI `10.1109/cbmi70236.2026.11808349`), reports in its abstract that a
  piano-pretrained Onsets-and-Frames model improves from `.4758` to `.6112` note F1 on EGDB after
  GuitarSet fine-tuning (`.6082` mixed GuitarSet+GOAT, `.5376` GOAT-only; Basic Pitch `.5667`).
  I verified the citation and abstract metadata through the DOI but did not retrieve the full
  paper or code; treat the exact numbers and split details as secondary until read in full.

Sources: [Inlay fine-tune report](https://github.com/Jack-Kroll/Inlay/blob/main/docs/front-end-finetune.md),
[Inlay repository](https://github.com/Jack-Kroll/Inlay),
[CBMI DOI](https://doi.org/10.1109/cbmi70236.2026.11808349),
[Basic Pitch](https://github.com/spotify/basic-pitch).

The practical warning is the **distortion tradeoff**: Inlay's README reports high-gain amp
re-amping drops note precision from about `.90` to `.52`; training on two re-amped copies recovered
some distortion F1 (`.531 -> .624`) but cost about four GuitarSet points at the shipped threshold,
so they did not ship it. Any RiffTrace fine-tune must report clean and distorted fixtures
separately and cannot assume "more guitar training" fixes all tones.

### 4. Newer guitar-specific systems are real model options, not drop-ins yet

- **TART** (ISMIR 2026, [arXiv:2609.11904](https://arxiv.org/abs/2609.11904), paper CC BY 4.0) is
  a four-stage pipeline: audio-to-MIDI, expressive-technique classification, an audio-conditioned
  T5 encoder-decoder for string/fret assignment, and tablature generation. It reports zero-shot
  audio-to-MIDI F50 `.8135` averaged over GuitarSet, EGDB, Noisy GuitarSet, and Noisy EGDB
  (`.8740/.7900/.8220/.7680` respectively), string-fret tab F1 `.718`, and end-to-end tab F1
  `.5408`. That is substantially above the older Riley and FretNet baselines in its table on the
  electric/noisy slices. I did not find an official code or weight link on the arXiv page; the
  model depends on pooled guitar data including Guitar-TECHS and GOAT, and no CPU/macOS/CoreML
  latency or weight licence has been verified. It is a candidate for a bake-off, not an immediate
  dependency.
- **Noise2Fret** (ISMIR 2026, [arXiv:2608.30854](https://arxiv.org/abs/2608.30854); code MIT at
  [RiccardoVib/Noise2Fret](https://github.com/RiccardoVib/Noise2Fret); checkpoints at
  [Zenodo 23361924](https://zenodo.org/records/23361924), CC BY 4.0, GuitarSet and GOAT variants
  of 111 MB each) is a conditional 1D diffusion U-Net over pitch/string/fret logits. Its paper
  reports ~15M parameters, 341M operations per forward pass, and real-time factor 0.67 on an RTX
  3090. Its five auxiliary losses encode pitch-class distance, positional distance,
  circle-of-fifths distance, string similarity, and hand-span feasibility. Those losses are
  directly relevant to the Position solver even if the diffusion model itself is too expensive
  for local CPU inference. Diffusion CPU export, iterative latency, and quality on RiffTrace-style
  short clips are unverified.
- **FretNet and Riley et al. domain adaptation** remain from the prior note: FretNet is
  acoustic-GuitarSet-oriented and its repo licence is unresolved; Riley et al. reports strong
  acoustic numbers and domain adaptation, but no verified drop-in package. TART's comparison
  table (`.689` EGDB F50 for Riley, `.409` for FretNet in their setting) shows why acoustic-only
  model cards cannot be assumed to transfer to electric tracks.

### 5. Datasets and licence boundaries

- **GuitarSet** (CC BY 4.0): acoustic, six players, microphone + hex pickup; good for learning
  onset existence and string cues, not electric tone coverage. Inlay's negative result on hex
  pickup stems (`.788` note F1 vs `.817`) is a warning against assuming pickup stems match microphone
  guitar.
- **Guitar-TECHS** (CC BY 4.0): electric technique drills; useful for held-out-player validation
  and string/fret-like labels, but mostly non-open drills and limited songs.
- **EGSet12** (CC BY 4.0): electric evaluation tracks; current short excerpts are a development
  probe, not a held-out final test once tuned against them.
- **EGFxSet** ([Zenodo 7044411](https://zenodo.org/records/7044411), CC BY 4.0, 5.8 GB): clean
  tones and real pedal/amp effects on a 22-fret Stratocaster; useful for tone-robust augmentation
  and clean-vs-distorted slices. It is not a song-level tab benchmark by itself.
- **GOAT** is described in TART/Inlay as available by request for research (Inlay calls it CC BY
  4.0 but request-gated); do not treat it as automatically redistributable or commercial-use-safe.
- **SynthTab** is CC BY-NC 4.0 (~2 TB per prior note) — research pretraining only, not a
  commercial product dependency. **IDMT-SMT-GUITAR** is CC BY-NC-ND 4.0 and, per Inlay's model
  card, was used only to measure generalisation, never for training or shipped weights. **EGDB**
  is a useful benchmark name in the literature, but I did not verify a licence/access terms page;
  treat it as unverified for RiffTrace.

## Prioritized recommendations

### Quick wins (days to ~2 weeks; no new runtime dependency)

**Q1. Cached-posterior research harness + missed-note attribution.**
Add a research-only script/helper that runs Basic Pitch once per clip, saves the full returned
`model_output` (pickled/float16 or temp cache, never in Project JSON), and can re-run decoding and
RiffTrace post-processing from that cache. Use `output_to_notes_polyphonic` directly to sweep
`melodia_trick`, `infer_onsets`, minimum length, and thresholds against all current fixtures. Add
per-note FG records to diagnostics: final stage survived/removed, raw onset peak and frame peak at
the truth pitch within ±50 ms, spacing to previous same-pitch note, percussive peak offset, and
basic spectral harmonic ratios at the event. This turns every later experiment into seconds of
decode work and answers which stage loses the 146 EGSet12 false negatives.
Seams: `backend/app/services/transcription.py` (`BasicPitchTranscriber.__call__`,
`extract_onset_strength`), new `backend/scripts/` research helper, `backend/scripts/accuracy.py`
diagnostics. Tests: synthetic fake-posterior decoder tests and a cache-invalidating hash test;
do not change production default thresholds based on a cache sweep alone.

**Q2. Finish the fast-repeat investigation rather than lowering the global floor.**
Current preserved count is incomplete on EGSet12-02 (16/20) and -04 (39/72), and EGSet12-06
contains 18 duplicate-pitch truth events. First classify each missed repeat by spacing (<100 ms,
100–249 ms, >=250 ms), raw `onset_strength`, frame-activation dip/second rise, and whether it was
removed by merge, dedup, cap, or position trimming. Then test a replacement *local prominence*
rule (peak relative to neighboring frames and prior same-pitch frame rise, optionally combined
with a percussive onset peak) only for candidates that show a real dip/second attack. Keep
`_is_distinct_reattack` as the conservative fallback; do not simply lower the 100 ms/0.65 gates,
which prior experiments already showed fragments notes.
Seams: `transcription.py` (`deduplicate_same_pitch`, `_is_distinct_reattack`,
`merge_legato_vibrato`, `notes_from_events`, `high-resolution` onset extraction) and
`accuracy.py` repeat diagnostics. Tests: repeat intervals 60/90/110/240/260 ms with at least one
weak-onset and one strong-onset synthetic case, plus regression on `test_accuracy.py`; benchmark
EGSet12-02/-04/-06 and bundled/local clips.

**Q3. Conditioning and onset-refinement A/B, using the cache harness.**
The current path always runs a 60–5000 Hz bandpass + HPSS, feeds only the harmonic component to
Basic Pitch, and finds percussive onsets from the percussive component with librosa defaults.
That is sensible, but unverified against raw/bandpassed input and Basic Pitch's own onsets. Test
four inputs (raw, bandpassed, harmonic, harmonic+percussive blend) and four onset strategies
(none, current HPSS peak snapping, Basic Pitch onset-posterior peak, fused score), with timing
error histograms and all three benchmark sets. Inlay's tuning docs deliberately run raw mono
22.05 kHz audio with no EQ/gain normalization, and their threshold plateaus are on that path;
RiffTrace's HPSS may discard attack information useful to Basic Pitch. Expect modest changes;
report latency and do not change defaults unless the gain holds on electric, acoustic, clean, and
distorted slices.
Seams: `analysis_pipeline.py` config classes, `transcription.py`
(`condition_audio_components`, `BasicPitchTranscriber`, `detect_percussive_onsets`, `refine_onsets`),
`analysis.py`. Tests: deterministic onset boundary tests, silence/short-clip handling, existing
audio contract; benchmark full pipeline.

**Q4. Complete evaluation upgrades before tuning anything.**
Add to `accuracy.py`: (a) solver-on-truth position ceiling and acceptable-alternative /
unplayable-position breakdown; (b) per-note diagnostics and FP/FN taxonomy; (c) clip/player
bootstrap confidence intervals and macro alongside pooled micro; (d) full-length EGSet12
research mode plus multi-excerpt/full-track reporting; (e) confidence reliability (ECE/Brier)
using the raw activation features, not just confidence values. Keep the small committed fixtures
as fast regression; keep larger local/research manifests separate from the product contract.
Seams: `backend/scripts/accuracy.py`, `backend/scripts/evaluate_accuracy.py`, fixture README and
`backend/tests/test_accuracy.py`. Acceptance: the same frozen transcriptions produce stable,
reproducible tables and a `--details` output that explains each false positive and false negative
without needing a debugger.

**Q5. Spectral-evidence subharmonic/F0-leak cleanup (small, gated experiment).**
Current suppression only projects upward from a parent; it cannot catch a false lower fundamental
or subharmonic. Add candidate features from STFT/CQT (energy at candidate fundamental relative to
its own partials, energy at the upper note's harmonic multiples, attack coincidence, posterior
frame support) and test suppression of *lower* candidates only when they lack independent
fundamental/partial support. This is deliberately different from the rejected independent-onset
harmonic protection: it uses missing fundamental/partial evidence rather than onset timing alone.
Protect open low strings and low-register power chords; add synthetic subharmonic tests and
regression on local electric clips. If negatives are too rare or the rule costs true low notes,
stop at diagnostics.
Seams: `transcription.py` (`suppress_harmonic_phantoms`, `_harmonic_ratio`),
`analysis_pipeline.py` config, `accuracy.py` harmonic-FP breakdown. Tests: synthetic power chord,
octave, fifth, and true root below an upper note.

### Medium (weeks; algorithm and small-model work with held-out validation)

**M1. Learned candidate verifier / calibrated confidence gate.**
Start with a research-only candidate generator (permissive onset/frame peaks) and a tiny
feature-based classifier or CNN over cached posteriorgram patches (pitch ±24 semitones, prior ±10
frames), optionally adding a compact STFT/log-mel or CQT patch. Train on GuitarSet/Guitar-TECHS
training players with whole-player holdout and test on EGSet12; predict note existence, onset
offset, and optionally string. Apply it before dedup/gate/trimming, not as an extra hidden gate,
and report calibration. This is the best-evidenced path to recover weak/quiet notes without
adding threshold FPs, but it needs a new inference/runtime component (ONNX/export or pure
NumPy/SciPy initially) and approval if it adds a dependency; Inlay's CQT cost (~2.5 s per 30 s
audio) and CPU budget must be measured. Fall back to current Basic Pitch decoder if the verifier
is unavailable, and keep the pitch-authoritative contract and flags unchanged.
Seams: new helper used by `transcription.py` before `deduplicate_same_pitch`; diagnostics stage
counts in `analysis.py`; `accuracy.py` re-ranking metrics. Tests: fake verifier integration,
calibration reliability, no regression on existing stage count tests, latency benchmark.

**M2. Learned or calibrated string/fret placement, with the current solver kept as the safe core.**
The deterministic Viterbi currently uses hand weights (fret movement, string jump, preferred
zone, hand span, zigzag). Two low-risk improvements: add posteriorgram/CQT string probabilities
as unary costs (Inlay's held-out string signal is real, though one global fusion weight did not
generalize to a far domain), and learn the solver weights by maximising acceptable-fingering
accuracy on GuitarSet/Guitar-TECHS players, not by tuning on EGSet12. Also consider the five
playability constraints from Noise2Fret (positional distance, pitch-class/circle-of-fifths,
string similarity, hand span) as soft features for a learned reranker over a small set of
candidate fingerings per onset group. Preserve locked/confirmed notes, trimming, string-overlap
and `low-confidence` semantics; report exact and acceptable-alternative Position and the
oracle ceiling from Q4. Duplicate-pitch/unison support is a separate contract question: first
quantify the ceiling (EGSet12-06 has 18 duplicate-pitch truth events); do not silently relax
dedup until a model and UX can represent two same-pitch events.
Seams: `backend/app/services/fretboard.py` (`solve_positions`, candidate construction,
`_build_solver_inputs`), `transcription.py` optional string probabilities, `accuracy.py` position
diagnostics. Tests: existing Viterbi/trimming/locked-note tests unchanged by default; new
alternate-fingering and oracle tests; per-player holdout.

**M3. Tempo/grid model only after measuring tempo error.**
Prior simple grid changes overfit or regressed. Do not retune density/triplet constants. Instead
measure BPM and beat-phase error separately on full-length EGSet12 (if reference beat/tempo data
can be derived from the source annotations) and synthetic click/riff cases; Note matching uses
detected tempo consistently so BPM errors cancel for Note timing but distort grid residuals and
beat-based onset grouping. If tempo error is material, test a noise-aware grid choice with
per-note phase offsets and real duration constraints, validated on synthetic known grids and
multiple excerpts rather than 12 labels. Track grid confusion by clip, and report residual
distributions, not just the chosen grid. This is lower expected value than Note/Position work
unless full-length results show grid remains 8/12.
Seams: `backend/app/services/quantization.py` (`select_grid`,
`apply_grid_selection_with_diagnostics`), `tempo.py` (`detect_tempo`), `analysis.py` ordering.
Tests: synthetic straight/swing/triplet/odd-tempo signals and invariance checks; full-length
benchmark; no per-fixture tuning.

**M4. Basic Pitch fine-tune as a controlled experiment, not a default swap.**
Fine-tune the existing Basic Pitch network (Inlay proves a PyTorch port can match the CoreML
output; Basic Pitch also publishes training data scripts) on GuitarSet + Guitar-TECHS +
EGFxSet/re-amped samples, using whole players as holdout and a pre-registered acceptance table.
Train out-of-process with TensorFlow/PyTorch, then export to the runtime format and verify
numerical parity and CPU latency. Evaluate clean and distorted separately: Inlay's documented
tradeoff means a model that wins on clean electric can lose on distortion, and their front-end
gains were only 1–2 points on held-out electric note F1. Do not add EGFxSet/re-amped data without
rechecking GuitarSet; use Guitar-TECHS/P3 and EGSet12 as held-out tests. This is the smallest
model change with a credible path to improving weak-note recall; it comes after Q1/Q3 so the
baseline and conditioning are stable.
Seams: new offline training/export tooling (not imported by the backend runtime),
`backend/app/services/transcription.py` model path/config, `analysis_pipeline.py` Basic Pitch
config; tests for exported model parity and fallback. Approval required for any dependency or
model-artifact change.

### Larger investments (weeks to months; new model/data/benchmark work)

**L1. Bake off guitar-specific models against a frozen RiffTrace benchmark.**
Use the full-length/multi-excerpt, clean + high-gain electric evaluation set from Q4, and compare
offline predictions before changing the backend: Basic Pitch baseline, Basic Pitch fine-tune,
TART, Noise2Fret, FretNet, and Riley-style domain adaptation if weights are released. Require
per-model: licence/access terms, parameter count and model size, CPU/macOS latency and memory,
export path (CoreML/ONNX), accuracy slices, and failure notes. Current evidence only justifies
evaluating TART and Noise2Fret, not adopting them: TART's strong zero-shot electric/noisy F50 is
promising but code/weights/licence/latency are unconfirmed; Noise2Fret has open MIT code and
CC-BY weights but is a diffusion model with RTX-class latency and unverified CPU viability.
FretNet is acoustic-only and licence-unclear. Model changes must remain Python 3.11/offline/CPU
compatible and fit the synchronous upload worker budget.

**L2. Build a defensible labelled benchmark and data pipeline.**
Curate internally owned or clearly licensed held-out clips spanning clean electric, high-gain
amp/room mic, acoustic, chords, repeated attacks, open/low strings, alt tunings, and dense
polyphony; separate train/dev/test by clip, player, and source (never random notes from the same
recording). Add multiple full-length EGSet12 tracks and additional electric tracks if licence
allows; consider GuitarSet/Guitar-TECHS held-out players plus EGFxSet tone augmentation. Do not
use SynthTab (NC) or IDMT (NC-ND) for shipped training, and treat GOAT as request-gated research
data until terms are approved. Store annotations with provenance and licences in the fixture
README; use synthetic unit tests for every new rule and bootstrap/slice reporting for every
benchmark claim.

**L3. Test-time augmentation / posterior ensembling (speculative, last).**
There is little guitar-specific primary evidence that TTA beats simply improving the decoder.
Once a single model is validated, cheap experiments are averaging posteriors from two input
conditions (raw vs harmonic/bandpassed, mild gain/EQ variants) or two checkpoints, and averaging
overlapping long-audio windows; compare F1 and calibration against 2x–3x CPU cost. Avoid
pitch-shifting/time-stretching guitar audio for TTA: it changes string resonances, fret geometry,
and label semantics (Inlay's augmentation notes make this point for time-stretching), and avoid
an ensemble until latency headroom is known.

## Suggested order and validation plan

1. **Phase 0 (days): measurement foundation.** Q1 + Q4 + Q2 diagnosis first; freeze a baseline
   report with per-note dumps, oracle Position, full-length EGSet12, clip/player bootstrap CIs.
   Do not tune on EGSet12; use it as held-out evaluation, tune only on GuitarSet/Guitar-TECHS
   training splits or a separate dev subset.
2. **Phase 1 (1–2 weeks): cheap ablations.** Q3 conditioning/onset matrix, Q2 repeat-prominence
   and duplicate-pitch ceiling, Q5 spectral-evidence subharmonic cleanup. Accept a change only if
   it improves the targeted error class, does not regress any benchmark or existing stage/API
   test, and survives clean/distorted/acoustic slices.
3. **Phase 2 (weeks): learned post-processing.** M1 verifier/calibrated gate, M2 string/fret
   reranker, M3 grid only if tempo/grid evidence remains material. Run whole-player holdouts and
   verify latency/calibration; update contracts/docs for any new diagnostic or model artifact.
4. **Phase 3 (weeks–months): model/data investment.** M4 Basic Pitch fine-tune, then L1 model
   bake-off, with L2 benchmark/data work running alongside. No model swap without export/offline
   compatibility, weight licence, CPU latency, and an accepted held-out score.

**Acceptance rules for any future change:**

- Existing `./scripts/check` and `./scripts/check-e2e` must pass; new logic needs synthetic unit
  tests for the exact edge case (repeat gaps, harmonic partials, position spans, tempo phases,
  model fallback) and must not silently alter stored timing or pitch-authoritative notes.
- Report Note P/R/F1, Position exact plus acceptable-alternative/oracle, Grid accuracy, per-clip
  macro and pooled micro, and bootstrap CIs across all three current benchmark groups; report
  full-length EGSet12 separately from first-8s excerpts and never mix clip counts into a single
  unqualified number.
- A gain must be consistent across at least two datasets or a clearly identified error slice,
  with no material regression on any slice; threshold/weight constants must be chosen on training
  or dev clips, then scored once on held-out clips/players. Avoid per-fixture tuning.
- For any new model or learned stage, record license, model size, CPU latency, export format,
  numerical parity, and fallback behavior in the research note/ADR before enabling by default.

## Assumptions and limitations of this note

- Benchmarks at `96cccfa` are small and not directly comparable across bundled, local, and
  EGSet12 sets or to paper numbers: paper metrics use different tolerance/matching conventions
  (F50, frame vs note, micro vs macro, GuitarSet vs EGDB vs EGSet12, clean vs noisy). Do not
  transfer a paper's headline number to RiffTrace's metric without re-running it.
- Inlay is an MIT engineering repository, not a peer-reviewed publication; its metrics and
  diagnostics are its authors' measurements, and I did not reproduce them. The CBMI 2026 paper
  was verified only at the title/DOI/abstract level; TART and Noise2Fret are new 2026 preprints
  whose code/weights/licences/latency I did not execute. Noise2Fret's parameter/FLOP/RTF figures
  come from its arXiv HTML; CPU and macOS behavior is unknown.
- EGSet12's expected grids come from Guitar Pro/JAMS-derived annotations and are unverified
  against audio; `1/16` vs `1/8` disagreements at 0.002–0.006 margins should not drive grid
  tuning until the labels and tempo/phase are checked.
- This note proposes no default threshold change and no immediate model swap. Its strongest
  claim is methodological: the existing pipeline has enough raw model information to support
  attribution and two-stage verification, and external evidence says the highest-leverage next
  work is better note/string decisions after the acoustic model, not another hand-tuned global
  rule.

## Implementation status (2026-12-19)

The measurement foundation, posterior-cache research harness, diagnostics, and a first
experiment-backed pipeline adjustment for items 1–3 are implemented. This is partial progress,
not completion of every research question in the note.

- `backend/scripts/accuracy.py` now reports per-clip macro averages, deterministic clip
  bootstrap 95% intervals, onset-tolerance curves, repeat buckets, false-negative removal-stage
  attribution, false-positive taxonomy, Position-solver oracle/valid alternatives, and
  confidence ECE/Brier calibration. `--details` prints them; `--allow-long-audio` relaxes only
  the 3–8 s research-duration check.
- `backend/scripts/posterior_cache.py` caches Basic Pitch `note`/`onset`/`contour` arrays by
  input/configuration hash and decodes them across threshold, `melodia_trick`, onset-inference,
  and conditioning-mode options without rerunning the model, and can replay cached decoder output
  through the full post-processing pipeline.
- Frozen pre-experiment benchmark results (bundled 4 CC0 clips / local 2 private clips /
  EGSet12 first-8 s): Note F1 `.488 / .492 / .708`, macro F1 `.501 / .464 / .754`, Position
  `.400 / .200 / .633`, Grid `3/4 / 1/2 / 8/12`. Position-oracle ceiling on truth Notes is
  `45/53 (84.9%)`, `24/48 (50.0%)`, and `333/416 (80.0%)`; the local gap is Chasing Cars
  choosing playable open-string alternatives for repeated attacks, not an oracle failure.
- Attribution shows the dominant remaining missed-note class is `not_decoded` (`4/13` bundled,
  `17/18` local, `99/146` EGSet12), while harmonics/subharmonics remain a large FP share on
  clean/distorted fixtures (`27/71` bundled, `19/44` local, `33/77` EGSet12). EGSet12-04
  `100–249 ms` repeat recall is `15/36`; EGSet12-06 still loses 7 duplicate-pitch events in
  final matching.
- Quick experiments already rejected in the prior pass (independent-onset harmonic protection,
  global gate `.60/.30`, triplet bias `.018`, phase-invariant grid scoring) remain off.
- Subsequent instrumentation adds raw onset/frame peaks and prior spacing to each missed-note
  record, splits deduplication from the 6-Note cap in the trace, separates harmonic,
  subharmonic, and harmonic-tail FP counts, adds playable-sequence Position alternatives, and
  extends the posterior cache with onset-posterior peaks and full post-processing replay.
- Conditioning/decoder ablations across all 18 clips showed raw model input improves pooled
  Note F1 over harmonic input (`.686` vs `.648`), driven by EGSet12 (`.769` vs `.708`) and
  Position (`.637` vs `.550`) but slightly worse on the bundled clips; decoder threshold,
  onset-inference, `melodia_trick`, and onset-peak variations did not beat the baseline. The
  first production change therefore switches `BasicPitchTranscriber` to raw model-rate input
  while retaining bandpass/HPSS for percussive onset peaks, widens harmonic-suppression ratio to
  `.85`, and raises the confidence-gate ratio to `.70`. The resulting full-report metrics are:
  bundled Note F1 `.507`, Position `.368`, Grid `3/4`; local `.508`, `.273`, `1/2`; EGSet12
  `.782`, `.652`, `9/12` (pooled `.708`, Position `214/364=.588`, Grid `13/18`). Trade-off:
  bundled recall `.755 -> .717` and Position `.400 -> .368`; EGSet12 Position improves
  `.633 -> .652` and Grid `8/12 -> 9/12`, but these parameters were selected after inspecting
  all three benchmark groups, so they still require independent held-out confirmation.
- **Still open:** full chord / acoustic-vs-electric / player-grouped slices and bootstrap;
  string/fret-zone Position breakdowns and a playable voiced/unison capacity oracle; learned
  verifier and string/fret reranker training; full-length EGSet12 evaluation; and tempo/phase
  error analysis before any Grid scoring redesign. Sequence-shift affects Position accuracy on
  four bundled local truth events, so those numbers are annotation-limited.

## Sources

- [Basic Pitch repository](https://github.com/spotify/basic-pitch) (Apache-2.0; inference,
  training scripts, model card notes) and [Basic Pitch data/training README](https://github.com/spotify/basic-pitch/blob/main/basic_pitch/data/README.md).
- [Inlay README](https://github.com/Jack-Kroll/Inlay) (MIT; held-out table, distortion and
  licence notes) and docs: [pitch tuning](https://github.com/Jack-Kroll/Inlay/blob/main/docs/pitch-tuning.md),
  [note verifier](https://github.com/Jack-Kroll/Inlay/blob/main/docs/note-verifier.md),
  [front-end fine-tune](https://github.com/Jack-Kroll/Inlay/blob/main/docs/front-end-finetune.md),
  [tune_pitch.py](https://github.com/Jack-Kroll/Inlay/blob/main/processing/tools/tune_pitch.py).
- [Alexe & Băicoianu, Domain-Adaptive Fine-Tuning for Polyphonic Guitar-to-MIDI Transcription, CBMI 2026](https://doi.org/10.1109/cbmi70236.2026.11808349)
  (metadata/abstract only).
- [TART, arXiv:2609.11904](https://arxiv.org/abs/2609.11904) (HTML tables and limitations;
  CC BY 4.0 paper).
- [Noise2Fret, arXiv:2608.30854](https://arxiv.org/abs/2608.30854),
  [code](https://github.com/RiccardoVib/Noise2Fret), and
  [checkpoints](https://zenodo.org/records/23361924) (MIT code, CC BY 4.0 checkpoints).
- [Pedroza et al., DAFx 2024](https://arxiv.org/abs/2405.14679) and
  [EGFxSet](https://zenodo.org/records/7044411) (CC BY 4.0).
- Prior source links and metric caveats are in
  [transcription-accuracy-improvements.md](transcription-accuracy-improvements.md): GuitarSet,
  Guitar-TECHS, EGSet12, FretNet, Riley et al., SynthTab, GOAT.
