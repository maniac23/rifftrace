from __future__ import annotations

import io
import math
import struct
import wave
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.models.project import Tempo


def make_wav_bytes(duration_seconds: float = 1.0, frequency: float = 220.0) -> bytes:
    sample_rate = 44100
    frame_count = int(sample_rate * duration_seconds)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        if frequency > 0:
            frames = bytearray()
            for index in range(frame_count):
                value = int(12000 * math.sin(2 * math.pi * frequency * index / sample_rate))
                frames.extend(struct.pack("<h", value))
            wav_file.writeframes(bytes(frames))
        else:
            wav_file.writeframes(b"\x00\x00" * frame_count)
    return buffer.getvalue()


def fake_tempo_detector(_wav_path: Path) -> Tempo:
    return Tempo(bpm=120.0, source="detected", confidence=0.9)


@pytest.fixture
def data_dir(tmp_path: Path) -> Path:
    return tmp_path / "data"


@pytest.fixture
def app(data_dir: Path):
    return create_app(data_dir=data_dir, tempo_detector=fake_tempo_detector)


@pytest.fixture
def client(app: Any) -> TestClient:
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def wav_bytes() -> bytes:
    return make_wav_bytes(1.0)


@pytest.fixture
def upload_wav(client: TestClient) -> Callable[..., Any]:
    def _upload(
        content: bytes | None = None,
        filename: str = "riff.wav",
        *,
        data: dict[str, str] | None = None,
        content_type: str = "audio/wav",
    ) -> Any:
        payload = content if content is not None else make_wav_bytes(1.0)
        return client.post(
            "/api/projects",
            files={"audio": (filename, payload, content_type)},
            data=data or {},
        )

    return _upload
