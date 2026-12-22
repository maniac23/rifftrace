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

Modern fixtures were generated from AlphaTex scores with alphaTab 1.9.0 `Gp7Exporter`, then tagged with the target GPIF version/encoding metadata (`GP6`/`GP7`/`GP8`). `complex-gp8.gp` retains the fractional tempo value (`132.5`) in its GPIF tempo automation. Legacy GP3–GP5 fixtures are minimal binary files with `Café GPn` encoded as `windows-1252` (byte `0xE9`) to exercise encoding behavior.
