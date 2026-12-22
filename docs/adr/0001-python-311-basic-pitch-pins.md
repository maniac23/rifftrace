# Pin Python 3.11 and dependency versions for the audio pipeline

> **Status:** Superseded by ADR-0016 (`docs/adr/0016-retire-auto-transcription-and-legacy-projects.md`). Basic Pitch and its compatibility pins are removed; Python 3.11 and the DSP library pins remain for the practice backend.

RiffTrace's audio transcription pipeline depends on Basic Pitch 0.4.0, which declares support for Python 3.8–3.11 (with Apple Silicon officially limited to Python 3.10), while current FastAPI/Uvicorn releases require Python >=3.11. We pin Python `>=3.11,<3.12` via `uv` and pin `basic-pitch==0.4.0`, `librosa==0.11.0`, `scipy==1.15.3`, and `numpy==1.26.4` because newer releases of librosa/scipy/numpy require Python 3.12 or 3.13 and Basic Pitch's TensorFlow constraints require numpy <2. `setuptools<81` is also required because `resampy==0.4.2` imports `pkg_resources`.

**Considered Options**: Python 3.10 would match Basic Pitch's Apple Silicon statement but requires older FastAPI/Uvicorn pins; Python 3.12+ unlocks newer scientific libraries but is outside Basic Pitch's supported range. A Stage 0 spike verified Basic Pitch inference on this Apple Silicon machine with Python 3.11.18; the Python 3.10 fallback with compatible web pins was not required.

**Consequences**: Dependency upgrades are deliberately constrained; `uv.lock` is the source of truth. Basic Pitch's model loader selects its own inference provider (TensorFlow if installed, otherwise CoreML on this pinned runtime); on this Apple Silicon Mac the backend is CoreML (`nmp.mlpackage`, CPU-only via `coremltools 9.0`). Spike findings: [`docs/research/basic-pitch-python311-spike.md`](../research/basic-pitch-python311-spike.md).
