from __future__ import annotations

import wave
from pathlib import Path

FIXTURE_DIR = Path(__file__).parent / "fixtures" / "guitar"
CLIPS = (
    "clean-minor-riff.wav",
    "clean-e-major-chords.wav",
    "distorted-simple-riff.wav",
    "distorted-stoner-riff.wav",
)


def test_tracked_guitar_fixtures_are_pcm_wavs_with_attribution() -> None:
    readme = (FIXTURE_DIR / "README.md").read_text(encoding="utf-8")
    for clip in CLIPS:
        path = FIXTURE_DIR / clip
        assert path.is_file()
        assert clip in readme
        with wave.open(str(path), "rb") as wav_file:
            assert wav_file.getnchannels() == 1
            assert wav_file.getframerate() == 44100
            assert wav_file.getsampwidth() == 2
    assert readme.count("CC0-1.0") >= len(CLIPS)
    assert not (FIXTURE_DIR / "manifest.json").exists()
