from __future__ import annotations

import io
import math
import struct
import wave
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.models.project import AnalysisSettings, Tempo
from app.services.bends import BendContour
from app.services.transcription import TranscribedNote


@dataclass(frozen=True)
class TranscriberCall:
    wav_path: Path
    analysis: AnalysisSettings
    existed: bool


@dataclass
class FixtureTranscriber:
    events: list[TranscribedNote] = field(default_factory=list)
    calls: list[TranscriberCall] = field(default_factory=list)

    def __call__(self, wav_path: Path, analysis: AnalysisSettings) -> list[TranscribedNote]:
        self.calls.append(
            TranscriberCall(wav_path=wav_path, analysis=analysis, existed=wav_path.exists())
        )
        return list(self.events)


def transcribed_note(
    pitch: int,
    start_seconds: float,
    end_seconds: float,
    confidence: float = 0.9,
    bend: BendContour | None = None,
    onset_strength: float | None = None,
    frame_strength: float | None = None,
) -> TranscribedNote:
    return TranscribedNote(
        pitch=pitch,
        start_seconds=start_seconds,
        end_seconds=end_seconds,
        confidence=confidence,
        bend=bend,
        onset_strength=onset_strength,
        frame_strength=frame_strength,
    )


def _wav_bytes(pcm: bytes, sample_rate: int = 44100) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(pcm)
    return buffer.getvalue()


def make_harmonic_stack_wav_bytes() -> bytes:
    sample_rate = 44100
    samples = np.zeros(0, dtype=np.float64)
    for frequency, duration in ((164.81, 0.85), (196.00, 0.85), (220.00, 0.85)):
        times = np.arange(int(sample_rate * duration), dtype=np.float64) / sample_rate
        tone = sum(
            (1.0 / harmonic**1.5) * np.sin(2 * math.pi * frequency * harmonic * times)
            for harmonic in range(1, 6)
        )
        attack = np.minimum(1.0, times / 0.01)
        release = np.minimum(1.0, (duration - times) / 0.03)
        samples = np.concatenate([samples, tone * attack * release * np.exp(-2.5 * times)])
    samples = samples / np.max(np.abs(samples)) * 0.7
    pcm = (samples * 32767).astype("<i2")
    return _wav_bytes(pcm.tobytes(), sample_rate)


def make_wav_bytes(duration_seconds: float = 1.0, frequency: float = 220.0) -> bytes:
    sample_rate = 44100
    frame_count = int(sample_rate * duration_seconds)
    if frequency > 0:
        frames = bytearray()
        for index in range(frame_count):
            value = int(12000 * math.sin(2 * math.pi * frequency * index / sample_rate))
            frames.extend(struct.pack("<h", value))
        pcm = bytes(frames)
    else:
        pcm = b"\x00\x00" * frame_count
    return _wav_bytes(pcm, sample_rate)


def fake_tempo_detector(_wav_path: Path) -> Tempo:
    return Tempo(bpm=120.0, source="detected", confidence=0.9)


@pytest.fixture
def data_dir(tmp_path: Path) -> Path:
    return tmp_path / "data"


@pytest.fixture
def transcriber() -> FixtureTranscriber:
    return FixtureTranscriber()


@pytest.fixture
def app(data_dir: Path, transcriber: FixtureTranscriber):
    return create_app(
        data_dir=data_dir,
        tempo_detector=fake_tempo_detector,
        transcriber=transcriber,
    )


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
