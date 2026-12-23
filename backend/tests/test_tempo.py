from __future__ import annotations

import math

import pytest
from pydantic import ValidationError

from app.models.shared import Tempo
from app.services.tempo import _confidence_from_beats


def test_tempo_confidence_rewards_consistent_beats() -> None:
    assert _confidence_from_beats([]) == 0.0
    assert _confidence_from_beats([1.0]) == 0.0
    assert _confidence_from_beats([0.0, 0.5, 1.0, 1.5]) == 1.0
    irregular = _confidence_from_beats([0.0, 0.5, 1.4, 1.5])
    assert 0.0 < irregular < 1.0


def test_tempo_model_rejects_non_positive_or_non_finite_values() -> None:
    with pytest.raises(ValidationError):
        Tempo(bpm=0, source="detected")
    with pytest.raises(ValidationError):
        Tempo(bpm=math.inf, source="detected")
    with pytest.raises(ValidationError):
        Tempo(bpm=True, source="detected")
