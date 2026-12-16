from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Literal

TranscriptionRuntime = Literal["coreml", "tensorflow", "tensorflow-lite", "onnx", "unavailable"]

_PROVIDERS: tuple[tuple[TranscriptionRuntime, str], ...] = (
    ("tensorflow", "tensorflow"),
    ("coreml", "coremltools"),
    ("tensorflow-lite", "tflite_runtime"),
    ("onnx", "onnxruntime"),
)


def _module_available(module_name: str) -> bool:
    try:
        return importlib.util.find_spec(module_name) is not None
    except (ImportError, ModuleNotFoundError, ValueError):
        return False


def _basic_pitch_model_available() -> bool:
    if not _module_available("basic_pitch"):
        return False
    try:
        spec = importlib.util.find_spec("basic_pitch")
    except (ImportError, ModuleNotFoundError, ValueError):
        return False
    locations = list(spec.submodule_search_locations or []) if spec else []
    if not locations:
        return False
    package_dir = Path(locations[0])
    return (package_dir / "saved_models" / "icassp_2022" / "nmp.mlpackage").exists()


def detect_transcription_runtime() -> TranscriptionRuntime:
    """Report the Basic Pitch backend selected in this environment without loading models."""
    if not _basic_pitch_model_available():
        return "unavailable"
    for runtime, provider_module in _PROVIDERS:
        if _module_available(provider_module):
            return runtime
    return "unavailable"
