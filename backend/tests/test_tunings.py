from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.models.shared import Tuning
from app.services.tunings import (
    BUILTIN_TUNING_IDS,
    builtin_tuning,
    default_tuning,
    to_tuning_strings,
)

BUILTIN_CASES = [
    ("standard", "Standard E", [40, 45, 50, 55, 59, 64]),
    ("drop-d", "Drop D", [38, 45, 50, 55, 59, 64]),
    ("half-step-down", "Half-step down", [39, 44, 49, 54, 58, 63]),
    ("dadgad", "DADGAD", [38, 45, 50, 55, 57, 62]),
    ("open-g", "Open G", [38, 43, 50, 55, 59, 62]),
]


def test_to_tuning_strings_orders_strings_six_to_one() -> None:
    strings = to_tuning_strings([40, 45, 50, 55, 59, 64])
    assert [(entry.string, entry.openPitch) for entry in strings] == [
        (6, 40),
        (5, 45),
        (4, 50),
        (3, 55),
        (2, 59),
        (1, 64),
    ]


@pytest.mark.parametrize(("tuning_id", "name", "open_pitches"), BUILTIN_CASES)
def test_builtin_tunings_are_canonical(tuning_id: str, name: str, open_pitches: list[int]) -> None:
    tuning = builtin_tuning(tuning_id)
    assert tuning is not None
    assert tuning.id == tuning_id
    assert tuning.name == name
    assert [entry.openPitch for entry in tuning.strings] == open_pitches
    assert [entry.string for entry in tuning.strings] == [6, 5, 4, 3, 2, 1]


def test_unknown_tuning_returns_none_and_default_is_standard() -> None:
    assert BUILTIN_TUNING_IDS == ("standard", "drop-d", "half-step-down", "dadgad", "open-g")
    assert builtin_tuning("unknown") is None
    assert default_tuning() == builtin_tuning("standard")


def test_tuning_requires_exactly_one_entry_for_each_string() -> None:
    with pytest.raises(ValidationError):
        Tuning(
            id="custom",
            name="Duplicate",
            strings=[
                {"string": 6, "openPitch": 40},
                {"string": 6, "openPitch": 41},
                {"string": 4, "openPitch": 50},
                {"string": 3, "openPitch": 55},
                {"string": 2, "openPitch": 59},
                {"string": 1, "openPitch": 64},
            ],
        )
    with pytest.raises(ValidationError):
        Tuning(
            id="custom",
            name="Out of range",
            strings=[
                {"string": 6, "openPitch": -1},
                {"string": 5, "openPitch": 45},
                {"string": 4, "openPitch": 50},
                {"string": 3, "openPitch": 55},
                {"string": 2, "openPitch": 59},
                {"string": 1, "openPitch": 64},
            ],
        )
