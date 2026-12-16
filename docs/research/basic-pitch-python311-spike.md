# Spike: Basic Pitch 0.4.0 on Python 3.11 (Apple Silicon)

Ticket: [#5](https://github.com/maniac23/rifftrace/issues/5) · Date: 2026-12-16
Environment: Apple M3 Pro (`arm64`), macOS 27.3 (26C62), Homebrew 7.0.21, FFmpeg 9.1.

## Outcome

| Check | Result |
| --- | --- |
| Toolchain | `uv 0.13.16` installed via Homebrew; CPython `3.11.18` (`cpython-3.11.18-macos-aarch64-none`) installed via `uv python install 3.11` |
| Selected runtime backend | **CoreML** (`Model.MODEL_TYPES.COREML`) using `basic_pitch/saved_models/icassp_2022/nmp.mlpackage`, CPU-only (`ct.ComputeUnit.CPU_ONLY` is hard-coded by Basic Pitch) |
| Provider flags | `CT_PRESENT=True`; `TF_PRESENT`, `TFLITE_PRESENT`, `ONNX_PRESENT` all `False` (no TensorFlow, TFLite or ONNX runtime installed) |
| `predict` on short WAV | **Succeeded** via both the Python API and the `basic-pitch` CLI; three generated notes were detected (MIDI 52, 55, 57) and MIDI/CSV outputs were written |
| Fallback to Python 3.10 | **Not required**; pins and runtime stay unchanged |
| Remaining workaround | Add `setuptools<81` to the backend environment so `resampy==0.4.2` can import `pkg_resources` |

## Exact bootstrap steps

On this Apple Silicon Mac (run step 3 from `backend/` in Stage 4; the spike ran it in a temporary directory outside the repo):

```bash
# 1. Provision uv
brew install uv
uv --version                               # 0.13.16

# 2. Provision Python 3.11
uv python install 3.11
uv python list | rg '3\.11'                # expect cpython-3.11.18-macos-aarch64-none

# 3. Create the backend environment and install pinned dependencies
uv venv --python 3.11 .venv
uv pip install \
  "basic-pitch==0.4.0" \
  "numpy==1.26.4" \
  "scipy==1.15.3" \
  "librosa==0.11.0" \
  "setuptools<81"
```

Stage 4 should carry these constraints in `backend/pyproject.toml` (including `setuptools<81`) and commit `uv.lock` as the source of truth. On Darwin, `basic-pitch==0.4.0` declares `coremltools` unconditionally, so no `[coreml]` extra is required on this machine; TensorFlow, ONNX and TFLite runtimes are not pulled in.

Key resolved versions in the spike environment:

| Package | Version |
| --- | --- |
| `basic-pitch` | `0.4.0` |
| `coremltools` | `9.0` |
| `numpy` | `1.26.4` |
| `scipy` | `1.15.3` |
| `librosa` | `0.11.0` |
| `resampy` | `0.4.2` |
| `scikit-learn` | `1.9.1` |
| `setuptools` | `80.10.2` |

## Verification method and observations

Generated a 2.6 s mono 44.1 kHz WAV containing three sequential decaying harmonic-stack signals (E3 164.81 Hz, G3 196.00 Hz, A3 220.00 Hz), then ran:

- Python API: constructed `basic_pitch.inference.Model(basic_pitch.ICASSP_2022_MODEL_PATH)`, confirmed `model.model_type.name == "COREML"`, and called `predict("sample.wav", model)`.
- CLI: `.venv/bin/basic-pitch --save-note-events cli-out sample.wav`.

Observed:

- Model loaded in ~0.12 s; first `predict` call completed in ~6.6 s for the 2.6 s WAV (single-run timing, not a benchmark).
- Output arrays had shapes `note: (223, 88)`, `onset: (223, 88)`, `contour: (223, 264)`.
- Note events matched the three generated pitches: MIDI 52 (E3), 55 (G3), 57 (A3); the CLI wrote `sample_basic_pitch.mid` and `sample_basic_pitch.csv`.

## Failures, workarounds, and warnings

1. **Install-time/runtime failure — missing `pkg_resources`.** First import of `basic_pitch.inference` failed:

   ```text
   File ".../resampy/filters.py", line 50, in <module>
       import pkg_resources
   ModuleNotFoundError: No module named 'pkg_resources'
   ```

   `uv venv` does not seed `setuptools`, and `basic-pitch==0.4.0` does not declare it. Installing `setuptools<81` (resolved `80.10.2`) fixed the import and inference. The `pkg_resources` deprecation warning itself says to pin to `setuptools<81`; `resampy` has not migrated off it, so Stage 4 must include `setuptools<81` explicitly. `setuptools`/`resampy` also emit that deprecation `UserWarning`.

2. **Non-fatal — scikit-learn conversion warning.** `coremltools 9.0` prints:

   ```text
   scikit-learn version 1.9.1 is not supported. Minimum required version: 0.17. Maximum required version: 1.5.1. Disabling scikit-learn conversion API.
   ```

   This disables coremltools' model-conversion API only; loading the prebuilt `.mlpackage` and inference are unaffected. `scikit-learn` is resolved transitively at `1.9.1`; pinning it if the log noise becomes undesirable is optional, not required for inference.

3. **Non-fatal — absent optional backend warnings.** Import logs warnings that `tflite-runtime`, `onnxruntime` and `tensorflow` are not installed. These are expected on Darwin, where CoreML is selected first among installed providers (`[tensorflow, coreml, tensorflow-lite, onnx]`).

4. **Stdout noise in CoreML `predict`.** Basic Pitch's CoreML path prints `isfinite: True`, `shape: (1, 43844, 1)` and `dtype: float32` for every audio window (`basic_pitch/inference.py:156-158`). Harmless for the spike, but Stage 4 API logs will include these lines unless stdout is redirected around the call.

## Decision

Keep the architecture and ADR-0001 pins: Python `>=3.11,<3.12` via `uv`, `basic-pitch==0.4.0`, `librosa==0.11.0`, `scipy==1.15.3`, `numpy==1.26.4`. On this Apple Silicon machine, Basic Pitch selects its CoreML backend and `predict` succeeds; no fallback to Python 3.10 is needed. Add `setuptools<81` to the backend dependency set in Stage 4.
