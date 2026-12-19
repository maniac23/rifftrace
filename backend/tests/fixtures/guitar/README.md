# Real-guitar accuracy fixtures

This directory is the fixture area for the Stage 5 accuracy report. Real clean and
high-gain distorted guitar riffs can be added here without code changes. The report is an
objective regression signal, not a production SLA: a small fixture set cannot guarantee
generalization across amps, pickups, playing styles, or recording chains.

Four CC0 real-guitar recordings are bundled in this directory with
[`manifest.json`](manifest.json): two clean riffs and two distorted riffs. When a custom
manifest or its referenced audio files are absent, the evaluation script prints a clear
`SKIP:` message and exits `0` rather than failing.

## Bundled fixtures

| Clip id | File | Source and attribution | License |
| --- | --- | --- | --- |
| `clean-minor-riff` | `clean-minor-riff.wav` | craqs, `cl_min_a1.wav`, <https://freesound.org/people/craqs/sounds/78424/> | `CC0-1.0` |
| `clean-e-major-chords` | `clean-e-major-chords.wav` | Vrezerino, `gtr_clean_545`, <https://freesound.org/people/Vrezerino/sounds/490955/> | `CC0-1.0` |
| `distorted-simple-riff` | `distorted-simple-riff.wav` | ChristianDKnight, `Simple guitar riff + distortion + reverb`, <https://freesound.org/people/ChristianDKnight/sounds/773289/> | `CC0-1.0` |
| `distorted-stoner-riff` | `distorted-stoner-riff.wav` | spanak, `Stoner Riff`, <https://freesound.org/people/spanak/sounds/254891/> | `CC0-1.0` |

The two clean clips were converted to mono 16-bit PCM 44.1 kHz WAVs (the first from 32-bit
float, the second from stereo); the distorted clips were already mono 16-bit PCM 44.1 kHz
WAVs and are unchanged. The initial ground-truth annotations are best-effort transcriptions
of the sounding pitch/Position events from the audio.

## Fixture format

Manifests live in this directory beside their referenced WAV files:

```json
{
  "clips": [
    {
      "id": "clean-e-minor",
      "file": "clean-e-minor.wav",
      "attribution": "Recorded by Jane Doe for RiffTrace; no edits",
      "license": "CC0-1.0",
      "expectedGrid": "1/8",
      "events": [
        {
          "pitch": 40,
          "startSeconds": 0.25,
          "endSeconds": 0.7,
          "string": 6,
          "fret": 0
        }
      ]
    }
  ]
}
```

Each WAV must be:

- mono (`1` channel);
- `44.1 kHz` sample rate;
- 16-bit PCM;
- `3–8` seconds long.

Manifest fields:

- `id`: required nonblank, unique clip identifier.
- `file`: required relative path to a `.wav` file inside this fixture directory. Absolute
  paths and `..` traversal are rejected.
- `attribution`: required nonblank recording attribution (recorder/performer/source and any
  edits).
- `license`: required nonblank license or permission statement.
- `expectedGrid`: required expected Rhythmic Grid, one of `1/8`, `1/16`, `1/8T`, or `1/16T`.
- `events`: required non-empty ground-truth list. Each event requires:
  - `pitch`: MIDI pitch `0–127`;
  - `startSeconds`: start time in the source audio, `>= 0`;
  - `endSeconds`: end time in the source audio, greater than `startSeconds`;
  - `string`: guitar string `1–6` (`1` is the thinnest/highest string);
  - `fret`: fret `0–24`.
- `tuning`: optional Tuning object with `id`, `name`, and `strings` (one
  `{"string": 1..6, "openPitch": 0..127}` entry per string). Defaults to standard E when
  omitted.

Times are performance times in the source audio, not quantized beats. Additional fields are
rejected with a validation error.

## Licensing and attribution

Only add recordings you created or otherwise have the explicit right to redistribute. Do not
add unlicensed recordings, commercial music, or material whose license forbids redistribution.

Every clip must document its attribution and license in the manifest. Use a permissive or
user-granted license such as `CC0-1.0`, `CC-BY-4.0`, or `User-owned / used with permission`.
For attribution-required licenses, record the creator, source, license, and any changes in the
`attribution` and `license` fields. Keep attribution with the audio; removing or replacing a
clip should also remove its manifest entry. Ground-truth events should be labeled against the
same source audio and reviewed for pitch, onset, string, and fret accuracy.

A practical target set is about four short riffs covering clean and high-gain distorted
recordings, but any valid manifest with one or more clips is evaluated.

## Metrics

The report runs the real analysis pipeline (`BasicPitchTranscriber` + `detect_tempo` +
`analyze_transcription` with the clip's optional `tuning` or standard E by default, and
quantization grid selection enabled) against each clip:

- **Note matching**: predicted Notes are converted back to source-audio seconds. A predicted
  Note matches a ground-truth event only when the MIDI pitch is exact and the onset difference
  is within `±50 ms` (`|detected start - expected startSeconds| <= 0.050`). Matching is
  one-to-one and maximum-cardinality, so one prediction cannot satisfy two events. Matched
  pairs are true positives; unmatched predictions are false positives; unmatched ground-truth
  events are false negatives.
- **Note precision / recall / F1**: computed from those true-positive, false-positive, and
  false-negative counts. An undefined ratio with a zero denominator is reported as `0.0`.
- **Position accuracy**: among matched Notes (`true positives`), the fraction whose predicted
  `(string, fret)` Position equals the ground-truth `(string, fret)` exactly. Missing
  positions count as incorrect.
- **Grid accuracy**: per clip, the analysis-selected Rhythmic Grid must equal `expectedGrid`
  exactly. Per-clip `gridCorrect`/`gridAccuracy` and aggregate grid accuracy (the fraction
  of clips that match) are reported.
- **Aggregate**: Note counts are pooled across clips and precision/recall/F1 are recomputed
  from the pooled counts (micro-average), with per-clip macro averages reported alongside.
  Position accuracy pools exact/correct matched Notes. Grid accuracy is averaged per clip.
  A deterministic clip-level bootstrap (`400` resamples, seed `20261219`) reports 95% intervals
  for Note precision, recall, F1, and Position accuracy.

`truePositives`/`falsePositives`/`falseNegatives`, exact-Position counts, and
`gridCorrect`/`gridAccuracy` are reported alongside the ratios for each clip and in
aggregate.

### Diagnostic details (`--details`)

`--details` adds per-clip diagnostics without changing the primary metrics:

- **Onset tolerance curve**: Note precision, recall, and F1 when matching at `±25 ms`,
  `±50 ms` (the primary metric), and `±75 ms`.
- **Repeat recall**: ground-truth Notes that have a same-pitch predecessor less than
  `250 ms` earlier, over all such repeated attacks in the clip. Repeat spacing buckets
  report matched recall for those repeat events split by nearest prior spacing
  (`under_100ms`, `100_to_249ms`); the additional `250ms_and_over` bucket counts non-repeat
  same-pitch spacing for diagnostic context and is excluded from `repeatTruth`.
- **Duplicate-pitch truth**: ground-truth events that share a pitch with another event starting
  within `50 ms` (for example unison strings or doubled chord tones).
- **Harmonic/subharmonic false positives**: unmatched predictions classified as a harmonic
  interval above an active detected Note (`harmonic`), a harmonic interval below it
  (`subharmonic`), and how many of the harmonic cases start in the parent's sustained tail
  after the onset-suppression window. Counts are reported separately.
- **False-negative attribution**: every missed ground-truth event is classified as not decoded,
  outside the `±50 ms` onset tolerance, or removed by a named pipeline stage (onset refinement,
  harmonic suppression, merging, confidence gate, deduplication, 6-Note cap, normalization, or
  positioning), based on the in-memory stage trace. Each missed Note also includes its spacing
  from the previous same-pitch truth Note and the raw decoder's `onset_strength` and
  `frame_strength` when a same-pitch raw Note existed within the repeat window.
- **False-positive attribution**: every extra prediction is classified as a duplicate-pitch
  fragment, onset outside tolerance, harmonic/subharmonic relative to another active detection,
  nearby pitch confusion (`±2` semitones within `150 ms` of truth), or other. Harmonic-related
  entries include the parent confidence ratio and whether the extra started during the parent's
  tail.
- **Position oracle**: the Viterbi solver is run on the ground-truth pitches, timings, and
  per-clip tuning to show the best Position accuracy attainable with perfect Note input.
  Matched predictions whose Position differs from truth but is still playable for that pitch
  are counted as valid alternatives. The playable-sequence alternative count additionally
  requires the whole matched sequence to be playable: valid pitch/string/fret mappings, no
  overlapping Notes on the same string, and Hand Span within the solver limit. The solver
  oracle likewise reports how many of its alternative solutions form playable sequences.
- **Confidence calibration**: expected calibration error (10 bins) and Brier score over
  detected Notes, where a match is the positive outcome.
- **Pipeline stages**: raw, onset-refined, harmonic-suppressed, merged, confidence-gated,
  deduplicated, 6-Note-capped, final detected, trimmed, and unpositioned Note counts.
- **Grid candidates**: each candidate Rhythmic Grid's mean residual, density penalty, triplet
  bias, total score, and selected marker.

The underlying evaluation helpers also accept `AnalysisSettings` and `AnalysisPipelineConfig`
overrides for controlled experiments; the CLI uses default production settings.

For research on full-length recordings, `--allow-long-audio` relaxes the upper duration
bound while keeping the `>= 3 s` minimum, mono/44.1 kHz/16-bit PCM validation, and all manifest
checks.
The standalone posterior cache in `backend/scripts/posterior_cache.py` stores Basic Pitch
`note`/`onset`/`contour` arrays by source-audio and configuration hash so decoder thresholds,
`melodia_trick`, onset inference, and conditioning modes (`raw`, `bandpassed`, `harmonic`,
`blend`) can be swept without rerunning the model. It also extracts onset-posterior peaks,
preserves `onset_strength` and `frame_strength` evidence, and replays cached posteriors through
the real RiffTrace post-processing pipeline (`replay_posteriors`) with explicit or posterior
onset peaks for A/B comparison.

## Running the report

From the repository root:

```bash
cd backend
uv run python scripts/evaluate_accuracy.py
```

The script defaults to `backend/tests/fixtures/guitar/manifest.json`. Options:

```bash
# Machine-readable JSON (includes per-clip metrics, skipped clips, and aggregate)
uv run python scripts/evaluate_accuracy.py --json

# Include diagnostic details in text or JSON output
uv run python scripts/evaluate_accuracy.py --details
uv run python scripts/evaluate_accuracy.py --json --details

# Evaluate another manifest
uv run python scripts/evaluate_accuracy.py --manifest /path/to/manifest.json

# Research-only: allow clips longer than 8 s for full-length recording evaluation
uv run python scripts/evaluate_accuracy.py --manifest /path/to/long-manifest.json --allow-long-audio
```

Exit behavior:

- Missing/empty manifest or no usable clip audio: prints `SKIP:` and exits `0`.
- Invalid manifest or invalid WAV format/duration: prints `ERROR:` and exits `1`.

The report is standalone and report-only: it is not collected by pytest and is not part of
`./scripts/check` or `./scripts/check-e2e`. Synthetic fixture tests in
`backend/tests/test_accuracy.py` validate manifest formatting, matching, metrics, mismatch
edge cases, and report output deterministically with fake transcriber/tempo services.
