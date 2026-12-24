from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class PracticeLimits:
    max_audio_seconds: float = 60.0
    max_audio_upload_bytes: int = 25 * 1024 * 1024
    max_source_audio_bytes: int = 10 * 1024 * 1024
    max_tab_bytes: int = 5 * 1024 * 1024
    max_bundle_bytes: int = 40 * 1024 * 1024
    max_request_bytes: int = 36 * 1024 * 1024
    max_measures: int = 5_000
    max_notes: int = 100_000
    max_tracks: int = 64
    max_tempo_changes: int = 10_000
    max_time_signatures: int = 10_000
    max_json_depth: int = 32
    max_json_array_items: int = 100_000
    max_json_object_keys: int = 256
    max_json_string_length: int = 4_096


DEFAULT_PRACTICE_LIMITS = PracticeLimits()


def validate_json_limits(payload: object, limits: PracticeLimits) -> None:
    """Enforce array/object/string/depth limits on untrusted project JSON."""
    _validate_json_node(payload, limits, depth=0)


def _validate_json_node(node: object, limits: PracticeLimits, *, depth: int) -> None:
    if depth > limits.max_json_depth:
        raise ValueError(f"JSON nesting exceeds {limits.max_json_depth} levels")
    if isinstance(node, dict):
        if len(node) > limits.max_json_object_keys:
            raise ValueError(f"JSON object exceeds {limits.max_json_object_keys} keys")
        for key, value in node.items():
            if not isinstance(key, str):
                raise ValueError("JSON object keys must be strings")
            if len(key) > limits.max_json_string_length:
                raise ValueError("JSON object key is too long")
            _validate_json_node(value, limits, depth=depth + 1)
        return
    if isinstance(node, list):
        if len(node) > limits.max_json_array_items:
            raise ValueError(f"JSON array exceeds {limits.max_json_array_items} items")
        for item in node:
            _validate_json_node(item, limits, depth=depth + 1)
        return
    if isinstance(node, str) and len(node) > limits.max_json_string_length:
        raise ValueError("JSON string is too long")
