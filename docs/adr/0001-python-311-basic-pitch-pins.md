# Pin Python 3.11 and dependency versions for the audio pipeline

RiffTrace's audio transcription pipeline depends on Basic Pitch 0.4.0, which declares support for Python 3.8–3.11 (with Apple Silicon officially limited to Python 3.10), while current FastAPI/Uvicorn releases require Python >=3.11. We pin Python `>=3.11,<3.12` via `uv` and pin `basic-pitch==0.4.0`, `librosa==0.11.0`, `scipy==1.15.3`, and `numpy==1.26.4` because newer releases of librosa/scipy/numpy require Python 3.12 or 3.13 and Basic Pitch's TensorFlow constraints require numpy <2.

**Considered Options**: Python 3.10 would match Basic Pitch's Apple Silicon statement but requires older FastAPI/Uvicorn pins; Python 3.12+ unlocks newer scientific libraries but is outside Basic Pitch's supported range. A Stage 0 spike must verify Basic Pitch inference on this Apple Silicon machine before pipeline work starts; fallback is Python 3.10 with compatible web pins.

**Consequences**: Dependency upgrades are deliberately constrained; `uv.lock` is the source of truth and the Basic Pitch runtime backend must be recorded after the spike.
