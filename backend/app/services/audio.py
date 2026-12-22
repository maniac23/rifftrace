from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

from app.errors import ApiError

MAX_UPLOAD_BYTES = 25 * 1024 * 1024
MAX_DURATION_SECONDS = 60.0
SUPPORTED_FORMATS = frozenset({"wav", "mp3", "m4a", "ogg", "flac"})

_MIME_TYPES = {
    "wav": "audio/wav",
    "mp3": "audio/mpeg",
    "m4a": "audio/mp4",
    "ogg": "audio/ogg",
    "flac": "audio/flac",
}


def ffmpeg_available() -> bool:
    return shutil.which("ffmpeg") is not None and shutil.which("ffprobe") is not None


def sanitize_filename(filename: str | None) -> str:
    if not filename:
        return ""
    normalized = filename.replace("\\", "/")
    return os.path.basename(normalized).strip()


def audio_format_from_filename(filename: str) -> str:
    suffix = Path(filename).suffix.lower().lstrip(".")
    return suffix


def validate_audio_filename(filename: str) -> str:
    audio_format = audio_format_from_filename(filename)
    if audio_format not in SUPPORTED_FORMATS:
        raise ApiError("INVALID_AUDIO")
    return audio_format


def default_mime_type(audio_format: str, supplied: str | None) -> str:
    if supplied and supplied.strip() and supplied.strip() != "application/octet-stream":
        return supplied.strip()
    return _MIME_TYPES[audio_format]


def _run(command: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(command, capture_output=True, text=True, check=False)


def probe_duration_seconds(input_path: Path) -> float:
    result = _run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(input_path),
        ]
    )
    if result.returncode != 0:
        raise ApiError("INVALID_AUDIO")
    try:
        duration = float(result.stdout.strip().splitlines()[0])
    except (ValueError, IndexError):
        raise ApiError("INVALID_AUDIO") from None
    if duration <= 0:
        raise ApiError("INVALID_AUDIO")
    return duration


def validate_audio_integrity(input_path: Path) -> None:
    result = _run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-xerror",
            "-i",
            str(input_path),
            "-map",
            "0:a:0",
            "-f",
            "null",
            "-progress",
            "pipe:1",
            "-",
        ]
    )
    if result.returncode != 0:
        raise ApiError("INVALID_AUDIO", "The audio file is corrupt or truncated.")
    decoded_seconds = _last_progress_seconds(result.stdout)
    if decoded_seconds is not None:
        declared_seconds = probe_duration_seconds(input_path)
        if declared_seconds - decoded_seconds > 0.25:
            raise ApiError("INVALID_AUDIO", "The audio file is corrupt or truncated.")


def _last_progress_seconds(progress_output: str) -> float | None:
    latest: float | None = None
    for line in progress_output.splitlines():
        if not line.startswith("out_time_us="):
            continue
        raw_value = line.split("=", 1)[1].strip()
        if raw_value == "N/A":
            continue
        try:
            latest = max(int(raw_value), 0) / 1_000_000
        except ValueError:
            continue
    return latest


def validate_duration(input_path: Path) -> float:
    duration = probe_duration_seconds(input_path)
    if duration > MAX_DURATION_SECONDS:
        raise ApiError("AUDIO_TOO_LONG")
    return duration


def normalize_audio(input_path: Path, output_path: Path) -> None:
    result = _run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-i",
            str(input_path),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "44100",
            "-c:a",
            "pcm_s16le",
            str(output_path),
        ]
    )
    if result.returncode != 0 or not output_path.exists() or output_path.stat().st_size == 0:
        if output_path.exists():
            output_path.unlink(missing_ok=True)
        raise ApiError("INVALID_AUDIO")
