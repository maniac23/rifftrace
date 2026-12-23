from __future__ import annotations

import pytest

from app.errors import ApiError
from app.services import audio
from app.services.audio import (
    audio_format_from_filename,
    default_mime_type,
    sanitize_filename,
    validate_audio_filename,
    validate_duration,
)


def test_audio_filename_validation_accepts_supported_formats_case_insensitively() -> None:
    assert audio_format_from_filename("Take.MP3") == "mp3"
    assert validate_audio_filename("take.wav") == "wav"
    assert validate_audio_filename("take.FLAC") == "flac"


def test_audio_filename_validation_rejects_unsupported_formats() -> None:
    with pytest.raises(ApiError) as exc_info:
        validate_audio_filename("take.txt")
    assert exc_info.value.code == "INVALID_AUDIO"


def test_sanitize_filename_removes_path_components() -> None:
    assert sanitize_filename("C:\\Users\\me\\take.wav") == "take.wav"
    assert sanitize_filename("/tmp/take.wav") == "take.wav"
    assert sanitize_filename("  ") == ""
    assert sanitize_filename(None) == ""


def test_default_mime_type_falls_back_for_generic_uploads() -> None:
    assert default_mime_type("wav", "audio/custom") == "audio/custom"
    assert default_mime_type("wav", "application/octet-stream") == "audio/wav"
    assert default_mime_type("flac", None) == "audio/flac"


def test_validate_duration_accepts_up_to_the_limit_and_rejects_long_audio(monkeypatch, tmp_path):
    path = tmp_path / "take.wav"
    monkeypatch.setattr(audio, "probe_duration_seconds", lambda _path: 60.0)
    assert validate_duration(path) == 60.0

    monkeypatch.setattr(audio, "probe_duration_seconds", lambda _path: 60.01)
    with pytest.raises(ApiError) as exc_info:
        validate_duration(path)
    assert exc_info.value.code == "AUDIO_TOO_LONG"
