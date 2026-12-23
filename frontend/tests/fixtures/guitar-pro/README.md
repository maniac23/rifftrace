# Guitar Pro import fixtures

Curated Guitar Pro 3–8 fixtures used by the browser extractor, backend contract, and Playwright import tests. They are parsed with the pinned `@coderline/alphatab` 1.9.0 package and are never persisted as alphaTab objects or JSON.

| Fixture | Source format | Coverage |
| --- | --- | --- |
| `legacy-gp3.gp3` | GP3 | Legacy `windows-1252` default encoding, override reparse, basic string/fret mapping |
| `legacy-gp4.gp4` | GP4 | Legacy `windows-1252` default encoding, override reparse |
| `legacy-gp5.gp5` | GP5 | Legacy `windows-1252` default encoding, override reparse, repeat start/end count 2 |
| `multi-track-gpx.gpx` | GPX (GP6) | Multiple six-string guitar tracks preserved, 4-string bass skipped with `track-skipped` warning, active-track choice |
| `standard-gp7.gp` | GP7 | DADGAD tuning, GP7 format detection, UTF-8 encoding |
| `complex-gp8.gp` | GP8 | Pickup measure, repeat with alternate endings, fractional mid-measure tempo, meter change, ties, tuplets, dynamics/velocity, palm mute, let ring, bends, slides, hammer/pull, harmonics, vibrato, beat whammy approximation loss |
| `pickup-tempo-gp8.gp` | GP8 | Pickup measure with a mid-measure tempo automation measured against the full meter duration |
| `malformed-repeat-gpx.gpx` | GPX (GP6) | Repeat end without repeat start triggers `repeat-structure-invalid` one-pass fallback |
| `over-limit-gp8.gp` | GP8 | 10 source measures repeated 1000 times exceeds the 5,000 expanded-measure cap and reports the proposed count |
| `practice-journey-gp8.gp` | GP8 | 8-measure 4/4 multi-track (Lead Guitar, Rhythm Guitar, Bass skipped) at 100 BPM for the full Practice acceptance journey; paired with `practice-journey-audio.wav` |
| `practice-journey-audio.wav` | WAV | ~20.18 s Karplus-Strong guitar chord fixture matching the Rhythm Guitar track with a deliberate 0.4 s start offset and 3% slower performance (97.087 BPM); regeneration script is `generate-practice-journey.py` |

## Regenerating fixtures

Run from the repository root after installing frontend dependencies (pinned `@coderline/alphatab` 1.9.0):

```sh
node frontend/tests/fixtures/guitar-pro/generate-modern.mjs
python3 frontend/tests/fixtures/guitar-pro/generate-modern.py
python3 frontend/tests/fixtures/guitar-pro/generate-legacy.py
python3 frontend/tests/fixtures/guitar-pro/generate-practice-journey.py
```

`generate-modern.mjs` builds the AlphaTex scores and writes raw `Gp7Exporter` archives into the OS temp directory under `rifftrace-gp-fixtures-raw/`. `generate-modern.py` rewrites each archive's `Content/score.gpif` `GPVersion`/`EncodingDescription` for the target `GP6`/`GP7`/`GP8` label and patches `complex-gp8.gp`'s fractional tempo from `<Value>132 2</Value>` to `<Value>132.5 2</Value>` because `Gp7Exporter` truncates fractional BPM. `generate-legacy.py` writes the minimal GP3–GP5 binaries with `Café GPn` encoded as `windows-1252` (byte `0xE9`) to exercise encoding behavior.

Every file in this directory is enumerated and parsed by the fixture-coverage smoke test in `frontend/tests/unit/guitar-pro-import.test.ts`.
